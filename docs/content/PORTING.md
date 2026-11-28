# Porting — the only document you need

## Your behaviour — read this first

You are a transcription machine, not an analyst. Do exactly this and nothing else:

1. Read **this file**, `refs\phb2024-subjects.md` (to find the named entity), and the
   **one slice** for that entity (see “You get one line”). Nothing else. No `README.md`,
   no `HANDOVER.md`, no report, no `docs/`, no code, no tests, no other folders.
   If you are about to open another document, stop — this file is the whole spec.
2. Write **one entity**. Not two, not "a sample and then the real one".
3. Output **one fenced YAML block and no other text**. No plan, no preamble, no
   explanation, no questions, no summary, no "here is".
4. Copy the skeleton for that kind **verbatim** — same keys, same order, same nesting.
   Change only the values.
5. Numbers come from the **rendered page**, never the OCR text (see below). If a value
   is not in the slice and not on the page, put `# TODO: <what is missing>` on that
   line and keep going — do not invent it.
6. **Run only the two commands in “The loop”** if you have a shell; otherwise the human
   runs them and pastes the error back. Nothing else.
7. If the request does not name the entity, its kind and its slice, reply with exactly
   one line — `NEED: kind, name, slice` — and stop.
8. Before you send, check: one block only; every skeleton key present; every entity has
   `source: private` and `license: LicenseRef-Proprietary`; no prose outside the block.
   If any answer is no, fix it before sending.

You write YAML for the 2024 PHB pack. One entity at a time. Read the slice, copy the
skeleton, fill the values, stop.

You do not read code. Not `engine/`, not `app/`, not `dev/`, not `tests/`, not
`docs/engine/`. If a question can only be answered by code, write it in
`PORTER-NOTES.md` and move on.

## The pack

| | |
|---|---|
| root | `D:\Mustroomf\Desktop\MGDND\PACKS\2024PHB` |
| content | `content\*.yaml` — one file per subject |
| manifest | `manifest.json`, regenerate after every file (below) |
| provenance | every entity: `source: private` + `license: LicenseRef-Proprietary` |
| in progress | `content\subclass_rogue_arcane_trickster.yaml` — do not delete |

Do not copy this folder into the repository. It must never be committable.

## You get one line

The human says **“Port `<name>`.”** That is enough; find the source yourself:

1. Find the name in `refs\phb2024-subjects.md` — it gives the printed and PDF page.
2. Open the slice for its kind:

| kind | slice |
|---|---|
| subclass | `refs\slices\subclasses\<class>__<subclass>.txt` |
| feat | `refs\slices\feats\<category>.txt` (origin / general / fighting / epic) |
| background, species | `refs\slices\origins\<kind>__<name>.txt` |
| spell | `refs\slices\spells\<first letter>.txt` |
| item | `refs\slices\items\<section>.txt` |
| class feature | `refs\slices\classes\<class>.txt` |
| invocation, metamagic, maneuver | `refs\slices\class_options\` |

A category file holds many entries — search it for the name and read no other slice.
If the name is not in the subject map, reply exactly `NEED: kind, name` and stop.

## The loop

1. Find the subject in `refs\phb2024-subjects.md`; read its slice in `refs\slices\`.
2. Write **one** fenced YAML file with the skeleton below. No prose, no questions.
3. Run, from `D:\Mustroomf\Desktop\MGDMT`:

```powershell
$env:PACKS_EXTRA = 'D:\Mustroomf\Desktop\MGDND\PACKS'
node dev/manifest.mjs D:\Mustroomf\Desktop\MGDND\PACKS\2024PHB
node dev/check-content.mjs --sample
```

Clean output = no warnings, exit 0. Paste the error back and fix one thing. That is
the loop; do not read anything else. **Clean means the file loaded.** For a subclass
it does not mean the subclass works — see “The checker does not test a subclass”.

## Numbers come from the page image, never the text

The PDF's text layer is OCR and wrong for digits. Printed page = PDF page + 1.
Render the page (`refs\renders\`, or `python tools\render.py <pdf> <page>`) and read
the die, price and table cell off the image. Recorded failures: `1d4` reads `ld4`,
`50 GP` reads `SOGP`, and the Arcane Trickster table drops its 4th-level column.

---

## Skeleton: feat

```yaml
- id: feat_snake_case
  kind: feat
  name: Printed Name
  category: general            # origin | general | epic_boon
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
  prerequisite: printed text only      # optional, display only
  repeatable: false                    # optional
  requires: { level: 4 }               # optional: { level } | { node, has } | { anyAbility: { of: [str], min: 13 } }
  effects:
    modifiers:
      - { scope: save:wis, kind: flat, value: 1, label: Printed Name }
  uses: { max: 1, reset: long_rest }   # optional, only if it has a counter
  nodes:                               # optional, only if the feat asks a question
    - id: ability
      kind: choice
      label: Ability +1
      count: 1
      from: { category: ability }
      apply: { to: ability, amount: 1, max: 20 }
