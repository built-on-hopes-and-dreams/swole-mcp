"""
Draws Riptide's ground (apps/mobile/assets/themes/riptide-ground.webp, ADR 0119): looking up through deep water at night,
the light from above broken into a net of ripples that fades with depth, and a few bubbles set in it as in a gel. Original
art, made from noise by this script alone; the same seed gives the same picture. No pixel is lighter than
RIPTIDE_GROUND_LIGHTEST (packages/shared/src/riptide.ts), which the contrast tests use.
  python3 scripts/theme/riptide-ground.py      (needs numpy and Pillow)
"""
import re
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
W, H = 720, 1600
rng = np.random.default_rng(20)
colors = (ROOT / 'packages/shared/src/riptide.ts').read_text()
hexed = lambda name: np.array([int(re.search(name + r"\W+'#(\w{6})'", colors)[1][i : i + 2], 16) for i in (0, 2, 4)], float)
canvas, lightest, aqua, blue = hexed('canvas:'), hexed('RIPTIDE_GROUND_LIGHTEST ='), hexed('accent:'), hexed('accentEnd:')
y, x = np.mgrid[0:H, 0:W].astype(np.float32)


def noise(cells: int) -> np.ndarray:
    """Smooth noise with about `cells` hills across."""
    small = rng.random((round(cells * H / W) + 3, cells + 3)).astype(np.float32)
    return np.asarray(Image.fromarray(small).resize((W, H), Image.BICUBIC))


def ripples(size: float, bend: float) -> np.ndarray:
    """The net of light that waves throw: bright where the two nearest crests are as far."""
    n = round(W * H / size**2 * 1.9)
    px, py = rng.random(n) * W * 1.3 - W * 0.15, rng.random(n) * H * 1.2 - H * 0.1
    u, v = x + (noise(6) - 0.5) * bend, (y + (noise(6) - 0.5) * bend) * 1.5
    near, second = np.full((H, W), 1e9, np.float32), np.full((H, W), 1e9, np.float32)
    for i in range(n):
        d = np.hypot(u - px[i], v - py[i] * 1.5)
        second = np.where(d < near, near, np.minimum(second, d))
        near = np.minimum(near, d)
    return np.exp(-(second - near) / (size * 0.055))


depth = np.clip(1 - y / (H * 0.78), 0, 1) ** 1.5
net = ripples(210, 190) * 0.75 + ripples(120, 120) * 0.35
net = np.asarray(Image.fromarray((np.clip(net, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6)), np.float32) / 255
light = depth * (0.1 + 0.3 * net * (0.35 + noise(3))) + 0.035 * noise(2)

# Bubbles: a thin lit rim, brighter on the side of the surface, and a small glint.
for _ in range(26):
    r = 4 + 20 * rng.random() ** 3
    cx, cy = rng.random() * W, H * (0.12 + 0.86 * rng.random())
    d = np.hypot(x - cx, y - cy)
    rim = np.exp(-(((d - r) / 1.3) ** 2)) * (0.45 - 0.4 * (y - cy) / r)
    glint = np.exp(-((np.hypot(x - cx + r * 0.38, y - cy + r * 0.42) / (r * 0.16 + 0.8)) ** 2))
    light += np.where(d < r * 1.6, np.clip(rim, 0, 1) * 0.2 + glint * 0.22, 0)

tone = blue + (aqua - blue) * np.clip(depth * 0.75, 0, 1)[..., None]
out = canvas + (tone - canvas) * (light * 0.5)[..., None]
# Room for what the compression moves.
out = np.minimum(out + (rng.random((H, W, 1)) - 0.5) * 1.6, lightest - 4)
to = ROOT / 'apps/mobile/assets/themes/riptide-ground.webp'
Image.fromarray(np.clip(out, 0, 255).round().astype(np.uint8)).save(to, quality=86, method=6)
drawn = np.asarray(Image.open(to).convert('RGB')).max(axis=(0, 1))
assert (drawn <= lightest).all(), f'lighter than RIPTIDE_GROUND_LIGHTEST: {drawn}'
print('drawn', to.stat().st_size, drawn)
