# Design — the Goobable Dungeon Tool

**What this file is for.** The whole design, in one place, so that a future agent
(or a future me with an empty context) can continue without re-deriving it from
the code and without re-arguing decisions the operator has already settled. If
this file and the code disagree, the code is the bug — except where a section is
marked *decided, not built yet*.

| | |
|---|---|
| build | `b59` (see `BUILD.txt` for the changelog, `app/build.js` for the stamp) |
| tests | 417, `node --test`, zero dependencies |
| feature checks | 46, `node dev/verify-features.mjs` |
| content | the SRD 5.2.1 as one pack in `packs/`; format and counts via `dev/check-content.mjs --sample` |
| spec authority | `refs/SRD_CC_v5.2.1.pdf`, read through `refs/srd.txt` / `refs/srd-columns.txt` |
| companions | `docs/engine/DATA-MODEL.md` (shapes), `docs/engine/COLOURS.md` (colour intent), `docs/engine/ROADMAP.md` (order of work), `docs/content/IMPORTING.md` (authoring content) |

---

## 0. What this is, and what it refuses to be

**It is** a D&D 5.2.1 character builder and sheet, plus (later) a *DM's notebook*
for running a table.

**It is not:**

- **not a VTT.** No grid, no tokens, no fog, no line of sight, no automatic
  hit resolution. The tool never decides whether something hits; it prints the
  arithmetic and tells the DM what to compare it against.
- **not a rules engine that adjudicates.** It derives what the printed rules say
  for a given character. Anything conditional ("if the target is prone…") is
  shown as a *condition*, never silently applied.
- **not a server.** Static files, `localStorage`, no accounts, no sync, no
  network calls at runtime.
- **not a framework project.** No React, no bundler, no TypeScript, no npm
  dependencies. One `<script type="module">` tree, one stylesheet.
- **not an authoring tool for its own content.** Content lives in YAML packs that
  a human (the operator) writes against the SRD. The UI never asks the DM to
  author a card, a monster, or a sequence.

The consequence worth stating out loud: **the tracker is a reading surface for
one DM, not a shared game state.** That is why it can be procedural, and why
"what happens" is decided by one click and confirmed once.

---

## 1. Non-negotiables

Each of these has been violated once and cost a rebuild. Treat them as law.

| Rule | Why | What breaking it looks like |
|---|---|---|
| **Derived numbers are never stored.** `derive(character, content) -> Sheet` is a pure function; the document holds choices only. | A stored total is a total that goes stale the moment a level, a feat or a spell changes. | A `sheet.ac` written back into `doc`, so unequipping armour leaves AC high. |
| **Derivation is additive and provenance-carrying.** Every bonus is a `{label, value}` part; the total is the sum. | The user must be able to ask "why +5?" and get an answer, not a number. | `toHit: prof + mod` with no parts — which is exactly the gap the roll registry exists to close. |
| **Unknown input fails loudly at load, never silently at runtime.** The loader validates shape, provenance, references and prerequisites. | A silently dropped key is a feature that "doesn't work" three sessions later with no error. | `absorb()` dropping an unknown `effects` key without a warning (to be fixed, see §5.4). |
| **The interface never uses a browser dialog.** Notices are an in-page overlay; explanations are the right-hand inspector or a cursor tooltip. | `window.confirm` blocks the event loop, cannot be styled, and breaks the visual grammar. | A `confirm()` anywhere in `app/`. |
| **The right bar is informational only.** Hover feeds it; nothing in it is clickable; it never re-renders the screen. | It is the place the DM/player reads, so it must not steal the cursor. | Buttons in `.detail`, or an inspector that rebuilds the list on `mousemove`. |
| **Unresolved is yellow (`--accent`).** Only unresolved state may use it. | One colour, one meaning. | `--accent` used as decoration, or a pending node styled in `--ink-faint`. |
| **Shape carries cost, colour reinforces it.** Action / bonus action / reaction are circle / triangle / diamond. | Colour alone fails for colour-blind readers and in bad light. | A new "quick action" that is only a colour. |
| **No meaning in colour alone.** | See above. | See `docs/engine/COLOURS.md` §9. |
| **Content is data, not code.** A new subclass is a YAML file; a new rule is a new *key* the engine reads. | Otherwise every subclass becomes a branch in `derive()`. | `if (classId === 'warlock')` inside a screen. |
| **The SRD is the authority.** Numbers come from `refs/srd.txt`, never from memory; printed tables in tests are the contract. | 5.2.1 differs from 5.1 in ways everyone misremembers. | A slot table typed from memory, then "corrected" twice. |
| **Nothing ships without running it.** `node --test`, `dev/verify-features.mjs`, a screenshot, a build bump. | "Looks right" has been wrong every time it was claimed without a run. | A build stamp that never moved. |

