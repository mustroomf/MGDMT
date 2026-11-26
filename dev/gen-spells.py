#!/usr/bin/env python3
"""Turn the SRD's spell chapter into the pack's spells.yaml.

The book prints one stat block per spell: a name, a `Level N School (Classes)`
line, four labelled lines, then the rule text. Two-column extraction has already
put them in reading order, so a block parser is enough — but page furniture
(`System Reference Document 5.2.1`, `===== page N =====`, bare page numbers) sits
inside blocks and has to be dropped before anything is measured.

Usage:
    python3 dev/gen-spells.py                 # write the pack file
    python3 dev/gen-spells.py --check         # parse and report, write nothing
"""

import os
import re
import sys
from collections import Counter, OrderedDict

SOURCE = 'refs/srd-columns.txt'
TARGET = 'packs/srd-5.2.1/content/spells.yaml'

# The two-column extraction sometimes glues a spell's name and stat line onto
# the tail of the previous spell's last paragraph, so these are searched, not
# anchored: the line is split at the match and the name is read backwards.
LEVEL_HEADER = re.compile(r'Level (\d) ([A-Z][A-Za-z]+) \(([^)]*)\)')
CANTRIP_HEADER = re.compile(r'([A-Z][A-Za-z]+) Cantrip \(([^)]*)\)')
CONNECTORS = ('of', 'the', 'and', 'or', 'to', 'into', 'from', 'in', 'a', 'with', 'via', 'upon', 'without')
FURNITURE = re.compile(r'^(?:={5} page \d+ ={5}|System Reference Document 5\.2\.1|\d{1,3})$')
HEADER_KEYS = ('Casting Time', 'Range', 'Components', 'Duration')

SCHOOL_IDS = {
    'Abjuration': 'abjuration', 'Conjuration': 'conjuration', 'Divination': 'divination',
    'Enchantment': 'enchantment', 'Evocation': 'evocation', 'Illusion': 'illusion',
    'Necromancy': 'necromancy', 'Transmutation': 'transmutation',
}

CLASS_IDS = {
    'bard': 'bard', 'barbarian': 'barbarian', 'cleric': 'cleric', 'druid': 'druid',
    'fighter': 'fighter', 'monk': 'monk', 'paladin': 'paladin', 'ranger': 'ranger',
    'rogue': 'rogue', 'sorcerer': 'sorcerer', 'warlock': 'warlock', 'wizard': 'wizard',
}

RUN_IN = ('Using a Higher-Level Spell Slot', 'Cantrip Upgrade', 'At Higher Levels')

# Structured fields the sheet uses. Only the *first paragraph* is read: an
# upcast clause repeats the dice and would otherwise win the race.
DAMAGE_RE = re.compile(r'taking (\d+d\d+(?: \+ \d+)?) ([A-Z][a-z]+) damage')
HEAL_RE = re.compile(r'regains? (?:a number of Hit Points equal to )?(\d+d\d+(?: \+ \d+)?)')
SAVE_RE = re.compile(r'(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw')
ABILITY_IDS = {'strength': 'str', 'dexterity': 'dex', 'constitution': 'con',
               'intelligence': 'int', 'wisdom': 'wis', 'charisma': 'cha'}
RESERVED = set()


def clean(lines):
    """Drop page furniture and rejoin words hyphenated across a line break."""
    out = []
    for line in lines:
        if FURNITURE.match(line.strip()):
            continue
        if out and out[-1].endswith('-') and line[:1].islower():
            out[-1] = out[-1][:-1] + line
            continue
        out.append(line)
    return out


def paragraphs(lines):
    """A tab-indented line opens a new paragraph; the rest are wraps."""
    out, current = [], []
    for line in clean(lines):
        if not line.strip():
            continue
        opens = line.startswith('\t') or line.startswith(' \t')
        if opens and current:
            out.append(' '.join(part.strip() for part in current))
            current = []
        current.append(line)
    if current:
        out.append(' '.join(part.strip() for part in current))
    return [re.sub(r'\s+', ' ', p).strip() for p in out if p.strip()]


def parse_components(text):
    """`V, S, M (a bit of string)` -> flags and the material, verbatim."""
    out = {'v': False, 's': False, 'm': None}
    remaining = text
    for key, letter in (('m', 'M'), ('s', 'S'), ('v', 'V')):
        pattern = re.compile(rf'(?:^|,\s*){letter}\s*(\(([^)]*)\))?')
        match = pattern.search(remaining)
        if not match:
            continue
        out[key] = True if key != 'm' else (match.group(2) or '').strip()
        remaining = pattern.sub('', remaining, count=1)
    return out


