#!/usr/bin/env python3
"""
Generate every icon this project needs from one master image.

    python3 dev/gen-brand.py

Source: `assets/brand/source.png` — the mark as it was drawn, white glyph on a
flat light plate. It is the only version-controlled artwork and the icons are
literally that drawing, squared and resized: no plate colour is invented, no
corner radius is applied, no glyph is recoloured. If the drawing changes, this
regenerates and nothing else needs to be told.

Why a generator rather than eight exported PNGs: a set nobody can regenerate is
a set where one wrong size survives for years, and the .ico Windows compiles into
the exe has to agree with the PNG the browser tab shows.

What it writes
--------------
assets/brand/icon-{16,32,48,64,128,180,256,512}.png   the drawing, squared
assets/brand/mark-512.png                             glyph only, transparent
src-tauri/icons/128x128.png                           what tauri.conf.json lists
src-tauri/icons/icon.ico                              multi-resolution, 16..256

The .ico is **compiled into the exe** by tauri_build on Windows. Regenerating it
here does not change a binary that is already committed — see docs/DESKTOP.md
§Icons: rebuild and recommit the exe, or Explorer keeps the old mark.
"""

from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'assets' / 'brand' / 'source.png'
BRAND = ROOT / 'assets' / 'brand'
TAURI = ROOT / 'src-tauri' / 'icons'

SIZES = [16, 32, 48, 64, 128, 180, 256, 512]
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]


def plate_colour(image):
    """The flat background, measured rather than assumed, so a re-export works."""
    return Counter(image.convert('RGB').getdata()).most_common(1)[0][0]


def squared(image, plate):
    """
    The source is 508x507 — one pixel off square, and a re-export could be any
    size. Pad to square in the plate's own colour so the icon has no seam and no
    transparent edge, then it can be resized evenly.
    """
    side = max(image.width, image.height)
    canvas = Image.new('RGBA', (side, side), (*plate, 255))
    canvas.paste(image.convert('RGBA'),
                 ((side - image.width) // 2, (side - image.height) // 2))
    return canvas


def glyph_mask(image, plate):
    """Alpha from the flat plate: plate → 0, glyph → 255, edges keep their ramp."""
    rgb = image.convert('RGB')
    span = max(1, 255 - plate[0])
    mask = Image.new('L', rgb.size)
    mask.putdata([
        max(0, min(255, round((max(px) - plate[0]) * 255 / span)))
        for px in rgb.getdata()
    ])
    return mask


def main():
    source = Image.open(SOURCE)
    plate = plate_colour(source)
    master = squared(source, plate)
    print(f'source {source.size} · plate #{plate[0]:02x}{plate[1]:02x}{plate[2]:02x} '
          f'· squared {master.width}x{master.height}')

    BRAND.mkdir(parents=True, exist_ok=True)
    TAURI.mkdir(parents=True, exist_ok=True)

    for size in SIZES:
        master.resize((size, size), Image.LANCZOS).save(BRAND / f'icon-{size}.png')
    print(f'  assets/brand/icon-{{{",".join(str(s) for s in SIZES)}}}.png')

    # The glyph alone, on transparency, for anywhere that supplies its own
    # background. Trimmed to its own bounding box so it can be positioned.
    mask = glyph_mask(master, plate)
    box = mask.getbbox()
    if box:
        glyph = mask.crop(box)
        scale = min(512 / glyph.width, 512 / glyph.height)
        w, h = max(1, int(glyph.width * scale)), max(1, int(glyph.height * scale))
        scaled = glyph.resize((w, h), Image.LANCZOS)
        bare = Image.new('RGBA', (w, h), (255, 255, 255, 255))
        bare.putalpha(scaled)
        bare.save(BRAND / 'mark-512.png')
        print(f'  assets/brand/mark-512.png ({w}x{h} glyph)')

    master.resize((128, 128), Image.LANCZOS).save(TAURI / '128x128.png')
    print('  src-tauri/icons/128x128.png')

    # One .ico holding every size Windows asks for, written from the 256 master
    # so each size is resampled once rather than iteratively.
    master.resize((256, 256), Image.LANCZOS).save(
        TAURI / 'icon.ico', sizes=[(s, s) for s in ICO_SIZES])
    print(f'  src-tauri/icons/icon.ico ({", ".join(str(s) for s in ICO_SIZES)})')


if __name__ == '__main__':
    main()
