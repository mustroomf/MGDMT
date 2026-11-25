# Inventory & Equipment Implementation Plan

> **For agentic workers:** execute task by task, in order. Steps use `- [ ]`.

**Goal:** items become pack content, worn in explicit slots, read by `derive` for AC and attacks; one Inventory page holds equipment, coins and carried goods.

**Architecture:** pure logic in `engine/` (`equipment.js` for slot rules, `derive.js` for views), DOM only in `app/screens/inventory.js`. Coins parsing is a pure function in `app/coins.js`.

**Tech Stack:** vanilla ES modules, zero dependencies, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-24-inventory-equipment-design.md`

## Global Constraints

- No dependencies, no build step.
- `derive` stays pure: no "this turn" state; `hp.current` is passed in, never recomputed.
- Every rule in the spec's §2 (slots), §4 (attacks), §5 (effects), §7 (coins) gets a test before code.
- Data version 3; existing documents are **archived, not deleted**.

---

### Task 1: Deploy safety and dead code

**Files:** `app/platform.js`, `app/screens/sheet.js` (delete)

- [ ] `enforceDataVersion` copies every `goobable/` key it is about to retire into `goobable/archive/v<old>` before dropping it, so the bump is reversible.
- [ ] Delete `app/screens/sheet.js` (no importer).
- [ ] `node --test` still 52/52.

### Task 2: Item content

**Files:** `packs/srd-5.2.1/content/items.yaml` (create), `packs/srd-5.2.1/manifest.json`

**Interfaces → produces:** entities `srd-5.2.1:<id>` with `kind: item`, fields `name, kind, slot, damage[], versatile, properties[], armorBase, dexCap, shieldBonus, use{cost,effect[]}, weight, value{copper…}, attunement`.

- [ ] Write ~14 items: longsword, greatsword, dagger, handaxe, longbow, shield, chain_mail, studded_leather, torch, potion_of_healing, rope, backpack, arrows, holy_water.
- [ ] Add the file to `manifest.files`.
- [ ] Test: `loadContent().list('item').length === 14`, and every item's `slot` is `null` or a known slot name.

### Task 3: Document shape and validation

**Files:** `engine/schema.js`, `app/platform.js` (DATA_VERSION = 3)

**Interfaces → produces:** `SLOTS` (ordered names), `MULTI_SLOTS = ['misc']`, `DEFAULT_EQUIPPED`.

- [ ] `items: [{uid, itemId, qty}]` — uid and itemId non-empty strings, qty ≥ 1.
- [ ] `equipped` keys ⊆ SLOTS; singletons are `string | null`; `misc` is an array.
- [ ] `coins: {cp,sp,ep,gp,pp}` integers ≥ 0; missing keys default to 0.
- [ ] `hp: {current}` integer ≥ 0 and ≤ 9999; `log` array; `conditions` array of `{id}`.
- [ ] Tests for each rejection.

### Task 4: Slot rules (pure)

**Files:** `engine/equipment.js` (create), `tests/equipment.test.js`

**Interfaces → produces:** `equip(doc, uid, slot, content) -> {doc, error}`, `unequip(doc, slot, uid, content) -> {doc, error}`, `equippedList(doc, content) -> [{slot, item}]`, `attunedCount(doc, content)`.

- [ ] Reject: item not carried, slot mismatch, two-handed pair conflict within its own class, shield vs off-hand weapon, a fourth attuned item.
- [ ] `misc` accepts many; `ring1`/`ring2` are distinct.
- [ ] Two-handed melee clears `off_hand` only; two-handed ranged clears `off_hand_ranged` only.

### Task 5: Derivation — AC, weight, attacks

**Files:** `engine/derive.js`, `tests/model.test.js`

- [ ] `computeAc` reads `torso` (armour), `off_hand` (shield or weapon), and every equipped item's `effects.ac`; **all bonuses sum**, no type filtering.
- [ ] `weight` = sum of `qty × item.weight`; `capacity` = STR × 15 (advisory).
- [ ] `attacks` = one entry per filled weapon slot, `{slot, name, toHit, damage[], properties, ranged, offHand}`.
- [ ] `finesse` uses the better of STR/DEX; ranged uses DEX; `versatile` uses the bigger die when `off_hand` is empty.

### Task 6: Consumables

**Files:** `engine/equipment.js`, `tests/equipment.test.js`

- [ ] `useItem(doc, uid, content, {roll})` → decrements qty, writes `hp.current` for `heal`, appends one `log` entry carrying the previous HP so the screen can undo, removes the instance at 0, applies `condition` effects.

### Task 7: Coins grammar

**Files:** `app/coins.js` (create), `tests/coins.test.js`

- [ ] `parseAmount(text, current) -> number | null` — `null` means rollback (empty or invalid).
- [ ] `10+10 → 20`, `+5 → current+5`, `-3 → current-3`, `7-2 → 5`, clamped `0…999999`.
- [ ] `gpEquivalent(coins)` for display only.

### Task 8: Inventory screen

**Files:** `app/screens/inventory.js` (rewrite), `app/css`

- [ ] One page: `EQUIPMENT` (larger share, every slot incl. empty) + `COINS` (narrow, vertical, gp-equivalent on top) sharing one row; `INVENTORY` full width below.
- [ ] Slot line opens the slot picker; `×` unequips; usable items get a `use` affordance that names the action cost.
- [ ] Coin fields commit on blur through `parseAmount`; invalid or empty rolls back.

### Task 9: Frameless top bar

**Files:** `app.css`

- [ ] `.chip` and `.nav` buttons lose `border` and the pill background; unselected dims to `--ink-faint`, selected is `--ink`.

### Task 10: Verify

- [ ] `node --test` all green.
- [ ] Browser: create a Fighter, open Inventory, equip/unequip, check AC and the four attack rows, drink a potion, edit coins with `10+10` and `+5`.
- [ ] Screenshot; bump `BUILD`; serve under a fresh `/vN/`.