---

## 2. Layers, and where a change goes

```
packs/srd-5.2.1/content/*.yaml     content: classes, subclasses, species, feats, spells, items,
        │                        masteries, actions, prose templates, printed tables
        ▼
engine/packs.js                  load, inherit (`extends`), validate provenance, index by id
        ▼
doc (localStorage)               the character: choices only — classes, picks, items, prepared,
        │                        slotsSpent, prepared map, custom pools, notes
        ▼
engine/derive.js                 → Sheet: abilities, saves, skills, AC, HP, attacks, features,
   engine/magic.js                resources, masteries, spellcasting, warnings
   engine/vitals.js               the remainders: HP left, temp, spent pools, spent Hit Dice
   engine/equipment.js
        ▼
app/screens/*.js                 render the Sheet; push inspector entries on hover
```

**Where does a change go?** In this order:

1. **Can the SRD sentence be expressed with an existing key?** → content only, no code.
2. **Is it a new kind of thing?** (a new entity kind, a new printed table, a new
   clause) → new *key* + a validator + a test; engine knows the key, screens stay
   dumb.
3. **Is it presentation?** → screen or `app.css`; never `engine/`.
4. **Is it a new *choice*?** → a node in content with `requires`, plus a pick in
   the doc. Never a special case in `derive()`. And if the choice belongs to an
   *entity* (a feat asking which three skills), the entity declares `nodes` and
   the graph files them under the pick — the same path a species uses.

The engine has no knowledge of screens; screens have no arithmetic of their own.
A number that appears on screen and is not on the Sheet is a bug.

### File map (current)

| file | job |
|---|---|
| `engine/packs.js` | parse, resolve `extends`, validate, index, edition filter |
| `engine/schema.js` | character-document validator (throws `CharacterError` on bad input) |
| `engine/choices.js` | the choice graph: what is pending, what is legal, `applyPick` |
| `engine/derive.js` | the sheet: abilities → saves/skills → HP → AC → attacks → features → resources → casting |
| `engine/modifiers.js` | reading the roll registry: `entriesFor`, `totalOf`, `rowsFor`, `inlineSum`, `markersFor` |
| `engine/magic.js` | prepared pools, multiclass slots, pact pool, casting |
| `engine/vitals.js` | what is *left*: damage, healing, temp HP, pool spending, Hit Dice, the two rests |
| `engine/equipment.js` | slots, weapon properties from data, encumbrance |
| `engine/actions.js` | the action list (generic + species + class) for the spellbook's read-only column |
| `app/shell.js` | top bar, screen switch, inspector mount, overlay, tooltip |
| `app/store.js` | save/load/archive, `DATA_VERSION` gate |
| `app/platform.js` | storage, ids, clock |
| `app/create.js` | creator state machine |
| `app/screens/*` | home, new, build, leveling, character, spellbook, inventory, library, dev |
| `app/ui.js` | `createInspector`, `createOverlay`, `createTooltip` |
| `app/components.js` | `panel`, `section`, `chip`, `row`, `portrait`, `tabs`, `icon` |
| `packs/<id>/**` | content, as YAML. The format is `docs/content/IMPORTING.md`; `dev/check-content.mjs` loads every pack and derives a character from each class |

---

## 3. Derivation rules

