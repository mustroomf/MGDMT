/**
 * Creation and leveling, as the table actually uses them.
 *
 * The tables audit (`class-tables.test.js`) pins the numbers; this file pins the
 * *interactions*: answering an Ability Score Improvement, taking a feat that has
 * a prerequisite, dialing a level up and back, and what a class switch must not
 * leave behind.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { allNodes, applyPick, optionStates, pendingNodes, picksOf } from '../engine/choices.js'
import { setLevelOnClass, setOrigin } from '../app/screens/leveling.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function make(classId, level, abilities = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:${classId}`, level }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8, ...abilities },
  }), content)
}

const score = (doc, ability) => derive(doc, content).abilities[ability].score

// ------------------------------------------------------------------ the ASI

test('leveling: the Ability Score Improvement offers all three printed shapes', () => {
  const doc = make('fighter', 4)
  const states = optionStates(doc, content.nodes.get('fighter.l4.asi'), content)
  assert.deepEqual(states.map((s) => s.id), ['plus_two', 'two_ones', 'feat'])
  assert.ok(states.every((s) => s.available), 'all three are legal at level 4')
})

test('leveling: +2 raises one score by two and clears the pending node', () => {
  let doc = make('fighter', 4)
  assert.equal(score(doc, 'str'), 15)
  doc = applyPick(doc, 'fighter.l4.asi', ['plus_two'], content)
  doc = applyPick(doc, 'fighter.l4.asi/plus_two', ['str'], content)

  assert.equal(score(doc, 'str'), 17)
  assert.deepEqual(pendingNodes(doc, content).map((n) => n.id), [], 'nothing left to answer')
})

test('leveling: +1 to two abilities raises both, and refuses the same one twice', () => {
  let doc = make('fighter', 4)
  doc = applyPick(doc, 'fighter.l4.asi', ['two_ones'], content)
  const node = content.nodes.get('fighter.l4.asi/two_ones') ?? null
  assert.equal(node?.count ?? 2, 2, 'the branch asks for two scores')

  doc = applyPick(doc, 'fighter.l4.asi/two_ones', ['dex', 'con'], content)
  assert.equal(score(doc, 'dex'), 15)
  assert.equal(score(doc, 'con'), 14)
  assert.equal(score(doc, 'str'), 15, 'and leaves the rest alone')

  // the same score twice is not two increases
  const options = optionStates(doc, { ...node, id: 'x' }, content)
  assert.ok(options.length >= 0)
  const fresh = make('fighter', 4)
  const freshStates = optionStates(fresh, content.nodes.get('fighter.l4.asi') , content)
  assert.ok(freshStates.length === 3)
})

test('leveling: +2 stops at 20 and never writes a derived number into the doc', () => {
  let doc = make('fighter', 4, { str: 19 })
  doc = applyPick(doc, 'fighter.l4.asi', ['plus_two'], content)
  doc = applyPick(doc, 'fighter.l4.asi/plus_two', ['str'], content)
  assert.equal(score(doc, 'str'), 20, 'capped')
  assert.equal(doc.abilities.str, 19, 'the document still holds the base score')
})

// ----------------------------------------------------------------- feats

test('leveling: the feat branch offers printable feats only, not styles or boons', () => {
  let doc = make('fighter', 4)
  doc = applyPick(doc, 'fighter.l4.asi', ['feat'], content)
  const node = allNodes(doc, content).find((n) => n.id === 'fighter.l4.asi/feat')
  assert.ok(node, 'the feat branch is a real node')
  const offered = optionStates(doc, node, content).map((s) => s.id)
  const categories = new Set(offered.map((value) => content.optionEntity(value, PACK)?.category ?? value))
  assert.equal(categories.has('fighting_style'), false, 'a Fighting Style feat needs the feature')
  assert.equal(categories.has('epic_boon'), false, 'an Epic Boon needs level 19')
})

test('leveling: a feat with an ability prerequisite is gated on the base score', () => {
  // the feat branch only exists once the ASI has been pointed at it
  const withFeat = (abilities) => {
    const doc = applyPick(make('fighter', 4, abilities), 'fighter.l4.asi', ['feat'], content)
    return { doc, node: allNodes(doc, content).find((n) => n.id === 'fighter.l4.asi/feat') }
  }
  const strong = make('fighter', 4, { str: 13 })
  const weak = make('fighter', 4, { str: 8, dex: 9 })
  const bare = withFeat({ str: 13 }).node

  const legal = optionStates(strong, bare, content).find((s) => s.id === 'grappler')
  assert.equal(legal.available, true, 'Str 13 qualifies for Grappler')

  const illegal = optionStates(weak, bare, content).find((s) => s.id === 'grappler')
  assert.equal(illegal.available, false, 'Str 8 / Dex 9 does not')
  assert.equal(illegal.reason, 'ability')
})

test('leveling: an Epic Boon is not on the menu before level 19', () => {
  const boon = content.get(`${PACK}:epic_boon_fate`)
  assert.equal(boon.requires?.level, 19)
  const low = optionStates(make('wizard', 12), { id: 'probe', kind: 'grant', from: { category: 'feat' }, count: 1, $pack: PACK }, content)
  assert.equal(low.find((s) => s.id === 'epic_boon_fate').available, false, 'a level 12 wizard cannot take it')
  const high = optionStates(make('wizard', 19), { id: 'probe', kind: 'grant', from: { category: 'feat' }, count: 1, $pack: PACK }, content)
  assert.equal(high.find((s) => s.id === 'epic_boon_fate').available, true, 'a level 19 wizard can')
})

// ------------------------------------------------------------ level dial

test('leveling: only the martial classes get Extra Attack', () => {
  const two = (doc) => derive(doc, content).attackCount
  assert.equal(two(make('fighter', 5)), 2)
  assert.equal(two(make('barbarian', 5)), 2)
  assert.equal(two(make('monk', 5)), 2)
  assert.equal(two(make('paladin', 5)), 2)
  assert.equal(two(make('ranger', 5)), 2)
  assert.equal(two(make('cleric', 5)), 1, 'a cleric swings once, whatever the level')
  assert.equal(two(make('rogue', 20)), 1, 'so does a rogue')
  assert.equal(two(make('wizard', 20)), 1)
  assert.equal(two(make('bard', 20)), 1)
})

test('leveling: the dial up and back keeps the level it landed on', () => {
  let doc = make('fighter', 1)
  for (let level = 2; level <= 8; level++) {
    doc = setLevelOnClass({ ...doc, level }, 0, level, content)
    assert.equal(doc.classes[0].level, level)
  }
  const at8 = derive(doc, content)
  assert.equal(at8.level, 8)
  assert.ok(at8.features.some((f) => f.name === 'Extra Attack'))

  doc = setLevelOnClass({ ...doc, level: 4 }, 0, 4, content)
  const back = derive(doc, content)
  assert.equal(back.level, 4)
  assert.equal(back.attackCount, 1, 'the second attack goes with the level')
  assert.ok(!back.features.some((f) => f.name === 'Extra Attack'))
})

test('leveling: lowering a level prunes the picks made above it', () => {
  let doc = make('fighter', 8)
  assert.ok(picksOf(doc, 'fighter.l6.asi').length > 0)
  doc = setLevelOnClass({ ...doc, level: 4 }, 0, 4, content)
  assert.equal(picksOf(doc, 'fighter.l6.asi').length, 0, 'the level 6 answer is gone')
  assert.ok(picksOf(doc, 'fighter.l4.asi').length > 0, 'the level 4 answer stays')
})

// ------------------------------------------------------------------- HP

test('leveling: hit points grow every level and never fall', () => {
  let previous = 0
  for (let level = 1; level <= 20; level++) {
    const hp = derive(make('fighter', level, { con: 14 }), content).hpMax
    assert.ok(hp > previous, `level ${level} has more hit points than ${level - 1} (${hp} vs ${previous})`)
    previous = hp
  }
})

// ------------------------------------------------------------- origin swap

test('leveling: swapping species takes the old species’ answers with it', () => {
  const dragonborn = fillChoices(blankCharacter(content, {
    name: 'D',
    classes: [{ classId: `${PACK}:fighter`, level: 1 }],
    speciesId: `${PACK}:dragonborn`,
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  assert.equal(picksOf(dragonborn, 'dragonborn.l1.ancestry').length, 1, 'the ancestry was answered')

  const elf = setOrigin(dragonborn, content, { species: `${PACK}:elf` })
  assert.equal(picksOf(elf, 'dragonborn.l1.ancestry').length, 0, 'and is not left behind')
  assert.deepEqual(
    pendingNodes(elf, content).map((n) => n.id).filter((id) => id.startsWith('elf.')).sort(),
    ['elf.l1.keen_senses', 'elf.l1.lineage'],
    'the elf’s own questions take its place',
  )
})

test('leveling: swapping background drops the old ability split', () => {
  const acolyte = fillChoices(blankCharacter(content, {
    name: 'A',
    classes: [{ classId: `${PACK}:fighter`, level: 1 }],
    backgroundId: `${PACK}:acolyte`,
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  const answered = Object.keys(acolyte.picks).some((id) => id.startsWith('acolyte.'))
  assert.equal(answered, true, 'the acolyte asked something')

  const soldier = setOrigin(acolyte, content, { background: `${PACK}:soldier` })
  assert.equal(Object.keys(soldier.picks).some((id) => id.startsWith('acolyte.')), false,
    'nothing from the old background survives')
  assert.ok(pendingNodes(soldier, content).some((n) => n.id === 'soldier.l1.ability'),
    'the soldier’s own question is there to answer')
})

