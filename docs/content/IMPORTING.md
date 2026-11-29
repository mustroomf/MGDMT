# The pack format — the reference moved

> **This file is becoming the guide.** The two halves of it live in two homes now, because one
> 1590-line file doing four jobs is why §1 kept rotting:
>
> - **the reference** — every key, shape and limit, plus per-kind field tables generated from
>   the engine — is [`REF-PACK-FORMAT.md`](REF-PACK-FORMAT.md)
> - **the guide** — this file: where files go, what a book usually adds, verify-then-believe, a
>   complete pack, the checklist
>
> Sections below keep their numbers so old `§`-references still resolve. Anything that states a
> *shape* belongs in the reference; when you find one duplicated here, delete it and link.
>
> **Read in this order, not the numbering:** **§13** (a complete pack that loads — copy it,
> run the checker, then change one word and watch it fail), **§1** (where the files go),
> **§4** (what a book usually adds), **§14** (the checklist), **§12** (verify). §0 is the
> frame and can wait until after §13 has worked once.
>
> Every `§N` below that is not 0, 1, 4, 12, 13 or 14 refers to `REF-PACK-FORMAT.md`, and
> says so. If one does not say so, that is a bug in this file — fix it.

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
   not exist. §11 of the reference is the list of things that go quiet.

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

### A pack that must not enter the repository

Content you cannot redistribute — something you wrote, or something you are licensed to hold but not
to publish — belongs on your machine, not in a commit and not in a release zip. Put it **outside the
repository** and point the dev server at it:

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
| `license` | your licence for *this pack's* files. Each entity declares its own too (§3 of the reference) |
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

## 4. What a book usually adds, and whether it is reachable

Nineteen kinds exist. Reachability is the column that decides your file layout,
because some kinds are offered automatically and some only through a list that
belongs to somebody else's pack (§10 of the reference).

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
| `maneuver` | manoeuvre (5.1 content; the relics were removed in b83) | a `from` list you ship | yes, if you ship any |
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
step, and §10 of the reference says exactly which.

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
1040 entities across 1 pack(s)
  action 9 · ancestry 10 · background 4 · class 12 · feat 19 · feature 190 ·
  invocation 28 · item 325 · land 4 · lineage 14 · list 24 · mastery 8 ·
  metamagic 10 · prose 15 · rules 1 · species 10 · spell 339 · style 6 · subclass 12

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
book that adds two spells, one feat, one background and one magic weapon — the four
shapes most imports need.

**This is the one place in this file where shapes appear, and for one reason: it is the
smallest thing that runs end to end, and a guide with no working example is a document
you have to trust.** Every key in it has its home in the reference — for a single
minimal entity per kind rather than a whole book, §5.11 of the reference is the same
material executed 21 times by `tests/docs-examples.test.js`. Start there if you want one
entity; come back here when you want a pack.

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

1. **Decide the kind for every printed thing.** A "monster" has no kind — see §15 of the reference.
   A "class feature" is usually a `feature` entity plus a `feature` node.
2. **Create the directory and its `manifest.json`.** Nothing else registers it —
   a directory with a manifest *is* a pack.
3. **One file per subject**, and every file listed in `manifest.files`.
4. **Every entity gets `id`, `kind`, `name`, `source`, `license`.**
5. **Every `ref`, `from` list and `requires` target exists** — the loader will
   say so.
6. **Node ids are `<class>.<level>.<what>`, globally unique, no prefix.**
7. **Count the filters.** If a `from` uses a key not in §7.3 of the reference, delete it: it is
   doing nothing.
8. **Spell `level` and `classes` are filled in**, or the spell is invisible.
9. **No invented `effects` keys, no invented `modifiers` scopes.**
10. **`node dev/check-content.mjs --sample` is clean**, then `node --test`.
11. **Open the app and look**: the create screen for species/background/class, a
    level-up for the nodes, the spellbook for the spells, the inventory for the
    items. The checker proves it loads; only the screens prove it reads well.

---
