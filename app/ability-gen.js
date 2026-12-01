/**
 * The three ways the SRD says to get ability scores.
 *
 * SRD 5.2.1, "Step 3: Ability Scores → Generate Your Scores": "Determine your
 * ability scores by using one of the following three methods."
 *
 *   Standard Array       15, 14, 13, 12, 10, 8
 *   Random Generation    "Roll four d6s and record the total of the highest
 *                        three dice. Do this five more times."
 *   Point Cost           27 points, on the Ability Score Point Costs table.
 *
 * The creator shipped with the array and an "All 10s" convenience, and no way to
 * say "I rolled them" or "I spent points" — so a table using either of the other
 * two methods typed six numbers and the sheet could not tell whether the total
 * was legal. Both live here as pure functions, because a budget that only exists
 * in a screen cannot be tested.
 */

import { ABILITIES } from '../engine/schema.js'

/**
 * Ability Score Point Costs, transcribed whole. The table prints scores 8–15 and
 * stops: there is no cost for 16, which is why point-buy caps there and the
 * racial bonus is what takes a score above it.
 */
export const POINT_COSTS = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }

export const POINT_BUDGET = 27
export const POINT_MIN = 8
export const POINT_MAX = 15

/** What a set of scores costs. A score outside the table costs nothing extra. */
export function pointCost(scores) {
  return ABILITIES.reduce((total, key) => total + (POINT_COSTS[scores[key]] ?? 0), 0)
}

/** Points left, which can go negative if a document was edited past the budget. */
export const pointsLeft = (scores) => POINT_BUDGET - pointCost(scores)

/** A starting point-buy spread: everything at the floor, 27 points unspent. */
export function pointBuyStart() {
  return Object.fromEntries(ABILITIES.map((key) => [key, POINT_MIN]))
}

/** Whether one more point on this ability is affordable and legal. */
export function canRaise(scores, key) {
  const next = scores[key] + 1
  if (next > POINT_MAX) return false
  return pointCost({ ...scores, [key]: next }) <= POINT_BUDGET
}

/**
 * Roll one score: four d6, keep the highest three.
 *
 * `random` is injected so a test can hand in a sequence and read the result
 * instead of hoping.
 */
export function rollScore(random = Math.random) {
  const dice = Array.from({ length: 4 }, () => 1 + Math.floor(random() * 6))
  dice.sort((a, b) => b - a)
  return dice[0] + dice[1] + dice[2]
}

/**
 * Six scores, assigned in the order the sheet lists the abilities.
 *
 * The book says "generate a set of six numbers … and then assign them", which is
 * a table conversation; doing it here in STR→CHA order is the same thing with
 * less clicking, and the numbers stay editable afterwards.
 */
export function rollScores(random = Math.random) {
  return Object.fromEntries(ABILITIES.map((key) => [key, rollScore(random)]))
}