- **Pure.** Same doc + same content ⇒ same sheet. No `Date.now()`, no storage
  reads, no randomness inside `derive()`.
- **Additive.** Effects accumulate into one `effects` object; totals are summed at
  the end so ordering cannot matter.
  - Two *grants* of the same sense take the max (darkvision 60 + 60 = 60).
  - An *increase* stacks ("darkvision increases by 60" → 120). The two are
    separate fields on purpose (`senses.darkvision` vs `senses.darkvisionBonus`).
- **Two stacking axes.** Ability bonuses stack; ability *caps* take the min of
  caps and apply after every bonus (`raw` vs `score` vs `capped` are all on the
  sheet so the UI can explain a clamped 20).
- **Spare levels render but buy nothing.** `character.level` is the budget;
  `sheet.level` counts placed class levels. `level` must equal the sum of class
  levels, or validation fails.
- **Warnings beat silence.** Missing species, unknown skill, unknown effect key →
  a line in `sheet.warnings`, surfaced in the dev screen. Never a silent skip.
- **Nothing is written back.** Not to the doc, not to content.
  - **One deliberate exception:** `doc.hp.max`. The SRD lets a table take the fixed
    number or roll its own, so the sheet shows the derived total as an editable
    field; a typed-in value wins, `sheet.hpMaxDerived` still reports what it
    replaced, and clearing the field hands the number back. A human decision about
    a human's dice is the only thing allowed to override a derivation.

---

## 4. The interface grammar

The visual target is Baldur's Gate 3's density with none of its decoration: flat
mid-grey surfaces, hard black edges, no gradients, no rounded cards floating in
space, no box around a box.

- **Shapes live outside boxes.** A cost glyph (circle/triangle/diamond) sits
  *beside* the label, never inside a pill. A row is a row, not a card.
- **Frames are edges, not borders.** `--edge` 2px on chrome, `--line` 1px on
  structure. Nothing gets a drop shadow.
- **Type:** Inter (vendored, OFL), four sizes only — title, body, label, micro.
  Labels are uppercase, faint, letterspaced. Numbers are tabular.
- **Top bar buttons are frameless** — text and glyph, hover raises the surface,
  no outline until focused.
- **The right bar is the inspector** (`createInspector`): kicker, title, chips,
  stat lines, prose, stat table. Hover drives it. It is the only place a
  description is allowed to be long.
- **Overlays are in-page** (`createOverlay`): scrim + centred card, `role="dialog"`,
  scroll-locked, `Esc` closes. Browser dialogs are banned (§1).
- **Scrollbars are hidden, never disabled.** A panel that needs to scroll still
  scrolls (wheel, trackpad, keyboard, `scrollTop`), but the bar is not drawn:
  `scrollbar-width: none` plus a zero-width webkit rule on `.panel`, `.status`
  and `.devjson`. A grey strip down an inset panel breaks the flat surface, and
  the affordance is not needed — the content is visibly cut at the edge.
- **Tooltips are cursor-anchored** (`createTooltip`) for things whose answer
  belongs where the eye already is — traits, and the "why this number" row list.
- **States:** unresolved = `--accent` yellow + the shape of its cost; satisfied =
  ink; disabled = `--ink-faint` with a *reason* printed, never a greyed mystery.
- **Colour:** `docs/engine/COLOURS.md` is normative. In short — surfaces carry no
  meaning; action economy is shape + colour; red is hit points and nothing else;
  effects get teal (heal) / element / amber (buff) / purple (harm) in that order
  of precedence.

---

## 5. The roll registry — `sheet.modifiers` (shipped in b44)

The keystone of everything after Step 1. One derived list of *everything that
changes a roll*, which the notebook's cards read and which feats write into.

### 5.1 Shape

