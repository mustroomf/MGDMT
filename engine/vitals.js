/**
 * Vitals and rests: the part of the sheet that changes during play.
 *
 * `engine/derive.js` answers "what is your maximum". Everything here answers
 * "how much of it is left", and it does so by editing the document, not the
 * sheet — because a remainder is a fact about the character, not a fact about
 * the rules. One consequence worth stating: **every function is a document
 * transform**. Give it a doc and a sheet, get a new doc back. No hidden state,
 * no clock, no storage — which is what lets the same code serve the sheet now
 * and a session overlay later without being rewritten.
 *
 * The six stored remainders:
 *
 *   hp.current        hit points left
 *   hp.temp           temporary hit points, spent before `current`
 *   slotsSpent        { spellLevel: n }   (engine/magic.js owns this one)
 *   pactSpent         n                   (same file)
 *   resourcesSpent    { resourceId: n }
 *   hitDiceSpent      { classId: n }
 *   concentration     spell id            (one name, held until replaced)
 *
 * A zero is pruned rather than stored: `{}` and `{ second_wind: 0 }` must not
 * become two spellings of the same thing, because then every reader has to know
 * both and one of them will forget.
 *
 * What is deliberately absent: conditions, exhaustion, death saves. Those belong
 * to the session overlay (docs/DESIGN.md §6), and putting a second copy here
 * would give the table two places to look and one to forget. Concentration is
 * the exception, and it is the exception because it needs no round structure at
 * all — it is one name that the next concentrating spell replaces.
 */

import { derive } from './derive.js'
import { rollDice } from './magic.js'

/** The log is the undo stack; every mutation writes one entry. */
function logged(doc, kind, text, revert) {
  return {
    ...doc,
    log: [...(doc.log ?? []), { at: new Date().toISOString(), kind, text, revert }],
  }
}

/** The current total, defaulting to full for a document saved before this existed. */
function currentOf(doc, sheet) {
  const value = doc.hp?.current
  return Number.isInteger(value) ? value : sheet.hpMax
}

function withHp(doc, current, temp) {
  const next = { ...(doc.hp ?? {}) }
  delete next.max
  if (Number.isInteger(doc.hp?.max)) next.max = doc.hp.max
  next.current = current
  if (temp) next.temp = temp
  else delete next.temp
  return next
}

/**
 * Reduce the pool of spent counters, dropping the ones that reach zero.
 * One helper for `resourcesSpent` and `hitDiceSpent` so the pruning rule has
 * exactly one implementation.
 */
function prune(map = {}) {
  const out = {}
  for (const [key, value] of Object.entries(map)) if (Number(value) > 0) out[key] = Number(value)
  return out
}

// --- damage, healing, temporary hit points --------------------------------

/**
 * Damage is spent on temporary hit points first, then on the total. It floors
 * at zero: a character at 0 is dying, not at −12, and the overflow is reported
 * so the table can see how much of the hit was wasted.
 */
export function damage(doc, sheet, amount, { type = null } = {}) {
  const raw = Math.max(0, Math.floor(Number(amount) || 0))
  const { n, note } = mitigate(raw, sheet.defences, type)
  const before = currentOf(doc, sheet)
  const tempBefore = Number(doc.hp?.temp) || 0
  const absorbed = Math.min(tempBefore, n)
  const temp = tempBefore - absorbed
  const applied = Math.min(before, n - absorbed)
  const current = before - applied

  const parts = []
  if (absorbed) parts.push(`${absorbed} to temporary HP`)
  if (applied) parts.push(`${applied} damage`)
  if (n > absorbed + applied) parts.push(`${n - absorbed - applied} wasted`)
  const next = logged(
    { ...doc, hp: withHp(doc, current, temp) },
    'damage',
    `${n}${type ? ` ${type}` : ''} damage${note ? ` (${note})` : ''}${
      parts.length ? ` — ${parts.join(', ')}` : ''}`,
    { hp: before, temp: tempBefore },
  )
  return { doc: next, applied, absorbed, dealt: n, type }
}

/**
 * What a damage type does to the number before it is spent.
 *
 * Order is the SRD's, and the order matters: "adjustments … first; Resistance is
 * applied second; and Vulnerability is applied third" (5.2.1, "Order of
 * Application"). The only adjustment this app makes is none — an untyped hit is
 * the caller's total, already adjusted — so resistance then vulnerability is the
 * whole pipeline. Immunity is not a halving to zero: it is no damage at all, and
 * says so.
 *
 * `all` is accepted in place of a type, because several 5.2.1 features grant
 * resistance to everything and one list is cheaper than a special case.
 */
