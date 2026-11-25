# Inventory, Equipment and Item Effects — Design

**Status:** awaiting approval
**Supersedes:** the placeholder `renderInventory` and the `KITS` table in `app/create.js`
**Builds on:** `docs/DATA-MODEL.md`, the pack system (`pack:id`, provenance allowlist, whole-entity override)

---

## Intent

Today a character's possessions are a hardcoded JS table copied onto the document at creation
(`app/create.js` → `KITS`). Three fields are read from it (`armorBase`, `dexCap`,
`shieldBonus`); nothing else about an item exists. `doc.equipped` holds *name strings*
(`{armor:'chain_mail', shield:'shield', main_hand:'greatsword'}`) and `main_hand` is read by
no code at all. There is no weapon damage anywhere in the engine, so no attack can be derived.

The goal is to make possessions first-class content: items defined once in a pack, carried by a
character as instances, worn in explicit slots, and read by the derivation pipeline so that
armour changes AC, weapons produce attacks, and consumables can be used at the table.

**Why now:** it is the last piece of Step 1b. It also unblocks Step 1c — a session tracker needs
something to spend, equip, drink and lose.

---

## Goals

- Items are pack entities (`kind: item`), like classes, feats and spells.
- A character owns **instances**, so two daggers and two potions are distinguishable.
- Explicit slots; equipping enforces what the rules enforce (two-handed, shield vs off-hand weapon).
- Weapons carry base damage **and damage types**, including several types in one hit.
- Consumables carry their **action cost** and their effects; using one is a recorded, undoable event.
- Current HP, conditions and effect-granted resources are stored state, not derived values.
- Coins in five denominations, held as separate pools.
- The top bar is frameless; selection reads as brightness.

## Non-goals

- Encumbrance enforcement (weight is recorded and totalled, never blocks).
- Full 5e condition mechanics. A condition is data with the effect fields we can already compute;
  anything we cannot compute surfaces as text.
- Homebrew/custom items authored in the UI. The pack file is the authoring surface.
- Shop, trade, or loot tables.
- Policing whether a combination of worn items "should" stack. It adds up; the DM rules.
- Attunement *rituals*; only the count is enforced.

## Anti-goals

- Weapons injecting features into the character. Direction is one-way: features and actions
  **read** equipment, equipment never grants features.
- Deriving anything that depends on "this turn". Turn state belongs to a session.
- Making the player manage slot bookkeeping the rules do not require.

---

## Approaches considered

**A. Keep items inline on the document, extend the inline shape.**
Cheapest by far, no version bump beyond adding fields. Rejected: every weapon would be a private
copy on each character, a healing potion would have no single definition, and the creator's
hardcoded kit stays hardcoded. The pack system exists precisely to avoid this.

**B. Items as pack entities; character holds `{itemId, qty}`; equipment refers to instance ids.**
Chosen. Consistent with class/feat/spell. One definition per item, overridable per pack, and the
SRD data can be dropped in as a YAML file.

**C. Hybrid — pack catalogue plus inline custom items.**
Rejected for now, but left cheap: `validateCharacter` already only checks that `items` is an
array, so a later `itemId ?? inline fields` branch can be added without a migration. YAGNI today.

**D. Slots as a fixed small set (`armour/shield/main_hand`) extended ad hoc.**
Rejected in favour of the explicit slot list below, which the operator specified.

---

## Decisions

### 1. Item content entity

`packs/srd-5.2.1/content/items.yaml`, entities of `kind: item`:

```yaml
- id: srd-5.2.1:longsword
  name: Longsword
  kind: weapon
  slot: main_hand            # null = cannot be equipped
  damage:
    - { dice: '1d8', type: slashing }
  properties: [versatile]     # versatile → 1d10 when the off hand is free
  versatile: { dice: '1d10', type: slashing }
  weight: 3
  value: { gp: 15 }

- id: srd-5.2.1:flametongue
  name: Flametongue
  kind: weapon
  slot: main_hand
  damage:
    - { dice: '1d8', type: slashing }
    - { dice: '2d6', type: fire }        # stacked types in one hit
  weight: 3
  attunement: true

- id: srd-5.2.1:shield
  name: Shield
  kind: armour
  slot: off_hand
  shieldBonus: 2
  weight: 6
  value: { gp: 10 }

- id: srd-5.2.1:chain_mail
  name: Chain Mail
  kind: armour
  slot: torso
  armorBase: 16
  dexCap: 0
  weight: 55
  value: { gp: 75 }

- id: srd-5.2.1:potion_of_healing
  name: Potion of Healing
  kind: consumable
  slot: null
  use:
    cost: action
    target: self
    effect:
      - { kind: heal, dice: '2d4', bonus: 2 }
  weight: 0.5
  value: { gp: 50 }
```