```

A feat with no `effects`, `uses` or `nodes` **must** say `proseOnly: true` plus a
`proseOnlyReason`. Otherwise it is offered and does nothing.

Fighting-style feats are `kind: style`, not `feat` (the class picker asks `fighting_styles`).

## Skeleton: item

```yaml
- id: item_snake_case
  kind: item
  name: Printed Name
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
  type: weapon                 # weapon | armour | consumable | gear | ring | tool | cloak | ammunition | wand …
  slot: [main_hand, off_hand]  # or one slot; `misc` holds many; null for a wondrous item
  rarity: rare                 # magic items only: common uncommon rare very rare legendary artifact varies
  attunement: true             # optional
  charges: { max: 3, regain: '1d3 at dawn' }   # optional
  extends: longsword           # optional: inherit damage/properties/mastery from a mundane base
  effects:
    modifiers:
      - { scope: attack, kind: flat, value: 1, label: Printed Name }
      - { scope: damage, kind: flat, value: 1, label: Printed Name }
  value: { gp: 400 }
  weight: 3
```

Mundane items have no `rarity` and often no `effects` — prose alone is correct.

## Skeleton: subclass

```yaml
- id: subclass_snake_case
  kind: subclass
  of: rogue                    # the bare class id; this alone puts it on the picker
  name: Printed Name
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
  # only for a subclass that casts:
  casting:
    progression: third         # full | half | third | pact
    ability: int
    prepares: level            # rest | level | book
    from: wizard               # whose spell list the picks come from
    slots: { 3: { 1: 2 }, 4: { 1: 3 } }       # printed table, by class level
    prepared: { 3: 3, 4: 4 }                  # printed table, cap by class level
    cantripsKnown: { 3: 3, 10: 4 }            # printed table
  levels:
    - level: 3
      nodes:
        - { id: subclass_snake_case.l3.feature_name, kind: feature, ref: subclass_feature_entity }
    - level: 9
      nodes:
        - { id: subclass_snake_case.l9.feature_name, kind: feature, ref: other_feature }

- id: subclass_feature_entity      # one `kind: feature` per printed feature
  kind: feature
  name: Printed Feature
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
  uses: { max: 1, reset: long_rest }   # only if it has a counter
```

`of:` is enough — never edit the SRD list. Node ids are global, no pack prefix,
`<subclass>.<level>.<what>`, and never duplicate an existing one.

### A `casting:` block is not enough

`casting:` gives the slot table and the prepared cap. **Spells only reach the sheet
through `grant`/`choice` nodes.** Add one `grant` at every level where the printed
prepared count rises, with `count` equal to the increment and a spell filter; the
counts must sum to the printed level-20 figure:

```yaml
- id: subclass_snake_case.l3.prepared
  kind: grant
  count: 3
  from: { category: spell, class: wizard, level: { min: 1, max: 1 } }
  label: Prepared spells
- id: subclass_snake_case.l4.prepared
  kind: grant
  count: 1
  from: { category: spell, class: wizard, level: { min: 1, max: 1 } }
  label: Prepared spells
