/**
 * The printed subclass spell tables.
 *
 * Each one is a small table in the SRD ("you thereafter always have the listed
 * spells prepared"), transcribed once and granted through the same
 * `alwaysPrepared` mechanism the Fiend uses. They sit beside the prepared cap,
 * never inside it.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { alwaysPreparedSpells, preparedLevelled } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function clad(classId, level, picks, over = {}) {
  return {
    id: 's',
    name: 'S',
    ruleset: '5.1',
    level,
    classes: [{ classId, level }],
    species: 'srd-5.2.1:human',
    background: null,
    abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 14, cha: 16 },
    picks,
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

const names = (doc) => alwaysPreparedSpells(doc, content).map((spell) => spell.name)

test('life domain: four spells at 3, two more at 5, 7 and 9', () => {
  const at = (level) => names(clad('srd-5.2.1:cleric', level, { 'cleric.l1.subclass': ['life_domain'] }))
  for (const name of ['Aid', 'Bless', 'Cure Wounds', 'Lesser Restoration']) {
    assert.ok(at(3).includes(name), `level 3 grants ${name}`)
  }
  assert.equal(at(3).includes('Revivify'), false, 'not the level 5 row')
  for (const name of ['Mass Healing Word', 'Revivify']) assert.ok(at(5).includes(name), name)
  for (const name of ['Aura of Life', 'Death Ward']) assert.ok(at(7).includes(name), name)
  for (const name of ['Greater Restoration', 'Mass Cure Wounds']) assert.ok(at(9).includes(name), name)
})

test('oath of devotion: two spells every four paladin levels, from 3', () => {
  const at = (level) => names(clad('srd-5.2.1:paladin', level, { 'paladin.l3.subclass': ['devotion'] }))
  assert.deepEqual(
    at(3).filter((name) => ['Protection from Evil and Good', 'Shield of Faith'].includes(name)).length,
    2,
  )
  for (const name of ['Aid', 'Zone of Truth']) assert.ok(at(5).includes(name), name)
  for (const name of ['Beacon of Hope', 'Dispel Magic']) assert.ok(at(9).includes(name), name)
  // 13 and 17 are on the table too
  for (const name of ['Freedom of Movement', 'Guardian of Faith']) assert.ok(at(13).includes(name), name)
  for (const name of ['Commune', 'Flame Strike']) assert.ok(at(17).includes(name), name)
})

test('draconic sorcery: four spells at 3, then two at 5, 7 and 9', () => {
  const at = (level) => names(clad('srd-5.2.1:sorcerer', level, { 'sorcerer.l3.subclass': ['draconic'] }))
  for (const name of ['Alter Self', 'Chromatic Orb', 'Command', 'Dragon’s Breath']) {
    assert.ok(at(3).includes(name), `level 3 grants ${name}`)
  }
  for (const name of ['Fear', 'Fly']) assert.ok(at(5).includes(name), name)
  for (const name of ['Arcane Eye', 'Charm Monster']) assert.ok(at(7).includes(name), name)
  for (const name of ['Legend Lore', 'Summon Dragon']) assert.ok(at(9).includes(name), name)
})

test('a spell both picked and granted is listed once, not twice', () => {
  // A Draconic sorcerer who picks Chromatic Orb is wasting the pick: the table
  // grants it anyway. b53 made it appear once by dropping it from the *numbered*
  // list — which left a hole in the row and read as "my spell is missing". It
  // appears once now by keeping the pick where the player put it and dropping the
  // repeat from the Always row.
  const doc = clad('srd-5.2.1:sorcerer', 5, {
    'sorcerer.l3.subclass': ['draconic'],
    'sorcerer.l1.prepared': ['chromatic_orb', 'burning_hands'],
  })
  const levelled = preparedLevelled(doc, content)
  const [sorcerer] = levelled.byClass
  const numbered = sorcerer.spells.map((spell) => spell.name)
  const granted = levelled.beyond.map((spell) => spell.name)

  assert.equal(numbered.includes('Chromatic Orb'), true, `numbered: ${numbered.join(', ')}`)
  assert.equal(granted.includes('Chromatic Orb'), false, 'and it is not repeated under Always')
  assert.equal(
    numbered.filter((n) => n === 'Chromatic Orb').length, 1,
    'exactly once on the whole sheet',
  )
})
