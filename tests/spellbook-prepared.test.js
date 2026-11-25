/**
 * What a caster's own tab says.
 *
 * Two reports from the table, both about the same screen:
 *
 *   "the known tab for sorcerer and warlock characters isn't showing the spells
 *    they know"  — and, with the fix, "make the label 'prepared'".
 *
 * The cause was the b53 de-duplication. A sorcerer can pick Chromatic Orb at
 * level 2 and then be *granted* it at level 3 when Draconic Sorcery arrives. The
 * fix for the double entry removed the spell from the numbered list — which is
 * the list the player recognises as "the spells I chose" — leaving a hole in a
 * six-slot row instead of six spells. The printed rule the b53 change was
 * protecting ("granted spells don't count against your number") is about the
 * *cap*, and it is still respected: the chosen spell keeps its slot, and the
 * Always row stops repeating what is already on screen.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { preparedLevelled, alwaysPreparedSpells } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const name = (spell) => spell.name

function character(classId, level, picks = {}) {
  return {
    id: 'a',
    name: 'A',
    ruleset: '5.2.1',
    level,
    classes: [{ classId, level }],
    species: 'srd-5.2.1:human',
    background: null,
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 16 },
    picks,
    items: [],
    equipped: {},
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
}

const SORCERER = 'srd-5.2.1:sorcerer'
const WARLOCK = 'srd-5.2.1:warlock'

/** The six spells a Sorcerer 3 has chosen, two of which Draconic also grants. */
const SORCERER_PICKS = {
  'sorcerer.l1.cantrips': ['acid_splash', 'chill_touch', 'dancing_lights', 'elementalism'],
  'sorcerer.l1.prepared': ['burning_hands', 'charm_person'],
  'sorcerer.l2.prepared': ['chromatic_orb', 'color_spray'],
  'sorcerer.l3.prepared': ['alter_self', 'blindness_deafness'],
  'sorcerer.l3.subclass': ['draconic'],
}

test('sorcerer: every spell chosen while leveling is on the prepared list', () => {
  const doc = character(SORCERER, 3, SORCERER_PICKS)
  const [sorcerer] = preparedLevelled(doc, content).byClass

  assert.equal(sorcerer.cap, 6, 'the printed Sorcerer 3 prepared column')
  assert.equal(sorcerer.spells.length, 6, `six chosen spells, not ${sorcerer.spells.length}: ${sorcerer.spells.map(name).join(', ')}`)
  assert.deepEqual(
    sorcerer.spells.map(name),
    ['Burning Hands', 'Charm Person', 'Chromatic Orb', 'Color Spray', 'Alter Self', 'Blindness/Deafness'],
    'in the order they were chosen, with no holes',
  )
  assert.equal(sorcerer.over.length, 0, 'and nothing spills past the cap')
})

test('sorcerer: a spell that is both chosen and granted is shown once, in the list', () => {
  const doc = character(SORCERER, 3, SORCERER_PICKS)
  const levelled = preparedLevelled(doc, content)
  const inList = new Set(levelled.byClass[0].spells.map((spell) => spell.$id))
  const inAlways = levelled.beyond.map((spell) => spell.$id)

  assert.equal(inAlways.includes('srd-5.2.1:chromatic_orb'), false, 'Chromatic Orb is not repeated under Always')
  assert.equal(inList.has('srd-5.2.1:chromatic_orb'), true, 'it sits in the numbered list instead')
  // The granted spells nobody chose still get their own line.
  assert.ok(levelled.beyond.map(name).includes('Command'), 'Command is granted and never chosen')
  assert.ok(levelled.beyond.map(name).includes('Dragon’s Breath'), 'so is Dragon’s Breath')
})

test('sorcerer: the always row and the numbered list never overlap', () => {
  const levelled = preparedLevelled(character(SORCERER, 3, SORCERER_PICKS), content)
  const listed = new Set(levelled.byClass.flatMap((entry) => entry.spells.map((spell) => spell.$id)))
  for (const spell of levelled.beyond) {
    assert.equal(listed.has(spell.$id), false, `${spell.name} appears twice`)
  }
})

test('sorcerer: alwaysPreparedSpells itself is unchanged — the grant still exists', () => {
  const doc = character(SORCERER, 3, SORCERER_PICKS)
  assert.deepEqual(
    alwaysPreparedSpells(doc, content).map(name).sort(),
    ['Alter Self', 'Chromatic Orb', 'Command', 'Dragon’s Breath'],
    'the engine still knows all four are granted; only the screen stops repeating them',
  )
})

test('warlock: the pact list shows what was chosen, and Fiend spells stay beside it', () => {
  const doc = character(WARLOCK, 3, {
    'warlock.l1.cantrips': ['chill_touch', 'eldritch_blast'],
    'warlock.l1.prepared': ['bane', 'charm_person'],
    'warlock.l2.prepared': ['comprehend_languages'],
    'warlock.l3.prepared': ['darkness'],
    'warlock.l3.subclass': ['fiend'],
  })
  const levelled = preparedLevelled(doc, content)
  const [warlock] = levelled.byClass

  assert.equal(warlock.cap, 4, 'the printed Warlock 3 prepared column')
  assert.deepEqual(warlock.spells.map(name), ['Bane', 'Charm Person', 'Comprehend Languages', 'Darkness'])
  // The Fiend table grants four spells at 3rd level; none of them was chosen,
  // so all four keep their own line.
  assert.deepEqual(levelled.beyond.map(name).sort(),
    ['Burning Hands', 'Command', 'Scorching Ray', 'Suggestion'], 'Fiend 3, minus nothing chosen')
})
