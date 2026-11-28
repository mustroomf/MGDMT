# Importing a book — the pack format, written for whoever (or whatever) is authoring the YAML

This is the reference for taking a printed book — a module, a supplement, a
homebrew document — and turning its content into files this app loads. It is
written for a language model doing the import, so it states the truth in the
shape the loader enforces it rather than in the shape a rulebook reads.

Read §11 before you write anything. The format has two failure modes and only
one of them is loud.

Everything here is checkable. `node dev/check-content.mjs --sample` is the
verdict, and §13 is a complete pack that passes it.

---

## 0. What you are actually doing

Content is **data, never code**. `engine/` holds zero entities: it reads whatever
packs are installed and derives a sheet from them. An import therefore adds
files and changes nothing else — no JavaScript, no CSS, no build step, no
migration.

Three rules that decide most questions:

1. **Character documents store ids, never numbers.** A save holds
   `picks['fighter.l1.fighting_style'] = ['defense']`, not `+1 AC`. So an id you
   write is a permanent API name: renaming it later orphans somebody's choice.
2. **The loader fails loudly.** A dangling `ref`, a missing `source`, a duplicate
   node id — a load error, with the file named. There is no agent in the loop
   later, so anything checkable is checked at load.
3. **The engine has a fixed vocabulary.** Effects it does not recognise are
   *not* an error: they are skipped with a warning and the number silently does
   not exist. §11 is the list of things that go quiet.

---

## 1. Where the files go

```
packs/
  srd-5.2.1/                       ← the SRD; the numbers authority
  my-book/
    manifest.json
    content/
      spells.yaml
      subclass_my_thing.yaml
      …
```

**`manifest.files` is generated, not remembered.** The app reads exactly that list
(there is no way to enumerate a folder over `fetch`), and a file nobody names simply
does not exist — silently. So after adding or renaming a YAML:

```sh
node dev/manifest.mjs packs/my-book      # rewrites files: from the directory
```

Your order is kept, files that name nothing are dropped, new ones are appended
alphabetically, and every other key in the manifest is untouched. `dev/check-content.mjs`
reports both directions of drift — a YAML under `content/` that `files:` does not name,
and a `files:` entry with no file behind it — so a forgotten file fails loudly instead of
not existing.

**A pack is a directory with a `manifest.json`. That is the whole registration.** No
list to add it to: `dev/load.js` scans the directory, `dev/serve.mjs` synthesises
`packs/index.json` when the browser asks for it, and `desktop/stage.mjs` writes that
file into a staged folder (a browser cannot list an HTTP directory, so the file still
has to exist *at the moment the window opens* — it is generated, never edited). Drop
the folder in and reload.

### A pack you own, that must not enter the repository

A licensed subclass out of a book you bought belongs on your machine, not in a commit
and not in a release zip. Put it **outside the repository** and point the dev server at
it:

```sh
mkdir -p ~/dnd-packs/my-guild/content     # the pack lives here, nowhere else
# …write ~/dnd-packs/my-guild/manifest.json + content/…

PACKS_EXTRA=~/dnd-packs node dev/serve.mjs
# PowerShell, where the drive-letter colon is not a separator:
# $env:PACKS_EXTRA="$HOME\dnd-packs"; node dev/serve.mjs
```

That is the whole setup. No `.gitignore` line, nothing untracked in the repo,
`/packs/index.json` is generated from both roots, and the create screen lists the pack
beside the SRD. The repository's own pack wins a name collision, so a local pack can
never shadow the SRD.

Entities in such a pack declare the one provenance that is not a distribution claim:

```yaml
source: private            # any licence string, or none: it is never distributed
license: LicenseRef-Proprietary
```

`private` skips the licence lookup **and nothing else**: ids, node ids, `rarity`, `casting`
and every other load-time check run exactly as they do for shipped content. (Until b81 it
returned from validation early, which also skipped the id — so a private file with more
than one entity kept only the last one, and any subclass with a level node failed on
"duplicate choice node id … defined in 'undefined'".)

**It cannot leak.** `desktop/stage.mjs` refuses to stage a folder containing
`source: private`, so a pack dropped into `packs/` by mistake stops the publish with
the file's name instead of shipping inside `MGDMT-bNN.zip`. `PACKS_EXTRA` is a dev
affordance — the shipped window serves one folder and cannot read a second — so a
character built under such a pack opens where the pack does, i.e. in the repository's
dev server. Keep the variable in your shell profile.

`packs/my-book/manifest.json` — every key below is read; the first six are
**required** or the load fails:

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
    "content/spells.yaml",
    "content/subclass_my_thing.yaml"
  ]
}
```

| key | rule |
|---|---|
| `id` | **must equal the directory name.** `pack 'x' manifest declares id 'y'` is a load error |
| `name` | what the Library screen shows |
| `version` | free string |
| `ruleset` | one of `5.1`, `5.2.1`, `5.5`. Use `5.2.1` unless the book really is another edition |
| `license` | your licence for *this pack's* files. Each entity declares its own too (§3) |
| `requires` | pack ids that must load first. Missing dependency, or a cycle, is a load error |
| `loadPriority` | **lower loads earlier.** Later wins a name collision, so a supplement is `10` against the SRD's `0` |
| `files` | every YAML file to read, relative to the pack directory |

**The sharpest edge in this section:** the app reads `files`, not the directory
listing. A `.yaml` you add but forget to list is invisible — it is not an error,
the content simply does not exist, and the app behaves exactly as if you had
never written it. Add the file, add the line.

Paths inside `files` may nest (`content/spells.yaml`); the loader joins them
under the pack id.

---

## 2. The YAML dialect

`engine/yaml.js` is a **subset parser written for this project**, not a YAML
library. It is deliberately small, and it refuses what it does not implement
rather than guessing. Author within this:

| supported | |
|---|---|
| block mappings and block sequences | the normal indentation-based forms |
| flow sequences and maps | `[a, b]`, `{ to: ability, amount: 2 }` |
| block scalars | `\|` and `\|-` (keep newlines), `>` (fold) |
| quotes | `'single'` and `"double"` |
| comments | `# …` to end of line, on its own line or after a value |
| scalars | `true` / `false` / `null` / integers / floats / strings |
| one document | a mapping (one entity) or a sequence (many) at top level |

| rejected — a load error, never a silent misread | |
|---|---|
| tabs for indentation | `tabs are not allowed for indentation` |
| anchors, aliases, merge keys | `&a`, `*a`, `<<:` |
| tags | `!!str`, `!Custom` |
| multiple documents | `---` between entities |
| complex keys | `? key` |
| duplicate keys in one mapping | `duplicate key 'x'` |
| multi-line **plain** scalars | `unexpected indentation after a scalar` — a value that runs onto the next line needs `>-` or `\|` |

Practical notes, learned the hard way:

- **A file may hold one entity or a list of them.** A sequence at the top level
  is the normal shape for a content file; `- id: …` begins each entity. A single
  mapping is also fine.
- **Indentation must be consistent.** Two spaces per level is the house style.
  An interpolating generator that emits `source: original` at column 0 inside a
  sequence item produces `unexpected indentation` — the error names the line.
- Prose is the bulk of a book, so `>` and `|` matter: use `>-` for a paragraph
  you want joined, `|` when line breaks are meaningful (a stat block).

---

## 3. The entity envelope

Every entity, whatever its `kind`:

```yaml
- id: pale_light            # required, unique inside the pack, NO colon
  kind: spell               # required, from the list in §4
  name: Pale Light          # required in practice (see below)
  source: original          # required, from the provenance allowlist
  license: CC-BY-4.0        # required, must be allowed for that source
```

- `id` must **not** be namespaced. The loader adds the pack prefix, and
  `id: my-book:pale_light` is a load error. The resulting namespaced key is
  `my-book:pale_light`.
- `name` is not validated but is what every screen prints; an entity without one
  shows its id.
- Anything else in the envelope is **preserved and ignored**: unknown fields are
  spread onto the entity, never stripped. That is how the pack carries `note`,
  `edition`, `page`, `attunement` prose — and why a misspelled key is silently
  useless instead of an error.