```js
sheet.modifiers = [
  { scope: 'attack',        label: 'Strength',  kind: 'flat', value: 3, source: 'ability:str' },
  { scope: 'attack',        label: 'Proficiency', kind: 'flat', value: 2, source: 'class:fighter' },
  { scope: 'damage',        label: 'Strength',  kind: 'flat', value: 3, source: 'ability:str' },
  { scope: 'save:str',      label: 'Proficiency', kind: 'flat', value: 2, source: 'class:fighter' },
  { scope: 'check:stealth', label: 'Proficiency', kind: 'flat', value: 2, source: 'background:criminal' },
  { scope: 'attack',        label: 'Vex',       kind: 'advantage', source: 'mastery:vex',
    condition: 'against the target you hit last turn' },
  { scope: 'attack',        label: 'Bless',     kind: 'dice', dice: '1d4', source: 'spell:bless' },
]
```

### 5.2 Rules that keep it from rotting

1. **`scope` is a closed vocabulary**: `attack`, `damage`, `save:<ability>`,
   `check:<skill>`, `initiative`, `ac`, `dc`, `heal`. Adding a scope is an engine
   decision, documented here first. No `attackRoll`, no `atk`.
2. **Every entry carries `source`** — an entity id where one exists
   (`spell:bless`, `mastery:vex`, `feat:grappler`, `ability:str`, `class:rogue`).
   This is what lets a card say *why* a number is +5 instead of just +5. It is the
   "leave their mark" the operator asked for.
3. **`kind` is one of three.** `flat` and `dice` change the number. `advantage`
   changes **nothing** — it exists so a card can print the label in the place
   where advantage/disadvantage would apply (§6.4).
4. **Anything conditional carries `condition` as text.** The card prints it as a
   note. The engine never evaluates it — "if the target is prone" is the DM's
   call, not the tool's.

### 5.3 Who writes, who reads

- **Writers:** `derive()` for the structural ones (ability, proficiency, AC base,
  spell DC); `effects` blocks in content for feats/features/items; the mastery
  table for advantage markers.
- **Readers:** screens that explain a number (the tooltip row list), and the
  notebook's cards, which query by scope at click time so a card can never be
  stale.
- **Never:** stored on the document. It is a projection of the sheet.

### 5.4 What shipping it changed (b44)

- `deriveAttacks()` used to return `toHit: prof + mod` — the one place on the sheet
  that could not explain itself. It is now `{ total, parts }`, and the parts are
  the registry entries for that slot.
- **`for` is per equipment slot.** Two weapons are two attack rolls; a single
  global `attack` sum would double-count. `attack`/`damage` entries therefore carry
  `for: 'main_hand'` (etc.), and a consumer filters by slot.
- `computeAc()` returns `{ value, parts }` now, so armour, shield, DEX and a
  style's +1 are each named instead of summed into a mystery.
- `absorb()` **warns** on an unknown `effects` key. A typo in a feat used to do
  nothing, silently, which is the worst failure mode a feat can have.
- Entities may declare `effects.modifiers: [...]` — the channel N2 (feats) writes
  into. Scope and kind are validated at absorb time, so bad content speaks up.
- `dc` and `heal` are in the vocabulary but not emitted yet: nothing reads them
  until the notebook's cards exist.

---

## 6. The notebook — session tracker (decided, not built; see §6.9 for the gap)

The operator's framing, verbatim: *"the right tab stays there, the pop up is
standalone… the entire thing darkens and then there's these cards that shows you
what to do from left to right and stays there until u hit confirm."*

### 6.1 It is a notebook, not a VTT

The DM clicks an action; the tool prints **the procedure** for that action as
cards; the DM reads them, rolls real dice, and confirms. The tool never rolls,
never compares, never applies damage on its own.

### 6.2 Cards are procedural

Verbatim: *"Definitely fucking procedural no way anyone is authoring that by
hand."* Not only the numbers — **the sentences are generated**, from one template
per card kind; the action only supplies slots. A `note` card is the single
exception: its prose comes from the content pack.

### 6.3 The sequence is an overlay, not a panel

- Clicking an action dims the **whole app**.
- Cards lay out **left → right**, one purpose each.
- They **stay** until `Confirm`. Nothing is committed before confirm.
- The right-hand inspector stays mounted behind the scrim (it is not replaced by
  the overlay, and it does not change to follow the cards).
- Because it is modal it owns the keyboard: `Enter` = confirm, `Esc` = cancel.

