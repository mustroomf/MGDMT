/**
 * Reading the roll registry.
 *
 * One module so every screen asks the same question the same way: "what makes
 * this number?" — entries in order, the total, the dice, and where advantage
 * would apply. Nothing here computes a rule; it only reads what `derive` wrote.
 */

/** Entries for one scope. `slot` narrows the per-weapon ones (attack, damage). */
export function entriesFor(sheet, scope, { slot = null } = {}) {
  return (sheet.modifiers ?? []).filter((entry) => {
    if (entry.scope !== scope) return false
    if (slot == null) return true
    // An entry with no `for` applies to every weapon; one with a `for` belongs
    // to that slot alone.
    return entry.for == null || entry.for === slot
  })
}

export function totalOf(sheet, scope, options) {
  return entriesFor(sheet, scope, options)
    .filter((entry) => entry.kind === 'flat')
    .reduce((total, entry) => total + entry.value, 0)
}

export const diceFor = (sheet, scope, options) =>
  entriesFor(sheet, scope, options).filter((entry) => entry.kind === 'dice')

/** The entries that only *mark* a place — advantage, disadvantage, a reroll. */
export const markersFor = (sheet, scope, options) =>
  entriesFor(sheet, scope, options).filter((entry) => entry.kind !== 'flat')

/**
 * Rows for the cursor tooltip, in the order the arithmetic should be read:
 * flat parts first (they are the total), then dice and markers as notes.
 */
export function rowsFor(sheet, scope, { slot = null, fmt = String, total } = {}) {
  const entries = entriesFor(sheet, scope, { slot })
  const rows = entries
    .filter((entry) => entry.kind === 'flat')
    .map((entry) => ({ label: entry.label, value: fmt(entry.value) }))
  // A total is worth printing under its parts, emphasised: it is the number the
  // reader came for.
  if (typeof total === 'number') rows.push({ label: 'Total', value: fmt(total), emphasis: true })
  for (const entry of entries.filter((item) => item.kind === 'dice')) {
    rows.push({ label: entry.label, value: entry.dice })
  }
  // Marks, not numbers: advantage and disadvantage are printed where they apply and
  // the total above is untouched. When a scope has both, the SRD resolves it for us —
  // "you are considered to have neither" — so the rows collapse into that one line
  // rather than telling the reader to roll two dice and keep both.
  const marks = entries.filter((item) => item.kind === 'advantage' || item.kind === 'disadvantage')
  if (marks.length && marks.some((m) => m.kind === 'advantage') && marks.some((m) => m.kind === 'disadvantage')) {
    rows.push({ label: 'Advantage and Disadvantage', value: 'cancel — roll one d20' })
  } else {
    for (const entry of marks) {
      rows.push({
        label: entry.label,
        value: entry.condition ? `${entry.kind} — ${entry.condition}` : entry.kind,
      })
    }
  }
  return rows
}

/** `+8 to hit (Strength +4 · Proficiency +4)` — the inline form for a card. */
export function inlineSum(sheet, scope, { slot = null, fmt = String } = {}) {
  const parts = entriesFor(sheet, scope, { slot })
    .filter((entry) => entry.kind === 'flat' && entry.value !== 0)
    .map((entry) => `${entry.label} ${fmt(entry.value)}`)
  return parts
}