```

Cantrips are the same with `level: 0`. To require **one specific** spell plus free picks,
use two nodes: a `kind: list` with `items: [mage_hand]` and a `grant count: 1` from it,
plus a second grant `count: 2` from `{ category: spell, class: wizard, level: 0 }`. A
single multi-pick grant cannot require one of its picks.

**The checker does not test a subclass.** `--sample` derives every class at level 3 with
no subclass picked, so a subclass file is load-checked only — its nodes, features,
`effects` and `casting` are never exercised. After the YAML, open the app, create a
character on the 2024PHB pack, take the subclass, and read the sheet/spellbook.

## Skeleton: spell

```yaml
- id: spell_snake_case
  kind: spell
  name: Printed Name
  level: 1                     # 0 = cantrip; drives every level filter
  school: evocation
  classes: [wizard, sorcerer]  # bare class ids; a spell with none is invisible
  activation: action           # action | bonus | reaction | minute | hour …
  castingTime: Action
  range: 60 feet
  components: { v: true, s: true, m: "a bit of fleece" }
  duration: { unit: instant }  # instant | minute | hour | day | …
  concentration: false
  save: { ability: dex }       # only for a save spell; the DC comes from the sheet
  damage: { dice: 3d6, type: fire }   # or heal: { dice: 2d8, addModifier: true }
  source: private
  license: LicenseRef-Proprietary
  entries:
    - >-
      Printed text.
    - { label: Using a Higher-Level Spell Slot, text: Printed upcast text. }
```

## Skeleton: background / species

```yaml
- id: origin_snake_case
  kind: background             # or species
  name: Printed Name
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Printed text.
  feat: printed_feat_id        # printed metadata; the engine does not read it
  effects:
    skills: [insight, perception]
  nodes:                       # the +2/+1 question; skip for species with no choice
    - id: origin_snake_case.l1.ability
      kind: either
      label: Ability Scores
      options:
        - id: two_one
          label: +2 / +1
          nodes:
            - id: plus2
              kind: choice
              label: Ability +2
              count: 1
              from: { category: ability }
              apply: { to: ability, amount: 2, max: 20 }
            - id: plus1
              kind: choice
              label: Ability +1
              count: 1
              from: { category: ability }
              apply: { to: ability, amount: 1, max: 20 }
```

A species uses `size: medium|small`, `speed: 30`, `traits: [{ name, text }]`, and
`effects` for senses/resistances.

---

## Complete samples (shapes — replace every value, do not add these ids)

These load as written, but they are **examples, not content**. Replace `id`, `name`,
description, numbers and every value with the printed entity. Never add a `lantern_*` or
`sample_*` entity to the pack.

**Feat** — the shape to copy for a feat with one question:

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
  uses: { max: 1, reset: long_rest }
  nodes:
    - id: ability
      kind: choice
      label: Ability increased by 1
      count: 1
      from: { category: ability }
      apply: { to: ability, amount: 1, max: 20 }
```

**Item** — the shape to copy for a magic weapon:

```yaml
- id: lantern_blade
  kind: item
  name: Lantern Blade
  extends: longsword
  type: weapon
  attunement: true
  source: private
  license: LicenseRef-Proprietary
  description: >-
    A longsword whose fuller holds a thread of pale fire.
  effects:
    modifiers:
      - { scope: attack, kind: flat, value: 1, label: Lantern Blade }
      - { scope: damage, kind: flat, value: 1, label: Lantern Blade }
  value: { gp: 400 }
```

**Subclass core** — the smallest loadable casting subclass (add the remaining levels,
features and grants the same way):

```yaml
- id: sample_trickster
  kind: subclass
  of: rogue
  name: Sample Trickster
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Sample text.
  casting:
    progression: third
    ability: int
    prepares: level
    from: wizard
    slots: { 3: { 1: 2 } }
    prepared: { 3: 3 }
  levels:
    - level: 3
      nodes:
        - id: sample_trickster.l3.spellcasting
          kind: feature
          ref: sample_trickster_spellcasting
        - id: sample_trickster.l3.cantrips
          kind: grant
          count: 3
          from: { category: spell, class: wizard, level: 0 }
          label: Cantrips

- id: sample_trickster_spellcasting
  kind: feature
  name: Spellcasting
  source: private
  license: LicenseRef-Proprietary
  description: >-
    Sample text.
```

