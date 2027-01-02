"""
Trains the small network that reads what someone says they ate (ADR 0121, packages/shared/src/diet/describe-reader.ts): which words
are a food, how many, which measure, what size, what was not eaten, and which food an amount belongs to. It learns from
data/search/describe/examples.txt, which a large language model wrote and marked ({n:ek|1} {u:katori|katori} {f:dal}), with other foods,
amounts and measures put in their places. It leaves out every sentence of test.json and test-2.json, which the result is measured on.

  python3 scripts/search/train_describe.py        (about 20 minutes), writes apps/mobile/src/features/diet/describe-reader.json
"""
import argparse, itertools, json, random, re, unicodedata
from pathlib import Path
import jax, jax.numpy as jnp, numpy as np, optax, regex
from net import PIECES, ROWS, along, encoded, packed, slip

ROOT = Path(__file__).resolve().parents[2]
args = argparse.ArgumentParser()
args.add_argument('--steps', type=int, default=8000)
args.add_argument('--out')
o = args.parse_args()
WORDS, SIZE, MEMORY = 90, 48, 64
TAGS = ['', 'F', 'f', 'N', 'n', 'U', 'u', 'S', 's', 'X', 'x']  # A capital starts a part, a small letter goes on with it.
SIZES = ['small', 'medium', 'large']


def tokens(text):
    """Numbers, words and single signs, with digits read by their length alone; the same as in describe-reader.ts."""
    text = ''.join(f' {c}' if unicodedata.category(c) == 'No' else str(unicodedata.decimal(c)) if unicodedata.category(c) == 'Nd' else c for c in text)
    plain = re.sub('[\u0300-\u036f]', '', unicodedata.normalize('NFKD', text.lower()))
    found = regex.findall(r'\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:[.,]\d+)?|[\p{L}\p{M}]+|[^\p{L}\p{M}\p{N}\s_]', plain)
    return [w.replace(',', '') if re.fullmatch(r'\d{1,3}(,\d{3})+(\.\d+)?', w) else w.replace(',', '.') if w[0].isdigit() else w for w in found]


seen = lambda t: re.sub(r'\d', '0', t)


def literal(words):
    """What the digits in an amount come to ("1/2", "1 1/2", "2-3" the middle), or None."""
    text = ' '.join(words)
    whole = [float(a) / float(b) for a, b in re.findall(r'(\d+) [/\u2044] (\d+)', text) if float(b)]
    rest = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', re.sub(r'\d+ [/\u2044] \d+', '', text))]
    if whole:
        return whole[0] + sum(rest[:1])
    return sum(rest) / len(rest) if rest else None


def parse(line):
    """[(words, tag, value)] of a marked line."""
    parts = []
    for m in re.finditer(r'{(\w):([^}]*)}|([^{]+)', line):
        if m[1]:
            words, _, value = m[2].partition('|')
            parts.append((tokens(words), m[1], value))
        elif tokens(m[3]):
            parts.append((tokens(m[3]), '', ''))
    return [p for p in parts if p[0]]


def sides(parts):
    """For each part that is an amount: whether it belongs to the food before it (1) or after it (0), by what leaves no food with two."""
    groups, at, foods = [], {}, [i for i, p in enumerate(parts) if p[1] == 'f']
    for i, (_, tag, _) in enumerate(parts):
        if tag not in ('n', 'u', 's'):
            continue
        g = groups[-1] if groups and not any(parts[j][1] in ('f', 'x') or SEPARATES(parts[j]) for j in range(groups[-1][-1], i)) else None
        if g is None or tag in [parts[j][1] for j in g]:
            groups.append(g := [])
        g.append(i)
        at[i] = len(groups) - 1
    if not foods or len(groups) > 10:
        return {}
    best = None
    for pick in itertools.product((0, 1), repeat=len(groups)):
        cost, held = 0, {}
        for g, back in zip(groups, pick):
            near = [f for f in foods if (f < g[0]) == bool(back)]
            if not near:
                cost += 100
                continue
            f = near[-1] if back else near[0]
            between = parts[f + 1 : g[0]] if back else parts[g[-1] + 1 : f]
            cost += 0.6 * back + 3 * any(SEPARATES(p) for p in between)
            for j in g:
                cost += 10 * ((f, parts[j][1]) in held)
                held[f, parts[j][1]] = 1
        cost += 0.5 * sum(a != b for a, b in zip(pick, pick[1:]))
        if best is None or cost < best[0]:
            best = (cost, pick)
    return {i: best[1][g] for i, g in at.items()}