def parse_duration(text):
    out = {'concentration': False}
    body = text
    if body.lower().startswith('concentration'):
        out['concentration'] = True
        body = body.split(',', 1)[1].strip() if ',' in body else 'up to 1 minute'
    up_to = body.lower().startswith('up to ')
    if up_to:
        body = body[6:].strip()
    lower = body.lower()
    if lower == 'instantaneous':
        out['duration'] = {'unit': 'instant'}
        return out
    if lower in ('until dispelled', 'until dispelled or triggered', 'special'):
        out['duration'] = {'unit': 'special'}
        return out
    match = re.match(r'^(\d+)\s+(round|minute|hour|day|year)s?$', lower)
    if match:
        unit = match.group(2)  # keep the printed unit; the card converts
        out['duration'] = {'amount': int(match.group(1)), 'unit': unit}
        if up_to:
            out['duration']['upTo'] = True
        return out
    out['duration'] = {'unit': 'special'}
    return out


def parse_activation(text):
    lower = text.lower()
    if lower.startswith('action'):
        return 'action'
    if lower.startswith('bonus action'):
        return 'bonus'
    if lower.startswith('reaction'):
        return 'reaction'
    if 'or ritual' in lower:
        return 'minute' if lower.startswith('1 minute') else 'special'
    if lower.startswith('ritual'):
        return 'special'
    for prefix, key in (
        ('1 minute', 'minute'), ('10 minutes', 'minute10'), ('1 hour', 'hour'),
        ('8 hours', 'hour8'), ('12 hours', 'hour12'), ('24 hours', 'hour24'),
    ):
        if lower.startswith(prefix):
            return key
    return 'special'


def split_run_in(text):
    for label in RUN_IN:
        if text.startswith(label + '.'):
            return label, text[len(label) + 1:].strip()
    return None


def trailing_name(text):
    """The spell name that ends a run of text: `1 minute Cure Wounds` -> Cure Wounds."""
    words = text.replace('\t', ' ').split()
    picked = []
    for word in reversed(words):
        core = word.strip(',;:')
        if re.match(r"^[A-Z][A-Za-z\u2019'\-/]*$", core):
            picked.insert(0, core)
            if len(picked) == 4:
                break
            continue
        if core in CONNECTORS and picked:
            picked.insert(0, core)
            continue
        break
    while picked and picked[0] in CONNECTORS:
        picked.pop(0)
    return ' '.join(picked) if picked else None


def without_trailing_name(lines, name):
    """Drop `name` from the end of the last line of a body.

    `stream()` hands back the text that sits in front of a stat line, and that
    text ends with the name of the spell that stat line belongs to. The name is
    read by `trailing_name()` and is the *next* spell's — so it also has to be
    taken out of the body it was sitting in, or the previous description ends
    with the title of the spell printed below it. The whole chapter did.
    """
    if not name or not lines:
        return lines
    pattern = re.compile(
        r'\s*' + r'\s+'.join(re.escape(word) for word in name.split()) + r'\s*$')
    for index in range(len(lines) - 1, -1, -1):
        line = lines[index]
        if not line.strip():
            continue
        trimmed = pattern.sub('', line, count=1)
        if trimmed == line:
            return lines      # not this body's tail; leave it alone
        kept = list(lines)
        if trimmed.strip():
            kept[index] = trimmed
        else:
            del kept[index]
        return kept
    return lines


def stream(lines):
    """Split every physical line where a stat line begins mid-line."""
    out = []
    for line in lines:
        pos = 0
        while True:
            match = LEVEL_HEADER.search(line, pos) or CANTRIP_HEADER.search(line, pos)
            if not match:
                break
            before = line[pos:match.start()].rstrip()
            if before:
                out.append(('text', before))
            out.append(('header', match))
            pos = match.end()
        tail = line[pos:].rstrip()
        if tail:
            out.append(('text', tail))
    return out


