"""
Trains the small networks that read what a typed search means (ADR 0118, packages/shared/src/search-reader.ts): which traits are
wanted, which are to be left out, which words say so, and whether it is a name. All it learns from was written by a large
language model and is in data/search/<library>/: traits.json (what can be asked for, and what each item was judged to be),
examples.jsonl (searches with what they want and leave out), phrases.json (ways to say each trait, and sentences around them), asks.jsonl
(broad asks in a word or two, and ones for nothing in particular), the names and searches of every item in the app's own file, and words that ask for nothing (off-topic.json, and the other library's
searches). It never reads practice.json, which the ranking is fitted on, and leaves out every search that the report measures.

  python3 -m pip install jax optax numpy regex
  python3 scripts/search/train.py exercises|foods --teacher --out /tmp/teacher.npz     a bigger one first (about 15 minutes)
  python3 scripts/search/train.py exercises|foods --from /tmp/teacher.npz              the app's own, which learns from it too
  npm run search:fit -- exercises|foods                                                 then fit the ranking's weights on it
"""
import argparse, json, random, re
from pathlib import Path
import jax, jax.numpy as jnp, numpy as np, optax
from net import PIECES, ROWS, WORDS, along, encoded, packed, slip, text_words

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / 'apps/mobile/src/features'
args = argparse.ArgumentParser()
args.add_argument('library', choices=['exercises', 'foods'])
args.add_argument('--teacher', action='store_true')
args.add_argument('--from', dest='teachers', nargs='*', default=[])
args.add_argument('--out')
args.add_argument('--steps', type=int, default=12000)
args.add_argument('--seed', type=int, default=1)
o = args.parse_args()
DATA = ROOT / 'data/search' / o.library
SIZE, MEMORY = (64, 96) if o.teacher else (48, 48)
read = lambda p: json.loads(Path(p).read_text())

# ── what there is to learn ────────────────────────────────────────────────────

judged, phrases = read(DATA / 'traits.json'), read(DATA / 'phrases.json')
traits = list(judged['traits'])
names, use, has = {}, {}, {}


if o.library == 'exercises':
    rows = read(APP / 'exercises/catalog-searches.json')['rows']
    groups = read(DATA / 'muscle-groups.json')
    library = read(APP / 'exercises/catalog-snapshot.json')['exercises']
    # What the library's own columns say can be asked for as well.
    traits += [t for t in phrases['say'] if ':' in t]
    for e in library:
        share = {}
        for m in e['muscles']:
            share[groups[m['slug']]] = share.get(groups[m['slug']], 0) + m['share']
        has[e['id']] = {t: 1 for t in judged['has'][e['id']]} | {f'muscle:{g}': s / max(share.values()) for g, s in share.items()}
        has[e['id']] |= {t: 1 for t in [f'equipment:{x}' for x in e['equipment']] + [f'category:{x}' for x in e['categories']] + ['pattern:' + e['movementPattern']]}
        names[e['id']] = [e['name'], *e['aliases'], *rows[e['id']]['names']]
        use[e['id']] = rows[e['id']]['use']
else:
    rows = read(APP / 'diet/food-searches.json')['rows']
    own = read(DATA / 'names.json')
    for i, h in judged['has'].items():
        has[i], names[i], use[i] = {t: 1 for t in h}, [own[i], *rows[i]['names']], rows[i]['use']
at = {t: i for i, t in enumerate(traits)}
ids = list(names)
IS = {i: np.array([has[i].get(t, 0) for t in traits], np.float32) for i in ids}
# What search is measured on never teaches it, should anyone have written the same search twice.
plain = lambda q: ' '.join(text_words(q))
NAMED = {'exercises': 'data/exercises/searches/test.json', 'foods': 'data/foods/searches-test.json'}[o.library]
measured = {plain(x['q']) for f in (DATA / 'intent-test.json', DATA / 'intent-test-2.json', ROOT / NAMED) for x in read(f)}
lines = lambda p: [x for x in map(json.loads, p.read_text().splitlines()) if plain(x['q']) not in measured]
examples = lines(DATA / 'examples.jsonl')
examples = [e for e in examples if e['want'] or e['not']]
random.Random(7).shuffle(examples)
kept, examples = examples[:200], examples[200:]
# Broad asks in a word or two ("chest", "leg day"), and no more than they say; "my workout" wants something and doesn't say what.
asks = lines(DATA / 'asks.jsonl')
# What is no business of this library: words that say nothing, and what people type for the other one.
OTHER = {'exercises': 'foods', 'foods': 'exercises'}[o.library]
off = read(ROOT / 'data/search/off-topic.json')
theirs = [json.loads(x)['q'] for x in (ROOT / 'data/search' / OTHER / 'examples.jsonl').read_text().splitlines()]
frames = [[(s[1:-1], True) if s.startswith('{') else (s, False) for s in re.split(r'({\w+})', f) if s] for f in phrases['frames']]
say = {t: phrases['say'][t] for t in traits}
together = [(e['want'], e['not']) for e in examples]


