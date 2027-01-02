"""Pictures of where each body measurement is taken (ADR 0091), from the app's own 3D body.

    python3 scripts/body/site-pictures.py [folder for a contact sheet]

Reads apps/mobile/assets/body/body.bin (laid out as src/features/muscles/bodyFile.ts says) and writes
apps/mobile/assets/sites/<site>-{body,tape,light}.webp: the part of the body and the tape as plain shapes, which the
app fills with the theme's colours, and the light and shade that lie on both. The tape is a real loop: the body is cut
across the part, and the tape is that cut's outline (its convex hull, as a pulled tape lies).

And apps/mobile/src/theme/poses.gen.ts: the outline of the same body from the front, the side and the back, which a
progress photo is lined up with. The body has no head; an oval stands for it. Needs numpy and Pillow.
"""
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'apps/mobile/assets/sites'
SIZE = 216  # 72 dp on a 3x screen
OVER = 4

ARM = 'biceps triceps brachialis coracobrachialis anconeus'
FOREARM = 'brachioradialis pronator flexor-carpi flexor-digitorum-superficialis flexor-digitorum-profundus flexor-pollicis palmaris extensor-carpi extensor-digitorum extensor-digiti extensor-indicis extensor-pollicis abductor-pollicis supinator anconeus'
SHOULDER = 'delt'
LEG = 'rectus-femoris vastus sartorius femoris semitendinosus semimembranosus adductor-magnus adductor-longus adductor-brevis adductor-minimus pectineus gracilis'
CALF = 'gastrocnemius soleus fibularis tibialis flexor-digitorum-longus flexor-hallucis extensor-digitorum-longus extensor-hallucis'
HIPS = 'glute tensor-fasciae'

# A picture: the middle of the view (x, y in metres), how much is seen (metres across), how far the body is turned, and
# the tape: the middle of the limb there, the way the limb runs, and the parts it goes round. `one`: the person's left alone. `without`: parts left out of the picture.
SITES = {
    'neck': dict(at=(0, .605), across=.32, tape=((0, .7, -.05), (0, 1, .1)), of='traps levator', turn=196),
    'shoulders': dict(at=(0, .5), across=.56, tape=((0, .555, -.02), (0, 1, 0)), of='delt chest traps rhomboid infraspinatus teres'),
    'chest': dict(at=(0, .47), across=.52, tape=((0, .475, 0), (0, 1, 0)), of='chest latissimus serratus-anterior traps teres-major'),
    'waist_narrowest': dict(at=(0, .28), across=.46, tape=((0, .305, 0), (0, 1, 0)), of='oblique abdominis latissimus iliocostalis'),
    'waist_navel': dict(at=(0, .24), across=.46, tape=((0, .235, 0), (0, 1, 0)), of='oblique abdominis latissimus iliocostalis'),
    'hips': dict(at=(0, .06), across=.5, tape=((0, .045, 0), (0, 1, 0)), of=HIPS + ' ' + LEG, without=FOREARM),
    'upper_arm': dict(at=(.2, .46), across=.36, tape=((.2, .43, -.03), (-.13, 1, -.05)), of=ARM, one=True),
    'forearm': dict(at=(.25, .23), across=.34, tape=((.25, .265, -.01), (-.13, 1, -.1)), of=FOREARM, one=True, without=LEG + ' ' + HIPS + ' psoas iliacus oblique abdominis latissimus lumborum serratus thoracis quadratus'),
    'thigh': dict(at=(.09, -.14), across=.44, tape=((.09, -.12, 0), (.06, 1, 0)), of=LEG, one=True, without=FOREARM),
    'calf': dict(at=(.1, -.5), across=.42, tape=((.1, -.455, -.04), (0, 1, .05)), of=CALF, one=True),
}
TURN, TILT = 16, 9  # degrees: a little to the side and from above, so the tape is seen to go round


def read():
    b = (ROOT / 'apps/mobile/assets/body/body.bin').read_bytes()
    _, version, muscles, vertices, triangles = struct.unpack_from('<5I', b, 0)
    assert version == 1
    at = 36 + muscles * 20
    v = np.frombuffer(b, np.dtype([('p', '<i2', 3), ('m', 'u1'), ('o', 'u1'), ('n', 'i1', 3), ('s', 'u1')]), vertices, at)
    at += vertices * 12
    t = np.frombuffer(b, '<u4', triangles * 3, at).reshape(-1, 3)
    names = b[-4000:].decode('latin1').split('\n')[-muscles:]
    names[0] = 'upper-chest'  # what stands before the first name isn't text
    p = np.array(struct.unpack_from('<3f', b, 20)) + v['p'] / 32767 * struct.unpack_from('<f', b, 32)[0]
    n = v['n'] / 127.0
    return p, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6), v['o'] / 255.0, v['m'], t, names