def parse(path):
    lines = open(path, encoding='utf-8').read().split('\n')
    start = next(i for i, l in enumerate(lines) if l.strip() == 'Spell Descriptions')
    end = len(lines)
    for i in range(start + 1, len(lines)):
        if re.match(r'^(Rules Glossary|Monsters|Animals|Magic Items)', lines[i].strip()):
            end = i
            break

    # A stat line's class list wraps: `Level 1 Abjuration (Bard, Cleric, Druid,
    # Paladin,` continues on the next line. Join while a line has an unclosed
    # parenthesis, so a header is never split across two physical lines.
    joined = []
    for line in lines[start:end]:
        if joined and joined[-1].count('(') > joined[-1].count(')'):
            joined[-1] = joined[-1].rstrip() + ' ' + line.strip()
        else:
            joined.append(line)

    spells = []
    pending = None      # (level, school, classes, name)
    body = []
    last_text = ''

    def flush():
        nonlocal body
        if pending is None:
            body = []
            return
        level, school, classes, name = pending
        spells.append(build(name, level, school, classes, body))
        body = []

    for kind, item in stream(joined):
        if kind == 'text':
            body.append(item)
            last_text = item
            continue
        match = item
        if match.re is LEVEL_HEADER:
            head = (int(match.group(1)), SCHOOL_IDS[match.group(2)], match.group(3))
        else:
            head = (0, SCHOOL_IDS[match.group(1)], match.group(2))
        # The text in front of a stat line is the previous spell's tail with
        # this spell's name on the end of it. The name belongs to `pending`;
        # left in the body it became the previous spell's last words.
        name = trailing_name(last_text)
        body = without_trailing_name(body, name)
        flush()
        pending = head + (name,)
    flush()
    return [spell for spell in spells if spell]


def build(name, level, school, classes, body):
    if not name:
        return None
    if True:
        fields = {}
        rest = []
        for line in body:
            matched = False
            for key in HEADER_KEYS:
                prefix = key + ':'
                if line.startswith(prefix):
                    fields[key] = line[len(prefix):].strip()
                    matched = True
                    break
            if not matched:
                rest.append(line)

        entries = []
        for paragraph in paragraphs(rest):
            run_in = split_run_in(paragraph)
            if run_in:
                entries.append({'label': run_in[0], 'text': run_in[1]})
            else:
                entries.append(paragraph)

        duration = parse_duration(fields.get('Duration', 'Instantaneous'))
        spell = OrderedDict()
        spell['id'] = slug(name)
        if spell['id'] in RESERVED:
            spell['id'] += '_spell'
        spell['kind'] = 'spell'
        spell['name'] = name
        spell['school'] = school
        spell['level'] = level
        spell['source'] = 'srd-5.2.1'
        spell['license'] = 'CC-BY-4.0'
        spell['classes'] = sorted(
            CLASS_IDS[c.strip().lower()] for c in classes.split(',') if c.strip().lower() in CLASS_IDS
        )
        spell['activation'] = parse_activation(fields.get('Casting Time', 'Action'))
        spell['castingTime'] = fields.get('Casting Time', 'Action')
        spell['range'] = fields.get('Range', 'Self')
        spell['components'] = parse_components(fields.get('Components', 'V'))
        spell['concentration'] = duration['concentration']
        spell['duration'] = duration['duration']
        spell['entries'] = entries
        derive_fields(spell, entries[0] if entries else '')
        return spell


def derive_fields(spell, lead):
    """Pull the numbers the sheet needs out of the first paragraph."""
    heal = HEAL_RE.search(lead)
    if heal:
        spell['heal'] = {'dice': heal.group(1)}
        if 'plus your spellcasting ability modifier' in lead:
            spell['heal']['addModifier'] = True

    save = SAVE_RE.search(lead)
    if save:
        spell['save'] = {'ability': ABILITY_IDS[save.group(1).lower()], 'dc': '8 + prof + mod'}

    damage = DAMAGE_RE.search(lead)
    if damage:
        spell['damage'] = {'dice': damage.group(1), 'type': damage.group(2).lower()}
        return
    # "takes 8d6 Fire damage" (no "taking") is the same sentence with a different verb
    dealt = re.search(r'(\d+d\d+(?: \+ \d+)?) ([A-Z][a-z]+) damage', lead)
    if dealt:
        spell['damage'] = {'dice': dealt.group(1), 'type': dealt.group(2).lower()}


def reserved_ids():
    """Top-level ids already used by the rest of the pack.

    An entity id is namespaced by pack, not by kind, so a spell called Shield
    would collide with the shield item and one would silently replace the other.
    Spells that hit an existing id get a `_spell` suffix instead.
    """
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    root = os.path.join(here, 'packs', 'srd-5.2.1', 'content')
    taken = set()
    for name in sorted(os.listdir(root)):
        if not name.endswith(('.yaml', '.yml')) or name == 'spells.yaml':
            continue
        with open(os.path.join(root, name), encoding='utf-8') as handle:
            for match in re.finditer(r'^- id: (\S+)\s*$', handle.read(), re.M):
                taken.add(match.group(1))
    return taken