`kind` is one of `weapon | armour | consumable | gear | tool | ammunition`.
`slot` is one of the slot names below, or `null`.
Effects use the **same shape as a feature's effects** so one absorber serves both.

### 2. Slots

```js
equipped = {
  main_hand:      instanceId | null,   // melee, primary
  off_hand:       instanceId | null,   // melee secondary, or a shield
  main_hand_ranged: instanceId | null,
  off_hand_ranged:  instanceId | null,
  illumination:   instanceId | null,
  amulet:         instanceId | null,
  ring1:          instanceId | null,
  ring2:          instanceId | null,
  head:           instanceId | null,
  back:           instanceId | null,
  torso:          instanceId | null,   // body armour lives here
  legs:           instanceId | null,
  misc: [instanceId, …],               // unlimited
}
```

Rules enforced when equipping (in the mutation, not the UI):

- An item may only enter the slot its `slot` field names. `misc` accepts anything with
  `slot: misc`; items with no stated purpose use `misc`.
- The four weapon slots are **independent**. A sword in `main_hand` and a bow in
  `main_hand_ranged` coexist; so do a shield in `off_hand` and a hand crossbow in
  `off_hand_ranged`. No stance, no weapon set, no switching.
- `two-handed` blocks only the paired slot **of its own class**: a two-handed melee weapon
  occupies `main_hand` and refuses `off_hand`, and leaves both ranged slots alone; a two-handed
  ranged weapon occupies `main_hand_ranged` and refuses `off_hand_ranged`, and leaves both melee
  slots alone. Equipping a two-handed weapon clears its pair.
- `off_hand` takes either a shield or a light weapon. A shield and an off-hand weapon are
  mutually exclusive, which is 5e-correct.
- `ring1`/`ring2` are the only duplicated singletons.
- Attunement: at most 3 equipped items with `attunement: true`.

### 3. Character document shape

```js
items: [{ uid, itemId, qty }]         // carried; uid is the instance id
equipped: { …slots in §2 }
coins: { cp, sp, ep, gp, pp }         // separate pools, never auto-converted
hp: { current: 39 }                   // state, never derived; hpMax comes from derive
log: [{ at, kind, text, revert }]     // tail of undoable events, newest last
conditions: [{ id, source, note }]    // see §6
```

`data version` bumps to **3**; documents from version 2 are retired by the existing gate.

**Layout: one page, top down. No tabs, no columns.**

```
┌──────────────────────────────────────────────────────────────────┐
│ EQUIPMENT                                        3/3 attuned     │
│ main hand    Longsword                                        ×  │
│ off hand     Shield                                          ×  │
│ main ranged  —                                                   │
│ off ranged   —                                                   │
│ illumination Torch                                           ×  │
│ amulet       —                                                   │
│ ring 1       —                                                   │
│ ring 2       —                                                   │
│ head         —                                                   │
│ back         —                                                   │
│ torso        Chain Mail                                      ×  │
│ legs         —                                                   │
│ misc         —                                                   │
├──────────────────────────────────────────────────────────────────┤
│ GP 15 │ cp [0]  sp [0]  ep [0]  gp [15]  pp [0]                  │
├──────────────────────────────────────────────────────────────────┤
│ INVENTORY                                                        │
│ ▣ Potion of Healing    ×2    1 lb    USE · ACTION                │
│ ▣ Torch                ×5    5 lb    USE · OBJECT                │
│ ▣ Dagger               ×2    2 lb                                │
└──────────────────────────────────────────────────────────────────┘
```

- **Equipment** — full width, one line per slot in §2 order, **every slot listed, empty
  ones included**, so what is free is visible at a glance. Clicking a line opens the slot
  picker; `×` unequips. Title reads `EQUIPMENT`, not `WORN`.
- **Coins** — a single horizontal strip directly **under** the equipment, never beside it.
  The gp equivalent leads on the left, divided off; then the five denominations as
  label/field pairs in one row.
- **Inventory** — full width, below: everything owned, equipped or not, with qty, weight and
  the action cost of anything usable.

Each panel is a full-width band; nothing is squeezed into a side column.

### Coin entry grammar

Each denomination is a text field. On commit:

| typed | meaning | result (current gp = 15) |
|---|---|---|
| `10+10` | a value, evaluated | 20 |
| `15` | a value | 15 |
| `+5` | delta on the current value | 20 |
| `-3` | delta on the current value | 12 |
| `7-2` | a value, evaluated | 5 |
| `` (empty) | rolled back, like invalid input | unchanged |
| anything else | refused, field reverts | — |

Only digits, spaces, `+` and `-` are accepted; the sum is clamped to `0 … 999999`. An empty field
is a rollback, not a zero: clearing the box and leaving it does nothing. No
multiplication, no parentheses, no currency conversion — the field is an amount of *that*
denomination and nothing else.