### 6.4 Advantage is marked, not computed

Verbatim: *"we don't actually need to do that since the DM handles all of it.
Maybe add an indication 'here is where disadvantage and advantage is applied'."*

So the roll card reserves a labelled slot:

```
① HIT        d20 +5        STR +3 · Proficiency +2
             ⟨ advantage / disadvantage applies here — roll two d20, keep the
               better / worse. DM's call ⟩
```

`kind: 'advantage'` entries in the registry (§5) fill that slot with a label and
its condition. The total is untouched.

### 6.5 Every hit card names what to check on the target

Verbatim: *"there's a text explaining what of the target to check to see if it
does hit."*

| card | generated text |
|---|---|
| weapon / spell attack | "Roll d20 + {total} ({parts}). If the total is at least the target's **AC**, it hits." |
| saving throw | "The target rolls d20 + its **{ability}** modifier (plus proficiency if proficient) against DC {dc}. On a failure: {effect}." |
| damage | "{dice} + {mod} {type}" — one clause per damage entry, each labelled with its source |
| heal / misc | "Regains {dice} + {mod} hit points." / the content pack's one-line note |

The point is that the DM is never asked to remember *what* to compare.

### 6.6 Accounting happens on the click

Verbatim: *"the action costing happens at the click, the pop ups are irrelevant to
action economy."* So the action/bonus/reaction is spent when the action is
clicked, before the cards appear, and the cards themselves cost nothing. Undo is a
session concern (§6.8), not a card concern.

### 6.7 The spellbook stays read-only

Verbatim: *"Nothing in spellbook should be interactable except for preparing spells
for classes that can actively change their prepared spells."*

Audited and currently compliant — the only interactive things are `+` (open
prepared pool), `×` (unprepare), an empty slot (same as `+`), and the picker
options. `prepares: 'level'` classes (Bard, Sorcerer, Warlock) are locked with a
sentence saying when they may swap. Action rows are hover-only. **Do not add
"cast" buttons here.** Casting belongs to the notebook, and the spellbook is the
reference.

### 6.8 Sessions (the shape is fixed, the feature is not)

```ts
type Combatant = { instanceId, sourceId, overlay: { damageTaken, slotsSpent, resources, conditions } }
```

`slotsSpent`/`resources` are keyed by number/string → **JSON turns numeric keys
into strings**; `normalizeOverlay()` converts them on load. Pin this before the
tracker exists or it breaks after the first save/reload.

### 6.9 What "rescope" means

The operator has a "major rescoping for how the tracker works" still in their
head. Everything above is the settled part. Do not invent the session container,
the combatant list, or the round structure until that arrives.

---

## 7. Content rules

- **One pack, one manifest.** `packs/srd-5.2.1/manifest.json` declares the pack and
  lists its files. `buildContent(files)` takes any file list and validates
  manifests, identity, ordering and dependencies; **the browser** builds that list
  from `manifest.files` (`app/content-loader.js`), so a content file missing from
  the manifest is invisible in the app even though the Node tests still read it
  off disk. Add the file to the manifest. Every entity needs `source:` + `license:`,
  and the source must be on `SOURCE_ALLOWLIST` (`srd-5.2.1 → CC-BY-4.0`).
- **`id` is unnamespaced** and globally unique across kinds for the graph
  (`action_surge`, not `srd-5.2.1:action_surge`).
- **`extends:`** declares an entity on top of another. Plain objects deep-merge,
  arrays replace, `$base` records the parent. Resolved once, in the loader.
  Weapons use this so one prose edit fixes a family (`kind: prose` templates).
- **Prose is separate from rules text.** A description says what it looks like;
  property text is generated from the data (`weaponProperties()`), so it can never
  contradict the numbers. Never copy SRD rule text into a description by hand.
- **Numbers come from the printed table**, and the printed table is transcribed
  once into `refs/srd.txt` and once into a test array. Both are contracts.
- **`deprecated: true`** hides an entity behind the edition filter without
  deleting it (Hill Dwarf 5.1, Battle Master manoeuvres).
