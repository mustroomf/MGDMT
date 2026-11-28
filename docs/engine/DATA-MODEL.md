# Data model — what holds, what I had to add, what the proposal got wrong

Status: Step 0 complete. This file records the decisions the proposal left implicit, because the
model is the one thing every later step is built on.

Code of record: `engine/schema.js` (shape + validation), `engine/packs.js` (content registry),
`engine/choices.js` (the runner), `engine/derive.js` (pure derivation).

**Authoring content?** This file explains *why* the shapes are what they are.
`docs/content/IMPORTING.md` is the field-by-field reference for writing the YAML.

---

## 1. The Character document

§4 as written cannot store what §7 and §8 require. Four fields had to be added. None of them is a
redesign — each is a place the document had nowhere to put something it already promises.

```ts
type Character = {
  id: string
  name: string
  ruleset: '5.1' | '5.5'          // locked at creation
  level: number                    // ASSERTED to equal sum(classes[].level) at load
  classes: { classId: string; level: number }[]

  // --- added (1) ---
  species: string | null           // content ref, e.g. 'srd-5.2.1:hill_dwarf'
  background: string | null        // content ref, e.g. 'srd-5.2.1:soldier'
  // --- added (2) ---
  abilities: Record<Ability, number>   // BASE scores, before any modifier
  // --- added (3) ---
  items: Item[]                    // instance: { uid, itemId, qty }
  equipped: Record<string, string> // slot -> instance uid
  // --- added (7) ---
  customItems?: CustomItem[]       // items the table invented; see below
  // --- added (8) ---
  pack?: string                    // which pack this character belongs to; see (8)

  picks: Record<string, string[]>  // choiceNodeId -> selected option ids

  // --- added (5) ---
  alignment: string | null         // one of the nine, or nothing decided
  // --- added (6) ---
  concentration: string | null     // the spell id being concentrated on, and no
                                   // more than that: the name is read from the
                                   // pack each time, so a rename cannot strand it
  bio?: string                     // freeform, never validated
  config: { feats: boolean; multiclassing: boolean; hpMode: 'average' | 'rolled' }
  hpRolls?: Record<string, number[]>   // added (4): per class, per level, when hpMode is 'rolled'
  xp?: number
}
```

### Why each addition

**(8) `pack`.** A character inherits **only from its own pack** and the packs that pack
`requires` (operator, 2026-11-27). Without the field, every lookup is by bare id and
`loadPriority` decides: install a homebrew pack that redefines `wizard` and the existing
SRD Wizard silently becomes the other one. `derive` applies the scope once, at the top,
so validation, classes, species, picks, items and rules all read the same view
(`engine/packs.js` `scoped()`). Optional, because documents written before b72 predate
it — a document without `pack` is read unscoped, which is exactly what it was written
under. The creator writes it, and asks which pack when more than one is installed.

**(7) `customItems`.** An item reference is either a pack entity (`srd-5.2.1:rope`) or
one the document owns (`custom:brass_key`). A pack is shipped data with a `source` and a
license; a character document is neither, so invented gear cannot become an entity and
lives beside the instance list instead. One resolver — `itemFor(doc, content, itemId)` in
`engine/custom-items.js` — asks the document first and the pack second, and **every** def
lookup goes through it (weight in `derive`, `canEquip`/`equip`/`useItem`, the inventory
row, the validation that would otherwise call the id "unknown"). The shape is the pack's:
`{ id, name, description?, weight?, value?, type, slot }`, with `id` a slug the loader
never sees and `type: 'gear'` / `slot: ['misc']` because a custom item has no rules to
invent a real slot from. Only `name` is required — a table knows what a thing is called
long before it knows what it weighs.

Prices are read through `priceOf(def)`, which understands the pack's `value: { sp: 5 }`,
a bare number, and a missing `value` (0). Nothing in the UI is allowed to render a blank
price cell, so an item with no printed price shows as 0 gp rather than nothing at all.

**(1) `species` / `background`.** §4 has no field for them, and §8 lists them as creation steps.
They are structural facts (one per character, chosen once), not in-class decisions, so they are
fields — `picks` stays reserved for the choice graph. §10.7's modifier pipeline names species and
background as fixed stages, which only makes sense if they are addressable.

**(2) `abilities`.** The largest gap. §4 has no ability scores anywhere, yet AC, HP, saves, skills,
spell DC, and every ASI all derive from them. Without a base-score field the document cannot
produce a sheet at all. Base scores are stored; modifiers are derived.

**(3) `items` / `equipped`.** §6.4 says armour items carry `armorBase` / `dexCap` / `shieldBonus`
"so AC can derive from worn armor", but §4 gives the character nowhere to keep an item or record
what is worn. Storage is the user's, so items live on the Character, not in a pack.