titles = {plain(n) for i in ids for n in names[i]}
picked = random.Random(3).choices(ids, [use[i] for i in ids], k=200_000)


def sample(r):
    """A search, what each word says (0 nothing, 1 wanted, 2 left out, -1 nobody said), what is wanted and left out, and whether it is a name."""
    kind = r.random()
    want, leave, item, other, name = [], [], None, None, -1
    if kind < 0.45:
        e = r.choice(examples)
        words, want, leave, name = text_words(e['q']), e['want'], e['not'], 0
        says = [-1] * len(words)
    elif kind < 0.54 and asks:
        e = r.choice(asks)
        words, want, name = text_words(e['q']), e['want'], 0
        says = [1] * len(words)
    elif kind < 0.6:
        k = r.random()
        # …or letters that are no word at all.
        words, name = (text_words(r.choice(off if k < 0.4 else theirs)) if k < 0.75 else [''.join(r.choices('abcdefghijklmnopqrstuvwxyz', k=r.randint(3, 9))) for _ in range(r.choice((1, 1, 2)))]), 0
        says = [0] * len(words)
    elif kind < 0.64:
        want = [r.choice(traits)]
        words = text_words(r.choice(say[want[0]]))
        says = [1] * len(words)
    elif kind < 0.75:
        item, name = r.choice(picked), 1
        words = text_words(r.choice(names[item]))
        says = [1] * len(words)
        if r.random() < 0.4:
            words = slip(words, r) if words else words
    else:
        words, says = [], []
        a, b = r.choice(together) if r.random() < 0.5 else ([], [])
        a, b = r.sample(a, len(a)), r.sample(b, len(b))
        for s, slot in r.choice(frames):
            if not slot:
                more, tag = text_words(s), 0
                name = 0
            else:
                out = s.startswith('not')
                tag = 2 if out else 1
                if r.random() < 0.3 and (other if out else item) is None:
                    i = r.choice(picked)
                    more = text_words(r.choice(names[i]))
                    item, other = (item, i) if out else (i, other)
                else:
                    from_ = b if out else a
                    t = from_.pop() if from_ else r.choice(traits)
                    while t in want or t in leave:
                        t = r.choice(traits)
                    (leave if out else want).append(t)
                    more = text_words(r.choice(say[t]))
            words += more
            says += [tag] * len(more)
        # Traits said one after another ("db chest") name nothing, unless something goes by just those words.
        if item is None and other is None and ' '.join(words) not in titles:
            name = 0
    if not words:
        return sample(r)
    if r.random() < 0.3:
        words = slip(words, r)
    # The last word is often still being typed.
    if len(words[-1]) > 2 and r.random() < 0.2:
        words[-1] = words[-1][: r.randrange(max(2, len(words[-1]) // 2), len(words[-1]) + 1)]
    return words, says, want, leave, item, other, name


def batch(samples):
    n, T = len(samples), len(traits)
    x = np.stack([encoded(s[0]) for s in samples])
    y, sure = np.zeros((n, 3, T), np.float32), np.ones((n, 3, T), np.float32)
    tags, named = np.full((n, WORDS), -1), np.full(n, -1)
    for k, (_, says, want, leave, item, other, name) in enumerate(samples):
        tags[k, : min(WORDS, len(says))] = says[:WORDS]
        named[k] = name
        # A name says what it is, not which of that was meant: those traits stay open.
        if item:
            sure[k, 0] = IS[item] == 0
        if other:
            sure[k, 1] = IS[other] == 0
        for row, list_ in ((0, want), (1, leave)):
            for t in list_:
                y[k, row, at[t]] = sure[k, row, at[t]] = 1
        alone = item and name == 1
        y[k, 2] = IS[item] if alone else 0
        sure[k, 2] = 0.3 if alone else 0
    # What is to be read as nothing is nothing, whatever the bigger ones make of it.
    quiet = np.array([not any(s[2:6]) and s[6] == 0 for s in samples])
    return x, y, sure, tags, named, quiet


# ── the network ───────────────────────────────────────────────────────────────


def start(key, size, memory, T):
    k = jax.random.split(key, 12)
    some = lambda i, *s: jax.random.normal(k[i], s) / np.sqrt(s[0])
    p = {'e': jax.random.normal(k[0], (ROWS, size)) * 0.1}
    for d, i in (('f', 1), ('b', 3)):
        p |= {d + 'x': some(i, size, 3 * memory), d + 'h': some(i + 1, memory, 3 * memory), d + '0': jnp.zeros(3 * memory)}
    p['k'] = some(5, 2 * memory + size, size)
    for head, i in (('w', 6), ('n', 7), ('a', 8)):
        p |= {'q' + head: jax.random.normal(k[i], (T, size)) * 0.15, 'c' + head: jnp.full(T, -5.0)}
    p |= {'qm': jax.random.normal(k[10], (1, size)) * 0.15, 'cm': jnp.zeros(1)}
    return p | {'t': some(9, 2 * memory + size, 3), 't0': jnp.zeros(3)}


def reading(p, x, key=None):
    """Logits: wanted, left out, what an item of this name is, what each word says, whether it is a name."""
    drop = lambda k, v, share: v if key is None else v * jax.random.bernoulli(k, 1 - share, v.shape) / (1 - share)
    k = jax.random.split(key, 3) if key is not None else (None,) * 3
    on = x > 0
    if key is not None:
        on = on & jax.random.bernoulli(k[0], 0.88, x.shape)
    w = (p['e'][x] * on[..., None]).sum(2) / jnp.sqrt(jnp.maximum(on.sum(2), 1))[..., None]
    there = x[:, :, 0] > 0
    w = drop(k[1], w, 0.2)
    h = drop(k[2], jnp.concatenate([along(p, 'f', w, there, False), along(p, 'b', w, there, True), w], -1), 0.3)
    v = jnp.tanh(h @ p['k'])

    def evidence(head):
        s = jnp.einsum('bwd,td->btw', v, p['q' + head])
        return jax.nn.logsumexp(jnp.where(there[:, None], s, -1e9), -1) + p['c' + head]

    return evidence('w'), evidence('n'), evidence('a'), h @ p['t'] + p['t0'], evidence('m')[:, 0]


teachers = [{k: jnp.asarray(v) for k, v in np.load(f).items()} for f in o.teachers]


def loss(p, x, y, sure, tags, named, quiet, key):
    want, leave, is_, says, name = reading(p, x, key)
    hard = lambda logit, label: optax.sigmoid_binary_cross_entropy(logit, label)
    got = jnp.stack([want, leave, is_], 1)
    if teachers:
        # Half what was written, half what the bigger ones make of it: they smooth over what two writers would mark differently.
        by = [reading(t, x) for t in teachers]
        mean = lambda i: sum(jax.nn.sigmoid(b[i]) for b in by) / len(by)
        taught = jnp.where(sure > 0, (y + jnp.stack([mean(0), mean(1), mean(2)], 1)) / 2, jnp.stack([mean(0), mean(1), mean(2)], 1))
        y = jnp.where(quiet[:, None, None], y, taught)
        sure = jnp.maximum(sure, jnp.array([0.5, 0.5, 0])[None, :, None])
        told = sum(jax.nn.softmax(b[3]) for b in by) / len(by)
        soft = optax.softmax_cross_entropy(says, told) * (x[:, :, 0] > 0) * (tags < 0) * 0.5
    else:
        soft = jnp.zeros(tags.shape)
    words = optax.softmax_cross_entropy_with_integer_labels(says, jnp.maximum(tags, 0)) * (tags >= 0)
    return (hard(got, y) * sure).sum((1, 2)).mean() + (words + soft).sum(1).mean() + (hard(name, jnp.maximum(named, 0).astype(jnp.float32)) * (named >= 0)).mean()


r = random.Random(o.seed)
key = jax.random.PRNGKey(o.seed)
p = start(key, SIZE, MEMORY, len(traits))
by = optax.chain(optax.clip_by_global_norm(1), optax.adamw(optax.cosine_onecycle_schedule(o.steps, 4e-3), weight_decay=0.01))
state = by.init(p)


@jax.jit
def step(p, state, data, key):
    value, slope = jax.value_and_grad(loss)(p, *data, key)
    change, state = by.update(slope, state, p)
    return optax.apply_updates(p, change), state, value


check_x, check_y, *_ = batch([(text_words(e['q']), [], e['want'], e['not'], None, None, 0) for e in kept])
judge = jax.jit(reading)
mean = 0
for i in range(o.steps):
    key, now = jax.random.split(key)
    p, state, value = step(p, state, batch([sample(r) for _ in range(160)]), now)
    mean = 0.98 * mean + 0.02 * float(value)
    if i % 1000 == 999:
        out = judge(p, check_x)
        f1 = [float(2 * ((np.array(out[j]) > -0.4) & (check_y[:, j] > 0)).sum() / ((np.array(out[j]) > -0.4).sum() + (check_y[:, j] > 0).sum())) for j in (0, 1)]
        print(i + 1, round(mean, 3), 'of 200 examples kept aside, wanted and left out read right:', [round(x, 3) for x in f1], flush=True)

if o.out:
    np.savez(o.out, **{k: np.array(v) for k, v in p.items()})
if not o.teacher:
    tensors = packed(p)
    to = APP / ('exercises/search-reader.json' if o.library == 'exercises' else 'diet/food-reader.json')
    to.write_text(json.dumps({'traits': traits, 'words': WORDS, 'pieces': PIECES, 'tensors': tensors}, separators=(',', ':')) + '\n')
    print('wrote', to.relative_to(ROOT), to.stat().st_size)
