/**
 * Equipment rules. Pure: every function takes a document and returns a new
 * one, so the screen decides when to save and the tests can call it directly.
 *
 * The rules live here, not in the UI. A slot line that greys a button is a
 * courtesy; this is what actually refuses.
 */

import { itemFor } from './custom-items.js'
import { MULTI_SLOTS, SLOTS, normalizeEquipped } from './schema.js'

const PAIRED = {
  main_hand: 'off_hand',
  off_hand: 'main_hand',
  main_hand_ranged: 'off_hand_ranged',
  off_hand_ranged: 'main_hand_ranged',
}

const isTwoHanded = (def) => (def?.properties ?? []).includes('two-handed')

/** [{slot, uid, inst, def}] for everything worn, in slot order. */
export function equippedList(doc, content) {
  const carried = new Map((doc.items ?? []).map((inst) => [inst.uid, inst]))
  const out = []
  const equipped = normalizeEquipped(doc.equipped)
  for (const slot of SLOTS) {
    const value = equipped[slot]
    for (const uid of MULTI_SLOTS.has(slot) ? value : [value]) {
      if (!uid) continue
      const inst = carried.get(uid)
      if (!inst) continue
      const def = itemFor(doc, content, inst.itemId)
      if (!def) continue
      out.push({ slot, uid, inst, def })
    }
  }
  return out
}

export function attunedCount(doc, content) {
  return equippedList(doc, content).filter((w) => w.def.attunement === true).length
}

/**
 * Why `uid` cannot go in `slot`, or null when it can.
 *
 * `misc` is the open slot: it takes any equipable item, more than one, which is
 * how two hats or an unclassified trinket end up worn.
 */
export function canEquip(doc, uid, slot, content) {
  if (!SLOTS.includes(slot)) return `unknown slot '${slot}'`
  const inst = (doc.items ?? []).find((i) => i.uid === uid)
  if (!inst) return 'that item is not carried'
  const def = itemFor(doc, content, inst.itemId)
  if (!def) return `'${inst.itemId}' is not installed`

  const declared = def.slot == null ? [] : [].concat(def.slot)
  if (declared.length === 0) return `${def.name ?? def.$id} cannot be worn`
  if (slot !== 'misc' && !declared.includes(slot)) {
    return `${def.name ?? def.$id} belongs in ${declared.join(' or ')}`
  }

  // Attunement is capped at three (SRD 5.2.1, "Magic Items": "No More Than Three
  // Items"). It is **not** refused here: the operator's ruling (2026-11-28) is that a
  // rule the table can break at their own table should not be an error the app will not
  // write. `equip` adds the warning instead, and the sheet prints it.
  //
  // A two-handed weapon displaces its pair rather than being refused by it:
  // `equip` clears the pair, so there is nothing left to check here.
  return null
}

/** Put `uid` in `slot`. Returns `{doc}` or `{error}` and never mutates. */
export function equip(doc, uid, slot, content) {
  const error = canEquip(doc, uid, slot, content)
  if (error) return { error }

  const equipped = normalizeEquipped(doc.equipped)
  const inst = (doc.items ?? []).find((i) => i.uid === uid)
  const def = itemFor(doc, content, inst.itemId)

  if (MULTI_SLOTS.has(slot)) {
    if (!equipped[slot].includes(uid)) equipped[slot] = [...equipped[slot], uid]
  } else {
    equipped[slot] = uid
  }

  // A two-handed weapon takes its pair with it, and only its pair: a two-handed
  // bow leaves the melee hand alone, and vice versa.
  if (isTwoHanded(def)) {
    const pair = PAIRED[slot]
    if (pair && !MULTI_SLOTS.has(pair)) equipped[pair] = null
  }

  const next = { ...doc, equipped }
  const warnings = []
  if (def.attunement === true) {
    const attuned = equippedList(next, content).filter((w) => w.def.attunement === true)
    if (attuned.length > 3) {
      warnings.push(`four items are attuned — the rules allow three (${attuned
        .map((w) => w.def.name ?? w.def.$id).join(', ')})`)
    }
  }

  return warnings.length ? { doc: next, warnings } : { doc: next }
}

export function unequip(doc, slot, uid, content) {
  if (!SLOTS.includes(slot)) return { error: `unknown slot '${slot}'` }
  const equipped = normalizeEquipped(doc.equipped)
  if (MULTI_SLOTS.has(slot)) {
    equipped[slot] = equipped[slot].filter((u) => u !== uid)
  } else {
    if (uid && equipped[slot] !== uid) return { error: 'that slot holds something else' }
    equipped[slot] = null
  }
  return { doc: { ...doc, equipped } }
}

/** `2d4+2` → a number. Injected in tests so the result is checkable. */
export function rollDice(spec, random = Math.random) {
  const match = /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/.exec(String(spec).trim())
  if (!match) return 0
  const [, count, sides, sign, flat] = match
  let total = 0
  for (let i = 0; i < Number(count); i++) total += 1 + Math.floor(random() * Number(sides))
  if (sign) total += (sign === '-' ? -1 : 1) * Number(flat ?? 0)
  return total
}

/**
 * Use a consumable: apply its effects, decrement the stack, record one log
 * entry that carries the previous HP so the screen can undo it.
 *
 * `hpMax` is not derived here — the caller passes the sheet's value, because
 * healing has to clamp against the character's maximum, not against 9999.
 */