**(4) `hpRolls`.** The app never rolls dice (§10.1), so HP must either use the fixed average or be
typed in. `hpMode` picks the policy; `hpRolls` is where typed values land. Absent = average.

`level` kept but distrusted: it is redundant with `classes`, and §4 also says everything except
choices is derived. So `validateCharacter` asserts `level === sum(classes[].level)` and fails loudly
on mismatch. A save whose total disagrees with its parts is corrupt, not a choice.

---

## 2. The choice graph — five structural decisions

### 2.1 Node ids are NOT namespaced

Every other content id is `pack:entity`. Node ids are not, and must not be. `picks` is keyed by node
id and §6.2 calls those keys permanent API, so a pack prefix would make a pack rename silently
orphan every save. Consequence, enforced at load: **node ids live in one global flat namespace and a
duplicate is a hard load error** (`duplicate choice node id`).

### 2.2 `feature` nodes are never pending

§6.2's sample `pendingNodes` compares every node against `count ?? 1`, which would list every
`feature` node as an unfinished decision forever. `feature` means "nothing to decide". The runner
uses `requiredCount() = kind === 'feature' ? 0 : count ?? 1`.

### 2.3 `either` options are nodes, and the key is `<node>/<option>`

§6.2 says options are sub-flows and gives the derived key `fighter.l4.asi/feat`, but never says
where a sub-flow is defined. Resolved: **each option carries a nested node**, and its effective id is
`<parentId>/<optionId>`. That is exactly the doc's example, needs no new node kind, and recurses for
free (`a/b/c`) while V1 forbids nesting `either` inside `either` (a load error) to keep the save
readable.

The ASI case falls straight out of this, which is why it is worth stating: 5.1 offers "+2 to one" or
"+1 to two". Modelled as `either[ plus_two, plus_one_plus_one ]`, each option a `choice` from
`{category: ability}` with `apply: { to: ability, amount, max: 20 }`. No `asi` node kind was needed.

`picks` stores:

```json
{
  "fighter.l4.asi":            ["plus_two"],
  "fighter.l4.asi/plus_two":   ["str"]
}
```

### 2.4 Subclasses are walked as their own level source

A class's levels are not the whole story: the subclass grants nodes too. The runner resolves the
`subclass` node's pick, then walks the subclass definition's levels 1..N for the character's level
*in that class*. No class-specific code — the subclass file simply declares no levels 1–2.

### 2.5 `requires` is sugar, normalized at load

Authors write `requires: { subclass: battlemaster }`. The loader rewrites it to
`{ node: 'fighter.l3.subclass', has: 'battlemaster' }` once, so runtime evaluation has one code path
and a typo fails at load instead of silently gating nothing.

### 2.6 Uniqueness is per vocabulary, by default

The graph could not say "these two nodes draw from one shared pool", so a Fighter could take Defense at
level 1 and Defense again at Champion 10 and stack the AC (+1 twice). Fixed by deriving the pool from
the node's own `from` clause rather than requiring authors to declare it:

```
effectiveGroup(node) = node.group ?? vocabularyOf(node)
vocabularyOf(node)   = from (list id or category name), else node.id
```

Rulebook justification — this is not a house rule, it is what 5.1 says:

| Source | Rule |
|---|---|
| Fighting Style | "You can't take a Fighting Style option more than once, **even if you later get to choose again**." |
| Feats | "You can take each feat only once, **unless the feat's description says otherwise**." |
| ASI | No uniqueness rule at all — only the score cap of 20. |

So:

- Two nodes with `from: fighting_styles` share one pool. Defense is spent after the first pick.
- Two nodes with `from: { category: feat }` share one pool. `great_weapon_master` is spent.
- `repeatable: true` on an option entity escapes it. That is the "unless the feat's description says
  otherwise" clause (Elemental Adept, Resilient to a second save, etc.), and it is per-entity data,
  not per-node.
- **Nodes carrying `apply` are their own pool.** An ASI is an increment, not the selection of a unique
  thing: two ASIs may both raise Strength, and the cap is what stops it. Repeats *within* one node
  stay blocked, because "+1 to two abilities" must be two different abilities.
- Explicit `group:` still exists as an override for pools that must not overlap but come from
  different vocabularies. No content currently needs it.

**Three forms of the refusal, deliberately separated:**

1. **Data** — `optionStates(character, node, content)` returns every option with
   `{ available, reason: 'taken', takenBy }`. Blocked options are *returned, not filtered*, so the UI
   can grey them and say why. Silently hiding an option reads as a bug.
2. **Runner** — `applyPick` throws
   `'prodigy' has already been chosen and cannot be chosen again (taken at node 'tester.l2.track/feat')`.
   The engine never trusts the UI to have greyed it correctly.
3. **UI** — greys the row, per `available: false`. Not built yet; the data is ready.

### 2.7 Ability caps

