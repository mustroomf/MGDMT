/**
 * The three methods for ability scores, checked against the book's own numbers.
 *
 * These are pure functions in `app/ability-gen.js` so the budget is testable:
 * a point-buy total that only exists inside a screen cannot be asserted on, and
 * the one thing a builder must get right is that 27 points means 27.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  POINT_BUDGET, POINT_COSTS, canRaise, pointBuyStart, pointCost, pointsLeft,
  rollScore, rollScores,
} from '../app/ability-gen.js'
import { STANDARD_ARRAY } from '../app/create.js'
import { ABILITIES } from '../engine/schema.js'

test('point cost: the printed table, row by row', () => {
  // SRD 5.2.1, Ability Score Point Costs: 8→0, 9→1, 10→2, 11→3, 12→4, 13→5,
  // 14→7, 15→9.
  assert.deepEqual(POINT_COSTS, { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 })
  assert.equal(POINT_BUDGET, 27)
})

test('point cost: the standard array costs exactly 27', () => {
  // 15 (9) + 14 (7) + 13 (5) + 12 (4) + 10 (2) + 8 (0) — the array is *the*
  // budget, which is why the two methods are interchangeable at a table.
  assert.equal(pointCost(STANDARD_ARRAY), 27)
  assert.equal(pointsLeft(STANDARD_ARRAY), 0)
})

test('point cost: an all-8 spread is free and an all-15 spread is not affordable', () => {
  const floor = pointBuyStart()
  assert.deepEqual(ABILITIES.map((key) => floor[key]), [8, 8, 8, 8, 8, 8])
  assert.equal(pointCost(floor), 0)
  assert.equal(pointsLeft(floor), 27)

  const ceiling = Object.fromEntries(ABILITIES.map((key) => [key, 15]))
  assert.equal(pointCost(ceiling), 54)
  assert.equal(pointsLeft(ceiling), -27, 'six 15s is double the budget')
})

test('point cost: a raise is refused past the budget, and past 15', () => {
  // 15/15/15/8/8/8 costs 27 exactly, so nothing else can be raised.
  const spent = { str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 }
  assert.equal(pointCost(spent), 27)
  assert.equal(canRaise(spent, 'int'), false, 'the budget is gone')
  assert.equal(canRaise(spent, 'str'), false, 'and 15 is the ceiling anyway')

  const room = { str: 14, dex: 14, con: 13, int: 12, wis: 8, cha: 8 }
  assert.equal(pointsLeft(room), 27 - (7 + 7 + 5 + 4), 'two points spare')
  assert.equal(canRaise(room, 'wis'), true, 'a 9 costs one')
})

test('random generation: four d6 keep the highest three', () => {
  // A fixed sequence: 6,6,6,1 -> 18. The fourth die is dropped.
  const seq = [5 / 6, 5 / 6, 5 / 6, 0]
  assert.equal(rollScore(() => seq.shift()), 18)

  // 1,2,3,4 -> drop the 1, keep 2+3+4 = 9.
  const low = [0, 1 / 6, 2 / 6, 3 / 6]
  assert.equal(rollScore(() => low.shift()), 9)
})

test('random generation: six scores, one per ability, each 3..18', () => {
  const scores = rollScores(() => 0.5)
  assert.deepEqual(Object.keys(scores), ABILITIES)
  for (const key of ABILITIES) {
    assert.ok(Number.isInteger(scores[key]))
    assert.ok(scores[key] >= 3 && scores[key] <= 18, `${key} is a legal 4d6-drop-lowest total`)
  }
})