def hull(q):
    q = sorted(map(tuple, q))
    def half(points):
        out = []
        for c in points:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (c[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (c[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(c)
        return out[:-1]
    return np.array(half(q) + half(q[::-1]))


def loop(p, t, middle, along, width, off=.003, steps=160):
    """The tape: a band `width` high round the triangles `t` where it lies across them."""
    along = np.array(along, float) / np.linalg.norm(along)
    a = np.cross(along, (0, 0, 1)); a /= np.linalg.norm(a)
    b = np.cross(along, a)
    near = []
    for level in (-width / 2, 0, width / 2):
        d = p[t] - middle - along * level
        side = d @ along
        for i, j in ((0, 1), (1, 2), (2, 0)):
            cut = side[:, i] * side[:, j] < 0
            share = (side[cut, i] / (side[cut, i] - side[cut, j]))[:, None]
            near.append(d[cut, i] + share * (d[cut, j] - d[cut, i]))
    near = np.vstack(near)
    h = hull(np.c_[near @ a, near @ b])
    h = np.vstack([h, h[:1]])
    run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(h, axis=0), axis=1))]
    s = np.linspace(0, run[-1], steps, endpoint=False)
    c = np.c_[np.interp(s, run, h[:, 0]), np.interp(s, run, h[:, 1])]
    for _ in range(10):  # a tape has no corners
        c = (np.roll(c, 1, 0) + 2 * c + np.roll(c, -1, 0)) / 4
    out = np.roll(c, -1, 0) - np.roll(c, 1, 0)
    out = np.c_[out[:, 1], -out[:, 0]]; out /= np.linalg.norm(out, axis=1, keepdims=True)
    c = c + out * off
    ring = middle + c[:, :1] * a + c[:, 1:] * b
    p = np.vstack([ring - along * width / 2, ring + along * width / 2])
    n = np.vstack([out[:, :1] * a + out[:, 1:] * b] * 2)
    i = np.arange(steps); j = (i + 1) % steps
    # The far side stays out of the picture: through a gap in the muscles it would be a stray dot.
    return p, n, np.vstack([np.c_[i, j, i + steps], np.c_[j, j + steps, i + steps]])


def draw(p, n, o, kind, t, at, across, turn=TURN, tilt=TILT, size=SIZE * OVER):
    y, x = math.radians(turn), math.radians(tilt)
    r = np.array([[1, 0, 0], [0, math.cos(x), -math.sin(x)], [0, math.sin(x), math.cos(x)]]) @ np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    q = p @ r.T; m = n @ r.T
    c = np.array([at[0], at[1], 0]) @ r.T
    s = np.c_[(q[:, 0] - c[0]) / across * size + size / 2, size / 2 - (q[:, 1] - c[1]) / across * size]
    depth = np.full((size, size), -9.0); what = np.zeros((size, size), np.uint8)
    normal = np.zeros((size, size, 3)); open_ = np.zeros((size, size))
    for a, b, d in t:
        if kind[a] == 2 and m[a, 2] + m[b, 2] < 0:
            continue
        x0, y0 = np.floor(np.minimum(np.minimum(s[a], s[b]), s[d])).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(s[a], s[b]), s[d])).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size - 1), min(y1, size - 1)
        if x0 > x1 or y0 > y1:
            continue
        area = (s[b, 0] - s[a, 0]) * (s[d, 1] - s[a, 1]) - (s[b, 1] - s[a, 1]) * (s[d, 0] - s[a, 0])
        if abs(area) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        v = ((gx - s[a, 0]) * (s[d, 1] - s[a, 1]) - (gy - s[a, 1]) * (s[d, 0] - s[a, 0])) / area
        w = ((s[b, 0] - s[a, 0]) * (gy - s[a, 1]) - (s[b, 1] - s[a, 1]) * (gx - s[a, 0])) / area
        u = 1 - v - w
        z = u * q[a, 2] + v * q[b, 2] + w * q[d, 2]
        box = np.s_[y0:y1 + 1, x0:x1 + 1]
        hit = (u >= 0) & (v >= 0) & (w >= 0) & (z > depth[box])
        if not hit.any():
            continue
        depth[box][hit] = z[hit]; what[box][hit] = kind[a]
        normal[box][hit] = (u[..., None] * m[a] + v[..., None] * m[b] + w[..., None] * m[d])[hit]
        open_[box][hit] = (u * o[a] + v * o[b] + w * o[d])[hit]
    return what, normal, open_


def small(a):
    n = a.shape[0] // OVER
    return a.reshape(n, OVER, n, OVER, *a.shape[2:]).mean((1, 3))


def layers(what, normal, open_):
    normal = normal / np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-6)
    normal = np.where(normal[..., 2:] < 0, -normal, normal)
    light = np.array([-.45, .62, .64]); light /= np.linalg.norm(light)
    lit = np.clip(normal @ light, 0, 1)
    shade = (.30 + .85 * lit) * np.where(what == 1, .45 + .55 * open_, 1) + .18 * (1 - normal[..., 2]) ** 3
    body = small((what > 0).astype(float)); tape = small((what == 2).astype(float))
    on = small((shade * (what > 0))) / np.maximum(body, 1e-6)
    size = body.shape[0]
    g = (np.arange(size) + .5) / size
    edge = np.clip(np.minimum(g, 1 - g) / .16, 0, 1); edge = edge * edge * (3 - 2 * edge)  # it fades where the picture ends
    fade = edge[:, None] * edge[None, :]
    level = on - .82  # as the theme's own colour; darker below, lighter above
    alpha = np.where(level < 0, np.clip(-level * 1.05, 0, .8), np.clip(level * 1.1, 0, .45)) * body * fade
    tone = np.where(level < 0, 0, 255)
    plain = lambda a: Image.fromarray(np.dstack([np.full((size, size, 3), 255), a * 255]).round().astype(np.uint8), 'RGBA')
    return plain(body * fade), plain(tape * fade), Image.fromarray(np.dstack([tone, tone, tone, alpha * 255]).round().astype(np.uint8), 'RGBA')


