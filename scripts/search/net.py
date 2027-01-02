"""What the trainers of the app's small readers share (ADR 0118): how a word becomes numbers, the layer that reads along a
sentence, slips of a thumb, and how the result is written into the app. The app's side is packages/shared/src/word-net.ts."""
import base64, functools, re, unicodedata, zlib
import jax, jax.numpy as jnp, numpy as np, regex

ROWS, WORDS, PIECES = 4096, 20, 24


def text_words(text):
    """The same words as textWords in packages/shared/src/text-match.ts."""
    plain = re.sub('[\u0300-\u036f]', '', unicodedata.normalize('NFKD', text.lower()))
    return [w for w in regex.split(r'[^\p{L}\p{M}\p{N}]+', plain) if w]


@functools.lru_cache(200_000)
def pieces(word):
    """Which rows of the table a word is the sum of: itself and its pieces of two to four letters."""
    s = f'<{word}>'
    parts = [word + '#'] + [s[i : i + n] for n in (2, 3, 4) for i in range(len(s) - n + 1)]
    return [zlib.crc32(x.encode()) % (ROWS - 1) + 1 for x in dict.fromkeys(parts)][:PIECES]


def encoded(words, most=WORDS):
    out = np.zeros((most, PIECES), np.int32)
    for i, w in enumerate(words[:most]):
        p = pieces(w)
        out[i, : len(p)] = p
    return out


NEXT_KEY = {c: row[max(0, i - 1) : i] + row[i + 1 : i + 2] for row in ('qwertyuiop', 'asdfghjkl', 'zxcvbnm') for i, c in enumerate(row)}


def slip(words, r):
    """One or two slips of a thumb: a letter left out, swapped, doubled, its neighbour on the keyboard, a vowel dropped."""
    words = list(words)
    for _ in range(r.choice((1, 1, 2))):
        i = r.randrange(len(words))
        w = words[i]
        if len(w) < 4:
            continue
        j, kind = r.randrange(1, len(w)), r.randrange(5)
        if kind == 0 or (kind == 4 and w[j] in 'aeiou'):
            w = w[:j] + w[j + 1 :]
        elif kind == 1 and j + 1 < len(w):
            w = w[:j] + w[j + 1] + w[j] + w[j + 2 :]
        elif kind == 2:
            w = w[:j] + w[j] + w[j:]
        elif kind == 3:
            w = w[:j] + r.choice(NEXT_KEY.get(w[j]) or 'e') + w[j + 1 :]
        words[i] = w
    return words


def along(p, d, x, there, back):
    memory = p[d + 'h'].shape[0]

    def step(h, now):
        xt, is_ = now
        a = xt @ p[d + 'x'] + p[d + '0']
        gates = jax.nn.sigmoid(a[:, : 2 * memory] + h @ p[d + 'h'][:, : 2 * memory])
        open_, keep = gates[:, :memory], gates[:, memory:]
        fresh = jnp.tanh(a[:, 2 * memory :] + (keep * h) @ p[d + 'h'][:, 2 * memory :])
        h = jnp.where(is_[:, None], (1 - open_) * h + open_ * fresh, h)
        return h, h

    _, out = jax.lax.scan(step, jnp.zeros((x.shape[0], memory)), (x.swapaxes(0, 1), there.T), reverse=back)
    return out.swapaxes(0, 1)


def packed(p):
    """One signed byte a number, with a scale for each row."""
    tensors = {}
    for k, v in p.items():
        v = np.array(v)
        rows = v.reshape(1, -1) if v.ndim == 1 else v
        scale = np.maximum(np.abs(rows).max(1), 1e-9) / 127
        tensors[k] = {'shape': list(v.shape), 'scale': [float(f'{x:.5g}') for x in scale], 'data': base64.b64encode(np.round(rows / scale[:, None]).astype(np.int8).tobytes()).decode()}
    return tensors
