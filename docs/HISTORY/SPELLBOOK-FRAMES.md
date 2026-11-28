# Spellbook frames — one frame per casting class

> **Archived 2026-11-28.** Decided and shipped as b71 (per-class numbers line, the pool
> block, `preparedOpen` keyed by class). Kept as the design note it was, not as a spec: the
> code is the spec now, and this file says what the operator asked for and why.

A design note for whoever builds it. Written 2026-11-27 by the `finder` instance
from a decision the operator made in conversation; the shape is his, the evidence
and the rest is mine. **App-only**: no engine change, no schema change, no
migration, no new pack data.

Read this, then `docs/engine/DESIGN.md` §4 for the interface grammar. If the two
disagree, DESIGN wins and this note is wrong.

---

## 1. Intent

The spellbook shows **one** save DC and **one** spell attack bonus for the whole
character. For a character with two casting classes that is not a simplification,
it is a wrong number: SRD 5.2.1, "Multiclassing → Spellcasting" says

> Each spell you prepare is associated with one of your classes, and you use the
> spellcasting ability of that class when you cast the spell.

(`refs/srd-columns.txt:2760–2790` — the whole section is 2760–2812. Verify from the
file, not from this quote, if you are about to build on it.)

So a Cleric 5 / Wizard 5 has two save DCs and two attack bonuses, and *which one
applies depends on which frame the spell is in*. The decision: **give each casting
class its own frame**, so the class is the container and the question "which class
does this spell belong to?" stops being asked at render time.

The rule's own sentence is the justification for the shape: prepare spells **for
each class individually, as if you were a single-classed member of that class**. A
frame is that "as if".

## 2. What exists today, so you do not rebuild it

`app/screens/spellbook.js` `bookFrame()` already renders **one prepared line per
class** — `split.byClass.map((entry) => preparedLine(...))`, labelled `Prepared`
when there is one class and the class name when there are several. So the per-class
*list* is not new work. This note promotes that line into a frame and gives it its
own numbers.

The numbers it needs are already derived: `sheet.spellcasting.casters[]` carries,
per class, `{ classId, name, level, progression, ability, mod, saveDC, attackBonus,
prepares, cantripsKnown, preparedCount }`. Nothing has to be computed again.

`magic.js` already stores attribution: `doc.prepared` is a map **class → spell ids**,
with the SRD sentence in its header comment. Nothing has to be stored either.

The explanation machinery exists too, and it is the mechanism the operator asked
for. `app/ui.js` `createTooltip().show(target, title, body)` takes a string or an
array of `{ label, value, emphasis }` rows and renders them as a right-aligned
column; every number on the character screen already goes through it — AC is
`store.tooltip.show(target, \`Armour class ${sheet.ac}\`, rowsFor(sheet, 'ac', …))`
at `app/screens/character.js:483`. `sheet.profBonus` is on the sheet
(`derive.js:783`) and `casters[i].mod` is the ability modifier, so a DC or attack
breakdown needs **no new data of any kind**.

## 2b. Where the "app-only" claim stops

Two of the three things a frame would like to show **do not carry a class today**.
If they move inside frames, the engine changes; if they stay shared, it does not.
This is from `engine/magic.js`, not from memory:

| what | today | inside a frame? |
|---|---|---|
| prepared spells, cap, over-count | `preparedLevelled().byClass[]` = `{ classId, name, cap, prepares, spells, over }` | **app-only** |
| cantrips | `knownSpells` and one `cantripLine` for the whole page; `preparedLevelled` filters `level > 0`, and `prepareSpell` refuses a cantrip outright ("cantrips are known, not prepared") | needs class attribution → **engine** |
| `alwaysPrepared` — domain lists, patron lists, feats, species | one flat `beyond`, from `alwaysPreparedSpells(...)`, with no class on it | needs the granting class → **engine** |

**The cut that keeps this app-only, and the one I recommend shipping first:**

- Frames carry the prepared list, its cap, and the two numbers. That is the whole
  complaint.