function mitigate(amount, defences, type) {
  if (!type || !amount) return { n: amount, note: null }
  const names = (list) => (list ?? []).includes(type) || (list ?? []).includes('all')

  if (names(defences?.immunities)) return { n: 0, note: `immune to ${type}` }
  let n = amount
  const notes = []
  if (names(defences?.resistances)) {
    n = Math.floor(n / 2)
    notes.push(`resistance to ${type}`)
  }
  if (names(defences?.vulnerabilities)) {
    n *= 2
    notes.push(`vulnerable to ${type}`)
  }
  return { n, note: notes.length ? notes.join(', ') : null }
}

/** Healing stops at the maximum and reports the HP actually gained. */
export function heal(doc, sheet, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0))
  const before = currentOf(doc, sheet)
  const current = Math.min(sheet.hpMax, before + n)
  const gained = current - before
  const next = logged(
    { ...doc, hp: withHp(doc, current, Number(doc.hp?.temp) || 0) },
    'heal',
    `healed ${gained}${gained < n ? ` of ${n} (at maximum)` : ''}`,
    { hp: before },
  )
  return { doc: next, healed: gained }
}

/**
 * Set the total outright, clamped to `0..hpMax`.
 *
 * This is not a shortcut around `damage`: a damage roll and a typed total are
 * two different intents. Typing 10 means "my HP is 10", so it must not be eaten
 * by temporary hit points on the way in, and it must not floor at 0 mid-way.
 */
export function setHp(doc, sheet, amount) {
  const before = currentOf(doc, sheet)
  const n = Math.floor(Number(amount) || 0)
  const current = Math.max(0, Math.min(sheet.hpMax, n))
  const next = logged(
    { ...doc, hp: withHp(doc, current, Number(doc.hp?.temp) || 0) },
    'hp',
    `HP set to ${current}${current < n ? ' (at maximum)' : ''}`,
    { hp: before },
  )
  return { doc: next }
}

/**
 * Temporary hit points replace, they never add — that is the whole rule, and a
 * second source setting a lower number is supposed to lower it.
 */
export function setTempHp(doc, sheet, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0))
  const before = Number(doc.hp?.temp) || 0
  const next = logged(
    { ...doc, hp: withHp(doc, currentOf(doc, sheet), n) },
    'temp',
    n ? `${n} temporary HP` : 'temporary HP cleared',
    { temp: before },
  )
  return { doc: next }
}

// --- resource pools --------------------------------------------------------

function poolOf(sheet, id) {
  return (sheet.resources ?? []).find((entry) => entry.id === id) ?? null
}

const spentOf = (doc, id) => Number(doc.resourcesSpent?.[id]) || 0

export function spendResource(doc, sheet, id, count = 1) {
  const pool = poolOf(sheet, id)
  if (!pool) return { error: 'no such resource' }
  const n = Math.max(1, Math.floor(Number(count) || 1))
  const used = spentOf(doc, id)
  if (used + n > pool.max) return { error: `no ${pool.name} left` }
  const next = logged(
    { ...doc, resourcesSpent: prune({ ...doc.resourcesSpent, [id]: used + n }) },
    'spend',
    `${pool.name} ${used + n}/${pool.max}`,
    { resourcesSpent: { ...(doc.resourcesSpent ?? {}) } },
  )
  return { doc: next }
}

export function refundResource(doc, sheet, id, count = 1) {
  const pool = poolOf(sheet, id)
  if (!pool) return { error: 'no such resource' }
  const n = Math.max(1, Math.floor(Number(count) || 1))
  const used = spentOf(doc, id)
  const next = logged(
    { ...doc, resourcesSpent: prune({ ...doc.resourcesSpent, [id]: Math.max(0, used - n) }) },
    'refund',
    `${pool.name} ${Math.max(0, used - n)}/${pool.max}`,
    { resourcesSpent: { ...(doc.resourcesSpent ?? {}) } },
  )
  return { doc: next }
}

// --- hit dice --------------------------------------------------------------

/**
 * `sheet.hitDice` is keyed by the class's own bare id, so that is the key this
 * module stores. A caller naming the namespaced form (`srd-5.2.1:wizard`) is
 * normalised, because both spellings are in use elsewhere in the app and a
 * silent mismatch would read as "you have no dice".
 */
function hitDieKey(sheet, classId) {
  const table = sheet.hitDice ?? {}
  if (classId in table) return classId
  const bare = String(classId).replace(/^[^:]+:/, '')
  return bare in table ? bare : null
}

export function hitDiceLeft(doc, sheet, classId) {
  const key = hitDieKey(sheet, classId)
  if (!key) return 0
  return Math.max(0, (sheet.hitDice[key] ?? 0) - (Number(doc.hitDiceSpent?.[key]) || 0))
}

