/**
 * Items the document owns, not the pack.
 *
 * A table invents gear constantly — the loot from a session, a homebrew wand, the
 * contents of a barrel. None of that can be a pack entity: a pack is shipped data
 * with a license and a `source`, and a character document is not allowed to grow
 * one. So a custom item lives **on the document**, in `customItems[]`, and is
 * referenced from `items[]` like any other item through a `custom:` id.
 *
 * The consequence is that one resolver has to know about both: `itemFor(doc,
 * content, id)` asks the document first and the pack second, and every caller that
 * used to write `content.get(inst.itemId)` calls that instead. Anything else and a
 * custom item silently disappears from weight, from the equipment picker, and from
 * the row that shows it.
 *
 * The shape is the pack's shape, deliberately — `name`, `description`, `weight`,
 * `value`, `slot`, `type` — so a custom item and a printed one render through the
 * same code and the same item card. What a custom item does not get is:
 *
 *   - `$pack` / `$id`: those are the loader's bookkeeping, and it never saw this.
 *   - `source` / `license`: provenance is a property of shipped data.
 *   - `damage`, `armorBase`, `mastery`: numbers with rules attached. A custom
 *     weapon is a named object with a weight, not a second longsword.
 */



/** The prefix that says "look in the document, not in a pack". */
export const CUSTOM_PREFIX = 'custom:'

/** Everything the document invented, in insertion order. */
export const customItems = (doc) => (Array.isArray(doc?.customItems) ? doc.customItems : [])

/**
 * One custom item by id. Accepts the namespaced form (`custom:rope_2`) and the
 * bare slug, because a document written by hand may hold either.
 */
export function customItem(doc, itemId) {
  const bare = String(itemId ?? '').startsWith(CUSTOM_PREFIX)
    ? String(itemId).slice(CUSTOM_PREFIX.length)
    : String(itemId ?? '')
  return customItems(doc).find((item) => item.id === bare) ?? null
}

/**
 * The definition of an item, wherever it lives: document first, pack second.
 *
 * Returns null for an id nobody knows — the caller already had to handle that
 * (`'not installed'`, `'unknown item'`), and swallowing it here would turn a real
 * broken reference into a blank row.
 */
export function itemFor(doc, content, itemId) {
  const own = customItem(doc, itemId)
  if (own) return { ...own, $id: `${CUSTOM_PREFIX}${own.id}`, custom: true }
  return content?.get(itemId) ?? null
}

/** `Rope (50 ft)` -> `rope_50_ft`, and never the same slug twice. */
export function slugFor(doc, name) {
  const base = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'item'
  const taken = new Set(customItems(doc).map((item) => item.id))
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}_${n}`)) n += 1
  return `${base}_${n}`
}

/** A number a person typed into a box, or null when the box was left empty. */
function numberOrNull(value, { min = 0 } = {}) {
  if (value === '' || value === null || value === undefined) return null
  const n = Number(String(value).replace(',', '.').trim())
  if (!Number.isFinite(n) || n < min) return null
  return n
}

/**
 * Build a custom item from what the dialog collected.
 *
 * Only the name is required: the rest of a homebrewed object is often unknown at
 * the moment it is written down ("a brass key, weight, no idea"), and refusing to
 * save that would push the table back to pen and paper.
 *
 * The price is stored the way the pack stores one — `value: { gp: n }` — so
 * `priceOf` reads both through the same path and a custom item costs what it
 * costs, not what a different code path thinks.
 */
export function makeCustomItem(doc, fields = {}) {
  const name = String(fields.name ?? '').trim()
  if (!name) return { error: 'an item needs a name' }

  const weight = numberOrNull(fields.weight)
  const price = numberOrNull(fields.price)
  const description = String(fields.description ?? '').trim()

  const item = { id: slugFor(doc, name), name, custom: true }
  if (description) item.description = description
  if (weight !== null) item.weight = weight
  // `gp` and nothing else: a text box that says "price" means gold unless it says
  // otherwise, and the pack's own `value` objects still read through `priceOf`.
  if (price !== null) item.value = { gp: price }
  // Gear, and only gear: a custom item is carried silently and may sit in the
  // misc slot, because it has no rules attached to invent a real slot from.
  item.type = 'gear'
  item.slot = ['misc']

  return {
    doc: { ...doc, customItems: [...customItems(doc), item] },
    item,
  }
}

/** One denomination in gold. Same table as `app/coins.js`, which owns the display. */
const IN_GP = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 }

/** A price in gold, from the pack's `{ cp, sp, gp, pp }` shape or a bare number. */
export function priceOf(def) {
  if (!def) return 0
  if (typeof def.price === 'number') return def.price
  const value = def.value
  if (typeof value === 'number') return value
  if (!value || typeof value !== 'object') return 0
  let gp = 0
  for (const [unit, amount] of Object.entries(value)) {
    if (!(unit in IN_GP)) continue
    gp += IN_GP[unit] * (Number(amount) || 0)
  }
  return Math.round(gp * 100) / 100
}

/** The next free instance id: `i_1`, `i_2`, …, unique within the document. */
function nextUid(doc) {
  const taken = new Set((doc.items ?? []).map((inst) => inst.uid))
  let n = (doc.items ?? []).length + 1
  while (taken.has(`i_${n.toString(36)}`)) n += 1
  return `i_${n.toString(36)}`
}

/**
 * Put one more of `itemId` in the sack: a fresh instance, or one more of the stack
 * that is already there. Stacking is by `itemId`, which is also the rule the pack
 * side follows in `app/create.js`.
 */
export function addToInventory(doc, itemId, qty = 1) {
  const count = Math.max(1, Math.round(Number(qty) || 1))
  const items = [...(doc.items ?? [])]
  const existing = items.findIndex((inst) => inst.itemId === itemId)
  if (existing >= 0) {
    items[existing] = { ...items[existing], qty: items[existing].qty + count }
    return { doc: { ...doc, items } }
  }
  items.push({ uid: nextUid(doc), itemId, qty: count })
  return { doc: { ...doc, items } }
}

/**
 * `+` / `−` on an inventory row.
 *
 * Taking the last one out removes the row, and removing a worn item takes it off
 * first — a slot pointing at an instance that no longer exists is the kind of
 * dangling reference that shows up later as a wrong Armour Class.
 */
export function adjustQty(doc, uid, delta) {
  const items = [...(doc.items ?? [])]
  const index = items.findIndex((inst) => inst.uid === uid)
  if (index < 0) return { error: 'that item is not carried' }
  const step = Math.round(Number(delta) || 0)
  if (step === 0) return { doc }

  const inst = items[index]
  const qty = inst.qty + step
  if (qty >= 1) {
    items[index] = { ...inst, qty }
    return { doc: { ...doc, items } }
  }

  items.splice(index, 1)
  return { doc: { ...doc, items, equipped: dropFromEquipped(doc.equipped, uid) } }
}

/** Remove a uid from every slot, without changing anything else. */
function dropFromEquipped(equipped, uid) {
  if (!equipped) return equipped
  const next = { ...equipped }
  for (const [slot, value] of Object.entries(equipped)) {
    if (Array.isArray(value)) {
      if (!value.includes(uid)) continue
      next[slot] = value.filter((entry) => entry !== uid)
    } else if (value === uid) {
      next[slot] = null
    }
  }
  return next
}
