#!/usr/bin/env python3
"""Two-column SRD page text, in reading order.

`pdftotext -layout` keeps the visual grid, so left and right columns interleave
line by line — useless for reading a spell block. This splits each page at its
midline, sorts each column top-to-bottom, and re-joins hyphenated line breaks.

    python3 dev/srd-columns.py refs/SRD_CC_v5.2.1.pdf refs/srd-columns.txt [first last]

Page numbers are 1-based and inclusive; omit them for the whole document.
"""

import re
import sys

import fitz


def first_lines(page):
    """Each block's first line of text, `bbox -> top`, from the span baselines.

    A block's own `y0` lies when the block has swallowed a table row: the row's
    cells come along for the ride, and the box then starts above the row even
    though the row is printed above the paragraph. That is how `Indifference /
    Neither good nor bad` ended up after the two paragraphs beneath it, and how
    one row of the Materials, Species and Scrying tables fell off the end of
    their spells. A span's baseline is where the ink sits: top is `origin_y -
    size`.
    """
    tops = {}
    for block in page.get_text("dict")["blocks"]:
        if block.get("type") != 0:
            continue
        origins = [span["origin"][1] - span["size"]
                   for line in block.get("lines") or [] for span in line["spans"]]
        if origins:
            tops[tuple(round(v, 1) for v in block["bbox"])] = min(origins)
    return tops


def page_text(page):
    """One page in reading order: the left column top to bottom, then the right.

    Sorted by where each block's first line sits, not by its box — see
    `first_lines` for why the box cannot be trusted.
    """
    tops = first_lines(page)
    blocks = [(*b[:4], b[4], tops.get(tuple(round(v, 1) for v in b[:4]), b[1]))
              for b in page.get_text("blocks") if b[6] == 0]
    mid = page.rect.width / 2
    columns = (
        [b for b in blocks if (b[0] + b[2]) / 2 < mid],
        [b for b in blocks if (b[0] + b[2]) / 2 >= mid],
    )
    parts = []
    for column in columns:
        column.sort(key=lambda b: (round(b[5] / 4), b[0]))
        parts.extend(b[4].strip() for b in column)
    return "\n".join(parts)


def main(argv):
    if len(argv) < 3:
        print(__doc__.strip())
        return 2
    source, target = argv[1], argv[2]
    first = int(argv[3]) if len(argv) > 3 else 1
    last = int(argv[4]) if len(argv) > 4 else None

    doc = fitz.open(source)
    chunks = []
    for index in range(first - 1, min(last or doc.page_count, doc.page_count)):
        chunks.append(f"\n===== page {index + 1} =====\n" + page_text(doc[index]))

    text = "".join(chunks)
    # "Casting" + newline + "Time" survives; a hyphen at a line end is a word split.
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    with open(target, "w", encoding="utf-8") as handle:
        handle.write(text)
    print(f"{target}: {len(text.splitlines())} lines from {source}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