/**
 * Spend one Hit Die: roll the class's die, add the Constitution modifier, heal
 * at least 1. A character already at full still spends the die — that is the
 * player's mistake to make, and silently refusing would hide it.
 */
export function spendHitDie(doc, sheet, content, classId, { roll = rollDice } = {}) {
  const key = hitDieKey(sheet, classId)
  if (!key || hitDiceLeft(doc, sheet, key) <= 0) return { error: 'no Hit Dice left' }
  const def = content.get(classId) ?? content.get(key)
  const die = Number(def?.hitDie)
  if (!Number.isInteger(die)) return { error: `class '${key}' has no numeric hitDie` }

  const rolled = roll(`1d${die}`)
  const healed = Math.max(1, rolled + sheet.abilities.con.mod)
  const gained = Math.min(sheet.hpMax, currentOf(doc, sheet) + healed) - currentOf(doc, sheet)
  const used = (Number(doc.hitDiceSpent?.[key]) || 0) + 1

  const next = logged(
    {
      ...doc,
      hp: withHp(doc, currentOf(doc, sheet) + gained, Number(doc.hp?.temp) || 0),
      hitDiceSpent: prune({ ...doc.hitDiceSpent, [key]: used }),
    },
    'hit_die',
    `spent a d${die} (${rolled}) → ${gained} HP`,
    { hp: currentOf(doc, sheet), hitDiceSpent: { ...(doc.hitDiceSpent ?? {}) } },
  )
  return { doc: next, healed, gained }
}

// --- rests -----------------------------------------------------------------

/**
 * Short rest, one hour. Only what the content says comes back on a short rest
 * comes back: `reset: 'short_rest'` pools, and Pact Magic. Hit Dice are spent
 * separately — a short rest is the *opportunity* to spend them, not the spend.
 */
export function shortRest(doc, sheet) {
  const resourcesSpent = { ...(doc.resourcesSpent ?? {}) }
  const refunded = []
  for (const pool of sheet.resources ?? []) {
    if (pool.reset !== 'short_rest') continue
    if (Number(resourcesSpent[pool.id]) > 0) refunded.push(pool.name)
    delete resourcesSpent[pool.id]
  }
  const pact = Number(doc.pactSpent) || 0

  const text = ['short rest', refunded.length ? refunded.join(', ') : null, pact ? 'pact slots' : null]
    .filter(Boolean).join(' · ')
  const next = logged(
    {
      ...doc,
      hp: withHp(doc, currentOf(doc, sheet), Number(doc.hp?.temp) || 0),
      pactSpent: 0,
      resourcesSpent: prune(resourcesSpent),
    },
    'rest',
    text,
    {
      hp: currentOf(doc, sheet),
      pactSpent: pact,
      resourcesSpent: { ...(doc.resourcesSpent ?? {}) },
    },
  )
  return { doc: next }
}

/**
 * Long rest, eight hours. Everything comes back and you regain **half your total
 * Hit Dice, minimum one** — half of the character's whole dice pool, not half of
 * what was spent, which is why the number is read off the sheet.
 *
 * With two classes the dice regained are handed out in class order until the
 * budget is gone. The SRD does not say which class's die you get back; picking
 * an order and saying so is better than an arbitrary split nobody can predict.
 */
export function longRest(doc, sheet) {
  const revert = {
    hp: currentOf(doc, sheet),
    temp: Number(doc.hp?.temp) || 0,
    slotsSpent: { ...(doc.slotsSpent ?? {}) },
    pactSpent: Number(doc.pactSpent) || 0,
    resourcesSpent: { ...(doc.resourcesSpent ?? {}) },
    hitDiceSpent: { ...(doc.hitDiceSpent ?? {}) },
  }

  const hitDiceSpent = { ...(doc.hitDiceSpent ?? {}) }
  const total = Object.values(sheet.hitDice ?? {}).reduce((n, v) => n + v, 0)
  let budget = Math.max(1, Math.floor(total / 2))
  for (const [
    classId, _total,
  ] of Object.entries(sheet.hitDice ?? {})) {
    if (budget <= 0) break
    const spent = Number(hitDiceSpent[classId]) || 0
    const back = Math.min(spent, budget)
    if (back > 0) {
      hitDiceSpent[classId] = spent - back
      budget -= back
    }
  }

  const next = logged(
    {
      ...doc,
      hp: withHp(doc, sheet.hpMax, 0),
      slotsSpent: {},
      pactSpent: 0,
      resourcesSpent: {},
      hitDiceSpent: prune(hitDiceSpent),
    },
    'rest',
    `long rest · ${Math.max(1, Math.floor(total / 2))} Hit Dice regained`,
    revert,
  )
  return { doc: next }
}