**Provenance is checked per entity, not per pack** (§9 of the proposal). A pack
does not launder what it contains, so a book can mix its own material with
reprinted SRD material and each entity keeps its own line:

```js
SOURCE_ALLOWLIST = {
  'srd-5.2.1': ['CC-BY-4.0'],
  'srd-5.1':   ['CC-BY-4.0'],
  'original':  ['CC0-1.0', 'MIT', 'CC-BY-4.0'],
  'fixture':   ['CC0-1.0'],
}
```

`source: original` + `license: MIT` is the pair to use for your own writing.
Anything off the allowlist is a load error, by design: the tool is meant to be
distributable without a licensing question.

Two envelope fields that *are* read:

| field | effect |
|---|---|
| `deprecated: true` | hidden from every picker (`content.list()` filters it). Kept so an old save still resolves. Use it when a book replaces something, not to hide work in progress |
| `edition: '5.1'` | **not read by any code.** Documentation for humans; pair it with `deprecated` if the point is "this is the old printing" |

---

## 4. What a book usually adds, and whether it is reachable

Nineteen kinds exist. Reachability is the column that decides your file layout,
because some kinds are offered automatically and some only through a list that
belongs to somebody else's pack (§10).

| kind | what it is | how it reaches the player | list dependency |
|---|---|---|---|
| `spell` | a spell | every node asking `category: spell`, filtered by `class` / `level` | none |
| `feat` | a feat | nodes asking `category: feat`, filtered by `featCategory` | none |
| `item` | weapon, armour, gear, consumable | `category: item` picks, the inventory's add list | none |
| `species` | ancestry | `content.list('species')` on the create screen | none |
| `background` | background | `content.list('background')` on the create screen | none |
| `class` | a whole class | `content.list('class')` on the create screen | none — a class brings its own lists |
| `subclass` | a subclass | the **class's** `kind: subclass` node, via a list | **yes** |
| `invocation` | Eldritch Invocation | the Warlock's node, via `eldritch_invocations` | **yes** |
| `maneuver` | Battle Master manoeuvre | via `battlemaster_maneuvers` | **yes** |
| `metamagic` | Metamagic option | via `metamagic` | **yes** |
| `style` | Fighting Style | via `fighting_styles` | **yes** |
| `mastery` | Weapon Mastery property | read off the *weapon's* `mastery:` field, not offered directly | none |
| `feature` | a named class feature | referenced by a `kind: feature` node's `ref:` | none |
| `lineage` | elf/dragonblood sub-lineage | via `species_lineages` / `elf_lineages` lists | **yes** |
| `ancestry` | dragonborn ancestry | via `dragonborn_ancestries` | **yes** |
| `action` | a standard action (Dash, Hide …) | the actions screen, listed wholesale | none |
| `rules` | a shared table (multiclass slots) | found by `table: multiclass_slots`, not by id | none |
| `list` | a vocabulary | referenced by `from: <id>` | — |
| `prose` | a reusable prose block | `extends` target only | none |

So: spells, feats, items, species, backgrounds, classes and features are
drop-in. A book that adds a **subclass** or a new **invocation** needs one extra
step, and §10 says exactly which.

---

## 5. Per-kind reference

Only the keys the engine or the screens read are listed. `description`, `note`
and `summary` are free prose; the rest are structured.

**Two keys are read from a place you would not guess, and one is not read at all.**
Written down because each of them costs an afternoon otherwise:

| key | what happens |
|---|---|
| `subclass.effects` | **read**, but through the *pick*, not through the class: a subclass is a picked entity, and stage 4 absorbs every picked entity's `effects`. The class loop reads the subclass separately, for `proficiencies` and `unarmoredDefense` only. That is why the two look like one another in `engine/derive.js` and must not both absorb the block — a second `absorb` doubles every modifier the subclass declares. |
| `species.alwaysPrepared` | **not read.** Class tables and *picked* entities are the only sources of always-prepared spells; a species is not picked, so a table on it is silent. Put the spell on the species' `traits` (prose) or on a feature node. |
| `subclass.casting` | **read** — see §5.7. It was the key that did nothing for four builds, which is the reason that section exists. |

### 5.1 `spell`

```yaml
- id: pale_light
  kind: spell
  name: Pale Light
  level: 2                     # 0 = cantrip; drives slot cost and every level filter
  school: evocation
  classes: [wizard, sorcerer]  # who can learn it; what `from: {class: wizard}` matches
  activation: action           # action | bonus | reaction | minute | hour …
  castingTime: Action          # printed text; falls back to `activation`
  range: 60 feet               # printed text
  components: { v: true, s: true, m: "a sliver of greased glass" }
  duration: { unit: instant }  # unit | amount | upTo
  concentration: false
  save: { ability: dex }       # a save spell: the DC comes from the character
  damage: { dice: 3d6, type: radiant }
  heal: { dice: 2d8, addModifier: true }
  entries:
    - A cold white beam.
    - label: Using a Higher-Level Spell Slot
      text: The damage increases by 1d6 per slot level above 2.
  source: original
  license: CC-BY-4.0
```

| key | notes |
|---|---|
| `level` | **the number the whole magic system reads.** 0 is a cantrip. Absent ⇒ the spell is filtered out of every `level` filter |
| `classes` | array of bare class ids. A spell belongs to several; the filter asks "is the class being built in this list" |
| `school` | free string, display only. The eight SRD schools |
| `activation` | free string; `action` / `bonus` / `reaction` also pick a default casting time |
| `duration.unit` | `instant` · `until-dispelled` · `turn` · `round` · `minute` · `hour` · `day` · `special`. `minute` prints its turn count, `turn` prints its minute count |
| `save.ability` | one of `str dex con int wis cha`. Presence makes it a save spell; `save.dc` is **prose only** — the sheet computes the DC |
| `damage` / `heal` | `{ dice, type }` / `{ dice, addModifier }`. Displayed, not rolled |
| `entries` | array of paragraphs. A string is a paragraph; `{ label, text }` runs the label bold at the start of one (the standard shape for an upcast paragraph) |
| `description` | fallback body for spells not yet ported to `entries` |

### 5.2 `feat`

```yaml
- id: lantern_keeper
  kind: feat
  name: Lantern Keeper
  category: general              # origin | general | epic_boon
  description: >-
    …
  prerequisite: proficiency with a heavy weapon    # printed text, display only
  repeatable: false              # may the same character take it twice
  requires:                       # who may take it — see the three shapes below
    level: 4
    anyAbility: { of: [str, dex], min: 13 }
  effects:
    modifiers:
      - scope: save:wis
        kind: flat
        value: 1
        label: Lantern Keeper
  uses: { max: 1, reset: long_rest }
  nodes:                          # the feat asks its own questions
    - id: ability
      kind: choice
      label: Ability increased by 1
      count: 1
      from: { category: ability }
      apply: { to: ability, amount: 1, max: 20 }
  source: original
  license: CC-BY-4.0
```

`category` decides *where* the feat is offered: the Ability Score Improvement
node filters `[origin, general]`, so a feat with `epic_boon` will not appear
there — it appears at the level-19 node that asks for it. Use the printed
category, not a guess.

`nodes` is how a feat asks a question the player must answer ("choose a skill",
"choose an ability"). Each node's id becomes part of the save key
`<featNode>/<featId>/<nodeId>`, so clearing the feat clears the answers.

`uses` turns into a spendable resource on the sheet.

### 5.3 `item`

Two fields matter before anything else about a **magic** item, and both were added in
b78:

| field | meaning |
|---|---|
| `rarity` | one of `common uncommon rare very rare legendary artifact varies`, lower case. A misspelling is a load error, because rarity is what a table buys on |
| `charges` | `{ max: 3, regain: '1d3 at dawn' }` — `max` is a positive whole number, `regain` is prose. Spending a charge is the tracker's job (`T1`), so nothing here counts down yet |