- Cantrips stay a single line for the page. They scale on **total character level**
  anyway, so "which class" is a weaker claim there than it looks.
- `Always` keeps every granted spell, subclass lists included.

If the class-grouped versions are wanted later it is **one** engine change:
`knownSpells` and `alwaysPreparedSpells` return `{ spell, classId }`, or a per-class
map beside the flat list. Nothing else moves, and the frames do not get rewritten —
they start reading the new field.

## 3. The layout

```
┌ Spellbook ─────────────────────────────────── 7/9 prepared ┐
│  slots 1: 4/4   2: 3/3   3: 2/2         pact 1: 1/1 · short │  ← global
├────────────────────────────────────────────────────────────┤
│  Wizard · INT · DC 15 · attack +7            5/6 prepared  │
│    [slot] [slot] …   cantrips: …                           │
├────────────────────────────────────────────────────────────┤
│  Cleric · WIS · DC 14 · attack +6            2/4 prepared  │
│    [slot] …                                                │
├────────────────────────────────────────────────────────────┤
│  Always — no class                              3 spells   │
│    Mage Hand · Shield · Hunter's Mark                      │
└────────────────────────────────────────────────────────────┘
```

### Must stay global — exactly three things

1. **The slot ladder and the pact pool.** The same section of the rule says you
   use those slots "to cast spells of an appropriate level from any class whose
   Spellcasting feature you have", and that Pact Magic slots and Spellcasting slots
   pay for each other's spells. Repeating them inside a frame would imply a
   per-class accounting the book explicitly denies. One strip, above the frames.
2. **The headline count** (`7/9 prepared`) — a character-level fact.
3. **The over-cap warning**, if you keep one. It is about the character, not a class.

### Per frame

- Header: class name · ability abbreviation · `DC n` · `attack +n`, all straight
  from `casters[i]`. Fall back to the character-level number only if `casters` is
  missing that class (it should not be).
- Its own cap and its own over-count, already per class in `split.byClass`.
- Its own open/closed prepare state. Today `store.ui.preparedOpen` is one boolean
  for the page, so opening the Wizard's slots expands every class. Key it by
  class id.
- Cantrips for that class, in that frame. Do **not** put a class number against a
  cantrip's scaling: the rule scales cantrips on **total character level**, not
  class level.
- `prepares: 'level'` classes stay locked per frame (today `allLocked` is computed
  across all classes; it becomes a per-frame fact).

### The numbers explain themselves on hover

Each of the two numbers in a frame header is its own hover target, and the tooltip
is the one AC already uses. No new surface, no right-hand panel.

```
        Wizard · INT · DC 15 · attack +7
                        └──┬──┘   └──┬──┘
          hover "DC 15"          hover "attack +7"
          ┌──────────────────┐   ┌──────────────────┐
          │ Save DC 15       │   │ Spell attack +7  │
          │ 8 base        8  │   │ Intelligence +4  │
          │ Intelligence +4  │   │ Proficiency  +3  │
          │ Proficiency  +3  │   └──────────────────┘
          └──────────────────┘
```

Rows, in order: `8 base` (DC only), the frame's ability with `casters[i].mod`, and
`Proficiency` with `sheet.profBonus` — then the printed number, marked `emphasis`
so it reads as the total. `attack +7` drops the `8 base` row; nothing else differs.

Because a frame is one class, the tooltip never has to say *whose* number it is.
That was the original complaint, and this shape is what removes it: the attribution
is in the container, so the explanation is just arithmetic.