Repeated ASIs pushed STR to 29. 5.1 caps at 20. `apply.max` is a hard bound on the derived score,
applied in `derive`, not an adjudication the DM applies (§10.3 is about *rules the DM decides*; a cap
is arithmetic).

### 2.8 Two stacking axes, and why senses are two fields

"Darkvision stacks" is true and false depending on which clause you are reading, so the engine keeps
the two clauses apart instead of picking one:

| Field | Meaning | Combines as |
|---|---|---|
| `effects.senses.darkvision` | a **grant**: "you have darkvision 60 feet" | **highest wins** — 120 replaces 60, never 180 |
| `effects.senses.darkvisionBonus` | an **increase**: "your darkvision range increases by 30 feet" | **adds** — 60 + 30 = 90 |

A second *grant* is not a new 30 feet, it is a longer range for the same sense. What accumulates is an
effect that says "increases by". This is the shape of Superior Darkvision, and it is why a species
with darkvision 60 plus that feature ends at 90, while a species with 60 plus a feat granting 120
ends at 120.

The same distinction is why `ac`, `speed`, and `hpPerLevel` stay unconditionally additive: they are
flat bonuses by construction. Anything that must *not* stack needs its own field, not a change to
`absorb()`.

---

## 3. Level tables: derived, never picked, never stored

`attackCount` and `resources` are not choice nodes and not picks. They are class-level tables read
at the character's level in that class (§3.4):

```yaml
attackCount: { 1: 1, 5: 2, 11: 3, 20: 4 }
resources:
  - { id: action_surge, max: { 2: 1, 17: 2 }, reset: short_rest }
```

`max` is a number, a threshold map, or an expression. The highest threshold at or below the level
wins; an expression is recognised by having a non-numeric key, so a table can never be mistaken for
one:

```yaml
max: { perLevel: 5 }          # Lay On Hands: five per Paladin level
max: { perLevel: 1, at: 2 }   # Focus Points: one per level, but the pool starts at 2
max: { mod: cha, min: 1 }     # Bardic Inspiration: the Charisma modifier, floored
```

This is what keeps the save small and what makes mid-session leveling safe: `damageTaken` is the only
volatile number, so a max that grows from 45 to 52 shows 40 without a migration.

A class may declare `speedBonus: { 2: 10, 18: 30 }` (Monk's Unarmored Movement) — a
threshold table in feet, added to the base speed and to any speed effect.

A class **or a subclass** may declare `unarmoredDefense: <ability>` (a string, or
`{ ability, shield }`). It replaces the unarmored base AC with `10 + Dex + that ability`; wearing
armour discards it entirely rather than adding to it, which is why the trait is read before the AC
sum is taken. Subclass traits only count once the subclass is actually chosen — Draconic Resilience
must not apply at Sorcerer level 1.

`casting.slotReset: short_rest` marks Pact Magic. The sheet reports it as
`spellcasting.slotReset`; nothing about the numbers changes, but the session layer must not restore
those slots on a Long Rest only.

`casting.prepares` records **when** a caster may re-choose its list, which the SRD treats as three
different rules:

| value | who | rule |
|---|---|---|
| `rest` | Cleric, Druid, Paladin, Ranger | "whenever you finish a Long Rest, change your list" |
| `level` | Bard, Sorcerer, Warlock | "whenever you gain a level, replace one spell on your list" |
| absent (`book`) | Wizard | re-chosen after a rest, but only from the spellbook |

A `rest` caster's *pool* is the whole class list (every levelled spell whose `classes` include the
class); a `level` caster's pool is exactly its picks, because between levels the list cannot change —
and the spellbook screen hides its prepare controls rather than offering an illegal edit. `level`
casters grow through `grant` nodes at every level where the prepared count rises, so the list is
chosen as levels are gained, not all at level 1.

Slot tables are read at the **class's own level** — until a second Spellcasting class arrives, at
which point the pack's Multiclass Spellcaster table takes over (see "Multiclass casting" below).
With one such class the printed table is already the right answer, and a Paladin's is already its
half-caster progression.

---

## Multiclass casting

SRD 5.2.1, "Multiclassing → Spellcasting", and the three sentences the engine is built around:

1. **Slots** — "All your levels in the Bard, Cleric, Druid, Sorcerer, and Wizard classes" plus
   "Half your levels (round up) in the Paladin and Ranger classes", looked up in the Multiclass
   Spellcaster table. Only once a character has the Spellcasting feature from **more than one**
   class; before that each class reads its own printed table.
2. **Pact Magic** — a separate pool. "you can use the spell slots you gain from Pact Magic to cast
   spells you have prepared from classes with the Spellcasting feature, and … the reverse." Two
   pools that pay for each other, and Warlock levels are absent from the sum in (1).
3. **Prepared spells** — "for each class individually, as if you were a single-classed member of
   that class", which is why the sheet carries one entry per casting class.