def slug(name):
    out = name.lower().replace('’', '').replace("'", '')
    out = re.sub(r'[^a-z0-9]+', '_', out)
    return out.strip('_')


def quote(value):
    text = str(value)
    if re.search(r'[:#\[\]{}&*!|>\'"%@`]', text) or text.startswith(('-', ' ', '?')) or text == '':
        return '"' + text.replace('\\', '\\\\').replace('"', '\\"') + '"'
    return text


def flow_map(mapping):
    """`{ dice: "2d8", addModifier: true }` — booleans lowercase, strings quoted."""
    parts = []
    for key, value in mapping.items():
        if isinstance(value, bool):
            parts.append(f'{key}: {"true" if value else "false"}')
        elif isinstance(value, (int, float)):
            parts.append(f'{key}: {value}')
        else:
            text = str(value).replace('\\', '\\\\').replace('"', '\\"')
            parts.append(f'{key}: "{text}"')
    return '{ ' + ', '.join(parts) + ' }'


def dump(spells):
    out = [
        '# Spells, as the book prints them.',
        '#',
        '# GENERATED by dev/gen-spells.py from refs/srd-columns.txt — edit the',
        '# generator, not this file, when the parser is what is wrong. `duration` is',
        '# a number and a unit, never a sentence: 6 seconds is one turn, so 1 minute',
        '# is 10 turns and the card can show both without the pack knowing how the',
        '# table counts. `entries` is the printed body in order — a plain string is a',
        '# paragraph, `{label, text}` runs the label in bold at its start.',
        '#',
        '# `classes` is the list the book prints in parentheses. The pane hides it',
        '# (the class you are playing already knows), but the choice filter uses it so',
        '# a cleric is never offered Fireball.',
        '',
    ]
    for spell in spells:
        for index, (key, value) in enumerate(spell.items()):
            first = index == 0
            lead = '- ' if first else '  '
            if key == 'components':
                # inside a flow mapping a comma ends the entry, so the material
                # is always quoted — "ruby dust worth 1,000+ GP" would break it
                material = value['m'].replace('\\', '\\\\').replace('"', '\\"') if value['m'] else None
                parts = ['v: true' if value['v'] else 'v: false',
                         's: true' if value['s'] else 's: false',
                         f'm: "{material}"' if material else None]
                out.append(lead + 'components: { ' + ', '.join(p for p in parts if p) + ' }')
            elif key == 'duration':
                inner = ', '.join(f'{k}: {quote(v) if isinstance(v, str) else str(v).lower()}'
                                  for k, v in value.items())
                out.append(f'{lead}duration: {{ {inner} }}')
            elif key == 'classes':
                out.append(lead + 'classes: [' + ', '.join(value) + ']')
            elif key == 'entries':
                out.append(lead + 'entries:')
                for entry in value:
                    if isinstance(entry, str):
                        out.append('    - ' + quote(entry))
                    else:
                        out.append('    - label: ' + quote(entry['label']))
                        out.append('      text: ' + quote(entry['text']))
            else:
                if isinstance(value, bool):
                    rendered = 'true' if value else 'false'
                elif isinstance(value, dict):
                    rendered = flow_map(value)
                elif isinstance(value, str):
                    rendered = quote(value)
                else:
                    rendered = value
                out.append(f'{lead}{key}: {rendered}')
        out.append('')
    return '\n'.join(out)


def report(spells):
    by_level = Counter(spell['level'] for spell in spells)
    print(f'total: {len(spells)} spells')
    for level in range(0, 10):
        print(f'  level {level}: {by_level.get(level, 0)}')
    classes = Counter(c for spell in spells for c in spell['classes'])
    print('per class: ' + ', '.join(f'{name} {count}' for name, count in sorted(classes.items())))
    missing = [s['name'] for s in spells if not s['entries']]
    if missing:
        print('no body text: ' + ', '.join(missing))


def main():
    global RESERVED
    RESERVED = reserved_ids()
    path = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else SOURCE
    check = '--check' in sys.argv
    spells = parse(path)
    report(spells)
    if check:
        return
    open(TARGET, 'w', encoding='utf-8').write(dump(spells))
    print(f'wrote {TARGET}')


if __name__ == '__main__':
    main()
