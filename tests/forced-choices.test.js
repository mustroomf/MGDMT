/**
 * A choice with no choice is not a question.
 *
 * The 5.2.1 background ability increase has two shapes: "+2 / +1" over three
 * named scores (a real decision — six orderings per pair), and "+1 / +1 / +1",
 * also over three named scores. In the second shape the three eligible abilities
 * are exactly the three picks, so there is nothing to arrange: every one of them
 * gets +1 and the only possible answer is the whole set.
 *
 * It was still rendering as three unticked boxes. `fillChoices` deliberately
 * leaves *ability* nodes outstanding — silently moving the numbers the player is
 * setting is worse than asking — and that rule caught this shape too, where
 * asking is theatre. The rule is now conditional: skip an ability node when the
 * eligible options outnumber the picks, which is exactly when a decision exists.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { picksOf } from '../engine/choices.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function withBackground(backgroundId, extra = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:fighter`, level: 1 }],
    backgroundId: `${PACK}:${backgroundId}`,
    abilities: { str: 12, dex: 12, con: 12, int: 12, wis: 12, cha: 12 },
    ...extra,
  }), content)
}

test('forced: +1/+1/+1 over three named scores is filled, not asked', () => {
  // Acolyte names Intelligence, Wisdom and Charisma, and the +1 x3 shape picks
  // three — so the answer is the whole set. The *shape* is the player's call; the
  // three boxes under it are not.
  const doc = withBackground('acolyte', { picks: { 'acolyte.l1.ability': ['three_ones'] } })
  assert.deepEqual(picksOf(doc, 'acolyte.l1.ability'), ['three_ones'], 'the shape is kept')
  const picks = picksOf(doc, 'acolyte.l1.ability/three_ones')
  assert.deepEqual([...picks].sort(), ['cha', 'int', 'wis'], 'all three, no arranging')
})

test('forced: the three increases land on the sheet', () => {
  const doc = withBackground('acolyte', { picks: { 'acolyte.l1.ability': ['three_ones'] } })
  const sheet = derive(doc, content)
  for (const key of ['int', 'wis', 'cha']) {
    assert.equal(sheet.abilities[key].score, 13, `${key} 12 + 1`)
    assert.equal(sheet.abilities[key].parts.length, 1, 'and the increase names its source')
  }
  assert.equal(sheet.abilities.str.score, 12, 'nothing spilled onto the other three')
})

test('forced: +2 / +1 stays a question, because it is one', () => {
  // The same background's other shape: three eligible abilities, two picks, and
  // which one gets +2 is the player's to say. It must stay unanswered.
  const doc = withBackground('acolyte', { picks: { 'acolyte.l1.ability': ['two_one'] } })
  const refilled = fillChoices(doc, content)
  assert.deepEqual(picksOf(refilled, 'acolyte.l1.ability'), ['two_one'], 'the shape is kept')
  assert.deepEqual(picksOf(refilled, 'acolyte.l1.ability/two_one/plus2'), [],
    'the +2 target is still open')
})
