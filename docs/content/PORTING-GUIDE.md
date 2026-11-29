# Porting a book into a Goobable pack

**Who this is for:** a person, or a language model acting as one, who has a book in PDF or text form
and wants it to exist in Goobable as a pack. It is written to be read straight through by a human and
followed literally by an LLM. Written against build **b93** of the format; if a key below is refused,
read `docs/content/REF-PACK-FORMAT.md` in the repository before inventing a workaround.

Two words used throughout: **entity** — one rule object (a feat, a spell, a subclass); **pack** — a
folder of YAML plus one `manifest.json`.

---

## 0. The deal

Goobable has no build step. A pack is data the app reads at runtime; nothing is compiled. That is why
this work is transcription rather than programming, and why every mistake below is a mistake of
*reading*, not of code.

**The engine supports D&D 5.5e only** — ruleset `5.2.1`, the 2024 rules and the SRD built on them.
Anything from another edition, and any rule this format has no key for, is handled the same way: write
the printed mechanics into the entity's `description` so they still reach the sheet as text, and say in
your report that they are prose-only. Details in §6.


The engine will refuse what it cannot parse and will warn about what it cannot resolve. It will not
warn about content that is simply *absent*: an entity no picker names appears nowhere and the loader
cannot know you meant it. Half of this guide exists because of that silence.

---

## 1. The shape of a pack

```
my-book/
  manifest.json
  content/
    feats.yaml
    spells.yaml
    subclass_fighter_example.yaml
  refs/            (optional: your extracted text, slices, page renders)
```

`manifest.json`:

```json
{
  "id": "my-book",
  "name": "My Book",
  "version": "0.1.0",
  "ruleset": "5.2.1",
  "license": "CC-BY-4.0",
  "requires": ["srd-5.2.1"],
  "loadPriority": 10,
  "files": [
    "content/feats.yaml",
    "content/spells.yaml"
  ]
}
```

| key | rule |
|---|---|
| `id` | must equal the folder name |
| `ruleset` | `5.2.1` — the only ruleset the engine supports today. The ruleset dropdown only offers packs whose string matches the character's, so a wrong value hides the pack |
| `requires` | `["srd-5.2.1"]` the moment you reference a class, spell or item the SRD defines; `[]` only for a fully standalone pack |
| `loadPriority` | higher than the SRD's `0`. A pack with a higher priority replaces a matching id **wholesale** |
| `files` | **every YAML in the pack**. A file you forget here is not loaded — no error, no warning |

**The one silent failure that eats a day: `files`.** Every time you add or rename a YAML, regenerate
the list (`node dev/manifest.mjs <packdir>` in the repo does it) or edit it by hand. An entity that
"does not appear" is this, nine times out of ten.

Put the pack in `packs/` next to `srd-5.2.1`, or anywhere and point `PACKS_EXTRA` at its parent.
Never put licensed text in a pack you ship: a file declaring `source: private` makes the staging step
refuse the whole folder.

---

## 2. The loop

Four steps, repeated. Do not skip step 1 to save time; it costs more.

**1. Plan from an index, not from memory.** Build a table of every printed entry (name, kind, printed
page) — a TOC extract, a `tsv`, anything. Then diff it against what the packs already define. Only
the leftovers are work. Porting something the SRD already has is how duplicate ids and two names for
one rule happen.

**2. Get the entry's text whole.** One entry per source unit, cut by *section*, not by page. A page is
a printing decision; a section is a rules object. A page-cut loses the table that continues on the
next page and prepends the previous entry — and the first block on a page is almost always the
*previous* entry, so a careless read gives you someone else's stat line. If your only source is
page-cut text, read the next page's start before writing.

**3. Write one file per subject.** Copy the shape of a neighbouring entity rather than inventing
keys. The check in step 4 is the only proof.

**4. Run the loop and read the warnings:**

```powershell
$env:PACKS_EXTRA = 'path\to\parent-of-packs'
node dev/manifest.mjs path\to\my-book
node dev/check-content.mjs --sample
```

"Clean" means: no warnings, exit 0, and the **sheet count** line shows every class *and* every
subclass derived. A subclass that loads but never reaches the sheet is a silent subclass; the count
line is where you notice.

---

## 3. Rules that are not negotiable

1. **Copy the printed text. Do not paraphrase, summarise or "fix" it.** A rule reworded is a rule
   changed, and reviewers compare against the book.