POSE = (200, 400)  # the outlines' own box, half as wide as it is high


def outline(p, t, turn):
    """The body's outline as one closed line in POSE's units."""
    a = math.radians(turn); scale = POSE[1] * .94 / 1.73  # head to feet
    x = p[:, 0] * math.cos(a) + p[:, 2] * math.sin(a)
    k = 3
    at = lambda x, y: ((x * scale + POSE[0] / 2) * k, (POSE[1] * .97 - (y + .783) * scale) * k)
    mask = Image.new('L', (POSE[0] * k, POSE[1] * k)); pen = ImageDraw.Draw(mask)
    sx, sy = at(x, p[:, 1])
    for tri in t:
        pen.polygon([(sx[i], sy[i]) for i in tri], fill=255)
    side = abs(math.sin(a)) > .5
    hx = .012 * math.sin(a) if side else 0
    pen.ellipse([*at(hx - (.095 if side else .076), .945), *at(hx + (.095 if side else .076), .715)], fill=255)
    # Gaps between tendons and fingers close, and what is thinner than a finger goes.
    mask = mask.filter(ImageFilter.MaxFilter(13)).filter(ImageFilter.MinFilter(13)).filter(ImageFilter.GaussianBlur(5)).point(lambda v: 255 * (v > 127))
    on = np.pad(np.array(mask) > 0, 1)
    ways = [(0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)]
    start = at_ = tuple(np.argwhere(on)[0]); way = 0; line = []
    while True:
        line.append(at_)
        for d in range(8):
            w = (way + 5 + d) % 8; q = (at_[0] + ways[w][0], at_[1] + ways[w][1])
            if on[q]:
                at_, way = q, w
                break
        if at_ == start and len(line) > 10:
            break
    c = np.array(line, float)[:, ::-1] / k
    for _ in range(60):
        c = (np.roll(c, 1, 0) + 2 * c + np.roll(c, -1, 0)) / 4
    c = c[::max(1, len(c) // 220)]
    return 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in c) + 'z'


def main():
    p, n, o, m, t, names = read()
    poses = {pose: outline(p, t, turn) for pose, turn in (('front', 0), ('side', 90), ('back', 180))}
    (ROOT / 'apps/mobile/src/theme/poses.gen.ts').write_text(
        "// Made by scripts/body/site-pictures.py from the app's 3D body (CC BY-SA 4.0, see assets/body/ATTRIBUTION.txt). Don't edit.\n"
        f"export const POSE_BOX = {{ width: {POSE[0]}, height: {POSE[1]} }} as const;\n"
        'export const POSE_LINES = {\n' + ''.join(f"  {k}: '{v}',\n" for k, v in poses.items()) + '} as const;\n')
    part = lambda words: np.isin(m, [i for i, name in enumerate(names) if any(w in name for w in words.split())])
    OUT.mkdir(exist_ok=True)
    sheet = Image.new('RGB', (SIZE * 5, SIZE * 2), '#1D1722')
    for k, (site, s) in enumerate(SITES.items()):
        on = part(s['of']) & ((p[:, 0] > 0) if s.get('one') else True)
        middle, along = np.array(s['tape'][0], float), s['tape'][1]
        tp, tn, tt = loop(p, t[on[t].all(1)], middle, along, width=s['across'] * .045)
        turn = s.get('turn', -TURN if s.get('one') else TURN)
        shown = t[~part(s['without'])[t].any(1)] if 'without' in s else t
        what = draw(np.vstack([p, tp]), np.vstack([n, tn]), np.r_[o, np.ones(len(tp))], np.r_[np.ones(len(p), int), np.full(len(tp), 2)], np.vstack([shown, tt + len(p)]), s['at'], s['across'], turn)
        body, tape, light = layers(*what)
        for name, im in (('body', body), ('tape', tape), ('light', light)):
            im.save(OUT / f'{site}-{name}.webp', quality=82, alpha_quality=80, method=6)
        put = (k % 5 * SIZE, k // 5 * SIZE)
        for im, color in ((body, '#6B6076'), (tape, '#F48FB1')):
            sheet.paste(Image.new('RGB', im.size, color), put, im.getchannel('A'))
        sheet.paste(light.convert('RGB'), put, light.getchannel('A'))
    if len(sys.argv) > 1:
        sheet.save(Path(sys.argv[1]) / 'sites.png')


if __name__ == '__main__':
    main()