# Only to mark the examples, where a comma or "and" stands between two foods; the network learns what does from that.
SEPARATES = lambda p: p[1] == '' and bool({',', '+', '/', ';', 'aur', 'and', 'phir', 'then', 'plus', 'nd', 'n', '&'} & set(p[0]))

plain = lambda q: ' '.join(tokens(q))
test = {plain(x['text']) for f in ('test', 'test-2') for x in json.loads((ROOT / f'data/search/describe/{f}.json').read_text())}
bare = lambda l: re.sub(r'{\w:([^}|]*)[^}]*}', r'\1', l)
lines = [parse(l) for l in (ROOT / 'data/search/describe/examples.txt').read_text().splitlines() if l.strip() and plain(bare(l)) not in test]
random.Random(5).shuffle(lines)
kept, lines = lines[:150], lines[150:]
say = {'n': {}, 'u': {}, 's': {}}
for l in lines:
    for words, tag, value in l:
        if tag in say and not (tag == 'n' and literal(words) is not None and abs(literal(words) - float(value)) < 0.01):
            say[tag].setdefault(value, []).append(words)
VALUES = ['digits'] + sorted((v for v in say['n'] if len(say['n'][v]) > 1 or float(v) <= 12), key=float)
UNITS = sorted(say['u'])
rows = json.loads((ROOT / 'apps/mobile/src/features/diet/food-searches.json').read_text())['rows']
own = json.loads((ROOT / 'data/search/foods/names.json').read_text())
names, weight = [], []
for i, x in rows.items():
    for n in [own[i], *x['names']]:
        t = tokens(n)
        if t and ',' not in t and '(' not in t and len(t) <= 5:
            names.append(t)
            weight.append(x['use'] ** 3)
picked = random.Random(3).choices(names, weight, k=200_000)
JOIN = [[','], [], ['aur'], ['and'], ['+'], ['phir'], ['then'], [',', 'and'], ['.']]


def another(line, r):
    """The same sentence with other foods, amounts and measures."""
    out = []
    for words, tag, value in line:
        if tag in ('f', 'x') and r.random() < 0.5:
            words = r.choice(picked)
        elif tag == 'n' and r.random() < 0.5:
            if literal(words) is not None and len(words) == 1:
                n = r.choice([r.randint(1, 12), r.randint(1, 4), r.randint(1, 60) * 10, r.choice([0.5, 1.5, 2.5, 0.25])])
                words, value = tokens(f'{n:g}'), f'{n:g}'
            elif value in say['n']:
                words = r.choice(say['n'][value])
        elif tag == 'u' and r.random() < 0.3:
            value = r.choice(UNITS) if r.random() < 0.5 else value
            words = r.choice(say['u'][value])
        elif tag == 's' and r.random() < 0.3:
            value = r.choice(SIZES)
            words = r.choice(say['s'][value])
        out.append((words, tag, value))
    return out


def sample(r):
    k = r.random()
    if k < 0.04:
        return [(r.choice(picked), 'f', '')]
    line = r.choice(lines)
    if r.random() < 0.7:
        line = another(line, r)
    if r.random() < 0.3:
        joint = r.choice(JOIN)
        line = line + ([(joint, '', '')] if joint else []) + another(r.choice(lines), r)
    if r.random() < 0.15:
        line = [(w, t, v) for w, t, v in ((([x for x in w if x != ','] if t == '' else w), t, v) for w, t, v in line) if w]
    if r.random() < 0.25:
        line = [(slip(w, r) if r.random() < 0.4 else w, t, v) for w, t, v in line]
        line = [(w, t, v) for w, t, v in ((([x for x in w if x]), t, v) for w, t, v in line) if w]
    return line


def batch(samples):
    n = len(samples)
    x = np.zeros((n, WORDS, PIECES), np.int32)
    tags = np.zeros((n, WORDS), np.int32)
    side, value, unit, size = (np.full((n, WORDS), -1) for _ in range(4))
    for k, line in enumerate(samples):
        words = [seen(w) for p in line for w in p[0]]
        x[k] = encoded(words, WORDS)
        tags[k, len(words) :] = -1
        back, i = sides(line), 0
        for j, (part, tag, v) in enumerate(line):
            for m in range(len(part)):
                if i >= WORDS:
                    break
                if tag:
                    tags[k, i] = TAGS.index(tag.upper() if m == 0 else tag)
                if j in back:
                    side[k, i] = back[j]
                if tag == 'n':
                    d = literal(part)
                    said = 'digits' if d is not None and abs(d - float(v)) < 0.01 else v
                    value[k, i] = VALUES.index(said) if said in VALUES else -1
                elif tag == 'u':
                    unit[k, i] = UNITS.index(v) if v in UNITS else -1
                elif tag == 's':
                    size[k, i] = SIZES.index(v)
                i += 1
    return x, tags, side, value, unit, size