`casting.progression` is what a class contributes: `full` counts every level, `half` counts
`ceil(level/2)`, `pact` counts nothing and gets its own pool. The table itself is pack data
(`content/rules.yaml`, `table: multiclass_slots`) so a 5.1 pack can ship its own.

```yaml
progression: half        # class_paladin.yaml
```

The derived shape:

```js
sheet.spellcasting = {
  ability, mod, saveDC, attackBonus,   // the class with the most levels
  casterLevel,                          // sum for the Multiclass Spellcaster table
  multiclass,                           // true once two Spellcasting classes exist
  slots: { 1: 4, 2: 3 },                // Spellcasting pool only
  pact: { level: 3, count: 2, reset: 'short_rest' } | null,
  slotReset, pactReset,
  casters: [{ classId, name, level, progression, ability, mod, saveDC,
              attackBonus, prepares, cantripsKnown, preparedCount }],
  preparedCount,                        // sum of the per-class caps
}
```

### Proficiencies

`sheet.proficiencies` is `{ weapons, armour, tools, languages }`, built from two
sources that merge identically: a class's or subclass's `proficiencies:` block,
and anybody's `effects.proficiencies`. It is derived, never stored — there is no
`character.proficiencies`, because training comes from the class and not from the
save.

Per weapon, `sheet.attacks[].proficient` decides whether the proficiency bonus is
in `toHit.parts` at all. An untrained shield is worn but contributes no AC:
`computeAc` asks two questions, `shield` (worn — ends a Monk's Unarmored Defense)
and `shieldApplies` (worn *and* trained — adds the bonus).

State is spent from counters, never from totals: `slotsSpent[level]`, `pactSpent`,
`resourcesSpent[id]` and `hitDiceSpent[classId]`. All four are written by `engine/vitals.js`
and all four prune a zero rather than store it, so `{}` is the only spelling of "nothing spent".
`hp.current` and `hp.temp` are the fifth and sixth remainder; `hp.max` is an optional override of
the derived maximum, not a balance.

**A rising maximum carries the remainder** (b84). `store.saveCharacter` is the one place that holds
both the stored document and the incoming one, so the rule lives there and applies to every path
that can move the maximum — a level, an ASI that raises CON, a feat, a species change:

```js
withMaxGain(previous, next, content)   // engine/vitals.js
```

What it preserves is **damage, not the number**: 61 of 73 (12 down) becomes 69 of 81 after a
level-up that adds 8, still 12 down. Two edges are deliberate — a character at 0 HP stays at 0
(levelling is not a resurrection, and whether a downed character comes back is the table's call),
and an overridden `hp.max` moves nothing, because the player typed the total they are playing with.
`castSpell(doc, id, content, sheet, { pool })` takes `'slot'` or `'pact'`; with no preference it
pays from the ordinary slot when one is big enough and falls back to Pact Magic.

### The sheet's prose

Eight fields on the document carry text no rule reads: `gender`, `age`, `height`, `weight`, `eyes`,
`hair`, `skin`, `deity` (plus `bio` for free prose and `alignment`, which is the one of them with a
closed set of values). `DETAIL_FIELDS` in `engine/schema.js` is the list; the validator checks only
that they are strings of at most 120 characters, because a document is loaded and saved whole on
every change and a field that can hold a novel makes every save slow.

They are **not** a pack's business. A background or species may print a suggested height; it may not
derive one, and nothing in `engine/` reads these. That is the whole point of them: the sheet should
be able to say "5 ft 8 in" without the engine having an opinion.

### Prepared spells are per class

`doc.prepared` is a **map from class to spell ids**, because the rule is per class: "You determine
what spells you can prepare for each class individually … Each spell you prepare is associated with
one of your classes."

```js
doc.prepared = { 'srd-5.2.1:cleric': ['srd-5.2.1:cure_wounds'], 'srd-5.2.1:wizard': [] }
```

- One class never spends another's cap; `preparedLevelled()` reports `byClass` with each class's
  `cap`, its `spells`, and the `over` spill.
- A class reaches only the spell levels **its own table** prints, not the combined ladder: Ranger 4 /
  Sorcerer 3 has level-3 slots but "can't prepare any level 2 Ranger spells".
- A spell is attributed to the first casting class whose list prints it, so an old flat array still
  loads and lands in the right buckets.
- Cantrips are never in the map: knowing one is enough, and they are always castable.
- `prepareSpell(doc, content, classId, spellId)` / `unprepareSpell(...)` are the only writers; both
  take the class, so a single-prepared-list UI is no longer representable.

---

## Custom pools — the action-economy extension point

A **pool** is one spendable counter. Three sources produce the same shape, which is what keeps
homebrew out of the engine:

| source | declared in | `from` |
|---|---|---|
| class | `class_*.yaml → resources:` | `class` |
| species | `species.yaml → resources:` | `species` |
| the save | `character.pools: []` | `custom` |

```js
{ id, name?, max, reset, unit, level }
```

`max` uses the same expressions as a class resource (`{ mod, min }`, `{ perLevel, at }`, `{ flat }`,
a threshold map, or a number). `unit` is `'use'` (a counter you spend) or `'slot'` (spending one
means spending a spell slot of `level`).

A `unit: 'slot'` pool with `reset: 'long_rest'` folds into `sheet.spellcasting.slots` and is marked
`merged: true`, so the action list does not offer a second counter for the same fuel. A
`short_rest` slot pool does **not** join a long-rest ladder — it stays its own counter, because
only the rest that refills it may reset it.

This is the whole extension point: a house rule ("everyone gets two extra level-1 slots", "an
Adrenaline track of three, back on a short rest") is document data, and the session layer spends it
through `doc.resourcesSpent` exactly as it spends Rage or Focus. Nothing in the engine knows the
name of a homebrew pool.

---

## The roll registry (`sheet.modifiers`)

One derived list of everything that changes a roll. Nothing is stored; it is
rebuilt on every `derive()` alongside the numbers it explains.

```js
sheet.modifiers = [
  { scope: 'attack',   for: 'main_hand', kind: 'flat', label: 'Strength',
    value: 4, source: 'ability:str' },
  { scope: 'attack',   for: 'main_hand', kind: 'flat', label: 'Proficiency',
    value: 4, source: 'proficiency:attack' },
  { scope: 'save:str',                   kind: 'flat', label: 'Proficiency',
    value: 4, source: 'proficiency:save' },
  { scope: 'ac',                         kind: 'flat', label: 'Shield',
    value: 2, source: 'item:srd-5.2.1:shield' },
  { scope: 'attack',   for: 'main_hand', kind: 'advantage', label: 'Vex',
    source: 'mastery:vex', condition: 'against the target you hit last turn' },
  { scope: 'attack',                     kind: 'dice',      label: 'Bless',
    dice: '1d4', source: 'spell:bless' },
]
```

**Scopes** are a closed vocabulary (`MODIFIER_SCOPES` in `engine/derive.js`):
`attack`, `damage`, `initiative`, `ac`, `dc`, `heal`, `save:<ability>`,
`check:<skill>`. A scope outside it is a warning, not a silent drop.

**Kinds** are three. `flat` carries a number. `dice` carries a die. `advantage`
carries neither — it exists so a card can print "advantage applies here" without
the engine deciding whether it does.

**`for`** is the equipment slot, set on `attack`/`damage` entries. Two weapons have
two different attack rolls, so a single global `attack` sum would double-count.

**`source`** is `<kind>:<id>` where an entity exists (`item:`, `style:`, `feature:`,
`background:`, `species:`), or a rule marker where none does (`ability:str`,
`proficiency:save`, `rule:unarmored`). Without it a number cannot be explained.

**Content channel.** An entity's `effects` block may declare `modifiers: [...]`;
`absorb()` validates and tags each entry with the declaring entity. This is what
feats, masteries and magic items will use, so no new code is needed per feat.

**Two invariants the tests hold:**

- a flat sum per scope equals the number the sheet already shows (`attack` sums to
  `attacks[i].toHit.total`, `save:<a>` to `saves[a].mod`, `ac` to `ac`);
- `dice` and `advantage` entries never move a flat total.

`attacks[i].toHit` is `{ total, parts }`. The parts are the same registry entries,
so the attack row and the registry cannot disagree.

Unknown keys inside an `effects` block now produce a warning — a typo used to do
nothing, silently, which is the worst failure mode a feat can have.

---

## Feats, and entities that ask their own questions

A feat is content like anything else, and it has exactly three ways to be real:

```yaml
- id: alert
  effects:                                  # 1. numbers, through the registry
    modifiers: [{ scope: initiative, kind: flat, value: 5, label: Alert }]

- id: skilled
  nodes:                                    # 2. questions, through the graph
    - { id: skills, kind: choice, label: Three skills or tools of your choice,
        from: { category: skill }, count: 3 }

- id: lucky
  uses: { max: 3, reset: long_rest }        # 3. a pool the action list can spend

- id: savage_attacker
  proseOnly: true                           # 4. or it says out loud that it is text
  proseOnlyReason: it rerolls damage dice once a turn, so it changes a roll
```

`proseOnly` exists so that "does nothing" is a decision instead of an accident: a
test enumerates every feat and fails on one that has none of the four.

### Entity `nodes`

Any entity reached through a **pick** — a feat, a subclass feature, a species —
may declare `nodes`. They are children of the node that took the pick, keyed
`<nodeId>/<pickId>/<childId>`, and inherit `$def`/`$level`/`$pack` from their
parent. Two consequences that matter:

- the build can answer them like any other question (they render in the leveling
  accordion, yellow until answered);
- clearing the pick clears the answers, because the key contains the pick.

This is the *same* mechanism a species uses for a dragonborn's ancestry. There is
no feat-specific branch in the engine, and there does not need to be.

### `apply.to` targets

| target | meaning |
|---|---|
| `ability` | the pick is an ability score; `amount` and `max` (cap) apply |
| `expertise` | the pick is a skill whose proficiency doubles — and does **nothing** if the character is not proficient in it |
| `save` | the pick is an ability whose saving throw becomes proficient |

`expertise` deliberately does not grant the proficiency first: doubling nothing is
nothing, and a tool that quietly upgraded a non-proficient skill would be wrong in
the character's favour.

---

## Granted spells (always prepared)

"Always prepared" and "chosen against a cap" are different things, and the printed
rule says so: *"If another Ranger feature gives you spells that you always have
prepared, those spells don't count against the number of spells you can prepare."*

```yaml
# a class, granted at every level
alwaysPrepared: [hunters_mark]

# a printed table — everything at or below the class level is in force
alwaysPrepared:
  2: [divine_smite]
  5: [find_steed]
```

A subclass uses the same field and is gated on the level of the class that *owns*
it (`of: warlock` on the Fiend), not the character's total — a Warlock 3 / Fighter
5 does not have a level-9 patron yet.

A feat grants spells through its picks: a node with `apply: { to: spell }` means
"these picks are spells". Level 0 becomes a known cantrip, level 1+ becomes an
always-prepared spell belonging to no class. That is how Magic Initiate works
without a single feat-specific branch.

`alwaysPreparedSpells()` returns the union, and `preparedLevelled().beyond` is
where the spellbook renders it — the row labelled **Always**, with no unprepare
control, because there is nothing to unprepare.

**Free casts** are ordinary pools: `resources: [{ id: favored_enemy, max: {1: 2,
5: 3, 9: 4, 13: 5, 17: 6}, reset: long_rest }]` is the printed Favored Enemy
column, and `{ at: 2, flat: 1 }` is Divine Smite's single free cast from level 2.

---

## Reading the registry (`engine/modifiers.js`)

Screens never re-derive a rule; they ask the registry.

| helper | answers |
|---|---|
| `entriesFor(sheet, scope, { slot })` | the parts of one roll, in order |
| `totalOf(...)` | the flat sum (equals the sheet's own number) |
| `rowsFor(...)` | rows for the cursor tooltip, with `{ total }` appended and emphasised |
| `inlineSum(...)` | `Strength +4 · Proficiency +3` for a card line |
| `markersFor(...)` | advantage / dice entries — never part of a total |

`attack` and `damage` entries carry `for: <slot>`, so two weapons stay two rolls.
An entry with no `for` applies to every weapon.

---

## The pack is `srd-5.2.1` (b53)

The pack, its manifest `ruleset`, and every entity id say **5.2.1**, because that
is the book the numbers come from. Two consequences worth knowing:

- **Legacy provenance is preserved.** Entities imported from the 5.1 SRD (Great
  Weapon Master, Lucky, Resilient, Sentinel, Tough, the 5.1 Magic Initiate split,
  the Battle Master manoeuvres) keep `source: srd-5.1` **and** `edition: '5.1'`
  + `deprecated: true`, so they resolve for old saves and are never offered for a
  new choice. `SOURCE_ALLOWLIST` lists both sources.
- **Old ids still resolve.** `content.get('srd-5.1:fighter')` falls through to
  `srd-5.2.1:fighter`, so a save written before the rename still reads and
  `DATA_VERSION` did not need a bump.
- **And old ids are rewritten** (b54). Resolution alone was not enough: the app
  also compares ids to each other, and a stale id compares unequal to its own
  entity. `engine/migrate.js` runs at the storage seam (`app/platform.js`, on
  every `load` and `save` of a character) and moves `classes[].classId`,
  `species`, `background` and `items[].itemId` to the current pack. Bare ids —
  every pick value, every prepared spell — are not namespaced and pass through.
  `ruleset` is left alone: renaming a pack is not a rules change.

## 4. Pack and content model

- Entities are namespaced `pack:id`; node ids are not (§2.1).
- Load order: `requires` (topological, cycles are an error) → manifest `loadPriority` → id.
- Override = **whole-entity replacement** of a matching namespaced id by a later pack (§6.1).
- **Lists vs categories.** `from: some_list` reads a `kind: list` entity whose `items` may be entity
  refs *or* invented literal option ids. `from: { category: x }` reads pack entities of kind `x`
  (or the built-in `ability` / `skill` vocabularies) and must be non-empty. Only category options
  are required to resolve, because only they claim to be content.
- Provenance (§9) is checked per entity: `source` must be on the allowlist and `license` must be
  allowed for that source. A non-allowlisted source is a load error, not a warning.
- Unknown entity fields are preserved (spread), never stripped (§3.10).
- Every authoring pointer is resolved at load: `ref`, `from` list existence, `from` category
  non-emptiness, `requires` target. There is no agent in the loop later (§10.6).
- **Bare ids are published** (b59). `content.get('club')` answers with the entity *after* `extends`
  is merged. The bare-id index is rebuilt post-merge, because an index built before it answered
  with the pre-merge stub — every field the entity declared, none it inherited.

The loader takes `[{ path, text }]`, so the same code runs in Node and in the browser. It never
touches `fs`.

---

## 5. Session overlay — shape fixed, session not built

Not in Step 0, but the shape is locked so the tracker cannot drift:

```ts
type Combatant = { instanceId, sourceId, overlay: { damageTaken, slotsSpent, resources, conditions } }
```

`slotsSpent` and `resources` are keyed by number/string and **JSON turns numeric keys into strings**.
`normalizeOverlay()` in `engine/schema.js` converts them on load. This is the kind of thing that
silently breaks after a save/reload cycle if it is not pinned down before the tracker exists.

---

## 6. Known gaps (deliberate, and where they will bite)

| Gap | Why it is acceptable now | When it must be fixed |
|---|---|---|
| Eldritch Knight has no `casting` block | it is a `deprecated` 5.1 subclass, never offered for a new pick | three-mode spell component |
| A multiclass dip's free skill is a note, not a pick | the sheet prints "one skill of your choice — write it in"; there is no node to hang a conditional pick on | a `requires: multiclass` node, or a pick store that accepts free choices |
| `Elemental Affinity` / `Fiendish Resilience` resistances | they depend on a chosen damage type, and the vocabulary has no "choose a damage type" option category | a third builtin category beside `ability` and `skill` |
| Ritual spells | no spell in the pack is tagged `ritual`, and nothing reads the tag | tagging the generated spell file, then a cast-as-ritual control |
| Item charges | no item in the pack declares charges; the key exists and is read by nothing | the first charged item |
| Undo/log absent | session not built | V1 tracker |

Closed in b63 and no longer gaps: multiclass proficiencies (the reduced list is
read per class), per-mode speeds (`sheet.speeds` with `walk` resolution),
carrying capacity by size with Powerful Build, resistance/immunity/vulnerability,
concentration, alignment, and the higher-level starting-gold row.

---

## 7. Invariants the test suite now holds

`node --test` — 511 tests, zero dependencies.

- feature nodes are never pending
- counted choices stay pending until satisfied
- `either` children appear only after their option is chosen, under `<node>/<option>`
- `requires` gates a node until the prerequisite pick exists
- subclass levels are walked through the subclass, and not above the character's class level
- multiclass walks every class with no key collisions
- `applyPick` rejects overfill, unknown options, unknown nodes, and group duplicates
- `level` must equal the sum of class levels
- duplicate node ids across packs fail at load
- the same fighting style cannot be taken at two different nodes; the option is returned greyed with `reason: 'taken'`
- a taken feat is refused with a sentence naming the feat and where it was taken
- `repeatable: true` escapes uniqueness; ASI increments do not collide with each other
- clearing a subclass pick prunes every pick that hung off it
- two darkvision grants take the max; an "increases by" effect stacks on top
- saving throw proficiencies come only from the starting class
- feature nodes surface their referenced entity on the sheet
- non-allowlisted provenance fails at load
- unknown entity fields survive the loader
- unresolved `ref`, missing `from` list, and impossible `requires` sugar fail at load
- Fighter 1 / 11 / 20 golden numbers (AC, HP, proficiency, attacks, saves, skills, resources)
- one Fighter walked 1→20 answering every pending node, ending with no pending nodes and a capped STR
- a character survives a JSON round trip with identical derived numbers
- multiclass slots come from the Multiclass Spellcaster table, half casters rounding up
- Pact Magic keeps its own pool, adds no caster levels, and pays for any prepared spell
- a `unit: 'slot'` custom pool joins a long-rest ladder; a short-rest one stays a counter
- a spent pact slot is `pactSpent`, never a `slotsSpent` entry
- prepared spells sit in one bucket per class, and a class cannot spend another's cap
- a class prepares only the spell levels its own table reaches
- every weapon has prose, inherited from a `kind: prose` template, with no dice in it
- every property the item content uses has rule text, generated rather than copied

## Entity inheritance (`extends`)

A magic sword is a mundane sword plus a difference, so an item may be declared on
top of a template:

```yaml
- id: flametongue
  extends: longsword
  name: Flametongue
  damage: [{ dice: 1d8, type: slashing }, { dice: 2d6, type: fire }]
```

The loader merges once, at load: mappings merge deeply, lists and scalars are
replaced by the child (a weapon's `damage` is a whole statement, not a patch).
The base may live in the same pack or an earlier one, chains are allowed, and a
cycle or a missing template is a load error. `$base` records what was extended.
`mastery`, `properties` and `weaponClass` therefore come for free — a `+1
longsword` does not restate Sap.

## Item prose and property text

An item's card opens with what the thing *is*, then says what its properties do, then prints this
character's numbers. The three parts have three different sources, on purpose:

| part | source | why |
|---|---|---|
| description | pack prose, inherited through `extends` | a family of weapons should speak with one voice, and one edit should fix all of them |
| property rules | generated from `properties` / `range` / `versatile` by `weaponProperties()` | a keyword and its rule cannot drift apart if the rule is read off the keyword |
| damage, to hit, weight | `derive` | they change with the character |

Prose templates are `kind: prose`, not `kind: item`:

```yaml
- id: prose_sword
  kind: prose
  description: >-
    A straight blade of decent steel …
```

```yaml
- id: greatsword
  kind: item
  extends: prose_sword      # inherits the text, nothing else
  name: Greatsword
  damage: [{ dice: 2d6, type: slashing }]
```

A `prose` entity is not gear, so it can never appear in a shop, a starting kit or an inventory —
which is exactly why the templates are not `kind: item`. Only the description travels; every
mechanical field stays on the weapon, because inheriting a weight or a damage die from a family
member is how a longsword quietly becomes three pounds too heavy. An item that deserves better
prose than its family (`flametongue`, `lance`, `rapier`) declares its own `description` and wins.

`weaponProperties(def)` follows the printed property list, so two weapons with the same properties
read identically; `ranged` is a category and carries no text, and the test suite fails if a
property the content uses has no explanation.

---

## `deprecated` and `edition`

An entity the printed book no longer contains but a save may still point at —
the 5.1 subclasses, the 5.1 maneuvers, the 5.1 split Magic Initiate, the Hill
Dwarf — carries `edition: '5.1'` and `deprecated: true`.

`content.get(id)` still resolves it. `content.list(kind)` does not offer it, and
neither does a category pool, so no picker can hand out retired content. That is
the single switch; there is no second filter to keep in sync.

## Weapon mastery

Every weapon prints exactly one of eight mastery properties:

```yaml
- id: longsword
  type: weapon
  weaponClass: martial_melee        # simple_melee | simple_ranged | martial_melee | martial_ranged
  mastery: sap                      # -> masteries.yaml
```

`masteries.yaml` holds the eight rules (`kind: mastery`, `summary` for the row,
`description` for the printed text). The class only decides *how many kinds* you
unlock, as a `grant` node over the weapon table:

```yaml
- id: fighter.l1.mastery
  kind: grant
  group: weapon_mastery            # one pool across every level and class
  from: { category: item, type: weapon }
  count: 3                         # the printed Weapon Mastery column
  label: Weapon Mastery
```

`sheet.masteries` is the pick (a weapon id) read against the weapon's own
property, so nothing is stored twice; `sheet.attacks[].mastery` names the
property only when the wielded weapon is one the character unlocked.

## Species and background traits

Rules that change no number still have to be readable at the table, so a species
or background carries them as `traits`:

```yaml
traits:
  - { name: Dwarven Toughness, text: "Your Hit Point maximum increases by 1 ..." }
```

`derive()` appends them to `sheet.features` with `from: 'species'` /
`from: 'background'`, which is the same list the Traits panel already reads.
Numeric parts still go through `effects`.

## Casting modes, again

`casting.prepares` decides what an empty `doc.prepared` means:

| mode | who | empty list means |
|---|---|---|
| `rest` | Cleric, Druid, Paladin, Ranger | the choice has not been made; the pool is the class list |
| `level` | Bard, Sorcerer, Warlock | everything known is ready — there is no daily list |
| `book` (or absent) | Wizard | only cantrips are ready; the book is not a loadout |

## Choice prerequisites

`requires` has three shapes, all evaluated when the option is offered:

| shape | meaning |
|---|---|
| `{ level: 19 }` | character level, on a node or on an entity |
| `{ node: 'x', has: 'y' }` | an answer given elsewhere in the graph |
| `{ level: 4, anyAbility: { of: [str, dex], min: 13 } }` | "Strength or Dexterity 13+" |

The ability clause reads the *base* score plus what a species or background
grants — never the Ability Score Improvement being taken at the same level, since
a feat must not qualify itself with the increase that pays for it.

`from` also accepts `featCategory: [origin, general]`, which is how the Ability
Score Improvement branch avoids handing out Fighting Style feats (those need the
Fighting Style feature) and Epic Boons (level 19+).

## Node groups with meaning

`group:` normally only decides which picks are mutually exclusive. Two groups are
read by the engine:

- `weapon_mastery` — every mastery pick on the character shares one pool.
- `mystic_arcanum` — the spells picked here are always prepared and are kept
  *outside* the prepared-spells column, which the Warlock table counts for the
  pact list only.
