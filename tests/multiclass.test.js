/**
 * Multiclass spellcasting, pinned to SRD 5.2.1 "Multiclassing → Spellcasting".
 *
 * Three sentences drive every number here:
 *
 *   1. "You determine your available spell slots by adding together … All your
 *      levels in the Bard, Cleric, Druid, Sorcerer, and Wizard classes … Half
 *      your levels (round up) in the Paladin and Ranger classes." Then look the
 *      total up in the Multiclass Spellcaster table. Warlock levels are absent
 *      from that list, so they add nothing.
 *   2. "If you have the Pact Magic feature … and the Spellcasting feature, you
 *      can use the spell slots you gain from Pact Magic to cast spells you have
 *      prepared from classes with the Spellcasting feature, and you can use the
 *      spell slots you gain from the Spellcasting feature to cast Warlock
 *      spells you have prepared." Two pools, either one pays.
 *   3. "You determine what spells you can prepare for each class individually,
 *      as if you were a single-classed member of that class."
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'
import {
  castSpell, maxSlotLevel, pactRemaining, preparedSpells, slotsRemaining,
} from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const id = (bare) => `srd-5.2.1:${bare}`

/** A character with the given class levels, every node answered. */
function mix(classes, abilities = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: classes.map(([bare, level]) => ({ classId: id(bare), level })),
    abilities: { str: 10, dex: 12, con: 12, int: 14, wis: 12, cha: 14, ...abilities },
  }), content)
}

const cast = (doc) => derive(doc, content).spellcasting

// ------------------------------------------------------- the combined table

test('multiclass: two full casters add their levels and read one table', () => {
  const c = cast(mix([['sorcerer', 3], ['wizard', 1]]))
  assert.equal(c.casterLevel, 4, '3 Sorcerer + 1 Wizard')
  assert.deepEqual(c.slots, { 1: 4, 2: 3 }, 'Multiclass Spellcaster level 4')
  assert.equal(c.multiclass, true)
})

test('multiclass: half casters count rounded up, so Ranger 1 + Wizard 1 is level 2', () => {
  const c = cast(mix([['ranger', 1], ['wizard', 1]]))
  assert.equal(c.casterLevel, 2)
  assert.deepEqual(c.slots, { 1: 3 }, 'Multiclass Spellcaster level 2')
})

test('multiclass: Paladin 4 + Sorcerer 3 is level 5, and no table exceeds its own', () => {
  const c = cast(mix([['paladin', 4], ['sorcerer', 3]]))
  assert.equal(c.casterLevel, 5)
  assert.deepEqual(c.slots, { 1: 4, 2: 3, 3: 2 }, 'Multiclass Spellcaster level 5')
})

test('multiclass: a single Spellcasting class still reads its own printed table', () => {
  const c = cast(mix([['wizard', 5]]))
  assert.equal(c.multiclass, false)
  assert.deepEqual(c.slots, { 1: 4, 2: 3, 3: 2 }, 'Wizard Features table, level 5')
  assert.equal(c.casterLevel, 5)
})

test('multiclass: a non-caster beside a caster adds nothing', () => {
  const c = cast(mix([['wizard', 3], ['fighter', 4]]))
  assert.equal(c.casterLevel, 3)
  assert.deepEqual(c.slots, { 1: 4, 2: 2 }, 'single Spellcasting class, own table')
})

// --------------------------------------------------------- Pact Magic apart

test('pact: a Warlock keeps its own pool, one slot level, and adds no caster levels', () => {
  const c = cast(mix([['warlock', 5]]))
  assert.equal(c.casterLevel, 0, 'Warlock is not in the multiclass sum')
  assert.deepEqual(c.slots, {}, 'Spellcasting slots: none')
  assert.deepEqual(c.pact, { level: 3, count: 2, reset: 'short_rest' }, 'Warlock table, level 5')
  assert.equal(c.slotReset, 'short_rest')
})

test('pact: Warlock 3 / Sorcerer 2 keeps two pools and ignores the Warlock levels for slots', () => {
  const c = cast(mix([['warlock', 3], ['sorcerer', 2]]))
  assert.equal(c.casterLevel, 2, 'only the Sorcerer levels count')
  assert.deepEqual(c.slots, { 1: 3 }, 'Multiclass Spellcaster level 2')
  assert.deepEqual(c.pact, { level: 2, count: 2, reset: 'short_rest' }, 'Warlock table, level 3')
})