HEADS = {'t': len(TAGS), 'b': 2, 'v': len(VALUES), 'u': len(UNITS), 's': len(SIZES)}


def start(key):
    k = jax.random.split(key, 12)
    some = lambda i, *s: jax.random.normal(k[i], s) / np.sqrt(s[0])
    p = {'e': jax.random.normal(k[0], (ROWS, SIZE)) * 0.1}
    for d, i in (('f', 1), ('b', 3)):
        p |= {d + 'x': some(i, SIZE, 3 * MEMORY), d + 'h': some(i + 1, MEMORY, 3 * MEMORY), d + '0': jnp.zeros(3 * MEMORY)}
    for i, (h, n) in enumerate(HEADS.items()):
        p |= {'w' + h: some(5 + i, 2 * MEMORY + SIZE, n), 'c' + h: jnp.zeros(n)}
    return p


def reading(p, x, key=None):
    drop = lambda k, v, share: v if key is None else v * jax.random.bernoulli(k, 1 - share, v.shape) / (1 - share)
    k = jax.random.split(key, 3) if key is not None else (None,) * 3
    on = x > 0
    if key is not None:
        on = on & jax.random.bernoulli(k[0], 0.88, x.shape)
    w = (p['e'][x] * on[..., None]).sum(2) / jnp.sqrt(jnp.maximum(on.sum(2), 1))[..., None]
    there = x[:, :, 0] > 0
    w = drop(k[1], w, 0.15)
    h = drop(k[2], jnp.concatenate([along(p, 'f', w, there, False), along(p, 'b', w, there, True), w], -1), 0.25)
    return {n: h @ p['w' + n] + p['c' + n] for n in HEADS}


def loss(p, x, tags, side, value, unit, size, key):
    out = reading(p, x, key)
    one = lambda head, label: (optax.softmax_cross_entropy_with_integer_labels(out[head], jnp.maximum(label, 0)) * (label >= 0)).sum(1).mean()
    return one('t', tags) + one('b', side) + one('v', value) + one('u', unit) + one('s', size)


r = random.Random(1)
key = jax.random.PRNGKey(1)
p = start(key)
by = optax.chain(optax.clip_by_global_norm(1), optax.adamw(optax.cosine_onecycle_schedule(o.steps, 4e-3), weight_decay=0.01))
state = by.init(p)


@jax.jit
def step(p, state, data, key):
    now, slope = jax.value_and_grad(loss)(p, *data, key)
    change, state = by.update(slope, state, p)
    return optax.apply_updates(p, change), state, now


check = batch(kept)
judge = jax.jit(reading)
mean = 0
for i in range(o.steps):
    key, now = jax.random.split(key)
    p, state, v = step(p, state, batch([sample(r) for _ in range(96)]), now)
    mean = 0.98 * mean + 0.02 * float(v)
    if i % 1000 == 999 or i == o.steps - 1:
        out = {k: np.array(v).argmax(-1) for k, v in judge(p, check[0]).items()}
        right = {h: ((out[h] == c) | (c < 0)).all(1) for h, c in zip(('t', 'b', 'v', 'u', 's'), check[1:])}
        print(i + 1, round(mean, 3), 'of 150 lines kept aside, read right:', {h: int(x.sum()) for h, x in right.items()}, 'wholly:', int(np.all(list(right.values()), 0).sum()), flush=True)
if o.out:
    np.savez(o.out, **{k: np.array(v) for k, v in p.items()})
to = ROOT / 'apps/mobile/src/features/diet/describe-reader.json'
to.write_text(json.dumps({'tags': TAGS, 'values': VALUES, 'units': UNITS, 'sizes': SIZES, 'words': WORDS, 'pieces': PIECES, 'tensors': packed(p)}, separators=(',', ':')) + '\n')
print('wrote', to.relative_to(ROOT), to.stat().st_size)
