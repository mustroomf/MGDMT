/**
 * Coins. A field is an amount of *that* denomination and nothing else; there is
 * no conversion, ever. Typing `+5` is a delta on the current value, anything
 * else is a value to evaluate, and an empty or unreadable field rolls back.
 */

export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp']

/** In gold pieces, for the read-only total. Display only. */
const TO_GP = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 }

/** One denomination's worth, in gold. Exported so item prices convert the same way. */
export const coinToGp = (unit, amount = 1) => (TO_GP[unit] ?? 0) * amount

export const MAX_AMOUNT = 999999

/**
 * `10+10` → 20, `+5` → current + 5, `-3` → current - 3.
 * Returns `null` for a rollback (empty, unreadable, or not a number).
 */
export function parseAmount(text, current = 0) {
  const raw = String(text ?? '').trim()
  if (raw === '') return null

  if (/^[+-]/.test(raw)) {
    const rest = raw.slice(1)
    if (!/^\s*\d/.test(rest)) return null
    const value = evaluate(rest)
    if (value === null) return null
    return clamp(current + (raw[0] === '-' ? -value : value))
  }

  const value = evaluate(raw)
  return value === null ? null : clamp(value)
}

/** Sum of a `10+10-5` style expression, or null when it is not one. */
function evaluate(text) {
  if (!/^[\d\s+-]+$/.test(text)) return null
  const tokens = text.match(/[+-]?\s*\d+/g)
  if (!tokens) return null
  // Nothing may be dropped: the tokens have to account for every character.
  if (tokens.join('').replace(/\s/g, '') !== text.replace(/\s/g, '')) return null
  return tokens.reduce((sum, token) => sum + Number(token.replace(/\s/g, '')), 0)
}

function clamp(value) {
  if (!Number.isFinite(value)) return null
  return Math.max(0, Math.min(MAX_AMOUNT, Math.trunc(value)))
}

export function normalizeCoins(coins = {}) {
  const out = {}
  for (const kind of COINS) out[kind] = Number.isInteger(coins[kind]) ? coins[kind] : 0
  return out
}

/** The whole purse in gold pieces, for the one line the panel shows. */
export function gpEquivalent(coins = {}) {
  const normal = normalizeCoins(coins)
  const total = COINS.reduce((sum, kind) => sum + normal[kind] * TO_GP[kind], 0)
  return Math.round(total * 100) / 100
}