`attunement: true` is the third, and **the three-item cap is a warning, not a refusal**
(operator's ruling, 2026-11-28): a fourth attuned item is worn, and the sheet says *"four
items are attuned — the rules allow three (…)"*. A table may break a rule; a sheet that
cannot record it is worse.

```yaml
- id: wand_of_things
  kind: item
  source: srd-5.2.1
  license: CC-BY-4.0
  name: Wand of Things
  type: wand
  slot: null
  rarity: uncommon
  attunement: true
  charges: { max: 3, regain: '1d3 at dawn' }
```


```yaml
- id: lantern_blade
  kind: item
  name: Lantern Blade
  extends: longsword            # copy a weapon, then say the difference
  type: weapon                  # weapon | armour | consumable | gear | ring | tool | cloak | ammunition
  weaponClass: martial_melee    # simple_melee | simple_ranged | martial_melee | martial_ranged
  damage: [{ dice: 1d8, type: slashing }]
  versatile: { dice: 1d10, type: slashing }
  properties: [light, finesse]   # ammunition | finesse | heavy | light | loading | range | reach | thrown | two-handed | versatile
  range: { normal: 20, long: 60 }
  mastery: sap                   # a `kind: mastery` id; inherited through extends
  slot: [main_hand, off_hand]    # or one slot, or a map
  attunement: true
  effects: { ac: 1 }
  use:                           # makes it consumable
    cost: object                 # the action it costs
    target: self
    effect:
      - { kind: heal, dice: 2d4, bonus: 2 }
  value: { gp: 400 }
  weight: 3
  note: Sheds bright light while drawn.
  description: >-
    A longsword whose fuller holds a thread of pale fire.
  source: original
  license: CC-BY-4.0
```

| key | notes |
|---|---|
| `extends` | deep merge against another item (bare id, or `pack:id`). **Mappings merge; lists and scalars are replaced** — a weapon's `damage` or `properties` is a whole statement, not a patch. Chains allowed; cycles are a load error |
| `type` / `weaponClass` | what `from: { category: item, type: weapon, weaponClass: martial_melee }` filters on. A weapon mastery grant asks `type: weapon` |
| `mastery` | a mastery **id**, not the property name. The mastery entity supplies `summary` and rule text |
| `effects` | `{ ac: 1 }` for armour/shield; `modifiers` for anything else |
| `use.effect[].kind` | `heal` (dice + optional bonus, clamped to max HP) or `condition` (an id added to the character) or `damage` (reported, not applied — there is no target) |
| `slot` | an item slot list; `misc` holds many, everything else one |

For a +1 weapon, the usual shape is `extends:` the mundane weapon plus
`modifiers` for `attack` and `damage`.

**The SRD's magic-item catalogue is generated, not hand-written.**
`dev/gen-magic-items.py` reads `refs/srd-columns.txt` pages 209–253 (the A–Z chapter) and
writes `packs/srd-5.2.1/content/items_magic.yaml` — 264 entries, one per printed thing,
with `+1/+2/+3` families split into their own items because a table picks one and the
rarity differs. Rarity, attunement, charges and the prose come straight off the page; the
only mechanics it writes are the flat `+N` of armour, shields, weapons and ammunition,
because that is the only rules text the printed *name* states and the registry reads.
Everything else stays prose — an imported item's `effects` are a deliberate second pass,
never a guess.

Two things worth knowing before editing it:

- **Run the generator, do not hand-edit.** Its header says so. If one item earns a real
  `effects` block, move that entry into `items.yaml` and the generator will leave it alone
  (it skips ids that file already defines — that is why a Potion of Healing heals).
- **No prices and mostly no weights.** The A–Z chapter prints neither. The inventory shows
  `—` for "unpriced" rather than `0 gp`, because zero is a price.
- **Five entries have been moved out by hand** (b80) because their whole printed rule is a
  number the registry reads: Cloak of Protection, Robe of Stars, Brooch of Shielding,
  Dwarven Plate, Luck Blade. They live in `items.yaml` with `effects`, and the generator
  skips them by id — that is the pattern for the next one. Anything whose rule needs a
  damage step, a choice or a timer stays prose, which is most of the catalogue on purpose:
  a wrong number on a sheet is worse than a sentence a DM reads.

### 5.4 `background`

```yaml
- id: lantern_sworn
  kind: background
  name: Lantern Sworn
  description: >-
    …
  feat: lantern_keeper          # printed metadata; not read by the engine
  tool: Lamplighter's Tools     # same
  equipment: "(A) … (B) 25 GP"  # printed text, shown as-is
  effects:
    skills: [insight, perception]
  nodes:                        # the +2/+1 question every 5.2.1 background asks
    - id: lantern_sworn.l1.ability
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
              from: { category: ability, exclude: plus2 }
              apply: { to: ability, amount: 1, max: 20 }
  source: original
  license: CC-BY-4.0
```

`exclude: plus2` is the reason the two picks cannot be the same ability; the
reference is a **sibling node id inside the same branch**, resolved to
`<parent>/<option>/plus2`. Copy this structure for any "two different things"
question: it is a filter, not a rule the player has to remember.

`effects.skills` is the only background field that reaches the sheet. The list of
skills is `engine/schema.js` `SKILLS` — `acrobatics animal_handling arcana
athletics deception history insight intimidation investigation medicine nature
perception performance persuasion religion sleight_of_hand stealth survival`.

### 5.5 `species`, `lineage`, `ancestry`

```yaml
- id: lanternfolk
  kind: species
  name: Lanternfolk
  size: medium                  # small | medium
  sizeChoice: [small, medium]   # printed metadata; not read
  speed: 30
  effects:
    senses: { darkvision: 60 }  # a grant: highest wins, never sums
    skills: [perception]
    hpPerLevel: 1
    speed: 5                    # a bonus: adds
  resources:
    - { id: lantern_glow, name: Lantern Glow, max: { 1: 2, 5: 3, 9: 4 }, reset: long_rest }
  traits:                       # prose the table reads; lands in the features list
    - name: Lantern Glow
      text: You can shed dim light from your skin for 1 minute.
  nodes:                        # a species may ask its own question at level 1
    - id: lanternfolk.l1.lineage
      kind: choice
      from: lanternfolk_lineages
      count: 1
      label: Lineage
  source: original
  license: CC-BY-4.0
```

`lineage` and `ancestry` are ordinary entities reached from a species node
through a list; they carry `effects`, `alwaysPrepared`, `description` and
nothing structural. An `ancestry` may also carry `breath: { shape, save }` and
`damageType`; those three are the **summary line** of the species action the
resource produces (`15 ft cone · DEX save · fire`), not the rule.

**The rule is the trait's `text`, and the join is by name.** A `resources[]` entry
and a `traits[]` entry with the same name are two renderings of one feature — the
counter and the rule — so the action row takes its body from the trait and a species
whose resource the traits never mention simply gets an empty body. That means a
homebrew "Frost Breath", or a 5.1 dragonborn, needs no engine change: name the
resource and the trait the same thing and the row reads.

### 5.6 `class`

A class is the only entity with tables, and they are all *read per level* — never
stored on the character:

```yaml
- id: lanternbearer
  kind: class
  name: Lanternbearer
  hitDie: 8
  primaryAbility: [wis]         # printed metadata; `primaryAny: true` for "X or Y"
  saves: [wis, cha]
  # Training, from the class table's Weapon/Tool/Armor-Proficiency rows. A bare
  # word is a category; `martial:<property>` means "martial weapons that have
  # that property". See §9.2.
  proficiencies:
    weapons: [simple, martial]
    armour: [light, medium, shield]
    tools: ["Herbalism Kit"]
  # "As a Multiclass Character": the short list a class hands over when it is
  # NOT the class you started in (see below). `skills: 1` means "one skill of
  # your choice", which the sheet prints as owed rather than picking for you.
  multiclassProficiencies:
    weapons: [martial]
    armour: [light, medium, shield]
    skills: 1
  attackCount: { 1: 1, 5: 2 }   # extra attacks, by class level
  speedBonus: { 2: 10 }         # a class that moves faster
  speedBonusWhen: unarmoured    # ...only while unarmoured (the Monk's table)
  unarmoredDefense: { ability: wis, shield: false }
  resources:
    - id: lantern_charge
      name: Lantern Charge
      max: { 1: 1, 3: 2, 9: 3 } # OR { flat: 1 } OR { mod: cha } OR { perLevel: 1 }
      reset: long_rest          # short_rest | long_rest
  casting:
    progression: full           # full | half | third | pact  (see the table)
    ability: wis
    prepares: level             # rest | level | book
    slotReset: long_rest
    slots: { 1: { 1: 2 }, 2: { 1: 3 }, 3: { 1: 4, 2: 2 } }   # [character level][slot level]
    cantripsKnown: { 1: 2, 4: 3 }
    prepared: { 1: 4, 2: 5, 3: 6 }                            # prepared cap by class level
  alwaysPrepared:               # a printed table: everything at or below the level is in force
    2: [shield_of_faith]
    5: [beacon_of_hope]
  levels:
    - level: 1
      nodes:
        - id: lanternbearer.l1.skills
          kind: grant
          from: { category: skill, of: [insight, perception, religion] }
          count: 2
          label: Skill proficiencies
        - id: lanternbearer.l1.style
          kind: choice
          from: fighting_styles
          count: 1
          label: Fighting Style
        - id: lanternbearer.l1.glare
          kind: feature
          ref: lantern_glare      # a `kind: feature` entity
    - level: 3
      nodes:
        - id: lanternbearer.l3.subclass
          kind: subclass
          from: lanternbearer_subclasses
          count: 1
          label: Lantern Path
  source: original
  license: CC-BY-4.0
```

| key | notes |
|---|---|
| `hitDie` | the number only (`8`), not `d8` |
| `saves` | the two abilities the class is proficient in |
| `attackCount` | `{ classLevel: attacks }`, read at the character's level in the class |
| `resources` | one spendable counter each. `max` takes `{ level: n }`, `{ flat }`, `{ mod: ability }`, `{ perLevel }`, or `{ min }`. `reset` is `short_rest` / `long_rest` |
| `casting.progression` | `full` / `half` / `third` / `pact`. `half` rounds **up**, `third` rounds **down**, `pact` keeps its own pool and does not join multiclass slot maths. Any other value is refused at load |
| `casting.prepares` | `rest` (prepare after a long rest), `level` (learn on level-up), `book` (a spellbook that may prepare a subset) |
| `casting.slots`, `cantripsKnown`, `prepared` | printed tables keyed by class level. Leave them out for a non-caster |
| `alwaysPrepared` | a list (every level) or a table (at or below the level). These are in the spellbook and are not offered again |
| `levels[].nodes` | the choice graph, §6. Nothing else in a class is a list of questions |

A class that is **not** the SRD classes appears on the create screen
automatically — `content.list('class')` is not filtered by pack.

**Multiclassing, and the list nobody reads until it matters.** SRD 5.2.1:
"When you gain your first level in a class other than your initial class, you
gain only some of the new class's starting proficiencies." That shorter list is
`multiclassProficiencies`, and it is read for every class after `classes[0]` —
so a one-level Fighter dip is light/medium/shield and Martial weapons, not Heavy
armour. Saving throws never come from a dip. The prerequisite ("a score of at
least 13 in the primary ability of the new class and your current classes") is
checked too, with `primaryAny: true` for the classes whose row prints "or".

### 5.7 `subclass`

```yaml
- id: pale_warden
  kind: subclass
  name: Pale Warden
  of: lanternbearer            # the bare class id it belongs to
  alwaysPrepared:
    3: [shield_of_faith]
  levels:
    - level: 3
      nodes:
        - id: pale_warden.l3.ward
          kind: feature
          ref: pale_ward
  source: original
  license: CC-BY-4.0
```

`of` is what makes the subclass belong to a class; without it the level lookups
fall back to total character level. `alwaysPrepared` here is the domain-spell
table (a printed table, `{ level: [ids] }`).

A subclass is offered through the **class's** `subclass` node and its list —
which is why §10 exists.

#### A subclass that casts

A subclass may carry `casting:`, at its top level, with the same keys a class uses
plus `from:` — the class whose **spell list** the prepared picks come from, which a
third-caster needs because its own class prints no list at all:

```yaml
- id: eldritch_knight
  kind: subclass
  of: fighter
  casting:
    progression: third        # floor(level / 3) toward the multiclass caster level
    ability: int
    prepares: level
    from: wizard              # whose list
    slots: { 3: { 1: 2 }, 5: { 1: 4, 2: 2 } }   # optional; the printed table
    prepared: { 3: 3, 4: 4 }                    # optional; the printed table
  levels: [ … ]
```

Three rules, all enforced:

1. **It may add casting, never replace it.** A class that already casts (Wizard)
   keeps its own block whatever archetype is chosen.
2. **It applies from the level that grants the subclass**, not before. A pick on a
   level-2 document is not a feature yet.
3. **`slots:` wins when written.** Omit it and the engine uses the rule's own
   arithmetic — the Multiclass Spellcaster row at `floor(level / 3)`. Write it when
   the book prints one, because the two disagree above level 6: a table-less
   third-caster at level 7 gets caster level 2 (three 1st-level slots), while a
   printed table usually says 4 first + 2 second.

Spells a subclass grants (`alwaysPrepared`, or a `feature` whose `ref:` carries
`effects`) belong to the **owning class's** bucket, not to the class the list was
borrowed from.

### 5.8 `list`

```yaml
- id: lanternbearer_subclasses
  kind: list
  name: Lantern Paths
  items: [pale_warden, shieldbearer]
  source: original
  license: CC-BY-4.0
```

`items` may be entity ids **or** invented literal option ids (a vocabulary that
is not entities — a Fighting Style list may name a style nobody has written up).
Only `category:` options are required to resolve to entities; list items are not.
Options from a list are used verbatim as the stored pick value.

### 5.9 `rules`

```yaml
- id: multiclass_slots
  kind: rules
  name: Multiclass Spellcaster
  table: multiclass_slots        # ← this is how it is found; the id does not matter
  slots: { 1: { 1: 2 }, 2: { 1: 3 } }
  source: original
  license: CC-BY-4.0
```

The multiclass slot table is looked up by `table:`, not by `id`. There is one per
install; a supplement that ships another overrides nothing unless it uses the
same `table` value and loads later.

### 5.10 kinds that are prose with an id

`feature`, `maneuver`, `invocation`, `metamagic`, `style`, `action`, `prose`,
`mastery` are entities whose job is to be *named, listed and read*:

```yaml
- id: lantern_glare
  kind: feature
  name: Lantern Glare
  description: "As a bonus action, …"     # what the sheet prints
  activation: bonus
  uses: { max: 1, reset: short_rest }
  source: original
  license: CC-BY-4.0
```

`feature` entities are reached only by a `kind: feature` node with `ref:`. The
others are reached through their lists, or (`mastery`) through a weapon's
`mastery:` field. `prose` exists to be an `extends` target so a weapon family can
share one description.

---

## 6. Choice nodes — the level-up graph

Five node kinds. A node is a question (or a statement that needs no answer), and
its `id` is the **key the answer is saved under**.

```js
NODE_KINDS = ['feature', 'subclass', 'either', 'choice', 'grant']
```

| kind | asks | pending? | notes |
|---|---|---|---|
| `feature` | nothing | **never** | carries `ref:` to a feature entity; `count` is 0 |
| `grant` | choose from a global category or a list | yes | a skill proficiency, a weapon mastery, a feat |
| `choice` | choose from a category or a list | yes | `count` defaults to 1 |
| `subclass` | choose a subclass | yes | `from:` is a list of subclass ids |
| `either` | choose a *branch*, then answer inside it | yes | at least two options; options may not nest another `either` |

The envelope of a node:

```yaml
- id: fighter.l1.skills        # required; GLOBALLY unique; no pack prefix
  kind: grant                 # required
  label: Skill proficiencies  # what the player reads
  count: 2                    # how many picks finish it (default 1)
  from: { … }                 # what may be picked (§7)
  apply: { … }                # what a pick *does* (§8)
  requires: { … }             # when the node appears at all
  group: weapon_mastery       # uniqueness pool by hand (§6.3)
  effects: { … }              # what the node itself grants (§9)
  ref: second_wind            # feature / subclass nodes only
```

### 6.1 Node ids are permanent and global

The id is the save key. Two consequences, both enforced:

- **Uniqueness is global**, across all packs and both within a class and across
  levels. `duplicate choice node id 'x' defined in 'a:c' and 'b:c'` is a load
  error, because two definitions would mean two meanings for one save key.
- **No pack prefix.** `picks` holds bare node ids so a pack rename cannot orphan
  a save.

House style, which nobody enforces but which keeps ids readable and collision-free:
`<class>.<level>.<what>` — `fighter.l4.asi`, `wizard.l3.subclass`,
`sorcerer.l2.font`. A feature entity's id is a plain name (`second_wind`).

### 6.2 `either` and the keys it derives

`either` is how the printed "either/or" is modelled: pick a branch, then answer
the questions in it.

```yaml
- id: fighter.l4.asi
  kind: either
  label: Ability Score Improvement
  options:
    - id: plus_two
      label: +2 to one ability
      node:
        kind: choice
        label: Ability +2
        from: { category: ability }
        count: 1
        apply: { to: ability, amount: 2, max: 20 }
    - id: feat
      label: Choose a feat
      node:
        kind: grant
        label: Feat
        from: { category: feat, featCategory: [origin, general] }
        count: 1
```

- `options` needs **at least two** entries; `either node 'x' needs at least two options`.
- Each option carries `node:` (one child) or `nodes:` (several). The single-child
  case keys the answer `<node>/<option>`; several children key each
  `<node>/<option>/<childId>`. One child keeps the plain key so existing saves
  keep reading.
- An `either` **option is not an entity**. It is a branch point: its pick value is
  the option id, and it never resolves through `content.get`.
- Nesting `either` inside `either` is refused. One level; put anything further
  inside a `choice`.

### 6.3 `count`, `group`, and uniqueness

`count` is how many picks complete the node; the last node in the graph decides
how it is asked. Uniqueness works per *vocabulary*: two nodes that draw on the
same option list share one pool, so the same feat cannot be taken twice by
accident.

- **`apply` nodes are their own pool.** An ASI at 4 and another at 8 may both
  raise Strength — a repeat across levels is legal, a repeat *inside* one node is
  not ("+1 to two abilities" is two different abilities).
- `group:` overrides the pool. The Fighter's Weapon Mastery uses
  `group: weapon_mastery` so the level-1 and level-4 grants do not hand out the
  same weapon twice.
- `from: { exclude: <sibling> }` removes what a sibling branch already took (§5.4).

### 6.4 `requires` — three shapes, one meaning

```yaml
requires: { node: fighter.l3.subclass, has: battlemaster }   # a pick elsewhere
requires: { level: 5 }                                       # a character-level prerequisite
requires: { anyAbility: { of: [str, dex], min: 13 } }         # an ability minimum
```

Sugar is allowed where unambiguous — `requires: { subclass: battlemaster }` is
rewritten at load to `{ node: <the class's subclass node>, has: battlemaster }`,
and fails loudly if the class declares no subclass node. Ability minimums are read
off the base scores plus species/background, never off the increase being taken at
the same level: a feat cannot qualify itself with the ASI that pays for it.

A node whose `requires` is unmet is not offered and does not need an answer — it
never becomes pending.

---

## 7. `from` — where the options come from

Two forms.

```yaml
from: fighting_styles                      # a `kind: list` entity
from: { category: spell, class: wizard, level: { max: 1 } }
```

### 7.1 The list form

`from: some_list` reads a `kind: list` entity's `items` **verbatim**. The values
become the stored picks, so a list of invented names is legal. A missing list is
a load error: `takes its options from list 'x', which no pack defines`.

### 7.2 The category form

`from: { category: X }` reads every entity of kind `X` across all packs — plus two
built-in vocabularies that are not entities:

| `category` | options |
|---|---|
| `ability` | `str dex con int wis cha` (built-in) |
| `skill` | the 18 skills in `engine/schema.js` (built-in) |
| any entity kind | that kind's bare ids, in pack order |

An **empty** category is a load error (`takes options from category 'x', which has
no entities`) — it catches a typo and a missing import equally well.

### 7.3 The filters

| key | applies to | meaning |
|---|---|---|
| `class: wizard` | spells | keeps only entities whose `classes` array contains it |
| `type: weapon` | items | matches `item.type`; an array matches any |
| `weaponClass: martial_melee` | items | matches `item.weaponClass`; an array matches any |
| `featCategory: [origin, general]` | feats | matches `feat.category` |
| `level: 1` | spells | exact spell level |
| `level: { max: 1 }` | spells | `max` / `min` / `exact`, any combination |
| `of: [int, wis, cha]` | **built-ins only** | narrows `ability` / `skill` to those ids |
| `exclude: plus2` | any | drops picks another branch already spent (§6.3) |

**These five filter keys are the entire list.** Anything else is *ignored
silently*: `from: { category: skill, school: abjuration }` loads without a
complaint and offers every skill. Nothing reports it — not load, not derive. If a
picker looks wrong, count the filters against this table before suspecting
anything else.

---

## 8. `apply` — what a pick does

A node with `apply` turns its picks into numbers. It is also why each such node
is its own uniqueness pool.

```yaml
apply: { to: ability, amount: 1, max: 20 }
apply: { to: ability, amounts: [2, 1] }      # the first pick gets 2, the second 1
apply: { to: expertise }                     # double a proficiency that exists
apply: { to: save }                          # proficiency in a save
apply: { to: spell }                         # the picks become known spells
```

| `to` | reads | effect |
|---|---|---|
| `ability` | `amount` (default 1) or `amounts` (per pick index), optional `max` | adds to the score; `max` caps the derived number, and `+2 / +1` is `amounts: [2, 1]` |
| `expertise` | — | doubles a proficiency **only if** it already exists; a double of nothing is nothing |
| `save` | — | adds a save proficiency (Resilient) |
| `spell` | — | the picks become spells the character knows without preparing them |

`amounts` is positional against the picks, so it is only meaningful with
`count: 2` and an ordered question. Anything else — `to: ac` — is a warning, not
an effect: `has an apply target 'ac' this version does not understand`.

---

## 9. `effects` — what an entity grants

The same block works on species, backgrounds, feats, items, classes and features.

```yaml
effects:
  abilityBonus: { str: 1 }
  abilityCap: { str: 20 }
  ac: 1
  speed: 5
  hpPerLevel: 2
  skills: [stealth]
  proficiencies: { weapons: [martial:light], armour: [light], tools: ["Thieves’ Tools"] }
  senses: { darkvision: 60, truesight: 30, darkvisionBonus: 30 }
  modifiers:
    - { scope: initiative, kind: flat, value: 5, label: Alert }
    - { scope: attack, kind: advantage, condition: "against a grappled creature" }
    - { scope: damage, kind: dice, dice: 1d6, label: Sneak Attack }
```

Thirteen keys. **Any other key is a warning and does nothing**:
`declares an effect key 'armorClass' this version does not understand`.

| key | stacking |
|---|---|
| `abilityBonus` | adds |
| `abilityCap` | the lowest cap wins |
| `ac` | adds, and is kept as labelled parts so the number can be explained |
| `speed` | adds |
| `speedWhen: { amount, unless }` | adds **only when** the condition holds; `unless` is `heavy_armour` or `armoured` (which includes a Shield) |
| `speeds: { fly, swim, climb }` | **highest wins**; a number is feet, the word `walk` means "equal to your Speed" and is resolved once every bonus is in |
| `hpPerLevel` | adds |
| `skills` | set union |
| `proficiencies` | set union per kind — see §9.2 |
| `resistances` / `immunities` / `vulnerabilities` | set union, one instance per type however many sources say it — see §9.3 |
| `senses.darkvision` / `senses.truesight` | **highest wins** — 120 feet replaces 60, it does not become 180 |
| `senses.darkvisionBonus` | adds, for "increases your darkvision by 30 feet" |
| `carrySizeUp` | adds; counts you one size larger on the Carrying Capacity table |
| `modifiers` | see below |

A `kind: feature` node absorbs the effects of the feature it `ref:`s, so a
feature can grant something once and both the class and any subclass that points
at it get it. `multiclassProficiencies` (see §5.6) is the reduced list a class
hands over when it is *not* the starting class.

### 9.1 `modifiers` — the roll registry

`scope` says *which roll*, `kind` says *how*:

```js
MODIFIER_SCOPES = [
  'attack', 'damage', 'initiative', 'ac', 'heal',
  'save:str', …, 'save:cha',
  'check:acrobatics', …, 'check:survival',
]
MODIFIER_KINDS = ['flat', 'dice', 'advantage', 'disadvantage']
```

| field | required for | meaning |
|---|---|---|
| `scope` | always | from the list above. Outside it ⇒ warning, ignored |
| `kind` | always | `flat` (a number), `dice` (rolled, printed), `advantage` / `disadvantage` (a marker) |
| `value` | `flat` | a number |
| `dice` | `dice` | a dice string (`1d6`) |
| `label` | — | what the explanation reads; defaults to the entity's name |
| `for` | — | a weapon slot, to make it weapon-specific |
| `condition` | — | printed beside the marker ("against a grappled creature") |

A **+1 to spell save DC is not expressible**: there is no `dc` scope, and an item
that declares one is warned about and does nothing. It used to be in this list, which
was worse than an omission — the entry loaded clean, so the modifier was accepted and
then silently never read. The same is true of any roll the registry has no scope for:
the sheet prints the label and not the number.

A `flat` modifier on `save:str` or `check:stealth` is **a number, and it moves the number
the sheet prints** — not just the row that explains it. That sounds obvious and was not:
until b80 the registry printed `save:str +1` while the save itself stayed the same, because
`derive` summed saves from ability and proficiency only. Both scopes now add
`flatExtra()`, and a test pins the invariant with a modifier present (the old one passed
only because the fixture carried none).

`advantage` and `disadvantage` are **marks, not arithmetic**. The sheet prints them in
the roll's explanation and the total never moves, because whether advantage applies is
a fact about the table (a prone target, a hidden rogue) and not about the character
sheet. When one roll has both, the row says so and the SRD resolves it — *"you are
considered to have neither"* — rather than the sheet adding a bonus for one and a
penalty for the other.

Adding a scope is an engine decision, not a content one: seventeen spellings of
`attack` written months apart is the failure this list prevents.

---

### 9.2 `proficiencies` — training, and what it changes

Four kinds, and they answer two different questions:

```yaml
effects:
  proficiencies:
    weapons: [simple, martial:light, longsword]   # category | category:property | id
    armour:  [light, medium, shield]              # light | medium | heavy | shield
    tools:   ["Thieves’ Tools", "Herbalism Kit"]  # free prose, printed as written
    languages: [common, dwarfish]                 # free prose
```

`weapons` entries are matched three ways, in this order:

| entry | covers |
|---|---|
| `simple` / `martial` | every weapon whose `weaponClass` starts with it (`simple_melee`, `martial_ranged`, …) |
| `martial:light`, `martial:finesse` | martial weapons **that have that property** — a Rogue's "Simple weapons and Martial weapons that have the Finesse or Light property" is two entries, one per property |
| `longsword` | that weapon, by id |

A class states its training at the top of its file; a species, feat, subclass or
node states it here under `effects`. Both land in the same place, so a Dwarf that
trains with a battleaxe and a Fighter that trains with all martial weapons need no
special case.

**Two consequences, both enforced:**

- **An untrained weapon gets no proficiency bonus.** It is still equipped, still
  rolls damage, and says `not proficient` in the action list.
- **An untrained shield gives no AC.** Untrained body armour marks every Strength
  and Dexterity check and save with a `disadvantage` modifier (`check:athletics`,
  `check:acrobatics`, `check:sleight_of_hand`, `check:stealth`, `save:str`,
  `save:dex`) and keeps a warning for the halves no scope can carry — attack rolls
  with those abilities, and the fact that you cannot cast spells (SRD 5.2.1, Armor
  Training). Attacks are left out on purpose: `attack` does not record which ability
  it uses, so marking it would also silence a bow or a spell.

Armour items need one field for this to work: `armorCategory: light|medium|heavy`.
An armour item without it is never "untrained", which is the right default for
homebrew gear.

### 9.3 `resistances`, `immunities`, `vulnerabilities` — the thirteen types

Damage is typed. The vocabulary is closed:

```
acid bludgeoning cold fire force lightning necrotic
piercing poison psychic radiant slashing thunder
```

...plus `all`, which several features use to mean every one of them. `damage` is
also a **builtin option category** (like `ability` and `skill`), so a feature can
ask which type you mean:

```yaml
- id: subclass.l6.affinity
  kind: choice
  label: Elemental Affinity — damage type
  from: { category: damage, of: [acid, cold, fire, lightning, poison] }
  count: 1
  apply: { to: resistance }
```

`apply.to: resistance` puts the pick in the same bucket a species fills, so a
chosen fire resistance and an inherited one are one fact. `of:` narrows the
category when the feature prints a shorter list than the thirteen. Anything
else is a warning and is dropped (`declares resistances 'sonic', which is not a
damage type`) rather than silently halving nothing.

```yaml
effects:
  resistances: [poison]        # Dwarven Resilience
  immunities: [fire]           # a Red Dragonborn's cousin
  vulnerabilities: [cold]      # nothing in the SRD has one; the shape exists
```

Two sources of the same resistance is **one** resistance (SRD 5.2.1, "No
Stacking"), so sets are used throughout. Where it lands: the sheet's Defences
block, and the Damage control's type menu, which applies the SRD's order —
resistance halves and rounds down, then vulnerability doubles, immunity is
nothing at all.

A feature whose resistance depends on a choice (`Elemental Affinity`, `Fiendish
Resilience`) still has it in prose: the vocabulary has no "choose a damage type"
option category yet, and inventing one for two features would be a shape with no
second user.

## 10. Overriding, extending, and the one sharp edge

Entities are namespaced `pack:id`; load order is `requires` (topological) →
`loadPriority` (lower first) → pack id. **A later pack replaces a matching id
wholesale** — there is no field-level merge across packs, because a half-merged
entity is worse than either version.

`extends:` is the in-pack (and cross-pack) merge, and it is a *deep* merge where
mappings merge and lists/scalars are replaced (§5.3).

### 10.1 What a second pack can and cannot do

| you want | verdict |
|---|---|
| add spells, feats, items, species, backgrounds, features, classes | ✅ a new pack; no other file needs touching |
| override a spell, feat, item, species… from the SRD | ✅ same bare `id`, higher `loadPriority`, whole entity |
| add a **subclass** to an existing class | ✅ declare `of: <class>` — §10.2 |
| add an **invocation / manoeuvre / fighting style / metamagic / epic boon** | ⚠️ §10.2 |
| add a **lineage / ancestry** to an existing species | ⚠️ §10.2 |
| change one node in an existing class | ❌ §10.3 |

### 10.2 The list edge, and the one step that fixes it

**A subclass says which class it belongs to, and that is enough.** `of: rogue` on a
`kind: subclass` entity puts it on the Rogue's archetype picker, wherever the pack that
writes it lives — the curated `list_rogue_subclasses` still comes first and still decides
what a chosen character saw, and everything declaring that class follows it. Nothing in
the SRD pack has to be edited, which is the point: a porter does content work, never a
logic step in somebody else's file.

`deprecated: true` still hides an archetype from new characters, list or no list.

Lists in general are read from **the pack that owns the node that names them**. A new
pack's `id: wizard_subclasses` creates `my-book:wizard_subclasses`, which the Wizard's
node never looks at — it asks its own pack first. That still matters for every other
kind, and for a pack that wants to *curate* rather than append.

Three patterns that work, in order of preference:

1. **Add the file to the pack that owns the class**, append it to that pack's
   `manifest.files`, and add the subclass id to the list's `items`. One file and
   one line; nothing else moves. Prefer this for a supplement to an SRD class.
2. **A new class with its own lists.** A homebrew class carries its own
   questions, so nothing collides and nothing has to be borrowed (§10.3).
3. **A namespaced reference**, `from: srd-5.2.1:fighting_styles`. Use it when
   *your* content wants to reuse somebody else's vocabulary — "this class may
   pick the SRD Fighting Styles" without copying the list. It resolves directly:

   ```yaml
   - id: lanternbearer.l1.style
     kind: choice
     from: srd-5.2.1:fighting_styles     # 4 options, no copy
     count: 1
     label: Fighting Style
   ```

**4. Redeclare the list, from your pack.** Declare `id: wizard_subclasses` in your own
pack, `extends:` the SRD one, and add your entry:

```yaml
- id: wizard_subclasses
  kind: list
  source: private            # see §1 — yours, never staged
  license: LicenseRef-Proprietary
  name: Wizard Subclasses
  extends: srd-5.2.1:wizard_subclasses
  items: [evoker, lamp_guild]
```

A **character built under your pack** is then offered the union, because the pack is
asked first for the list a node names (`content.scoped(pack).optionsFor`). A character
built under the SRD pack still sees only the SRD's entry — which is the point of
scoping, not a bug. This pattern needs no edit to a pack you do not own, which is why
it beats 1–3 for a private shelf.

What still does not work: copying the **class** to redirect it — node ids are global,
§10.3.

### 10.3 A class cannot be replaced

Node ids are global and a class is nothing but nodes, so a second copy of a class
fails on load:

```
duplicate choice node id 'fighter.l1.skills' defined in 'srd-5.2.1:fighter' and 'my-book:fighter'
```

That is deliberate — two definitions of a save key is exactly the ambiguity the
loader refuses — but it means "replace the Fighter" is not a thing a pack can do.
Either edit the pack that owns the class, or author a *new* class with its own
node ids.

### 10.3b `restEditable` — where a rest-time choice is edited

A node whose pick a rest can change says where the control belongs, and the app
renders a select for **any** node that names a place. No node id reaches the UI.

| value | where it appears | in the pack |
|---|---|---|
| `spellbook` | the spellbook, above the class list it rewrites | `land.l3.land` |
| `defences` | the sheet's Defences block, under the resistances | `fiend.l10.resilience` |

A third place is one line of YAML plus one call to `restChoiceLines` in that screen.

### 10.4 Copy a file and build on top

The operator's rule for modding this content (2026-11-27): **copy the SRD file into your
own pack and edit the copy.** What that means depends on the kind, and only one kind
bites.

| you copy | what to change | why it works |
|---|---|---|
| a spell, feat, item, species, background, feature, lineage | nothing but the fields you want | same bare `id` + a higher `loadPriority` replaces the SRD entity, whole; the file stays yours, so a `git pull` never touches it |
| a **class** | its `id` **and every node id** (`fighter.l1.skills` → `myfighter.l1.skills`) | node ids are global (§10.3); a verbatim copy fails on load, which is the loader refusing to have two answers to one question |
| a **subclass** | its `id`, plus a list of the same bare id that `extends:` the owning class's list and names yours (§10.2 pattern 4) | a character built under your pack is asked first for that list |

**A character inherits only from its own pack** — the pack it was created under, plus
whatever that pack `requires`. So an override reaches exactly the characters that
belong to the pack that made it, and never a character built on the SRD pack beside it.
That is what makes copying a file safe: before pack scoping, a higher `loadPriority`
would silently rewrite somebody else's character. The character's pack is `pack` in the
document (`docs/REF-DATA-MODEL.md` §1, addition 8); the creator asks which, once more than
one is installed.

---

## 11. When it refuses, and when it lies

**A field your kind does not declare is a warning, not an error.** Unknown keys are kept on
purpose — a pack may carry a field a later version reads — so the loader cannot refuse a
typo without also refusing a deliberate extension. What it can do is say so: every entity is
checked against the fields its `kind` declares (`ENTITY_FIELDS` in `engine/schema.js`), and a
key outside that list produces a warning that names the entity, the kind, the key and the
file. It appears in **three places**: the **Library tab** (Content warnings), the output of
`dev/check-content.mjs`, and `content.warnings` for anything that wants it.

Why it matters: `ration: rare` used to load perfectly — the item simply had no rarity, and
nothing anywhere said so. Spelling is exactly the thing a document cannot check and a
machine can.

To say "this key is deliberate, not a typo", name it `x_something` (or `x-something`). Those
are exempt; everything else is reported.

## 11. When it refuses, and when it lies

### 11.1 Load errors — the good kind

Every message names the file. Verbatim, because you will be pattern-matching them:

```
entity id 'pack:x' must not be namespaced; the loader adds the pack prefix (at p/a.yaml)
entity is missing a string id (at p/a.yaml)
entity 'x' is missing kind (at p/a.yaml)
provenance rejected: entity 'x' declares source 'undefined'; allowlist is srd-5.2.1, srd-5.1, original, fixture
provenance rejected: entity 'x' declares license 'GPL-3.0' but source 'original' only allows CC0-1.0, MIT, CC-BY-4.0
node 'x.y' has unknown kind 'pick'; expected feature, subclass, either, choice, grant
either node 'x' needs at least two options
either option 'x/a' must carry a nested node
either option 'x/a' nests another 'either'; use one level of either and put the branch inside a choice
duplicate choice node id 'same' defined in 'p:a' and 'p:o'; node ids are the save-file keys and must be globally unique
node 'x' references ref 'nope' which no pack defines
node 'x' takes its options from list 'missing_list', which no pack defines
node 'x' takes options from category 'invocation', which has no entities
node 'x' requires a 'subclass' but 'p:c' declares no 'subclass' node
entity 'x' extends unknown template 'nope'
'extends' cycle: p:a -> p:b -> p:a
pack 'p' has no manifest.json
pack 'p' manifest declares id 'q'; the directory name is the id
pack 'p' ruleset must be one of 5.1, 5.2.1, 5.5; got '5.0'
casting.progression on 'eldritch_knight' must be one of full, half, third, pact; got '3rd'
pack 'p' requires missing pack 'nope'
pack cycle: a -> b -> a
YAML p/a.yaml:12: tabs are not allowed for indentation
YAML p/a.yaml:7: duplicate key 'level'
```

### 11.2 The quiet ones — it lies by omission

These load clean, render, and do nothing. `node dev/check-content.mjs --sample`
is the only thing that finds them, and it only finds the first group:

| mistake | symptom | reported by |
|---|---|---|
| misspelled `effects` key | `declares an effect key 'armorClass' this version does not understand` | derive only |
| `modifiers[].scope` outside the vocabulary | `declares modifier scope 'atack' outside the vocabulary` | derive only |
| `modifiers[].kind` outside flat/dice/advantage | same shape | derive only |
| `apply.to` not one of four | `has an apply target 'ac' this version does not understand` | derive only |
| a filter key that is not one of the five | the picker offers everything | **nothing** |
| a YAML file missing from `manifest.files` | the content does not exist | **nothing** |
| entity field you invented | preserved and ignored | **nothing** |
| a list `items` entry that matches no entity | a pick that resolves to nothing, so it grants nothing | **nothing** — list items are allowed to be invented vocabulary, so this is undetectable by design |
| a `category:` pick whose value matches no entity | the pick grants nothing | derive: `pick 'x' on node 'y' does not resolve to any content entity` |

Warnings do not throw: they accumulate on `sheet.warnings` and derivation carries
on, because a missing +1 must not cost you the character sheet. Treat a non-empty
warning list as a failed import.

---

## 12. Verify, then believe it

```bash
node dev/check-content.mjs             # load errors — fast
node dev/check-content.mjs --sample    # + one level-3 character per class
node --test                            # the whole suite
```

A clean result on the shipped pack looks like this — **and if these numbers differ from
what your run prints, the run is right and this block is stale.** It is a snapshot, so
read it as shape, not as a target:

```
pack srd-5.2.1 · SRD 5.2.1 v0.1.0 · ruleset 5.2.1
795 entities across 1 pack(s)
  action 9 · ancestry 10 · background 4 · class 12 · feat 19 · feature 190 ·
  invocation 28 · item 61 · land 4 · lineage 14 · list 25 · maneuver 16 · mastery 8 ·
  metamagic 10 · prose 11 · rules 1 · species 10 · spell 339 · style 6 · subclass 14

derived 12/12 classes at level 3
  clean: fighter wizard rogue cleric barbarian bard druid monk paladin ranger sorcerer warlock
```

`--sample` derives a character from **every class** in every pack at level 3 with
no picks answered. That is not a playthrough; it is a check that each class's
tables and nodes can be walked — which is where a bad `slots` table, a dangling
`ref`, or an unknown effect key shows up as a warning instead of in someone's
game. It prints `warning(s)` and exits non-zero when it finds one.

To see the content in the app: `node dev/serve.mjs`, open
`http://127.0.0.1:8931/`, and hit the Library screen — installed packs, versions
and entity counts. Content is read-only there; the files are the interface.

---

## 13. A complete pack that loads

Four files, verbatim, checked with `node dev/check-content.mjs --sample`. It is a
book that adds two spells, one feat, one background and one magic weapon — the
four shapes most imports need.

`packs/book-of-the-pale-lantern/manifest.json`

```json
{
  "id": "book-of-the-pale-lantern",
  "name": "Book of the Pale Lantern",
  "version": "0.1.0",
  "ruleset": "5.2.1",
  "license": "CC-BY-4.0",
  "requires": ["srd-5.2.1"],
  "loadPriority": 10,
  "files": [
    "content/spells.yaml",
    "content/feat_lantern_keeper.yaml",
    "content/background_lantern_sworn.yaml",
    "content/item_lantern_blade.yaml"
  ]
}
```

`content/spells.yaml`

```yaml
# Spells are offered by every node that asks for `category: spell` and whose
# `class:` / `level:` filters this entity satisfies.
- id: lantern_glimmer
  kind: spell
  name: Lantern Glimmer
  level: 0
  school: evocation
  classes: [wizard, sorcerer]
  activation: action
  castingTime: Action
  range: 30 feet
  components: { v: true, s: true }
  duration: { unit: minute, amount: 1 }
  concentration: false
  source: original
  license: CC-BY-4.0
  entries:
    - >-
      A mote of pale light appears in your palm. It sheds dim light in a 10-foot
      radius, moves where you point, and gutters out early if it enters magical
      darkness.

- id: pale_light
  kind: spell
  name: Pale Light
  level: 2
  school: evocation
  classes: [wizard, sorcerer]
  activation: action
  castingTime: Action
  range: 60 feet
  components: { v: true, s: true, m: "a sliver of greased glass" }
  duration: { unit: instant }
  concentration: false
  source: original
  license: CC-BY-4.0
  save: { ability: dex }
  damage: { dice: 3d6, type: radiant }
  entries:
    - >-
      A cold white beam. The target takes radiant damage and cannot take the Hide
      action until the end of your next turn.
    - label: Using a Higher-Level Spell Slot
      text: The damage increases by 1d6 for each slot level above 2.
```

`content/feat_lantern_keeper.yaml`

```yaml
- id: lantern_keeper
  kind: feat
  name: Lantern Keeper
  category: general
  source: original
  license: CC-BY-4.0
  description: >-
    You have learned to read by a light that no wind can put out. You gain the
    following benefits.
  effects:
    modifiers:
      - scope: save:wis
        kind: flat
        value: 1
        label: Lantern Keeper
  uses: { max: 1, reset: long_rest }
  nodes:
    - id: ability
      kind: choice
      label: Ability increased by 1
      count: 1
      from: { category: ability }
      apply: { to: ability, amount: 1, max: 20 }
```

`content/background_lantern_sworn.yaml`

```yaml
- id: lantern_sworn
  kind: background
  name: Lantern Sworn
  source: original
  license: CC-BY-4.0
  description: >-
    You served a shrine whose only relic was a lamp that never went out. You know
    how to keep a small light alive in a long night.
  feat: lantern_keeper
  tool: Lamplighter's Tools
  equipment: "(A) Lamplighter's Tools, a hooded lantern, 20 flasks of oil, a travel cloak (B) 25 GP"
  effects:
    skills: [insight, perception]
  nodes:
    - id: lantern_sworn.l1.ability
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
              from: { category: ability, exclude: plus2 }
              apply: { to: ability, amount: 1, max: 20 }
        - id: three_ones
          label: +1 / +1 / +1
          node:
            kind: choice
            label: Ability +1 ×3
            count: 3
            from: { category: ability }
            apply: { to: ability, amount: 1, max: 20 }
```

`content/item_lantern_blade.yaml`

```yaml
# `extends` copies a weapon already in the SRD pack, so damage dice, properties
# and mastery are inherited rather than restated.
- id: lantern_blade
  kind: item
  name: Lantern Blade
  extends: longsword
  type: weapon
  attunement: true
  source: original
  license: CC-BY-4.0
  note: Sheds bright light in a 20-foot radius while drawn.
  description: >-
    A longsword whose fuller holds a thread of pale fire. It is warm to the touch
    and does not cast a shadow.
  effects:
    modifiers:
      - scope: attack
        kind: flat
        value: 1
        label: Lantern Blade
      - scope: damage
        kind: flat
        value: 1
        label: Lantern Blade
  value: { gp: 400 }
```

Run the checker, and the two spells are offered to a Wizard or Sorcerer, the feat sits in the general feat
pool, the background appears on the create screen, and the sword's damage and
mastery come from the longsword it extends.

---

## 14. Checklist for an import

Work in this order; each step catches the previous one's mistakes.

1. **Decide the kind for every printed thing.** A "monster" has no kind — see §15.
   A "class feature" is usually a `feature` entity plus a `feature` node.
2. **Create the directory and its `manifest.json`.** Nothing else registers it —
   a directory with a manifest *is* a pack.
3. **One file per subject**, and every file listed in `manifest.files`.
4. **Every entity gets `id`, `kind`, `name`, `source`, `license`.**
5. **Every `ref`, `from` list and `requires` target exists** — the loader will
   say so.
6. **Node ids are `<class>.<level>.<what>`, globally unique, no prefix.**
7. **Count the filters.** If a `from` uses a key not in §7.3, delete it: it is
   doing nothing.
8. **Spell `level` and `classes` are filled in**, or the spell is invisible.
9. **No invented `effects` keys, no invented `modifiers` scopes.**
10. **`node dev/check-content.mjs --sample` is clean**, then `node --test`.
11. **Open the app and look**: the create screen for species/background/class, a
    level-up for the nodes, the spellbook for the spells, the inventory for the
    items. The checker proves it loads; only the screens prove it reads well.

---

## 15. What the engine cannot do (do not invent a key for it)

Honest limits, so an import does not quietly invent a format:

- **No monsters, NPC stat blocks, or encounter text.** There is no `monster`
  kind and no combat engine. A module's stat blocks have no home; the app is a
  character sheet and a notebook, not a VTT.
- **No adventure structure.** Rooms, maps, read-aloud text, chapter order: not
  modelled. `prose` is a reusable text block, not an adventure node.
- **No item charges, no per-item counters.** A consumable has `use` and a stack
  count. Anything with "3 charges, regains 1d3 at dawn" needs a `resources` entry
  on a class/species or a manual note.
- **No conditions engine.** `use.effect` may add a condition id to the character;
  nothing tracks its duration or its mechanical effect.
- **No `burrow`, and no arithmetic in a speed.** `speeds:` (§9) covers `fly`, `swim`
  and `climb` against `walk`, and a mode may be *equal to* your Speed — so the Thief's
  "Climb Speed equal to your Speed" is writable. "Half your Speed" is not: the only
  symbolic value is the bare word `walk`.
- **No target selection or damage application.** `damage` is printed, not rolled
  at anything; the sheet is a record, and the DM adjudicates.
- **No scope for a roll the registry lacks.** Adding one is an engine change
  (§9.1), and a content file that invents one is ignored with a warning.
- **No field-level merge across packs.** Whole entity or nothing (§10).

If a book needs one of these, the right move is a sentence in the entity's
`description` and a note to whoever maintains the engine — not a new key that
loads fine and does nothing.
