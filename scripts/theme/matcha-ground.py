"""
Draws Matcha's ground (apps/mobile/assets/themes/matcha-ground.webp, ADR 0119): milk poured into whisked matcha, in slow
swirls, with the fine foam a whisk leaves. Original art, made from noise by this script alone; the same seed gives the same
picture. No pixel is darker than MATCHA_GROUND_DARKEST (packages/shared/src/matcha.ts), which the contrast tests use.
  python3 scripts/theme/matcha-ground.py      (needs numpy and Pillow)
"""
import re
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
W, H = 720, 1600
rng = np.random.default_rng(88)
colors = (ROOT / 'packages/shared/src/matcha.ts').read_text()
hexed = lambda name: np.array([int(re.search(name + r"\W+'#(\w{6})'", colors)[1][i : i + 2], 16) for i in (0, 2, 4)], float)
canvas, darkest, cream = hexed('canvas:'), hexed('MATCHA_GROUND_DARKEST ='), hexed('surface:')
y, x = np.mgrid[0:H, 0:W].astype(np.float32)


def noise(cells: int) -> np.ndarray:
    """Smooth noise with about `cells` hills across."""
    small = rng.random((round(cells * H / W) + 3, cells + 3)).astype(np.float32)
    return np.asarray(Image.fromarray(small).resize((W, H), Image.BICUBIC))


# The pour: rings round two points where the spoon turned, each pulled out of shape by the liquid's own drift.
u, v = x + (noise(3) - 0.5) * 420 + (noise(7) - 0.5) * 90, y + (noise(3) - 0.5) * 420 + (noise(7) - 0.5) * 90
turn = np.zeros((H, W), np.float32)
for cx, cy, size in ((W * 0.95, H * 0.16, 330), (W * 0.05, H * 0.72, 420)):
    d = np.hypot(u - cx, v - cy)
    turn += np.sin(d / 46 + np.arctan2(v - cy, u - cx)) * np.exp(-((d / size) ** 2))
milk = np.clip(0.5 + 0.55 * turn + (noise(2) - 0.5) * 0.7, 0, 1)
milk = milk * milk * (3 - 2 * milk)

# Foam: many small bubbles, each a darker ring with a light middle.
foam = np.zeros((H, W), np.float32)
for _ in range(900):
    r = 1.4 + 5 * rng.random() ** 4
    cx, cy = rng.random() * W, rng.random() * H
    x0, x1, y0, y1 = int(max(0, cx - 12)), int(min(W, cx + 12)), int(max(0, cy - 12)), int(min(H, cy + 12))
    d = np.hypot(x[y0:y1, x0:x1] - cx, y[y0:y1, x0:x1] - cy)
    foam[y0:y1, x0:x1] += 0.5 * np.exp(-((d / (r * 0.7)) ** 2)) - np.exp(-(((d - r) / 0.9) ** 2)) * 0.7
powder = np.asarray(Image.fromarray((rng.random((H, W)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)), np.float32) / 255 - 0.5

green = canvas * 0.965
out = green + (canvas + (cream - canvas) * 0.5 - green) * milk[..., None]
out *= (1 + foam * 0.035 * (0.3 + noise(3)) + powder * 0.025)[..., None]
# Room for what the compression moves.
out = np.clip(out, darkest + 4, 252)
to = ROOT / 'apps/mobile/assets/themes/matcha-ground.webp'
Image.fromarray(out.round().astype(np.uint8)).save(to, quality=82, method=6)
drawn = np.asarray(Image.open(to).convert('RGB')).min(axis=(0, 1))
assert (drawn >= darkest).all(), f'darker than MATCHA_GROUND_DARKEST: {drawn}'
print('drawn', to.stat().st_size, drawn)
