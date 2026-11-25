#!/usr/bin/env python3
"""Pull spell stat blocks out of the column-ordered SRD text.

    python3 dev/srd-spells.py refs/srd-columns.txt Fireball "Burning Hands"

A block starts at the exact spell name and ends at the next name-plus-header
pair, so the output is the stat block as printed: header line, Casting Time,
Range, Components, Duration, body, upgrade paragraph.
"""

import re
import sys

HEADER = re.compile(r"^(?:Level \d+ [A-Z][a-z]+|[A-Z][a-z]+ Cantrip)\b")


def blocks(lines):
    for index in range(len(lines) - 1):
        if HEADER.match(lines[index + 1]) and lines[index].strip():
            yield index, lines[index].strip()


def main(argv):
    if len(argv) < 3:
        print(__doc__.strip())
        return 2
    text = open(argv[1], encoding="utf-8").read().splitlines()
    wanted = argv[2:]
    # Only the Spell Descriptions section, not the class lists or the magic items.
    start = next(i for i, line in enumerate(text) if line.strip() == "Spell Descriptions")
    starts = [i for i, _ in blocks(text) if i > start]

    for name in wanted:
        hits = [i for i in starts if text[i].strip() == name]
        if not hits:
            print(f"--- {name}: NOT FOUND")
            continue
        first = hits[0]
        after = [i for i in starts if i > first]
        end = after[0] if after else len(text)
        print(f"--- {name} (line {first + 1})")
        print("\n".join(line.rstrip() for line in text[first:end]).strip())
        print()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
