#!/usr/bin/env python3
"""
Generate every icon this project needs from one master image.

    node --test is not involved; this is called by hand when the mark changes:
    python3 dev/gen-brand.py

Source: `assets/brand/source.png` — the mark as it was drawn, a white glyph on a
flat light plate. It is the only version-controlled artwork; everything else is
output and safe to delete and rebuild.

Why a generator rather than eight hand-exported PNGs: an icon set that nobody can
regenerate is a set where one wrong size survives for years. This is also the
only place the plate colour is written down twice, so keep it that way.

What it writes
--------------
assets/brand/icon-{16,32,48,64,128,180,256,512}.png   square tile, transparent
                                                      outside the rounded corners
assets/brand/mark-{512}.png                           the glyph alone, transparent
src-tauri/icons/128x128.png                           what tauri.conf.json lists
src-tauri/icons/icon.ico                              multi-resolution, 16..256

The .ico is **compiled into the exe** by tauri_build on Windows. Regenerating it
here does not change a binary that is already committed — see docs/HANDOFF.md
§7.3: rebuild and recommit `Goobable.exe` only when src-tauri/ changed.
"""

from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'assets' / 'brand' / 'source.png'
BRAND = ROOT / 'assets' / 'brand'
TAURI = ROOT / 'src-tauri' / 'icons'

# The plate is the app's own sunk surface and the glyph is its brightest ink, so
# the icon sits in the interface without a second palette. Both are copied from
# app.css (`--sunk`, `--hi`) — if those tokens move, move these.
PLATE = (0x3c, 0x3d, 0x41, 255)
INK = (0xf6, 0xf4, 0xef, 255)

SIZES = [16, 32, 48, 64, 128, 180, 256, 512]
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

# How much of the tile the glyph fills, and how round the tile is. Both were
# picked by looking at 32 px, which is the size that decides: the mark has a thin
# accent stroke that closes up if the glyph is any larger.
GLYPH_FILL = 0.72
CORNER = 0.22

# Below 32 px the plate's rounded corners and the glyph's margins both cost more
# than they buy: at 16 the mark turns into three grey smudges. So the small sizes
# go nearer full-bleed and let the glyph grow. This is what every OS icon family
# does and it is worth the exception.
SMALL = 24
SMALL_GLYPH_FILL = 0.86
SMALL_CORNER = 0.16


def fill_for(size):
    return SMALL_GLYPH_FILL if size <= SMALL else GLYPH_FILL


def corner_for(size):
    return SMALL_CORNER if size <= SMALL else CORNER


def glyph_mask(image):
    """Alpha from a flat plate: plate → 0, glyph → 255, edges keep their ramp."""
    rgb = image.convert('RGB')
    counts = Counter(rgb.getdata())
    plate = counts.most_common(1)[0][0]
    # A single flat colour is the plate; anything brighter is the glyph. Using the
    # measured plate rather than a constant means a re-export with a different
    # background still works.
    span = max(1, 255 - plate[0])
    mask = Image.new('L', rgb.size)
    mask.putdata([
        max(0, min(255, round((max(px) - plate[0]) * 255 / span)))
        for px in rgb.getdata()
    ])
    return mask, plate


def trimmed(mask):
    box = mask.getbbox()
    if not box:
        raise SystemExit('the source image has no glyph on it — is the plate uniform?')
    return mask.crop(box)


def fitted(glyph, size, fill):
    """The glyph scaled into a `fill` fraction of `size`, centred, aspect kept."""
    target = max(1, int(size * fill))
    scale = min(target / glyph.width, target / glyph.height)
    w = max(1, int(glyph.width * scale))
    h = max(1, int(glyph.height * scale))
    return glyph.resize((w, h), Image.LANCZOS), w, h


def tile(glyph, size):
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    radius = int(size * corner_for(size))
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=PLATE)

    scaled, w, h = fitted(glyph, size, fill_for(size))
    ink = Image.new('RGBA', (w, h), INK)
    ink.putalpha(scaled)
    canvas.alpha_composite(ink, ((size - w) // 2, (size - h) // 2))
    return canvas


def main():
    source = Image.open(SOURCE)
    mask, plate = glyph_mask(source)
    glyph = trimmed(mask)
    print(f'source {source.size} · plate #{plate[0]:02x}{plate[1]:02x}{plate[2]:02x} '
          f'· glyph {glyph.width}x{glyph.height}')

    BRAND.mkdir(parents=True, exist_ok=True)
    TAURI.mkdir(parents=True, exist_ok=True)

    for size in SIZES:
        path = BRAND / f'icon-{size}.png'
        tile(glyph, size).save(path)
        print(f'  {path.relative_to(ROOT)}')

    # The glyph alone, for anywhere that supplies its own background.
    scaled, w, h = fitted(glyph, 512, 1.0)
    bare = Image.new('RGBA', (w, h), INK)
    bare.putalpha(scaled)
    bare.save(BRAND / 'mark-512.png')
    print('  assets/brand/mark-512.png')

    tile(glyph, 128).save(TAURI / '128x128.png')
    print('  src-tauri/icons/128x128.png')

    # One .ico holding every size Windows will ask for. Pillow writes them from
    # the 256 master so the small ones are resampled once, not iteratively.
    ico = tile(glyph, 256)
    ico.save(TAURI / 'icon.ico', sizes=[(s, s) for s in ICO_SIZES])
    print(f'  src-tauri/icons/icon.ico ({", ".join(str(s) for s in ICO_SIZES)})')


if __name__ == '__main__':
    main()