export function useItem(doc, uid, content, { roll = rollDice, hpMax = 9999 } = {}) {
  const inst = (doc.items ?? []).find((i) => i.uid === uid)
  if (!inst) return { error: 'that item is not carried' }
  const def = itemFor(doc, content, inst.itemId)
  if (!def) return { error: `'${inst.itemId}' is not installed` }
  if (!def.use) return { error: `${def.name ?? def.$id} is not usable` }

  const before = doc.hp?.current ?? hpMax
  let current = before
  let text = `used ${def.name ?? def.$id}`
  const notes = []
  const conditions = [...(doc.conditions ?? [])]

  for (const effect of def.use.effect ?? []) {
    if (effect.kind === 'heal') {
      const amount = roll(effect.dice) + (effect.bonus ?? 0)
      const after = Math.min(hpMax, current + amount)
      notes.push(`healed ${after - current}`)
      current = after
    } else if (effect.kind === 'condition' && typeof effect.id === 'string') {
      conditions.push({ id: effect.id, source: def.$id, note: null })
      notes.push(`gained ${effect.id.split(':').pop()}`)
    } else if (effect.kind === 'damage') {
      const amount = roll(effect.dice)
      notes.push(`${amount} ${effect.damageType ?? ''} damage to the target`.trim())
    }
  }
  if (notes.length) text += ` — ${notes.join(', ')}`

  const items = inst.qty > 1
    ? doc.items.map((i) => (i.uid === uid ? { ...i, qty: i.qty - 1 } : i))
    : doc.items.filter((i) => i.uid !== uid)

  const equipped = normalizeEquipped(doc.equipped)
  if (inst.qty <= 1) {
    for (const slot of SLOTS) {
      if (MULTI_SLOTS.has(slot)) equipped[slot] = equipped[slot].filter((u) => u !== uid)
      else if (equipped[slot] === uid) equipped[slot] = null
    }
  }

  return {
    doc: {
      ...doc,
      items,
      equipped,
      conditions,
      hp: { current },
      log: [...(doc.log ?? []), {
        at: new Date().toISOString(),
        kind: 'use',
        text,
        revert: { hp: before, uid, itemId: inst.itemId, qty: 1, cost: def.use.cost ?? null },
      }],
    },
  }
}

/* ── what a weapon's properties mean ───────────────────────────────────────
 *
 * SRD 5.2.1, "Equipment → Weapons → Properties". Generated from the data rather
 * than written into each item's prose: the pack already says `versatile`, so the
 * sentence that explains versatile should not be copied 39 times and then drift.
 *
 * `ranged` is a category, not a property, and carries no text of its own; `range`
 * is rendered from the weapon's `range` pair. Order follows the printed list so
 * two weapons with the same properties read identically.
 */
const PROPERTY_ORDER = [
  'ammunition', 'finesse', 'heavy', 'light', 'loading', 'reach', 'thrown', 'two-handed', 'versatile', 'range',
]

const PROPERTY_TEXT = {
  ammunition: 'Ammunition — each attack spends one piece of ammunition, and loading a one-handed weapon '
    + 'takes a free hand. After a fight you can spend a minute to recover half of what you used.',
  finesse: 'Finesse — use Strength or Dexterity, your choice, for the attack roll and the damage roll, '
    + 'and the same one for both.',
  heavy: 'Heavy — disadvantage on your attack rolls if your Strength score is below 13 with a melee weapon, '
    + 'or your Dexterity is below 13 with a ranged one.',
  light: 'Light — when you attack with it as part of the Attack action you can make one extra attack as a '
    + 'Bonus Action with a different Light weapon, without your ability modifier on that damage unless it is negative.',
  loading: 'Loading — one shot per action, Bonus Action or Reaction, however many attacks you have.',
  reach: 'Reach — your reach with it is 5 feet longer, for opportunity attacks too.',
  thrown: 'Thrown — you can throw it to make a ranged attack and draw it as part of that attack; a melee '
    + 'weapon uses the same ability modifier as its melee attack.',
  'two-handed': 'Two-Handed — it needs both hands when you attack with it.',
  versatile: 'Versatile — one hand or two; two hands deal the damage in brackets.',
}

/**
 * `[{ id, label, text }]` — one entry per property that has a consequence, in
 * printed order. Unknown tokens are skipped here and caught by the test suite.
 */
export function weaponProperties(def) {
  const properties = new Set(def?.properties ?? [])
  const out = []
  for (const id of PROPERTY_ORDER) {
    if (id === 'range') {
      const range = def?.range
      if (!range || typeof range.normal !== 'number') continue
      out.push({
        id: 'range',
        label: 'Range',
        text: `Range — ${range.normal}/${range.long} feet. Beyond ${range.normal} feet you have disadvantage; `
          + `you cannot attack past ${range.long} feet.`,
      })
      continue
    }
    if (!properties.has(id)) continue
    const text = id === 'versatile' && def?.versatile?.dice
      ? `${PROPERTY_TEXT.versatile} Here that is ${def.versatile.dice}.`
      : PROPERTY_TEXT[id]
    if (!text) continue
    out.push({ id, label: id === 'two-handed' ? 'Two-Handed' : id[0].toUpperCase() + id.slice(1), text })
  }
  return out
}