## Node cheat sheet

| node kind | asks | notes |
|---|---|---|
| `feature` | nothing | never pending; carries `ref:` to a feature entity |
| `subclass` | choose a subclass | `from: <list>` optional if the subclass declares `of:` |
| `choice` | choose from a pool | `count` defaults to 1 |
| `grant` | choose from a category or list | same mechanics as choice, used for granted picks |
| `either` | pick a branch, then answer inside | ≥2 options, each with `node:` or `nodes:`; no nested either |

`from` forms:

```yaml
from: some_list                                  # a kind: list entity
from: { category: spell, class: wizard, level: { max: 1 } }
from: { category: ability }                      # built-ins: ability, skill, damage
from: { category: item, type: weapon }
from: { category: feat, featCategory: [origin, general] }
from: { category: skill, of: [insight, perception] }
from: { category: ability, exclude: plus2 }      # what a sibling branch took
```

Only these filter keys exist: `class`, `type`, `weaponClass`, `featCategory`, `level`,
`of`, `exclude`. Anything else is ignored silently.

`apply` targets: `ability` (`amount` or `amounts`, `max`), `expertise` (doubles an
existing proficiency only), `save`, `spell` (picks become known spells), `resistance`.

`requires`: `{ level: 4 }`, `{ node: <id>, has: <option> }`, or
`{ anyAbility: { of: [str, dex], min: 13 } }`.

`count` is how many picks finish the node. Two nodes drawing the same vocabulary share
one uniqueness pool; an `apply` node is its own pool.

## Effects cheat sheet

```yaml
effects:
  abilityBonus: { str: 1 }
  abilityCap: { str: 20 }
  ac: 1
  speed: 5
  speedWhen: { amount: 10, unless: heavy_armour }   # unless: heavy_armour | armoured
  speeds: { fly: 30, climb: walk }
  hpPerLevel: 2
  skills: [stealth]
  proficiencies: { weapons: [martial:light], armour: [light], tools: ["Thieves' Tools"] }
  resistances: [fire]        # immunities / vulnerabilities likewise; `all` covers every type
  senses: { darkvision: 60, truesight: 30, darkvisionBonus: 30 }
  carrySizeUp: 1
  modifiers:
    - { scope: attack, kind: flat, value: 1, label: Printed Name }
    - { scope: damage, kind: dice, dice: 1d6, label: Printed Name }
    - { scope: attack, kind: advantage, condition: printed condition }
```

`modifiers` scopes: `attack`, `damage`, `initiative`, `ac`, `heal`, `save:<ability>`,
`check:<skill>`. Kinds: `flat`, `dice`, `advantage`, `disadvantage`.
Any other effect key warns and does nothing.

---

## Hard rules

- Content only. Never read or edit code, the app, the tests, or `packs\srd-5.2.1\`.
- Never copy this pack into `MGDMT\packs\` and never run publish/release.
- Every entity: `id` (no colon), `kind`, `name`, `source: private`, `license`.
- Do not invent a key. Do not invent a number: render the page.
- Do not delete `content\subclass_rogue_arcane_trickster.yaml` or anything in `refs\`.
- Unknown effect keys and ignored filter keys are silent; a broken `ref` or duplicate
  node id refuses to load with the file named.

## Arcane Trickster — ported, not yet verified

`content\subclass_rogue_arcane_trickster.yaml` now has the subclass, five features
(including Spellcasting), the `casting` tables and eleven `grant` nodes. Two things
remain: the cantrip grant only says “one must be Mage Hand” in its **label** — no node
forces it, so use the two-node pattern above if you finish this; and nobody has opened
the subclass in the app yet. **Do not delete or rewrite the file**; fix those two
things, or port something else and leave it alone.