// --- concentration ---------------------------------------------------------

/**
 * Concentration, held as a spell id.
 *
 * It needs no round structure — that is why it is here and conditions are not —
 * but it does need a real transform rather than a UI-level field write, because
 * the log is the undo stack and a state the sheet shows must be a state the
 * table can take back. Setting a spell is not additive: casting a second
 * concentrating spell *ends* the first, so this replaces.
 */
export function setConcentration(doc, spellId) {
  const next = String(spellId ?? '').trim()
  if (!next) return { error: 'a spell is needed' }
  if (doc.concentration === next) return { doc }
  return {
    doc: logged(
      { ...doc, concentration: next },
      'concentrate',
      `concentrating: ${next}`,
      { concentration: doc.concentration },
    ),
  }
}

export function clearConcentration(doc) {
  if (!doc.concentration) return { doc }
  const cleared = { ...doc }
  delete cleared.concentration
  return {
    doc: logged(
      cleared,
      'concentrate',
      'concentration ends',
      { concentration: doc.concentration },
    ),
  }
}

// --- typing a change instead of pressing a button ---------------------------

/**
 * `"12+12"` -> 24, `"12-4"` -> 8, `"-7"` -> -7, anything else -> null.
 *
 * The amount used to be a number field with two buttons beside it. One field with
 * the sign as the intent does the same work: a table says "twelve, then four more"
 * far more often than it says "sixteen", and a heal is the same sum with a minus.
 *
 * Hand-written rather than `eval` (the string comes from a text field), and
 * deliberately narrow: integers, `+`, `-`, whitespace. A multiplication sign is a
 * typo, not a feature, and a silent fallback on a typo would apply the wrong
 * number to someone's hit points.
 */
export function parseHpExpression(text) {
  const raw = String(text ?? '').replace(/\s+/g, '')
  if (!raw) return null
  if (!/^[+-]?\d+(?:[+-]\d+)*$/.test(raw)) return null
  let total = 0
  for (const [, sign, digits] of raw.matchAll(/([+-]?)(\d+)/g)) {
    total += (sign === '-' ? -1 : 1) * Number(digits)
  }
  return total
}

/**
 * The HP field takes arithmetic, and the answer is the **new total**.
 *
 * "The health is 100, you click it, type 100+15, and it is 115." So the string is
 * evaluated as arithmetic and written as the current value — a delta is spelled
 * `100+15` rather than `+15`, because the field already shows the 100 and retyping
 * the whole thing is what the player would do on paper.
 *
 * Resistance, immunity and vulnerability are not consulted here: a number typed on
 * the sheet is the number, and mitigation belongs with the tracker, which is where
 * a damage type actually arrives.
 */
export function applyHpTotal(doc, sheet, text) {
  const total = parseHpExpression(text)
  if (total === null) return { error: 'that is not a number — try 100+15' }
  return setHp(doc, sheet, total)
}

/**
 * A rising maximum carries the remainder with it.
 *
 * Levelling up raises `hpMax`, and until b84 the current total stayed where it was: a character
 * who levelled at 61 of 73 read 61 of 81 and had, without anyone deciding it, taken ten damage.
 * The rule here is **damage, not the number** — what a level-up must not change is how much harm
 * the character carries. 61 of 73 (12 down) becomes 69 of 81, still 12 down.
 *
 * Two edges, both deliberate:
 *
 *   - **A character at 0 HP stays at 0.** Levelling is not a resurrection; whether a downed
 *     character comes back is the table's call, not a rules side effect.
 *   - **An overridden maximum moves nothing.** When `doc.hp.max` is set the player typed their
 *     own total (a rolled character), so the derived maximum is not what they are playing with
 *     and a level-up changes neither number here.
 *
 * Applied at persistence (`store.saveCharacter`) rather than in a screen, so every path that can
 * move the maximum — a level, an ASI that raises CON, a feat, a species change — obeys it once.
 */
export function withMaxGain(previous, next, content) {
  if (!previous || !next) return next
  const before = derive(previous, content)
  const after = derive(next, content)
  if (before.hpMax === after.hpMax) return next

  const stored = Number.isInteger(next.hp?.current) ? next.hp.current : before.hpMax
  if (stored === 0 && after.hpMax > before.hpMax) return next

  const damage = Math.max(0, before.hpMax - Math.min(stored, before.hpMax))
  const current = Math.max(0, Math.min(after.hpMax, after.hpMax - damage))
  if (current === stored) return next
  return { ...next, hp: { ...(next.hp ?? {}), current } }
}