2. **Do not invent a number.** If a die, price or weight is unreadable, render the page and read the
   image. If you cannot, write `# TODO: <what is missing>` on that line and say so in your report.
   Never guess silently.
3. **Do not invent a key.** An unknown key is a warning now, not silence — but a key you made up
   still does nothing. If the reference has no shape for a rule, that rule stays prose and you write
   it in the "cannot express" list.
4. **Ids are bare and permanent.** `skilled`, not `feat_skilled`. Node ids are namespaced
   `<subject>.<level>.<what>` because they are global. A duplicate id refuses the load.
5. **Every entity carries the envelope:** `id`, `kind`, `name`, `source`, `license`, and `description`
   where it is prose. Licensed: `source: private` + `license: LicenseRef-Proprietary`. Your own:
   `source: original` + `CC0-1.0` / `MIT` / `CC-BY-4.0`.
6. **Block YAML only for anything long.** The dialect refuses multi-line flow mappings, and a comma
   inside an unquoted flow scalar is read as the next key. `- { name: Daze, cost: 2d6, detail: … }`
   with a comma in `detail` fails to parse — write it out in block form.
7. **A pick must draw from what exists.** `from: { category: spell, class: wizard }` only offers what
   the loaded packs define; `from: some_list` only offers the list's ids. Both are checked at load
   when they resolve to a missing entity.

---

## 4. Kinds, and where they appear

This table is the difference between "valid" and "visible". REF §5.0 is the authority; this is the
short form.

| kind | appears in | what puts it there |
|---|---|---|
| `class` | level-up | a level; the class itself is never a row |
| `subclass` | level-up | the class's subclass node; `of:` is enough |
| `background` | Origin | selected at creation; `feat` + `equipment` + `gold` land with it |
| `species` | Origin | selected at creation; traits land on the sheet |
| `feat` | Character | a `from: { category: feat }` node, or a background's `feat:` |
| `feature` | Character | the level table's `ref:` node. With `uses` it also becomes a spendable row; with `actions:` its options become rows |
| `spell` | Spellbook | a class list, a pick, or `alwaysPrepared` |
| `item` | Inventory | carried and equipped |
| `style` | Character | an **open** list a Fighting Style picker draws from |
| `maneuver` | Actions | **a pick** — an unpicked maneuver is nowhere |
| `action` | Actions | the pack shipping any `kind: action` at all. These rows are **global**: every character sees them |
| `list` | nowhere by itself | a node's `from:` names it; `open: true` grows it with every entity of that kind |
| `invocation`, `metamagic` | nowhere by itself | only a `from: { category: … }` node offers them |
| `prose`, `rules` | nowhere | referenced by `ref:` / read by the engine, never shown |

---

## 5. The traps, in the order they bite

- **Subclass casting is two things.** `casting:` gives slots and the prepared cap. It does **not**
  put spells on the sheet: that is a `grant` node per level where the printed count rises, and the
  increments must sum to the printed level-20 figure. A subclass that "casts but has no spells" is
  missing grants, not `casting`.
- **Fixed spells are not grants.** A domain/oath/circle list is `alwaysPrepared: { 3: [a, b] }` keyed
  by class level. A `grant` asks the player to choose spells the book says they already have.
- **`kind: action` is global; class options are not.** A "Cunning Action: Dash" written as an
  `action` appears on every character's sheet. Class-flavoured options go in **`actions:` on the
  feature**, which inherits the class, the level gate and the subclass.
- **Counters: `uses`, not prose.** `uses.max` takes a number, a level table, or
  `{ ability: wis, min: 1 }`, and `{ proficiency: true }` for "equal to your Proficiency Bonus". If
  the pool is *dice* (Superiority Dice, Psionic Energy Dice) the format cannot say it — leave it
  prose and list it.
- **A background cannot grant a tool it cannot name.** `proficiencies.tools` takes ids. If your pack
  has no item for that tool, the proficiency resolves to vocabulary only.
- **Magic weapons are items with `type: weapon` too.** A mundane-weapon picker must filter
  `rarity: none`; a magic weapon must declare `rarity` or it looks mundane, and should `extends:` its
  base so it inherits damage and proficiency.
- **Duplicates.** Two entities with one id refuses the load. Two entities in one pack with one printed
  name is a test failure. Two *packs* with one id is the overlay mechanism — same bare id, higher
  `loadPriority`, saves keep working. Prefer additive packs; a duplicate that disagrees with the SRD
  silently downgrades it.
- **Branded vs generic names.** If the SRD calls it "Arcane Hand" and your book says "Bigby's Hand",
  pick one entity and one id. Two rows for one spell is worse than the SRD's generic name.

