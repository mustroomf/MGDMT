#!/usr/bin/env python3
"""Generate the SRD 5.2.1 magic-item catalogue.

    python3 dev/gen-magic-items.py            # rewrite the YAML and the report
    python3 dev/gen-magic-items.py --check    # parse only, print what it found, change nothing

Why a generator and not 250 hand transcriptions: the numbers, the rarity words and the
attunement clauses come from `refs/srd-columns.txt` — the column-split text of the shipped
PDF — and the repo's rule is that printed numbers are read from `refs/`, never remembered.
A generator also makes the next SRD drop a diff instead of an afternoon.

What it does **not** do, on purpose:

- **No invented mechanics.** A `description` is the printed prose. `effects` are written
  only where the printed entry states them as a flat number in the name itself
  (`+1`, `+2`, `+3` on armour, shields and weapons), because those are the only ones the
  engine can express without guessing what an item does. Everything else stays prose, and
  a later pass can move each one over deliberately.
- **No prices.** The A–Z chapter prints none; the crafting chapter has a table, and
  inventing a price is worse than leaving the field empty.
- **No charges arithmetic.** `charges.max` and the printed regain clause are recorded;
  spending them is the tracker's job (`T1`).

The output lands in `packs/srd-5.2.1/content/items_magic.yaml` and is registered in the
pack's manifest by `node dev/manifest.mjs packs/srd-5.2.1`.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "refs" / "srd-columns.txt"
OUT = ROOT / "packs" / "srd-5.2.1" / "content" / "items_magic.yaml"

FIRST_PAGE, LAST_PAGE = 209, 253  # "Magic Items A–Z" … the page before "Monsters"

# Running heads and page numbers only. A bare `\d{1,3}` prefix is NOT noise: the text
# is full of lines that start with a number — "1 expended charges daily at dawn", every
# row of every table — and deleting them silently lost the middle of a paragraph (the
# Wand of Wonder's regain clause, for one) because the sentence after it still parsed.
NOISE = re.compile(
    r"^(System Reference Document 5\.2\.1(\s+\d{1,3})?"
    r"|\d{1,3}\s+System Reference Document 5\.2\.1"
    r"|\d{1,3}"
    r"|Magic Items A–Z)$")
RARITY = r"(Common|Uncommon|Rare|Very Rare|Legendary|Artifact|Varies)"
STAT = re.compile(r"^(Wondrous Item|Armor|Weapon|Potion|Ring|Rod|Scroll|Staff|Wand|Ammunition)\b")

# The printed stat line's rarity column, in the order the five words sort.
RARITY_ORDER = ["common", "uncommon", "rare", "very rare", "legendary", "artifact", "varies"]

# One entity per printed body slot, because `canEquip` needs to know whether a thing can
# be worn at all. `misc` is the pack's "worn, somewhere" bucket.
TYPE_RULES = [
    (re.compile(r"^Wondrous Item\b"), {"type": "wondrous", "slot": "misc"}),
    (re.compile(r"^Ring\b"), {"type": "ring", "slot": "[ring1, ring2]"}),
    (re.compile(r"^Rod\b"), {"type": "rod", "slot": "misc"}),
    (re.compile(r"^Staff\b"), {"type": "staff", "slot": "misc"}),
    (re.compile(r"^Wand\b"), {"type": "wand", "slot": "misc"}),
    (re.compile(r"^Potion\b"), {"type": "consumable", "slot": "null"}),
    (re.compile(r"^Scroll\b"), {"type": "consumable", "slot": "null"}),
    (re.compile(r"^Ammunition\b"), {"type": "ammunition", "slot": "null"}),
]

# A magic item whose printed parent is one mundane item inherits that item rather than
# restating its numbers: this is the same `extends:` the pack already uses for +1 swords.
SPECIFIC_PARENTS = {
    "plate armor": "plate_armor",
    "half plate armor": "half_plate",
    "breastplate": "breastplate",
    "chain mail": "chain_mail",
    "chain shirt": "chain_shirt",
    "scale mail": "scale_mail",
    "splint armor": "splint_armor",
    "ring mail": "ring_mail",
    "padded armor": "padded_armor",
    "leather armor": "leather_armor",
    "studded leather armor": "studded_leather",
    "hide armor": "hide_armor",
    "shield": "shield",
    "longsword": "longsword",
    "greatsword": "greatsword",
    "shortsword": "shortsword",
    "dagger": "dagger",
    "rapier": "rapier",
    "battleaxe": "battleaxe",
    "greataxe": "greataxe",
    "warhammer": "warhammer",
    "mace": "mace",
    "spear": "spear",
    "longbow": "longbow",
    "shortbow": "shortbow",
    "crossbow, light": "light_crossbow",
    "crossbow, heavy": "heavy_crossbow",
    "sling": "sling",
    "club": "club",
    "quarterstaff": "quarterstaff",
    "glaive": "glaive",
    "halberd": "halberd",
    "pike": "pike",
    "trident": "trident",
    "flail": "flail",
    "morningstar": "morningstar",
    "scimitar": "scimitar",
    "whip": "whip",
    "handaxe": "handaxe",
    "javelin": "javelin",
    "light hammer": "light_hammer",
    "sickle": "sickle",
    "dart": "dart",
    "blowgun": "blowgun",
    "hand crossbow": "hand_crossbow",
    "musket": "musket",
    "pistol": "pistol",
}


def chapter_text():
    text = SOURCE.read_text(encoding="utf-8")
    pages = re.split(r"===== page (\d+) =====\n", text)
    bodies = {int(pages[i]): pages[i + 1] for i in range(1, len(pages) - 1, 2)}
    missing = [n for n in range(FIRST_PAGE, LAST_PAGE + 1) if n not in bodies]
    if missing:
        raise SystemExit(f"refs/srd-columns.txt is missing pages {missing}")
    return "\n".join(bodies[n] for n in range(FIRST_PAGE, LAST_PAGE + 1))


def lines_of(chapter):
    return [l.rstrip() for l in chapter.splitlines() if l.strip() and not NOISE.match(l.strip())]


def stat_at(lines, i):
    """The full stat line starting at `i`, rejoining the wraps the PDF introduced."""
    if not STAT.match(lines[i]):
        return None
    parts, j = [lines[i].strip()], i
    while j + 1 < len(lines) and len(parts) < 3:
        cur = parts[-1]
        if (cur.endswith(",") or cur.endswith(" Very") or cur.endswith(" Requires")
                or cur.count("(") > cur.count(")")):
            parts.append(lines[j + 1].strip())
            j += 1
            continue
        break
    full = " ".join(parts)
    return (full, j) if re.search(RARITY, full) else None


def heading_before(lines, i):
    """The title above a stat block: the last line, joined with the one above only when
    that one is a wrapped continuation (the text starts lowercase, as in
    "Amulet of Proof against Detection / and Location")."""
    last = lines[i - 1].strip()
    if last[:1].islower() and i - 2 >= 0:
        prev = lines[i - 2].strip()
        if not re.search(r"[.:;”]$", prev):
            return f"{prev} {last}"
    return last


def heading_index(lines, i):
    """The index of the first line of the title above the stat block at `i`."""
    last = lines[i - 1].strip()
    if last[:1].islower() and i - 2 >= 0:
        prev = lines[i - 2].strip()
        if not re.search(r"[.:;”]$", prev):
            return i - 2
    return i - 1


def slug(text):
    s = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return re.sub(r"_+", "_", s)


def parse_types(stat):
    """`Armor (Any Light, Medium, or Heavy), Rare (+1) …` → (kind, parent, rarity list)."""
    head, _, tail = stat.partition(", ")
    kind = head.split(" ")[0]
    parenthetical = re.search(r"\(([^)]*)\)", head)
    parent = parenthetical.group(1).strip() if parenthetical else None

    rarities = [r.lower() for r in re.findall(RARITY, tail)]
    # de-duplicate while keeping the printed order
    seen, ordered = set(), []
    for r in rarities:
        if r not in seen:
            seen.add(r)
            ordered.append(r)
    bonuses = [int(b) for b in re.findall(r"\+(\d+)", tail)]
    return kind, parent, ordered, bonuses, tail


def entry_fields(name, stat, body):
    kind, parent, rarities, bonuses, tail = parse_types(stat)
    base = None
    specific = None
    if parent:
        key = parent.lower()
        specific = SPECIFIC_PARENTS.get(key)
        if key.startswith("any"):
            base = None  # "any light, medium, or heavy" is not one item
        elif specific is None:
            base = None

    if kind == "Armor" and parent and parent.lower() == "shield":
        base = {"type": "armour", "slot": "off_hand", "shieldBonus": 2}
    elif kind == "Armor":
        base = {"type": "armour", "slot": "torso"}
        if specific in {v for k, v in SPECIFIC_PARENTS.items() if k in
                        {"plate armor", "half plate armor", "chain mail", "splint armor",
                         "ring mail", "chain shirt", "breastplate", "scale mail"}}:
            base["armorCategory"] = "heavy" if specific in {"plate_armor", "splint_armor", "ring_mail", "chain_mail"} else "medium"
        elif specific in {"leather_armor", "studded_leather", "padded_armor"}:
            base["armorCategory"] = "light"
    elif kind == "Weapon" and parent and "ammunition" in parent.lower():
        # "Weapon (Any Ammunition)" is ammunition, not a weapon you hold.
        base = {"type": "ammunition", "slot": "null"}
    elif kind == "Weapon":
        base = {"type": "weapon", "slot": "main_hand"}
    else:
        for pattern, fields in TYPE_RULES:
            if pattern.match(stat):
                base = dict(fields)
                break
    if base is None:
        base = {"type": slug(kind.replace(" ", "_")), "slot": "misc"}

    attunement = bool(re.search(r"Requires\s+Attunement", tail))
    by_spellcaster = bool(re.search(r"Requires\s+Attunement\s+by\s+a\s+Spellcaster", tail))

    charges = re.search(r"\bhas (\d+) charges?\b", body)
    regain = re.search(r"regains? ([^.]*?) (?:daily )?at dawn", body)

    return {
        "base": base,
        "specific": specific,
        "rarities": rarities or ["varies"],
        "bonuses": bonuses,
        "attunement": attunement,
        "by_spellcaster": by_spellcaster,
        "charges": (int(charges.group(1)) if charges else None),
        "regain": (regain.group(1).strip() if regain else None),
    }


def body_of(lines, start, end):
    """Paragraphs between a stat block and the next heading, de-wrapped."""
    paragraphs, current = [], []
    for line in lines[start:end]:
        text = line.strip()
        if text.startswith("\t") or line.startswith("\t"):
            if current:
                paragraphs.append(" ".join(current))
                current = []
        current.append(text)
    if current:
        paragraphs.append(" ".join(current))
    out = []
    for para in paragraphs:
        para = re.sub(r"\s+", " ", para).strip()
        if para:
            out.append(para)
    return "\n\n".join(out)


def entries_of(lines):
    found, i = [], 0
    while i < len(lines):
        got = stat_at(lines, i)
        if got:
            stat, end = got
            found.append({"name": heading_before(lines, i), "stat": stat,
                          "stat_end": end, "head_index": heading_index(lines, i)})
            i = end + 1
        else:
            i += 1
    # A body ends where the *next heading* starts. Recording the heading's own line
    # index while parsing is the only reliable boundary: the printed heading is the line
    # above the next stat block, and matching its first word fails the moment a title
    # wraps or repeats a word from the prose.
    for index, entry in enumerate(found):
        limit = found[index + 1]["head_index"] if index + 1 < len(found) else len(lines)
        entry["body"] = body_of(lines, entry["stat_end"] + 1, limit)
    return found


def as_yaml(entities):
    """Block-style YAML in the pack's own shape. Written by hand rather than by a
    library so the file reads like the rest of `content/` (and so there is no dependency)."""
    chunks = ["# SRD 5.2.1 magic items A–Z, generated by dev/gen-magic-items.py.",
              "# Do not hand-edit: change the generator, or move one entry out of this file and",
              "# into items.yaml where it earns a hand-written `effects` block.",
              ""]
    for entity in entities:
        lines = [f"- id: {entity['id']}", "  kind: item", "  source: srd-5.2.1",
                 "  license: CC-BY-4.0", f"  name: {q(entity['name'])}"]
        if entity.get("extends"):
            lines.append(f"  extends: {entity['extends']}")
        for key in ("type", "slot", "armorCategory", "shieldBonus"):
            if entity.get(key) is not None:
                lines.append(f"  {key}: {entity[key]}")
        if entity.get("rarity"):
            lines.append(f"  rarity: {entity['rarity']}")
        if entity.get("attunement"):
            lines.append("  attunement: true")
        if entity.get("attunementBy"):
            lines.append(f"  attunementBy: {entity['attunementBy']}")
        if entity.get("charges") is not None:
            if entity.get("regain"):
                lines.append(f"  charges: {{ max: {entity['charges']}, regain: {q(entity['regain'])} }}")
            else:
                lines.append(f"  charges: {{ max: {entity['charges']} }}")
        if entity.get("effects"):
            lines.append("  effects:")
            for key, value in entity["effects"].items():
                if key == "modifiers":
                    lines.append("    modifiers:")
                    for mod in value:
                        lines.append(
                            "      - { scope: %s, kind: %s, value: %d, label: %s }"
                            % (mod["scope"], mod["kind"], mod["value"], q(mod["label"])))
                else:
                    lines.append(f"    {key}: {value}")
        if entity.get("description"):
            lines.append("  description: |")
            for paragraph in entity["description"].split("\n\n"):
                lines.append(f"    {paragraph}")
        chunks.append("\n".join(l for l in lines if l != ""))
        chunks.append("")
    return "\n".join(chunks)


def q(text):
    """A YAML scalar that survives commas, colons and apostrophes."""
    if re.search(r"[:#\[\]{}]|^\s|\s$|^[+*-]|, ", text) or text.lower() in {"yes", "no", "true", "false", "null"}:
        return '"' + text.replace('"', '\\"') + '"'
    return text


def hand_written():
    """Ids `items.yaml` already defines by hand.

    Four items in the A–Z chapter are already in the pack with real `effects` (a
    Potion of Healing heals, a Ring of Protection adds AC); a generated copy would
    replace them with prose, so the generator leaves them alone and says which.
    """
    text = (ROOT / "packs" / "srd-5.2.1" / "content" / "items.yaml").read_text(encoding="utf-8")
    return set(re.findall(r"^- id: (\S+)$", text, re.M))


def build():
    lines = lines_of(chapter_text())
    raw = entries_of(lines)
    HAND = hand_written()
    entities, report, skipped = [], [], []
    used = {}
    for entry in raw:
        fields = entry_fields(entry["name"], entry["stat"], entry["body"])
        variants = fields["bonuses"] or [None]
        # A heading that lists its variants ("Ammunition, +1, +2, or +3") names three
        # things, not one with a strange title: each variant is its own item, because a
        # table picks a specific one and the rarity differs between them.
        heading_base = re.split(r",\s*\+\d", entry["name"])[0].strip()
        for bonus in variants:
            if bonus is None:
                name = entry["name"]
            else:
                name = f"{heading_base}, +{bonus}"
            ident = slug(name)
            if ident in HAND:
                skipped.append(ident)
                continue
            if ident in used:
                used[ident] += 1
                ident = f"{ident}_{used[ident]}"
            else:
                used[ident] = 1
            rarity = fields["rarities"][min(len(fields["rarities"]) - 1,
                                            variants.index(bonus))] if bonus is not None else fields["rarities"][0]
            entity = {
                "id": ident,
                "name": name,
                "rarity": rarity,
                "attunement": fields["attunement"],
                "attunementBy": "spellcaster" if fields["by_spellcaster"] else None,
                "charges": fields["charges"],
                "regain": fields["regain"],
                "description": entry["body"],
                **{k: v for k, v in fields["base"].items()},
            }
            if fields["specific"] and not re.search(r",", fields["specific"] or ""):
                entity["extends"] = fields["specific"]
            # The only mechanics written here: a bare +N, which the printed name states
            # and the registry reads. A weapon's bonus is two flat modifiers (attack and
            # damage) because that is the only shape the engine has; armour and shields
            # add to AC. Everything else in the book stays prose until somebody moves it
            # across deliberately.
            if bonus is not None:
                if entity.get("type") in {"weapon", "ammunition"}:
                    # A +N weapon and a +N piece of ammunition state the same rule: a
                    # bonus to attack rolls and damage rolls. Ammunition is not an AC
                    # item, which is why this is a list and not "everything else".

                    entity["effects"] = {"modifiers": [
                        {"scope": "attack", "kind": "flat", "value": bonus,
                         "label": f"+{bonus} weapon"},
                        {"scope": "damage", "kind": "flat", "value": bonus,
                         "label": f"+{bonus} weapon"},
                    ]}
                    entity["effectsWritten"] = "modifiers"
                elif entity.get("type") == "armour":
                    entity["effects"] = {"ac": bonus}
                    entity["effectsWritten"] = "ac"
                else:
                    # "+N wand" does not exist in this book; if one ever appears, it is
                    # prose until somebody says what it adds to.
                    pass

            entities.append(entity)
            report.append({"id": ident, "name": name, "rarity": rarity,
                           "stat": entry["stat"], "attunement": fields["attunement"]})
    if skipped:
        print(f"left {len(skipped)} hand-written item(s) alone: {', '.join(sorted(skipped))}")
    return entities, report


def main(argv):
    entities, report = build()
    print(f"parsed {len(report)} items from pages {FIRST_PAGE}–{LAST_PAGE}")
    if "--check" in argv:
        for row in report[:10]:
            print(f"  {row['id']:<44} {row['rarity']:<10} {row['name']}")
        print("  …")
        return 0
    OUT.write_text(as_yaml(entities), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({len(entities)} items)")
    print("now run: node dev/manifest.mjs packs/srd-5.2.1")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
