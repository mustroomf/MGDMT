/**
 * Multiclassing grants the reduced list, not the class's full training.
 *
 * SRD 5.2.1, "Multiclassing → Proficiencies": "When you gain your first level in
 * a class other than your initial class, you gain only some of the new class's
 * starting proficiencies, as detailed in each class's description."
 *
 * Each class's description has that list under "As a Multiclass Character", and
 * it is *much* shorter than the class table: a Fighter dipping Cleric gets light
 * and medium armour and shields — not heavy — and a Cleric dipping Fighter does
 * not get heavy either. Before this, `derive` read the same `proficiencies:`
 * block for every class, so a one-level dip was worth a full suit of plate and
 * the rule only existed in the book.
 *
 * Saving throws are *not* part of it: those come from the starting class alone,
 * which `derive` already did (and a test below keeps it that way).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function mix(...classes) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: classes.map(([bare, level]) => ({ classId: `${PACK}:${bare}`, level })),
    abilities: { str: 14, dex: 12, con: 14, int: 12, wis: 14, cha: 12 },
  }), content)
}

const armourOf = (sheet) => [...sheet.proficiencies.armour].sort()

test('multiclass: a one-level Fighter dip does not grant Heavy armour', () => {
  const clericFirst = derive(mix(['cleric', 5], ['fighter', 1]), content)
  // Cleric 1 / Fighter 5: the Fighter is the dip, so light + medium + shield only.
  assert.deepEqual(armourOf(clericFirst), ['light', 'medium', 'shield'])

  const fighterFirst = derive(mix(['fighter', 5], ['cleric', 1]), content)
  // The other way round the Fighter is the starting class, so Heavy comes too.
  assert.deepEqual(armourOf(fighterFirst), ['heavy', 'light', 'medium', 'shield'])
})

test('multiclass: a Cleric dip grants exactly light, medium and shields', () => {
  const sheet = derive(mix(['wizard', 5], ['cleric', 1]), content)
  assert.deepEqual(armourOf(sheet), ['light', 'medium', 'shield'])
  // The Wizard already has Simple weapons; Cleric's dip list adds none of its own.
  assert.deepEqual([...sheet.proficiencies.weapons].sort(), ['simple'],
    'Cleric adds no weapon training on the way in')
})

test('multiclass: a Wizard or Sorcerer dip grants no training at all', () => {
  const sheet = derive(mix(['fighter', 5], ['wizard', 1]), content)
  assert.deepEqual(armourOf(sheet), ['heavy', 'light', 'medium', 'shield'], 'only the Fighter’s')
  assert.deepEqual([...sheet.proficiencies.weapons].sort(), ['martial', 'simple'])
})

test('multiclass: a Rogue dip brings Thieves’ Tools', () => {
  const sheet = derive(mix(['fighter', 5], ['rogue', 1]), content)
  assert.ok(sheet.proficiencies.tools.includes('Thieves’ Tools'))
})

test('multiclass: the free skill is a note, not a silent grant', () => {
  const sheet = derive(mix(['fighter', 5], ['bard', 1]), content)
  assert.ok(sheet.proficiencies.notes.some((note) => /one skill/i.test(note)),
    'the sheet says a skill is owed')
  assert.deepEqual(armourOf(sheet), ['heavy', 'light', 'medium', 'shield'],
    'the Fighter’s full armour, plus the Bard’s light — not the Bard’s full list')
})

test('multiclass: a single-classed character reads the full list', () => {
  const sheet = derive(mix(['fighter', 5]), content)
  assert.deepEqual(armourOf(sheet), ['heavy', 'light', 'medium', 'shield'])
  assert.deepEqual(sheet.proficiencies.notes, [], 'nothing is owed to a single class')
})

test('multiclass: saves still come from the starting class only', () => {
  const sheet = derive(mix(['fighter', 5], ['cleric', 1]), content)
  const prof = [...Object.entries(sheet.saves)].filter(([, save]) => save.proficient).map(([key]) => key)
  assert.deepEqual(prof.sort(), ['con', 'str'], 'Fighter saves, not Cleric’s')
})

test('multiclass: every class declares its reduced list in the pack', () => {
  for (const def of content.list('class')) {
    assert.ok(def.multiclassProficiencies !== undefined,
      `${def.id} declares multiclassProficiencies (an empty block is a promise)`)
  }
})
