/**
 * The spell chapter, as generated from the SRD.
 *
 * The generator is `dev/gen-spells.py`; this file is the audit that the result
 * is the whole book and that the fields the sheet reads survived the trip.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { durationText } from '../app/spells.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'
const spells = content.list('spell')
const by = (id) => content.get(`${PACK}:${id}`)

test('spells: the whole printed chapter is here, level by level', () => {
  const count = (level) => spells.filter((s) => s.level === level).length
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(count),
    [27, 57, 57, 42, 34, 38, 31, 20, 17, 16],
  )
  assert.ok(spells.length >= 330, `the chapter is ${spells.length} spells`)
})

test('spells: every one carries the four printed lines and a body', () => {
  for (const spell of spells) {
    assert.ok(spell.name, `${spell.id} has a name`)
    assert.ok(spell.school, `${spell.id} has a school`)
    assert.ok(spell.classes.length, `${spell.id} is on someone's list`)
    assert.ok(spell.castingTime, `${spell.id} prints a casting time`)
    assert.ok(spell.range, `${spell.id} prints a range`)
    assert.ok(spell.components && typeof spell.components.v === 'boolean', `${spell.id} prints components`)
    assert.ok(spell.duration && typeof spell.duration === 'object', `${spell.id}'s duration is a number and a unit`)
    assert.ok(spell.entries.length, `${spell.id} has rule text`)
    assert.equal(typeof spell.concentration, 'boolean')
  }
})

test('spells: an id never collides with a non-spell entity', () => {
  const kinds = new Map()
  for (const kind of ['item', 'feature', 'feat', 'mastery', 'class', 'subclass', 'species', 'background', 'list', 'spell']) {
    for (const entity of content.list(kind)) kinds.set(entity.id, kind)
  }
  for (const spell of spells) {
    assert.equal(kinds.get(spell.id), 'spell', `${spell.id} is only a spell`)
  }
  // the two the printed chapter forces: Shield and Slow are also weapons/gear
  assert.equal(by('shield_spell').name, 'Shield')
  assert.equal(by('slow_spell').name, 'Slow')
})

test('spells: the fields the sheet reads are filled from the printed sentence', () => {
  assert.deepEqual(by('cure_wounds').heal, { dice: '2d8', addModifier: true })
  assert.equal(by('fireball').damage.dice, '8d6')
  assert.equal(by('fireball').damage.type, 'fire')
  assert.equal(by('hold_person').save.ability, 'wis')
  assert.equal(by('hold_person').damage, undefined, 'a save-or-suffer spell deals no damage itself')
})

test('spells: printed durations keep their own unit so the card can show both', () => {
  assert.equal(durationText(by('fireball')), 'Instantaneous')
  assert.equal(durationText(by('shield_spell')), '1 round')
  assert.equal(durationText(by('detect_magic')), 'Concentration, up to 10 minutes (100 turns)')
  assert.equal(durationText(by('mage_armor')), '8 hours')
  assert.equal(durationText(by('wish')), 'Instantaneous')
})

test('spells: the higher-level slots have something to spend them on', () => {
  for (const level of [4, 5, 6, 7, 8, 9]) {
    assert.ok(spells.filter((s) => s.level === level).length >= 15, `level ${level} is not a stub`)
  }
  for (const klass of ['wizard', 'sorcerer', 'cleric', 'druid', 'bard', 'warlock']) {
    const top = Math.max(...spells.filter((s) => s.classes.includes(klass)).map((s) => s.level))
    assert.equal(top, 9, `${klass} reaches 9th level spells`)
  }
})

test('spells: an upcast clause is a labelled entry, not a paragraph', () => {
  const fireball = by('fireball')
  const upgrade = fireball.entries.find((e) => typeof e === 'object')
  assert.equal(upgrade.label, 'Using a Higher-Level Spell Slot')
  assert.match(upgrade.text, /1d6/)

  const cantrip = by('fire_bolt').entries.find((e) => typeof e === 'object')
  assert.equal(cantrip.label, 'Cantrip Upgrade')
})
