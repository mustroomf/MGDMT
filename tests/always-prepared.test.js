/**
 * Always-prepared spells, and the free casts that come with them.
 *
 * The printed rule (SRD 5.2.1, Ranger): "If another Ranger feature gives you
 * spells that you always have prepared, those spells don't count against the
 * number of spells you can prepare." So there are two different things a spell
 * can be — *chosen* against a cap, and *granted* beside it — and the tool has to
 * keep them apart or the prepared count lies.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { derive } from '../engine/derive.js'
import { applyPick, allNodes, optionStates, picksOf } from '../engine/choices.js'
import {
  alwaysPreparedSpells, isAlwaysPrepared, knownSpells, preparedLevelled,
} from '../engine/magic.js'

const PACKS = join(import.meta.dirname, '..', 'packs')
const content = loadContent(PACKS)
const name = (spell) => spell.name

function character(classId, level, over = {}) {
  return {
    id: 'a',
    name: 'A',
    ruleset: '5.1',
    level,
    classes: [{ classId, level }],
    species: 'srd-5.2.1:human',
    background: null,
    abilities: { str: 12, dex: 14, con: 14, int: 10, wis: 16, cha: 16 },
    picks: {},
    items: [],
    equipped: {},
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

const RANGER = 'srd-5.2.1:ranger'
const PALADIN = 'srd-5.2.1:paladin'
const WARLOCK = 'srd-5.2.1:warlock'

// -------------------------------------------------------------------- Ranger

test('ranger: Hunter’s Mark is always prepared without being chosen', () => {
  const doc = character(RANGER, 1)
  const always = alwaysPreparedSpells(doc, content).map(name)
  assert.ok(always.includes('Hunter’s Mark'), `always prepared: ${always.join(', ')}`)
  assert.equal(isAlwaysPrepared(doc, content, 'srd-5.2.1:hunters_mark'), true)
})

test('ranger: a granted spell does not eat a prepared slot', () => {
  const doc = character(RANGER, 1)
  const levelled = preparedLevelled(doc, content)
  const [ranger] = levelled.byClass
  assert.equal(ranger.cap, 2, 'the printed Ranger 1 cap')
  assert.ok(
    levelled.beyond.some((spell) => spell.id === 'hunters_mark' || spell.$id === 'srd-5.2.1:hunters_mark'),
    'Hunter’s Mark sits beside the list, not inside it',
  )
  assert.equal(
    ranger.spells.some((spell) => (spell.id ?? spell.$id) === 'hunters_mark'), false,
    'and it is not one of the numbered preparations',
  )
})

test('ranger: Favored Enemy is a printed count of free casts, level by level', () => {
  const printed = { 1: 2, 5: 3, 9: 4, 13: 5, 17: 6 }
  for (const [level, max] of Object.entries(printed)) {
    const sheet = derive(character(RANGER, Number(level)), content)
    const pool = sheet.resources.find((r) => r.id === 'favored_enemy')
    assert.ok(pool, `level ${level}: expected a Favored Enemy pool`)
    assert.equal(pool.max, max, `level ${level}: ${max} free casts`)
    assert.equal(pool.reset, 'long_rest')
  }
})

// -------------------------------------------------------------------- Paladin

test('paladin: Divine Smite arrives at 2 and Find Steed at 5, both free once', () => {
  const atOne = derive(character(PALADIN, 1), content)
  assert.equal(atOne.resources.some((r) => r.id === 'divine_smite_free'), false, 'not yet at 1')

  const atTwo = derive(character(PALADIN, 2), content)
  assert.ok(isAlwaysPrepared(character(PALADIN, 2), content, 'srd-5.2.1:divine_smite'))
  const smite = atTwo.resources.find((r) => r.id === 'divine_smite_free')
  assert.equal(smite.max, 1)
  assert.equal(smite.reset, 'long_rest')

  const atFive = derive(character(PALADIN, 5), content)
  const steed = atFive.resources.find((r) => r.id === 'find_steed_free')
  assert.ok(steed, 'Find Steed at 5')
  assert.equal(steed.max, 1)
  assert.ok(isAlwaysPrepared(character(PALADIN, 5), content, 'srd-5.2.1:find_steed'))
})

// ------------------------------------------------------------ Fiend warlock

test('fiend: the printed table grants two spells at 3, 5, 7 and 9', () => {
  const fiend = (level) => character(WARLOCK, level, {
    picks: { 'warlock.l3.subclass': ['fiend'] },
  })

  const three = alwaysPreparedSpells(fiend(3), content).map(name)
  for (const spell of ['Burning Hands', 'Command', 'Scorching Ray', 'Suggestion']) {
    assert.ok(three.includes(spell), `level 3 grants ${spell}: ${three.join(', ')}`)
  }
  assert.equal(three.includes('Fireball'), false, 'but not level 5’s list')

  const five = alwaysPreparedSpells(fiend(5), content).map(name)
  assert.ok(five.includes('Fireball') && five.includes('Stinking Cloud'))

  const nine = alwaysPreparedSpells(fiend(9), content).map(name)
  for (const spell of ['Fire Shield', 'Wall of Fire', 'Geas', 'Insect Plague']) {
    assert.ok(nine.includes(spell), `level 9 grants ${spell}`)
  }
})

test('fiend: the granted spells still do not count against the pact column', () => {
  const doc = character(WARLOCK, 5, { picks: { 'warlock.l3.subclass': ['fiend'] } })
  const levelled = preparedLevelled(doc, content)
  const [warlock] = levelled.byClass
  assert.equal(warlock.cap, 6, 'the printed Warlock 5 prepared column')
  assert.ok(levelled.beyond.length >= 6, 'six granted spells sit beside it')
  assert.equal(
    warlock.spells.some((spell) => (spell.id ?? spell.$id) === 'fireball'), false,
    'Fireball is granted, not chosen',
  )
})

// --------------------------------------------------------- Magic Initiate

test('magic initiate: it asks for a list, two cantrips, a spell and an ability', () => {
  const doc = character('srd-5.2.1:fighter', 4, {
    picks: { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['magic_initiate'] },
  })
  const opened = allNodes(doc, content)
    .filter((node) => node.id.startsWith('fighter.l4.asi/feat/magic_initiate/'))
  const lists = opened.find((node) => node.kind === 'either')
  assert.ok(lists, 'a spell list is chosen first')
  assert.deepEqual(lists.options.map((option) => option.id), ['cleric', 'druid', 'wizard'])
})

test('magic initiate: the chosen cantrips are known and the spell is always prepared', () => {
  const doc = character('srd-5.2.1:fighter', 4, {
    picks: { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['magic_initiate'] },
  })
  const prefix = 'fighter.l4.asi/feat/magic_initiate/list/wizard'
  let built = applyPick(doc, 'fighter.l4.asi/feat/magic_initiate/list', ['wizard'], content)
  built = applyPick(built, `${prefix}/cantrips`, ['light', 'mage_hand'], content)
  built = applyPick(built, `${prefix}/spell`, ['shield_spell'], content)
  built = applyPick(built, 'fighter.l4.asi/feat/magic_initiate/ability', ['int'], content)

  const known = knownSpells(built, content).map((spell) => spell.id ?? spell.$id)
  assert.ok(known.includes('light') && known.includes('mage_hand'), 'both cantrips are known')
  assert.ok(known.includes('shield_spell'), 'and so is the level 1 spell')

  assert.equal(isAlwaysPrepared(built, content, 'srd-5.2.1:shield_spell'), true,
    'the level 1 spell is always prepared')
  assert.equal(isAlwaysPrepared(built, content, 'srd-5.2.1:light'), false,
    'a cantrip is not a prepared spell')

  // a fighter has no casting class, so nothing may be counted against a cap
  const levelled = preparedLevelled(built, content)
  assert.equal(levelled.cap, 0)
  assert.ok(levelled.beyond.some((spell) => (spell.id ?? spell.$id) === 'shield_spell'))
})

test('magic initiate: a second helping cannot reuse the same spell list', () => {
  // Twice in one build: the ASI at 4 and the ASI at 8. The printed rule is
  // "you must choose a different spell list each time", so the two list nodes
  // have to share one vocabulary.
  let doc = character('srd-5.2.1:fighter', 8, {
    picks: {
      'fighter.l4.asi': ['feat'],
      'fighter.l4.asi/feat': ['magic_initiate'],
      'fighter.l8.asi': ['feat'],
      'fighter.l8.asi/feat': ['magic_initiate'],
    },
  })
  doc = applyPick(doc, 'fighter.l4.asi/feat/magic_initiate/list', ['wizard'], content)

  const second = allNodes(doc, content)
    .find((node) => node.id === 'fighter.l8.asi/feat/magic_initiate/list')
  assert.ok(second, 'the second Magic Initiate asks for a list too')
  const states = optionStates(doc, second, content)
  const wizard = states.find((state) => state.id === 'wizard')
  assert.equal(wizard.available, false, 'wizard is already spoken for')
  assert.equal(wizard.reason, 'taken')
  assert.equal(states.find((state) => state.id === 'cleric').available, true)
})