### 4. Weapons and attacks

`derive` gains `attacks: [{ name, slot, toHit, damage:[{dice,type}], properties, ranged }]`.

- Exactly one entry per filled weapon slot — up to four: `main_hand`, `main_hand_ranged`,
  `off_hand`, `off_hand_ranged`. Each is computed and shown on its own; no slot is "active" and
  no switching is required.
- `toHit` = proficiency (if the class grants it) + STR or DEX. `finesse` and all `ranged` weapons
  take the better of STR/DEX; ranged weapons always DEX.
- `damage` is the item's list verbatim. Crits double every entry; the UI does the doubling, not
  the engine.
- `versatile` switches to the `versatile` damage when `off_hand` is empty.
- Two-weapon fighting is not assumed: `off_hand` simply produces its own entry, flagged
  `offHand: true`. The action economy decides whether it is used.

### 5. Effects, consumables, action economy

Items and features share one effects shape, absorbed by the existing `absorb()`:

```js
effect: [
  { kind: 'heal', dice: '2d4', bonus: 2 },              // hp.current
  { kind: 'ac', value: 1 },                             // adds; see stacking below
  { kind: 'speed', value: 10 },
  { kind: 'attackDisadvantage', value: true },
  { kind: 'condition', id: 'srd-5.2.1:poisoned' },         // applies a status, §6
]
```

There is **no** `grant` effect kind. Anything that changes the action economy is a status (§6);
the operator's reason: one rule cannot conclude every item, so the session is what considers it.

`use.cost` is `action | bonus | reaction | free | object` (5e's object interaction).
Using an item:

1. rolls or states the effect,
2. writes one `log` entry with a `revert` closure-equivalent (the prior `hp.current`, the
   condition added, the qty decremented),
3. decrements `qty`, removing the instance at 0.

**Action budget is not stored on the document.** `{action:1, bonus:1, reaction:1}` is per turn and
only meaningful inside a session; the sheet shows the cost of a consumable as text until Step 1c
owns the budget. What *is* stored is the status that will change it (`actionEconomy` deltas, §6),
because a status persists across turns and the budget does not.

**Stacking: everything stacks.** Every `ac` bonus from every equipped item is summed, with no
bonus types, no "highest wins", no cap. Three hats are +3 AC if that is what the DM allowed.
This is deliberate: there is no single rule that concludes the item space, so the software adds
up what is worn and the DM adjudicates. `misc` being unlimited is only safe because of this
decision, not in spite of it.

### 6. Conditions

`kind: condition` pack entities with the same effect shape, **plus an action-economy delta**:

```yaml
- id: srd-5.2.1:poisoned
  name: Poisoned
  effect: [{ kind: attackDisadvantage, value: true }]

- id: srd-5.2.1:hasted            # not SRD wording; the shape is the point
  name: Hasted
  effect:
    - { kind: 'ac', value: 2 }
    - { kind: 'speed', value: 0 }        # doubled, announced as text
  actionEconomy: { action: 1, bonus: 0, reaction: 0 }
```

Conditions record `{id, source, note}` on the document. `derive` absorbs their static effects
after items and before the sheet is read out. The `actionEconomy` deltas are **not** absorbed by
`derive` — they are read by the session tracker (Step 1c) when it builds each turn's budget, so a
"grants one more action" status is one number the session sums, not special-case code in the item
system. Anything without a computable field is printed as text on the sheet, never silently
dropped.

### 7. Coins

Five pools stored literally. The UI shows each pool and a `gp equivalent` computed for display
only (`cp/100 + sp/10 + ep/2 + gp + pp*10`). No conversion ever writes back.

### 8. Top bar

`.chip` and the nav buttons lose `border` and the pill background; unselected is dimmed
(`--ink-faint`), selected is full brightness (`--ink`) with no ring. The existing `tabs` styling
already does this for the character tabs; the header nav is brought in line.

---

## Constraints

- Zero dependencies, no build step, vanilla ES modules — unchanged.
- `derive` stays pure; everything in §3 marked *state* is passed in, never recomputed.
- Engine tests are the gate: every new rule in §2, §4 and §5 gets a test before implementation.
- Existing stored characters are exported to a bundle file before the data version bump.

## What is left to the builder

- Exact CSS for the two-up top row, the slot lines, and the coin column width.
- The `absorb()` extension points for the new effect kinds.
- Which SRD items to include in the first `items.yaml` cut (suggested: the five weapons and two
  armours the Fighter kit already names, plus potion of healing, a torch, a dagger, a longbow,
  and studded leather).
- Order of the tab-internal layout.

## Rollback

Data version 3 retires version-2 documents on load. The export bundle written before the bump is
the restore path; re-import lands in the same shape because the character shape only gains fields.
