# Roadmap

**Status: b83 · 2026-11-28** — 614 tests green, `dev/verify-features.mjs` 46/46,
`dev/check-content.mjs --sample` clean (run it for the counts; this file states shapes, not totals).
Design rationale for everything below lives in `docs/engine/DESIGN.md`; shapes live in
`docs/engine/DATA-MODEL.md`. This file only decides **order** and **what "done" means**.

---

## Shipped

| # | Step | What landed | Verified by |
|---|---|---|---|
| 0 | **Engine** | `derive(character, content) -> Sheet` as a pure additive pipeline; the five-node choice graph (`feature/subclass/either/choice/grant`) with `requires`, uniqueness per vocabulary, subclass pruning; pack loader with `extends`, provenance allowlist, edition filter; character-document validator; spells, prepared pools, items and equipment slots | `tests/derive|choices|packs|schema|golden.test.js`, Fighter 1/11/20 golden numbers |
| 1a | **Shell** | Top bar + screens, save/load/archive with `DATA_VERSION 4` (installs before v4 archive instead of deleting), home grid, character sheet, right-hand hover inspector, in-page overlay, cursor tooltips | `screens-render`, `model`, verify 33/35/36 |
| 1b | **Creator & level-up** | 12 classes × 20 levels, 52 ASI nodes in three shapes (＋2/＋1＋1/feat), feat prerequisites, epic boons gated at 19, subclass choice, background/species/lineage, spare levels that render but buy nothing, origin-change pruning, per-class skill lists | `leveling`, `class-content`, `origin`, `multiplicity`, verify 37 |
| 1c | **Spells** | 339 spells; `full/half/pact` progression; Multiclass Spellcaster table read from `rules.yaml`; pact as a second pool (`pactSpent`); prepared spells per class (`doc.prepared` map, legacy array migrated on read); `prepares: rest|level|book`; Mystic Arcanum beside the pact list; `character.pools` for homebrew action economy | `multiclass`, `pools`, `prepared-per-class`, `magic`, verify 25–29 |
| 1d | **Items** | 39 printed weapons + armour/gear; `kind: prose` templates with `extends` so one edit fixes a family; property rule text **generated** from data (`weaponProperties`); mastery line that admits when it is not unlocked; `describeItem` prose → properties → mastery → numbers → weight | `items-prose`, `inventory-screen`, `mastery`, verify 38 |
| 1e | **Desktop exe** | `desktop/stage.mjs` decides what travels (the app, and nothing else); `src-tauri/` is the window — a `goobable` URI scheme answered by reading the folder the exe sits in, `no-store` on every response, no IPC, no fs, no shell. The app grew the three things a chrome-less window needs: reload keys, a boot failure that names the file and line, and one download path that cannot cancel itself | `stage`, `shell-keys`, `failure`, `download`, `serve.rs` (12 rust tests), `docs/engine/DESKTOP.md`'s checklist — the last two only on Windows |
| 1f | **Import docs** | `docs/content/IMPORTING.md` — the pack format as an API doc: entity kinds, the five node kinds and the save keys they derive, the five `from` filters, the four `apply` targets, eight `effects` keys, the modifier vocabulary, the accepted YAML subset, and two catalogues (loud errors / silent omissions). Plus `dev/check-content.mjs`, which loads every pack and derives a level-3 character from every class so a misspelled effect key has somewhere to fail — writing it found the bare-id/`extends` bug | `tests/check-content`, `tests/bare-lookup` |
| 1g | **Live sheet** | What is *left*, not just what the maximum is: `engine/vitals.js` — damage (temp HP first, floored at zero), healing, a typed total, temporary HP that replaces instead of stacking, pool spending, Hit Dice (`d6 + CON`, at least 1), and the two rests. A short rest returns `reset: short_rest` pools and Pact Magic; a long rest returns HP, slots, pact slots, every use and **half your total Hit Dice**. `hp.current` had been stored since the first schema and no screen had ever read it | `tests/vitals` (13), `dev/shots/b60-vitals.png` |
| 1h | **Proficiencies** | Weapon, armour, tool and language training as data: `proficiencies:` on a class, `effects: { proficiencies: }` everywhere else, one merge. `martial:<property>` entries so a Rogue's Finesse-or-Light sentence stays one rule. The attack bonus now needs training (it used to be added to every weapon), an untrained shield gives no AC, and untrained armour warns with the rule it breaks. All 12 classes entered from the SRD rows | `tests/proficiencies` (8), `screens-render`, `dev/shots/b62-proficiencies.png` |