test('pact: Warlock 3 / Fighter 2 casts only out of Pact Magic', () => {
  const c = cast(mix([['warlock', 3], ['fighter', 2]]))
  assert.ok(c, 'Pact Magic is Spellcasting for the sheet')
  assert.deepEqual(c.slots, {})
  assert.deepEqual(c.pact, { level: 2, count: 2, reset: 'short_rest' })
})

test('pact: Warlock 10 / Sorcerer 1 is caster level 1 with a level-5 pact slot', () => {
  const c = cast(mix([['warlock', 10], ['sorcerer', 1]]))
  assert.equal(c.casterLevel, 1)
  assert.deepEqual(c.slots, { 1: 2 })
  assert.deepEqual(c.pact, { level: 5, count: 2, reset: 'short_rest' })
})

test('pact: the highest slot level is the higher of the two pools', () => {
  const sheet = derive(mix([['warlock', 5]]), content)
  assert.equal(maxSlotLevel(sheet), 3, 'a Warlock 5 can prepare level-3 spells')
})

test('pact: slotsRemaining is empty and pactRemaining carries the pool', () => {
  const doc = mix([['warlock', 5]])
  const sheet = derive(doc, content)
  assert.deepEqual(slotsRemaining(sheet, doc), [])
  assert.deepEqual(pactRemaining(sheet, doc), { level: 3, max: 2, left: 2 })
})

// ------------------------------------------------------------- spending

test('spending: a Warlock pays out of Pact Magic, not out of slot levels', () => {
  const doc = mix([['warlock', 5]])
  const sheet = derive(doc, content)
  const spell = preparedSpells(doc, content).find((s) => s.level === 1)
  const out = castSpell(doc, spell.$id, content, sheet, { roll: () => 1 })
  assert.equal(out.error, undefined)
  assert.equal(out.doc.pactSpent, 1)
  assert.deepEqual(out.doc.slotsSpent, {}, 'no Spellcasting slot was touched')
})

test('spending: with both pools, the ordinary slot pays first and Pact is opt-in', () => {
  const doc = mix([['warlock', 3], ['sorcerer', 2]])
  const sheet = derive(doc, content)
  const spell = preparedSpells(doc, content).find((s) => s.level === 1)
  const plain = castSpell(doc, spell.$id, content, sheet, { roll: () => 1 })
  assert.equal(plain.doc.slotsSpent[1], 1)
  assert.equal(plain.doc.pactSpent, undefined, 'Pact Magic untouched')

  const pact = castSpell(doc, spell.$id, content, sheet, { roll: () => 1, pool: 'pact' })
  assert.equal(pact.doc.pactSpent, 1)
  assert.equal(pact.doc.slotsSpent[1], undefined)
})

// ------------------------------------------------------------- preparation

test('preparation: each class brings its own printed cap, and they are summed', () => {
  const c = cast(mix([['cleric', 5], ['wizard', 5]]))
  assert.equal(c.preparedCount, 18, 'Cleric 5 = 9, Wizard 5 = 9')
  assert.deepEqual(c.casters.map((k) => [k.classId, k.preparedCount]),
    [[id('cleric'), 9], [id('wizard'), 9]])
})

test('preparation: casting ability and DC are reported per class', () => {
  const c = cast(mix([['cleric', 5], ['wizard', 5]], { wis: 16, int: 12 }))
  const wizard = c.casters.find((k) => k.classId === id('wizard'))
  const cleric = c.casters.find((k) => k.classId === id('cleric'))
  assert.equal(wizard.ability, 'int')
  assert.equal(cleric.ability, 'wis')
  assert.equal(cleric.saveDC, wizard.saveDC + 2, 'WIS 16 vs INT 12')
  assert.equal(c.ability, 'wis', 'the sheet header follows the highest-level caster')
})

test('state: pactSpent survives the validator and refuses nonsense', () => {
  const doc = mix([['warlock', 5]])
  const sheet = derive(doc, content)
  const spell = preparedSpells(doc, content).find((s) => s.level === 1)
  const out = castSpell(doc, spell.$id, content, sheet, { roll: () => 1 })
  assert.doesNotThrow(() => validateCharacter(out.doc, content), 'a spent pact slot is a legal document')
  assert.throws(() => validateCharacter({ ...out.doc, pactSpent: -1 }, content), /pactSpent/)
  assert.throws(() => validateCharacter({ ...out.doc, pactSpent: 1.5 }, content), /pactSpent/)
})
