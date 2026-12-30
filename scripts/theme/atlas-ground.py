"""
Draws Atlas's ground (apps/mobile/assets/themes/atlas-ground.webp, ADR 0099): paper that was crumpled and flattened again,
with the faint contour lines of a coast. Original art, made from noise by this script alone; the same seed gives the same
picture. No pixel is darker than ATLAS_GROUND_DARKEST (packages/shared/src/atlas.ts), which the contrast tests use.
  python3 scripts/theme/atlas-ground.py      (needs numpy and Pillow)
"""
import re
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
W, H = 720, 1600
rng = np.random.default_rng(1883)
colors = (ROOT / 'packages/shared/src/atlas.ts').read_text()
hexed = lambda name: np.array([int(re.search(name + r"\W+'#(\w{6})'", colors)[1][i : i + 2], 16) for i in (0, 2, 4)], float)
canvas, darkest = hexed('canvas:'), hexed('ATLAS_GROUND_DARKEST =')


def noise(cells: int) -> np.ndarray:
    """Smooth noise with about `cells` hills across."""
    small = rng.random((round(cells * H / W) + 3, cells + 3)).astype(np.float32)
    return np.asarray(Image.fromarray(small).resize((W, H), Image.BICUBIC))


# Creases: flat pieces, each tilted a little towards or away from the light, meeting in folds that catch it on one side.
y, x = np.mgrid[0:H, 0:W].astype(np.float32)
paper = np.zeros((H, W), np.float32)
for size, share, fold in ((620, 0.5, 7), (300, 0.34, 4), (140, 0.16, 2.5)):
    n = round(W * H / size**2 * 2.4)
    px, py = rng.random(n) * W * 1.3 - W * 0.15, rng.random(n) * H * 1.2 - H * 0.1
    tilt = rng.random(n).astype(np.float32) - 0.5
    near, second = np.full((H, W), 1e9, np.float32), np.full((H, W), 1e9, np.float32)
    here, there = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
    bend = (noise(5) - 0.5) * size * 0.12
    for i in range(n):
        d = np.hypot(x + bend - px[i], y - bend - py[i])
        first = d < near
        next_ = ~first & (d < second)
        second = np.where(first, near, np.where(next_, d, second))
        there = np.where(first, here, np.where(next_, tilt[i], there))
        near = np.where(first, d, near)
        here = np.where(first, tilt[i], here)
    rim = np.exp(-(second - near) / fold)
    paper += share * (here + 1.5 * rim * (here - there))
low, high = paper.min(), paper.max()
soft = Image.fromarray(((paper - low) / (high - low) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9))
paper = np.asarray(soft, np.float32) / 255 * (high - low) + low
fibre = np.asarray(Image.fromarray((rng.random((H, W)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)), np.float32) / 255 - 0.5

# Contours: where a smooth land passes each height. The line is as thin on a cliff as on a plain.
land = noise(3) * 0.62 + noise(6) * 0.28 + noise(12) * 0.1
gy, gx = np.gradient(land * 15)
far = np.abs((land * 15) % 1 - 0.5) / np.maximum(np.hypot(gx, gy), 1e-4)
line = np.clip(1.15 - far, 0, 1)

shade = paper * 0.11 + fibre * 0.03 - line * 0.052
out = canvas * (1 + shade[..., None]) + np.array([-4, 0, 4]) * line[..., None]
# Room for what the compression moves.
out = np.clip(out, darkest + 9, 253)
to = ROOT / 'apps/mobile/assets/themes/atlas-ground.webp'
Image.fromarray(out.round().astype(np.uint8)).save(to, quality=84, method=6)
drawn = np.asarray(Image.open(to).convert('RGB')).min(axis=(0, 1))
assert (drawn >= darkest).all(), f'darker than ATLAS_GROUND_DARKEST: {drawn}'
print('drawn', to.stat().st_size, drawn)