The slot strip may take a tooltip of its own (what the ladder is, and that Pact
Magic slots and Spellcasting slots pay for each other's spells). Builder's call —
useful, not required, and it is the one place where the popup would have to explain
a rule rather than a sum.

### The residue frame

Spells that belong to no class — feat and species grants — go in a final frame
labelled `Always`, which is where `preparedLevelled().beyond` already lands. Its
count is a count, not a cap.

**Builder's call, flagged because it changes what a reader sees:** subclass
`alwaysPrepared` spells (a Cleric's domain spells, a Warlock patron's list) are
gated on the *owning class's* level, so by the same logic they belong in **that
class's frame**, marked as fixed/always rather than prepared — not in the global
`Always` frame. I recommend that; if you disagree, keeping them in `Always` is not
wrong, it is just less legible.

## 4. Approaches considered

| approach | why not |
|---|---|
| Per-class **rows** in one frame (number per row) | Works, smallest diff, but it *annotates* attribution instead of removing the question, and the header keeps a global DC that means nothing. Second best. |
| Store `spell → ability` on the character | Duplicates content data, needs a migration, and goes stale when a feat's ability choice changes. The attribution already exists; this buys nothing. |
| One global number plus a warning for multiclass | Cheapest to write, useless at the table: the player still cannot tell which of the two numbers applies to the spell in front of them, and a permanent warning becomes furniture. |
| **One frame per class (chosen)** | The class is the container, so nothing inside needs attributing. Matches the rule's own wording. App-only. |

## 5. Anti-goals

- Do not add per-spell class tags to the document, and do not touch `doc.prepared`.
- Do not change the cast path or the session overlay. The overlay shape is locked
  in `docs/engine/DATA-MODEL.md` §5; when the tracker lands, the frame already knows its
  class and can pass it — that is the point of this shape.
- Do not make the slot strip per class, and do not make the frames collapsible
  cards with borders. DESIGN §4: shapes outside boxes, flat mid-grey, black edges.
- Do not print the arithmetic inline (`DC 15 (INT +4 · prof +3)`). The number stays
  a number; the parts are one hover away. That strip is already the longest line on
  the page, and on a two-class character it would double.
- Do not touch `engine/`. If you find yourself needing a new derived field, stop and
  re-read §2 — the data is there.

## 6. Acceptance

Write these as tests next to the existing screen render tests; they are the whole
contract:

1. **Wizard 5 / Cleric 5** (different abilities): two frames, each showing its own
   `DC` and `attack +`; **no** global attack number anywhere on the page.
2. **Single-class Wizard 5**: byte-for-byte today's layout — one `Prepared` line,
   no class name in the header, no extra frame chrome.
3. **Slots and pact appear once**, above the frames, for a character with a Wizard
   and a Warlock.
4. **Opening one class's prepare slots leaves the other class closed.**
5. **A feat's granted spell** appears in the `Always` frame, not in a class frame.
6. **Over-cap** is reported per class, not summed into a global number that hides
   which class is over.
7. **Hovering explains the number.** On a two-class page, hovering a frame's `DC`
   shows `8 base`, that frame's ability modifier and `Proficiency`, and the three
   sum to the printed number; hovering `attack` shows the same two parts with no
   `8 base`. Each frame explains only its own number, and neither mentions the
   other class.

Definition of done is `docs/engine/HANDOFF.md` §8: `node --test` green (count only goes
up), `dev/verify-features.mjs` green with a check added for the new behaviour,
`dev/check-content.mjs --sample` clean, a `BUILD.txt` entry that says *why*, a build
stamp and a `FEATURES` key (`spellbook-frames` reads well), and a screenshot in
`dev/shots/` for the two-class case.

## 7. What I did not check

- I read `app/screens/spellbook.js`, the header comments of `engine/magic.js`, and
  `docs/engine/DATA-MODEL.md`. I did **not** read the CSS, the leveling screen's spell
  picks, or `app/ui.js`'s row helpers beyond the tooltip shape — so I do not know
  whether `.spell__frame` styles survive being repeated three times on a page.
  Check that before planning the layout.
- `tests/` was leased to the code owner until 00:30 on 2026-11-27. If he is still
  in it when you start, ask before adding the tests above.
- The quoted SRD line is from `refs/srd-columns.txt` as of today. If
  `dev/srd-columns.py` is ever re-run, re-read the section rather than trusting the
  line numbers here.
