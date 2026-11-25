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


def page_text(page):
    blocks = [b for b in page.get_text("blocks") if b[6] == 0]
    mid = page.rect.width / 2
    columns = (
        [b for b in blocks if (b[0] + b[2]) / 2 < mid],
        [b for b in blocks if (b[0] + b[2]) / 2 >= mid],
    )
    parts = []
    for column in columns:
        column.sort(key=lambda b: (round(b[1] / 4), b[0]))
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
