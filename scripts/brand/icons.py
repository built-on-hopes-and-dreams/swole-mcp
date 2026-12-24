"""
Cuts the app's icons and splash picture from the logo (logo.png beside this file), without redrawing it:
  python3 scripts/brand/icons.py      (needs Pillow)
The logo is a rounded tile on a black margin. Android and iOS cut their own shape, so the margin goes and the
tile fills what each of them shows.
"""
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).parent
OUT = HERE.parent.parent / 'apps/mobile/assets'
SIZE = 1024
# The tile, inside the thin line around it.
TILE = (52, 53, 1204, 1205)
# Android's icon layers are 108 dp, of which a launcher shows at most the middle 72: a little over, so no edge shows.
LAYER_DP, SHOWN_DP = 108, 74
# The tile's own corners, as a part of its width.
CORNER = 0.21

tile = Image.open(HERE / 'logo.png').convert('RGB').crop(TILE)


def layer(picture: Image.Image) -> Image.Image:
    n = round(SIZE * SHOWN_DP / LAYER_DP)
    out = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(picture.resize((n, n), Image.LANCZOS), ((SIZE - n) // 2,) * 2)
    return out


def rounded() -> Image.Image:
    big = SIZE * 4
    mask = Image.new('L', (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), CORNER * big, fill=255)
    out = tile.resize((SIZE, SIZE), Image.LANCZOS).convert('RGBA')
    out.putalpha(mask.resize((SIZE, SIZE), Image.LANCZOS))
    return out


def one_colour() -> Image.Image:
    """For themed icons, which Android tints: the light parts solid, the dark ones clear."""
    out = Image.new('RGBA', tile.size, (255, 255, 255, 0))
    out.putalpha(tile.convert('L').point(lambda v: max(0, min(255, round((v / 255 - 0.16) / 0.55 * 255)))))
    return out


def save(name: str, picture: Image.Image) -> None:
    picture.save(OUT / name, optimize=True)


save('icon.png', tile.resize((SIZE, SIZE), Image.LANCZOS))
save('favicon.png', tile.resize((48, 48), Image.LANCZOS))
save('android-icon-foreground.png', layer(tile.convert('RGBA')))
save('android-icon-monochrome.png', layer(one_colour()))
save('splash-icon.png', rounded())