---

## 6. What the engine cannot do (leave it prose, list it)

- Dice pools spent as dice — Superiority, Psionics, Bardic Inspiration.
- Level-scaled effect **values** ("2d10 plus your Cleric level"). `modifiers` take a fixed number or a
  fixed dice string.
- Conditions on `alwaysPrepared` ("while you hold the map") — the grant is unconditional.
- Per-use option sets that are not actions (Rage's options) as rows.
- "Choose a tool/instrument proficiency" as an `apply` target.
- Creature Type as a field.
- Level-scaled class-table substitutions beyond what `casting` models.

When a rule lands here, the **description is where it lives**: write the printed mechanics out in
full — the die, the DC, the reset, the options — not a reference to them ("see the table") and not a
summary. That text is what the sheet shows, so an unsupported rule is still readable at the table;
then add `proseOnly: true` plus `proseOnlyReason` when the entity has no mechanical part at all, and
put it in your "cannot express" report. That is a finished port, not a failed one. Same rule for a
book from another edition: port what maps, and leave the rest as mechanics-in-prose.

---

## 7. Checklist before you say "done"

- [ ] `manifest.files` lists every YAML, and `manifest.id` equals the folder name.
- [ ] `check-content --sample`: exit 0, no warnings, and the derived-sheet line names every class and
      every subclass you touched.
- [ ] Every subclass: `of:` set; `casting:` present iff it prints slots; grants sum to the level-20
      cap; `alwaysPrepared` rows keyed by the printed levels.
- [ ] Every entity you added is reachable: a background's `feat`, a picker's `from:`, a level table's
      `ref:`. A `kind: list` nobody names is dead weight.
- [ ] No `# TODO` left silently — each is in the report.
- [ ] Names match the print; ids are snake_case; no duplicate id inside the pack, and no duplicate
      printed name inside the pack.
- [ ] Numbers you could not read are recorded, with the page you want rendered.
- [ ] The "cannot express" list is written down.

---

## 8. Two worked shapes

**A feat with one question** (a `+1` to an ability and a pool):

```yaml
- id: lantern_keeper
  kind: feat
  name: Lantern Keeper
  category: general
  source: private
  license: LicenseRef-Proprietary
  description: >-
    You have learned to read by a light that no wind can put out.
  effects:
    modifiers:
      - { scope: save:wis, kind: flat, value: 1, label: Lantern Keeper }
  uses:
    max: { proficiency: true }
    reset: long_rest
  nodes:
    - id: ability
      kind: choice
      label: Ability +1
      count: 1
      from: { category: ability }
      apply: { to: ability, amount: 1, max: 20 }
```

**A subclass that casts** — the minimum that reaches the sheet:

```yaml
- id: subclass_rogue_example
  kind: subclass
  of: rogue
  name: Example Trickster
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
  casting:
    progression: third
    ability: int
    prepares: level
    from: wizard
    slots: { 3: { 1: 2 }, 4: { 1: 3 } }
    prepared: { 3: 3, 4: 4 }
    cantripsKnown: { 3: 3 }
  levels:
    - level: 3
      nodes:
        - { id: subclass_rogue_example.l3.feature, kind: feature, ref: subclass_rogue_example_feature }
        - { id: subclass_rogue_example.l3.cantrips, kind: grant, count: 3, from: { category: spell, class: wizard, level: 0 }, label: Cantrips }
        - { id: subclass_rogue_example.l3.prepared, kind: grant, count: 3, from: { category: spell, class: wizard, level: { min: 1, max: 1 } }, label: Prepared spells }

- id: subclass_rogue_example_feature
  kind: feature
  name: Feature
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
```

---

## 9. If you are an LLM reading this

- Read: this file, the pack's `PORTING.md` if it exists, `docs/content/REF-PACK-FORMAT.md` for any key
  you are unsure about, and the one source section for the entity in front of you. Nothing else. Do
  not read `engine/`, `app/`, `dev/` or `tests/` to answer a content question.
- Write one file, then the manifest, then run the loop. Do not batch twenty entities before the first
  check.
- Report in three lists: what you wrote, what the source did not give you, and what the format cannot
  express. Do not report success you have not seen in the checker output.
- If a slice is cut, say where it stops and read the next page rather than inventing a continuation.
- If you cannot resolve an item id, tool id or spell id, leave the field out and say so. A wrong id is
  worse than a missing sentence, because nothing will warn you.