| 1i | **Defences and damage types** | Resistance, Immunity and Vulnerability as data (and a `damage` option category, so Elemental Affinity's "choose one of those types" is a pick rather than a sentence): three `effects` keys over the thirteen types, sets so two instances are one instance (SRD, "No Stacking"), and a type menu on the Damage control that applies the printed order — resistance halves and rounds down, then vulnerability doubles, immunity is nothing. `all` covers every type. Dwarves, dragonborn ancestries and tiefling legacies entered from their table rows; a test keeps each ancestry's `damageType` and its `resistance` in step | `tests/defences` (12), `screens-render` |
| 1j | **Movement** | Four speed modes: `sheet.speeds` with `walk` resolved against the final walking total, so the Thief's "Climb Speed equal to your Speed" is a number. Speed bonuses that carry a condition finally carry it — Fast Movement and Roving need not-Heavy armour, and the Monk's table needs no armour and no Shield (it had been added in chain mail). The species is the base speed, not a bonus on 30: a Goliath walked 30 for three builds | `tests/movement` (14) |
| 1k | **Carrying capacity** | The Carrying Capacity table by size, drag at double, `overCapacity`, and Powerful Build's "one size larger". Printed on the inventory screen, where the only weight before it was per item | `tests/movement`, `screens-render` |
| 1l | **The rest of the sheet** | Saving throws, Initiative, passive Perception and the Hit Dice pool — all four derived since Step 0 and displayed nowhere. Plus alignment (Step 4), the higher-level starting-gold row, the multiclass prerequisite (13 in the primary ability, `primaryAny` for "or"), and the reduced multiclass proficiency list | `tests/documents` (7), `tests/multiclass-proficiencies` (8) |
| 1n | **Subclass casting** | A subclass may declare `casting:`, which was previously read by nothing; `progression` gains `third` at `floor(level/3)`, and an unknown value is now refused **at load** instead of being read as `full`. `from:` names whose spell list applies, so a spell prepared by a Fighter is attributed to the Fighter. Eldritch Knight was the first user, table-less on purpose — **removed in b83** with the other 5.1 relics, so the tests that exercise the floor rule now build their own third-caster fixture (`tests/helpers/third-caster-fixture.js`) | `tests/third-caster` (12) |
| 1m | **Two subclasses that stopped at 3** | Life Domain gained 6 and 17, Thief gained 9, 13 and 17 — before this a level-17 Cleric read exactly what a level-3 Cleric read. Steady Aim moved from the Thief to the Rogue, where the printed table puts it | `tests/subclass-levels` (5) |

**Content, by kind:** run `node dev/check-content.mjs` — it prints the live counts, and a
number pasted here would be wrong by the next commit. The shapes are what matter: every
printed spell, weapon, armour row, magic item, class and subclass in the SRD 5.2.1.

---

## Now — finish the unfinished features

Order is not arbitrary: **N1 is the surface N2 writes into and N3/NB read from.**
Nothing in this list touches the tracker.

### N1 · The roll registry (`sheet.modifiers`) — **shipped in b44**

The one derived list of everything that changes a roll. Design and shape:
`docs/engine/DESIGN.md` §5.

**Files:** `engine/derive.js` (emit, `absorb()` warnings), `engine/magic.js` (DC
entries), `engine/equipment.js` (mastery advantage markers), `docs/engine/DATA-MODEL.md`.

**Acceptance**
- Every flat `attack` / `damage` / `save:<ability>` / `check:<skill>` / `initiative`
  / `ac` / `dc` entry sums to exactly the number already on the sheet. *The
  registry may not invent a new total.*
- Every entry has a `source`. A test enumerates the sheet and fails on a bare
  string.
- `kind: 'advantage'` and `kind: 'dice'` never change a flat total.
- `condition` is text and is never evaluated.
- An unknown key inside `effects` produces a **warning**, not a silent drop.

**Tests:** registry sums equal `toHit`/`saves`/`skills`/`initiative`/`ac`;
a dice entry adds no flat value; an advantage entry adds no flat value; a typo in
`effects` warns.

### N2 · Feats actually do something — **shipped in b45** (Magic Initiate deferred to N4)

Today most feats are prose. Everything that grants a number, a proficiency, a
spell, or a permanent marker must land in `effects` / the registry.

**Acceptance**
- Every entity in `feats.yaml` either carries machine-readable `effects` or is
  explicitly `proseOnly: true` with a reason. A test enumerates the file and fails
  otherwise — this is what stops the next feat from silently doing nothing.
- Named gaps closed: **Skilled** (3 skill choices), **Expertise** (proficiency
  doubles), **Grappler** (static parts + `condition` entries), **Epic Boons** (their
  static grants; conditional parts carry `condition`), **Tough** (already
  `hpPerLevel: 2` — keep). **Magic Initiate moved to N4**: its spells need the
  always-prepared pool, so it is `proseOnly` until then.
- A feat that needs an in-game choice the sheet cannot know (Grappler's grapple
  option) still shows *something* on the sheet: the conditional entry, not a
  pretence of a flat bonus.

**Tests:** Skilled grants 3 skills at prof; Expertise doubles exactly one; a
Magic Initiate character can cast its granted spell; every feat is
machine-readable or declared prose-only.

### N3 · Every number can explain itself — **shipped in b47**

`toHit` is the only remaining bare number. The cards need the arithmetic in
printed order, and so does the player.

**Acceptance**
- `attacks[].toHit` becomes `{ total, parts }` (the operator-facing shape stays a
  number through a `fmt()` helper).
- Damage carries `parts` too, one clause per source, so a magic weapon reads
  "+1d6 fire *(flametongue)*".
- Saves, skills, initiative and AC expose `parts` (the registry supplies them).
- The tooltip row list and the item card both consume `parts` — no second
  arithmetic path.

**Tests:** a Fighter 5 with a +1 weapon shows `proficiency`, `ability`, `weapon`
parts summing to the total; breaking one part changes the total by that amount.

### N4 · Always-prepared spells and granted casts — **shipped in b47**

**Acceptance** *(all met in b47)*
- A subclass may declare `alwaysPrepared: { 3: [spellId…], 5: […] }` — they appear
  in the class's prepared bucket, **do not count against the cap**, and cannot be
  unprepared. Warlock *Fiend Spells* is the first user; Ranger (*Hunter's Mark*),
  Paladin (*Divine Smite*, *Find Steed*) and Magic Initiate use the same field.
- Ranger's free *Hunter's Mark* casts become a resource counter (they are not
  slots), reset on long rest.
- A test proves the cap ignores them and the `×` control is absent for them.

### N4b · The rest of the printed subclass tables

Same mechanism as N4, pure content. `alwaysPrepared` with a level table, one
subclass file at a time, numbers read from `refs/srd.txt`:

| subclass | printed table | SRD |
|---|---|---|
| `life` (Cleric) | Domain Spells from Cleric level 3 | **done b52** |
| `devotion` (Paladin) | Oath Spells from Paladin level 3 | **done b52** |
| `draconic` (Sorcerer) | Draconic Spells from Sorcerer level 3 | **done b52** |
| `land` (Druid) | Circle Spells, by land choice (four lists) | **done b65** — four `land` entities, picker in the spellbook |

`fiend` (b47) was the template; the three above follow it exactly.

**How the rest-time choice is handled — decided 2026-11-26, shipped in b65.** The
control lives **in the spellbook**, on the list it rewrites, not on the leveling tab
where a build-time subclass pick lives:

> `Circle of the Land — land type   [ Temperate ▾ ]   editable on a long rest`

Content says where the control goes, with one flag on the node —
`restEditable: spellbook` — and the screen renders a select for **any** node that
carries it. No node id in the UI, and the next rest-time choice costs one line of
YAML. The land itself is a `kind: land` entity carrying `alwaysPrepared` and
`of: druid`, so "the spells listed for your Druid level and lower" is the ordinary
table reader rather than a special case; the four tables are transcribed from
`refs/srd.txt:2788`.

Warlock **Fiendish Resilience** ("choose a damage type after a short or long rest")
is the same shape — **shipped in b76** with the second value of the same flag:
`restEditable: defences`. Its consequences land on the Defences block, so that is
where the control is; both readers are one shared component
(`app/rest-choice.js`), which is why the second one cost a YAML node and two lines
in a screen. The type is a `choice` with `apply: { to: resistance }`, so the
resistance is derived rather than printed — the same path Draconic Bloodline uses.

Still prose, and honestly so: **Nature's Ward** (level 10) grants Resistance to a
type depending on the current land. That is a *level-gated effect on a picked
entity*, which `effects` has no shape for — a level gate would be a new key on the
effect pipeline, and one feature is not enough to justify it yet.

### N5 · Loose ends (small, each independent)

| item | acceptance |
|---|---|
| ~~Multiclass armour/weapon/tool proficiencies~~ **done in b63** | the reduced "As a Multiclass Character" list is read for every class after the first; saves stay starting-class-only; the free skill is printed as owed rather than picked |
| ~~`hpMode: 'rolled'` entry UI~~ **done in b46** | fixed points stay the default; the sheet's maximum is editable, so a table that rolled types its own total (`doc.hp.max`, derived value still shown, one click to clear) |
| ~~Eldritch Knight `casting` block~~ **done in b64; the entity removed in b83** | `casting:` is live (`third`, `int`, `from: wizard`). Its `slots:` / `prepared:` / `cantripsKnown:` are 5.1 printed tables and `refs/` holds only the 5.2.1 SRD, so the multiclass fallback was in force and EK sat `deprecated` — then b83 deleted it outright, because a deprecated entity still owns its node ids and a 2024 pack needs `eldritch_knight.l3.*` for its own version. The tables are 5.1 print and **5.1 is out of scope by the operator's ruling (2026-11-28)**, so this is closed rather than owed |
| ~~Per-mode speeds~~ **done in b63** | `sheet.speeds` has all four, `walk` in an effect resolves against the final total, and conditional bonuses (`speedWhen`) are honoured |
| ~~Magic-item effects: the entries whose whole rule is a number~~ **first pass in b80** | 264 catalogue entries are prose; the five whose printed rule is a flat number moved into `items.yaml` with real `effects` (Cloak of Protection, Robe of Stars, Brooch of Shielding, Dwarven Plate, Luck Blade). The rest need a damage step, a choice or a timer, so they stay prose |
| ~~Armour and gear prose~~ **done in b76** | 13 armour rows from the table, four prose families, gear gets the SRD's own sentences |
| ~~**Pack scoping** — a character inherits only from its own pack~~ **done in b72** | `content.scoped(pack)` (own pack + its `requires`), `derive` applies it before validation, `character.pack` in the document, and the creator asks which pack when more than one is installed. Without it a second pack's `loadPriority` silently rewrote somebody else's character |
| ~~Background `+1 / +1 / +1` auto-fill~~ **done in b65** | a choice whose eligible options exactly fill its count is not a question: `fillChoices` fills it instead of leaving three boxes that can only be ticked one way. `+2 / +1` over the same three abilities stays open, because it still is one |

**Definition of done for any row above:** `node --test` green (count only goes
up) · `dev/verify-features.mjs` green with a check added for the new behaviour ·
`BUILD.txt` + `app/build.js` bumped with a `FEATURES` key · screenshot in
`dev/shots/` · `docs/engine/DATA-MODEL.md` updated if a shape changed · deployed to
`/vN/` with `N` bumped.

---

---

> **N6 was action economy, and it is `T1` now.** Spending an action, a bonus action or
> a reaction is something only a session needs, so it moved to the tracker's list
> below. The gap in this numbering is deliberate: renumbering N7–N11 would break
> every reference in `docs/`, the room log and the commit history for no gain.

---

### N7 · UI pass — **shipped in b66**

| change | why |
|---|---|
| HP: one expression field instead of amount + Damage/Heal | `12+12` is how a table says two hits; the sign is the intent, and two buttons were one character of information |
| Every `.btn` is square | a pill reads as a chip or a toggle; only true circles stay round (level dial, AC badge, portrait, end-turn) |
| The class picker is a grid of tiles | a `<select>` hides that you are choosing between a Barbarian and a Wizard |

**Still open, and it is one line of markup:** the class tiles want the drawn icons.
The tile already has the slot — replace `<span class="classtile__mark">` with an
`<img>` pointing at `assets/classes/<id>.png` when the art exists. Marks are
distinct per class today (`classMarks` in `app/screens/new.js`), so nothing
collides in the meantime.

---

### N8 · Inventory and cards — **shipped in b68**

| change | why |
|---|---|
| Hover card beside the row, after 200 ms | the inspector is a fixed panel, so a long list scrolls the answer away from the row |
| `−` / `+` on every item row | `use · action` existed only on usable items, so every other row was write-only |
| An **Add Item** row + dialog (existing / create) | the inventory is the table's record; it has to accept what the table invents |
| `customItems[]` on the document, `custom:` ids, one resolver | a pack is licensed shipped data, so invented gear cannot be an entity — and without a resolver it would vanish from weight and equip |
| A price on every item, `priceOf` with a 0 fallback | no blank price cells; the printed prices stay the docs pass's job |

**The exe's own file server:** `serve.rs` answers `/packs/index.json` by listing `packs/`
on every request (12 Rust tests), so a folder that gains a pack needs no regenerate and a
fresh clone needs no file. The committed copy (`node dev/packs-index.mjs`, tested) stays
for plain static servers. Between b73 and b80 the exe could only read the file, so a
clone without one opened to a 404.

**Still owed, and not mine to do:** the class tiles want their drawn icons
(`assets/classes/<id>.png`) — twelve images, drawn by hand. The code side exists (the tile
falls back to a monogram when the file is missing), so this is an art task, not a roadmap
row. Item prices are no longer owed: the A–Z chapter prints none, and the inventory says
`—` rather than `0 gp` since b79.

**Two open items that need the operator, not work:** the 5.1 feats still shipping
`deprecated` (`great_weapon_master`, `toughness`, `lucky`, `resilient`, `sentinel`, the two
`magic_initiate_*` halves) and `hill_dwarf` — they hold *entity* ids, so nothing 2024 is
blocked, but a pack that wants `great_weapon_master` under that name needs them gone (b83
did the same for the 5.1 subclasses, which held *node* ids and did block). And the 2024 PHB
pack itself, which is additive by the same ruling: `requires: ["srd-5.2.1"]`, subclasses via
`of:`, no class restatement.

---

### N9 · The sheet's controls — **shipped in b69**

| change | why |
|---|---|
| The HP field takes arithmetic (`100+15`) and is the only HP control | two buttons plus an amount box were saying what one string says; resistance waits for the tracker, where a damage type arrives |
| One class grid, used by the creator and the multiclass dialog | the same question deserves the same shape; the grid also knows which classes are taken |
| The creator asks for the class **above** ability scores | the class is what the scores are for |
| Multiclass no longer lowers the level dial | `placed + 1` threw away every unplaced level |
| The hover card flips above the row when the row is near the bottom | it was being drawn over the thing it describes |
| "Add existing item" is a list with a search box | fifty items is a wall; a table knows the word it wants |
| Buttons: 3px radius | 0 read as a table cell, 999px as a chip |

---

### N10 · One numbers line per casting class — **shipped in b71**

The DC and the attack bonus were printed once, above every class, which for a
multiclass caster is a wrong number rather than a simplification: "you use the
spellcasting ability of *that* class when you cast the spell"
(`refs/srd-columns.txt:2760–2812`). Each class now owns a section — its name in the
label column, `WIS DC 14 attack +6` under it, the shared slot ladder beneath that —
because the ladder really is shared and a list of spells with no idea how many of
them you can pay for is the thing being fixed. Subclass casters (Eldritch Knight)
get a section the same way: the numbers come from the subclass's block, through
`castingFor`, so nothing is special-cased.

Two smaller things in the same round: **one character exports on its own** from a
button beside Delete (`exportCharacter` writes the same `goobable/characters` payload
with one entry, so the library's own Import reads it back — and it goes through
`downloadText`, the single WebView-safe download path), and `store.flash` is finally
**rendered**, as a self-dismissing line at the bottom of the frame. Seven call sites
had been writing that field with nothing reading it, so "the picker is capped",
"import skipped one" and the export confirmation were all silent.

`store.ui.preparedOpen` became `Record<classId, boolean>` in the same round, missing
→ shut: the picker edits one list, and the single flag opened a class the player had
not clicked. Rules now sit at three boundaries only (header, class, end of the
editable list) — cantrips and `Always` share a block because a rule marks a change in
what you can *do*, not where a fact came from.

Deliberately **not** done here, from `docs/HISTORY/SPELLBOOK-FRAMES.md` §2b: cantrips and
`Always` stay page-wide lines. Giving them a class is an engine change
(`knownSpells` / `alwaysPreparedSpells` would return `{ spell, classId }`), and this
one was app-only.

---

### N11 · Delivery — **shipped in b71**

The tool had no way to tell anyone it existed, or that a better version did.

| change | why |
|---|---|
| CI on every push and pull request — `node --test`, `verify-features`, `check-content --sample` | the three gates the status line quotes, now the same three a red check fails. No install step: no dependencies, so `npm ci` would cache an empty `node_modules` |
| The update check **on**, with a real manifest | it was built by a contributor and switched off the same hour because it named an endpoint that returned 404. `https://opa2.xyz/mgdmt/update.json` is that endpoint, on the one host with a public certificate; the app announces, and never installs into its own folder |
| `dev/publish.mjs` — stage → zip → sha256 → manifest → page | one command instead of four remembered ones, and the served install page's filename is rewritten to the build being published, so page and manifest cannot disagree |
| The install page at `https://opa2.xyz/mgdmt/` | written for someone who has never opened a terminal: characters-safety above the fold, "do not open `index.html`" as a boxed warning (ES modules die on `file://`), and the `packs/`-overwrite warning the zip path needs |
| Per-character **Export** beside Delete, and `store.flash` finally rendered | seven call sites had been writing that field with nothing reading it — the prepared-cap message, the import report and the export confirmation were all silent |

Verified by: CI run on `main` (three gates, 574 tests) · `curl` of the three URLs ·
`dev/shots/b71-*.png` · a headless run that proved the banner appears when the manifest
names a newer build.

---

## Tomorrow's reminder

> **Magic items and the item work** — asked for on 2026-11-26, first thing next
> session. Nothing here is decided: the catalogue size, whether attunement's cap of
> three stays hard, whether charges and the `ritual` tag ride along with it, and
> whether the 5.1 starting-magic-items column is ignored on purpose. See the parked
> row below and the §6 gaps in `docs/engine/DATA-MODEL.md`.

## Then — the tracker (T, blocked)

The builder is the `N` list; this is the other product. It gets its own letter
because it shares nothing with the builder but the engine: **T is the tracker** —
the session and everything that only exists while you are playing — and numbering it
`N` made it read as step 13 of one long build. `docs/engine/DESIGN.md` §6 calls it the DM's
notebook; same thing, and `T` is the label.

Not started, deliberately. Blocked on the operator's rescope of the session
container, and on N1 + N3, which are what the cards read.

| # | Piece | Depends on |
|---|---|---|
| **T1** | **Action economy** — spending an action, a bonus action and a reaction, and the grant an "extra action" would need. Answered, not built: the two questions are below | T3 |
| T2 | Card templates + the dimming left→right overlay, `Confirm` at the end | N1, N3 |
| T3 | Accounting on the click (action / bonus / reaction), and undo | T2 |
| T4 | Session container: combatants, overlay normalisation (numeric keys!), round advance | the rescope |
| T5 | Conditions and their effect on rolls (as registry entries with `condition`) | N1, T4 |

#### T1 · what exists today, so nobody re-derives it

Asked on 2026-11-26. Both answers are short, and neither needs a build yet.

**Q2 first, because it is already done: a class's points live in YAML, not the
engine.** `sorcery_points` and `rage` are `resources:` blocks at the top of
`class_sorcerer.yaml` and `class_barbarian.yaml`:

```yaml
resources:
  - id: rage
    name: Rage
    max: { 1: 2, 3: 3, 6: 4, 12: 5, 17: 6 }
    reset: long_rest
```

`grep -r 'sorcery\|rage' engine/ app/` returns nothing that is not a comment, so
there is no engine-side special case to remove — the pool, its cap by level, its
rest reset, the click-to-spend row and the long-rest refill are all generic. The
only unit the engine treats specially is `unit: 'slot'`, which is what makes a
homebrew pool pay for spells.

What is *not* YAML yet, and is worth doing when a table asks for it: the **costs**.
Metamagic's point prices and Rage's damage bonus are prose. `costs: { quickened: 2 }`
on the pool would let the sheet spend the right number instead of the player
subtracting by hand — a small addition to `resources`, no new shape.

**Q1: no. There is no action-economy model, so there is nothing for an extra action
to attach to.** What exists is three narrower things:

| exists | what it is | what it is not |
|---|---|---|
| `sheet.attackCount` | attacks *inside* the Attack action (Extra Attack, Fighting Style) | a count of actions |
| `sheet.resources` | spendable counters — Action Surge, Rage, Bardic Inspiration, Focus Points | a grant of anything |
| `character.pools` | author-supplied pools (`unit: use` or `slot`) for a house rule | a budget, a turn, or an order |

Action Surge is the tell: the *use* is a counter you can click, and the *action it
grants* has no representation at all, because the sheet has no turn to put it in.
That is the tracker's job and it is already the first line of T3 ("accounting on
the click — action / bonus / reaction"). Two ways to fake it before then, if a table
needs it sooner: prose on the feature (today's answer), or a `grants: action` marker
on a resource that the sheet only *prints* — a label, never arithmetic, the same
discipline `advantage` entries follow.
---

Fixed behaviour for all five is written down in `docs/engine/DESIGN.md` §6. Do not
re-derive it: cards are procedural, the card sequence is standalone and modal, the
right tab stays mounted behind the scrim, spending happens at the click, advantage
is **marked** not computed, and every hit card states what to check on the target.

---

## Parked, with reasons

| Parked | Reason |
|---|---|
| Items beyond the printed weapon/armour/gear list (magic item catalogue) | Step 2; nothing in the tracker needs it yet |
| Battle Master manoeuvres as a live resource | 5.2.1 SRD prints Champion only. The 5.1 manoeuvre list was **removed in b83** — a 2024 pack that prints Battle Master can add them under its own ids |
| An edition *switch* in the UI | the filter exists in the loader (`deprecated`); a toggle is UI sugar with no user yet |
| Undo / action log | arrives with T3 |
| Separate editable spell-slot engine | the operator rejected it after proposing it: `character.pools` covers homebrew economy |
| Multi-character party view | the tracker is one DM's notebook; a party is the rescope's problem |
| Any grid, token, fog or range measurement | it is not a VTT (`docs/engine/DESIGN.md` §0) |