- **Choice nodes** are `feature | subclass | either | choice | grant`, with
  `picks: Record<nodeId, string[]>`, `requires: {node,has} | {subclass} | {level}
  | {level,anyAbility}`, and `group:` for vocabularies the engine singles out
  (`weapon_mastery`, `mystic_arcanum`).

---

## 8. Designs we rejected, and why

| Rejected | Why |
|---|---|
| Lift spell slots out of the engine and make them fully editable | "too much work" — the operator's own call, after proposing it. Instead: `character.pools` as an extension point, so homebrew action economy is data. |
| Author the notebook's cards by hand | Procedural was non-negotiable; authored cards rot the moment a number changes. |
| Compute advantage/disadvantage | The DM adjudicates; the tool would be wrong constantly and would look authoritative while being wrong. |
| `window.confirm` / `window.alert` | Breaks the grammar, blocks the loop. |
| Store the sheet | Stale totals; the whole `derive()` contract exists to prevent it. |
| Framework, bundler, TypeScript | Zero dependencies is a feature: the thing opens from a file server in ten years. |
| A VTT (grid, tokens, auto-hit) | Explicitly out of scope. The tracker is a notebook. |
| Colour-only status | Fails accessibility and bad projectors. |
| Special-casing a class in a screen | Every one of those becomes a bug when the next subclass arrives. |

---

## 9. How to work on this

1. **Load the skills.** `test-driven-development` before code,
   `verification-before-completion` before claiming done, `brainstorming` before
   designing.
2. **Answer first, preamble never.** Direct, no hedging, no "great question".
3. **Correct the operator's premise when it is wrong** — plainly, with the SRD
   page or the test output as evidence. They read the SRD themselves and prefer a
   correction to a silent workaround.
4. **Evidence, not adjectives.** A claim of "done" carries: `node --test` counts,
   `dev/verify-features.mjs` counts, a build stamp, a screenshot path.
5. **Bump the build** (`app/build.js` + `BUILD.txt`) on every deploy-shaped
   change, and add a `FEATURES` key.
6. **Deploy:** `node dev/serve.mjs` on `0.0.0.0:8931`, `no-store`, `/vN/` prefix
   stripped. Bump `N` per deploy. Kill the old process by pid from
   `ss -ltnp | grep 8931` — never `pkill -f serve.mjs`.
7. **Write tests on a prepared caster.** Every new fixture is a **Sorcerer or
   Wizard**, not a Fighter — long option lists, a numbered prepared list, granted
   spells beside picked ones and the folded ASI branch all appear on a caster, and
   the prepared list is where the subtle wrongness hides. A Fighter fixture proves
   that the mechanism runs; a caster fixture proves it reads right.
8. **Screenshots:** chrome-headless-shell with `--virtual-time-budget=9000`;
   temp harness pages at repo root must be added to `ALLOW` in `dev/serve.mjs`,
   and must import `./app/content-loader.js` (not `dev/load.js`) because content
   loading is async over `fetch`.
9. **Reply in the operator's language** (Chinese by default), keep identifiers and
   commands in English.

---

## 10. If you are picking this up cold

If you are a fresh agent on the operator's server, read `docs/engine/HANDOFF.md` first —
it has the absolute path, the commands, and the traps (the apostrophe in the
directory name, `pkill`, the exe rule) that nothing below covers.

Then read in this order: `BUILD.txt` → `docs/engine/ROADMAP.md` → this file → `docs/engine/DATA-MODEL.md`
→ `docs/engine/COLOURS.md` → `engine/derive.js` → the screen you are touching → the tests
for it. If what you are doing is **content** rather than code, `docs/content/IMPORTING.md`
is the whole pack format and needs none of the above. The tests are the contract; the printed arrays in
`tests/class-tables.test.js` are the SRD's own numbers and outrank your memory of
the rules.

Then run, before touching anything:

```
node --test                          # expect 430 pass / 0 fail
node dev/verify-features.mjs         # expect 46/46
node dev/check-content.mjs --sample  # every pack loads, every class derives
```
