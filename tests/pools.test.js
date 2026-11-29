/**
 * Custom pools: the extension point for homebrewed action economy.
 *
 * The engine already treats a class resource as data (`class_x.yaml → resources:
 * [{ id, name, max, reset }]`) and derives it into `sheet.resources`. This file
 * pins the *third* source — `character.pools`, declared by the save rather than
 * by a pack — so a table can add "Adrenaline, 3 uses, short rest" or one extra
 * spell slot without an engine change.
 *
 * The contract is deliberately one shape:
 *
 *   { id, name?, max, reset?, unit?, level? }
 *
 *   max    a number, or an expression the engine already understands:
 *          `{ mod: 'wis', min: 1 }`, `{ perLevel: 1, at: 3 }`, `{ flat: 2 }`
 *   reset  'long_rest' (default) | 'short_rest'
 *   unit   'use' (default) — a counter you spend
 *          'slot'          — spending one means spending a spell slot of `level`,
 *                            so a long-rest slot pool folds into the slot ladder
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive, resourceMax } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'
import { actionGroups } from '../engine/actions.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function character(classes, extra = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: classes.map(([bare, level]) => ({ classId: `srd-5.2.1:${bare}`, level })),
    abilities: { str: 10, dex: 12, con: 12, int: 14, wis: 15, cha: 10 },
  }), content)
}

const pool = (sheet, id) => (sheet.resources ?? []).find((entry) => entry.id === id)

test('pools: a plain custom pool reaches the sheet as a resource', () => {
  const doc = { ...character([['fighter', 3]]), pools: [{ id: 'adrenaline', name: 'Adrenaline', max: 3 }] }
  const sheet = derive(doc, content)
  assert.deepEqual(pool(sheet, 'adrenaline'), {
    id: 'adrenaline', name: 'Adrenaline', max: 3, reset: 'long_rest',
    unit: 'use', level: null, source: 'custom', from: 'custom',
  })
})

test('pools: a pool can use any max expression the engine already reads', () => {
  const doc = {
    ...character([['fighter', 3]]),
    pools: [{ id: 'grit', name: 'Grit', max: { mod: 'wis', min: 1 } }],
  }
  assert.equal(pool(derive(doc, content), 'grit').max, 2, 'WIS 15 → +2')
})

test('pools: a short rest pool says so, and reaches the action list', () => {
  const doc = {
    ...character([['fighter', 3]]),
    pools: [{ id: 'grit', name: 'Grit', max: 2, reset: 'short_rest' }],
  }
  const sheet = derive(doc, content)
  assert.equal(pool(sheet, 'grit').reset, 'short_rest')
  const rows = actionGroups(doc, sheet, content).flatMap((group) => group.entries)
  const row = rows.find((entry) => entry.name === 'Grit')
  assert.ok(row, 'the pool is an action row, not just a number on the sheet')
  assert.equal(row.meta, 'short rest')
  assert.equal(row.detail, '2/2')
})

test('pools: a slot pool folds into the ladder and does not double as a counter', () => {
  const doc = {
    ...character([['wizard', 5]]),
    pools: [{ id: 'extra_slots', name: 'Deep Well', max: 2, unit: 'slot', level: 1 }],
  }
  const sheet = derive(doc, content)
  assert.equal(sheet.spellcasting.slots[1], 6, 'Wizard 5 prints 4 at level 1, plus 2')
  const rows = actionGroups(doc, sheet, content).flatMap((group) => group.entries)
  assert.ok(!rows.some((entry) => entry.name === 'Deep Well'),
    'the ladder already counts it, so it is not a second counter')
})

test('pools: a short-rest slot pool stays its own counter instead of joining a long-rest ladder', () => {
  const doc = {
    ...character([['wizard', 5]]),
    pools: [{ id: 'pactish', name: 'Cinders', max: 1, unit: 'slot', level: 2, reset: 'short_rest' }],
  }
  const sheet = derive(doc, content)
  assert.equal(sheet.spellcasting.slots[2], 3, 'the printed ladder is untouched')
  assert.equal(pool(sheet, 'pactish').reset, 'short_rest', 'and the pool survives as a counter')
})

test('pools: a pool with no max is dropped rather than shown as zero', () => {
  const doc = { ...character([['fighter', 3]]), pools: [{ id: 'empty', name: 'Empty', max: 0 }] }
  assert.equal(pool(derive(doc, content), 'empty'), undefined)
})

test('pools: the validator keeps the shape honest', () => {
  const base = character([['fighter', 3]])
  assert.doesNotThrow(() => validateCharacter({ ...base, pools: [{ id: 'a', max: 2 }] }, content))
  assert.throws(() => validateCharacter({ ...base, pools: [{ max: 2 }] }, content), /pool/i)
  assert.throws(() => validateCharacter({ ...base, pools: [{ id: 'a', max: 'lots' }] }, content), /pool/i)
  assert.throws(() => validateCharacter({ ...base, pools: [{ id: 'a', max: 1, reset: 'noon' }] }, content), /pool/i)
  assert.throws(() => validateCharacter({ ...base, pools: [{ id: 'a', max: 1, unit: 'slot' }] }, content), /pool/i)
  assert.throws(() => validateCharacter({ ...base, pools: [{ id: 'a', max: 1 }, { id: 'a', max: 2 }] }, content), /pool/i)
})

/**
 * Proficiency Bonus is a pool size in the 2024 book, and it was the one term `resourceMax` could
 * not say: "a number of times equal to your Proficiency Bonus" covers Lucky's Luck Points, Healing
 * Hands' d4s, Healing Light, Bardic Inspiration at high level, and a dozen more. Every one of them
 * was prose with no counter on the sheet.
 *
 * `proficiency: true` is one lot, `proficiency: 2` is two, and it adds to `ability`/`flat`/`perLevel`
 * rather than replacing them — so "your Wisdom modifier plus your Proficiency Bonus" is one object.
 */
test('pools: a pool sized by Proficiency Bonus, alone and on top of an ability', () => {
  const prof = (level) => 2 + Math.floor((level - 1) / 4)

  assert.equal(resourceMax({ proficiency: true }, 5, {}, prof(5)), 3, 'PB at 5 is +3')
  assert.equal(resourceMax({ proficiency: true }, 17, {}, prof(17)), 6, 'and +6 at 17')
  assert.equal(resourceMax({ proficiency: 2 }, 5, {}, prof(5)), 6, 'twice the bonus')
  assert.equal(
    resourceMax({ ability: 'wis', proficiency: true }, 5, { wis: 2 }, prof(5)),
    5,
    'Wisdom modifier plus Proficiency Bonus — the two terms add, they do not choose',
  )
  assert.equal(resourceMax({ proficiency: true, min: 1 }, 1, {}, prof(1)), 2, 'and `min` still floors it')
  assert.equal(resourceMax({ at: 6, proficiency: true }, 5, {}, prof(5)), 0, 'a level gate still applies')

  // It reaches a real sheet: the Rogue's Sneak Attack is not a pool, so this is checked against a
  // class feature that is — and against the number the book prints for it.
  const fighter = derive(character([['fighter', 5]]), content)
  const wind = fighter.resources.find((r) => r.id === 'second_wind')
  assert.ok(wind, 'Second Wind is a pool')
  assert.equal(wind.max, 3, 'the printed count, unchanged by the new term')
})
