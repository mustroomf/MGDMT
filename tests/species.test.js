/**
 * Species and backgrounds, pinned to the printed 5.2.1 text.
 *
 * A species' numbers go through `effects`; everything else is a `trait` the
 * sheet prints verbatim, because the rule is read at the table and the table is
 * not going to open the book mid-turn.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { allNodes } from '../engine/choices.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function origin(species, background = null, over = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    // a species has to hang off some class; fighter is the plainest one
    classes: [{ classId: `${PACK}:fighter`, level: 1 }],
    speciesId: `${PACK}:${species}`,
    backgroundId: background ? `${PACK}:${background}` : null,
    abilities: { str: 12, dex: 12, con: 12, int: 12, wis: 12, cha: 12 },
    ...over,
  }), content)
}

const traitNames = (sheet) => sheet.features.filter((f) => f.from === 'species').map((f) => f.name)

test('species: the nine printed species are offered and the 5.1 subrace is not', () => {
  const offered = content.list('species').map((s) => s.id).sort()
  assert.deepEqual(offered, [
    'dragonborn', 'dwarf', 'elf', 'gnome', 'goliath', 'halfling', 'human', 'orc', 'tiefling',
  ])
  assert.equal(offered.includes('hill_dwarf'), false, 'no 5.1 subrace')
  assert.equal(content.get(`${PACK}:hill_dwarf`), undefined, 'and not in the pack at all')
})

test('species: a dwarf is +1 hit point per level, 120 feet of sight and stone-sense', () => {
  const sheet = derive(origin('dwarf'), content)
  const plain = derive(origin('human'), content)
  assert.equal(sheet.senses.darkvision, 120)
  assert.equal(sheet.hpMax, plain.hpMax + 1, 'Dwarven Toughness is one more hit point than a human')

  for (const name of ['Dwarven Resilience', 'Dwarven Toughness', 'Stonecunning']) {
    assert.ok(traitNames(sheet).includes(name), `${name} is on the sheet`)
  }
})

test('species: traits reach the sheet, with the printed rule text', () => {
  const sheet = derive(origin('halfling'), content)
  const traits = sheet.features.filter((f) => f.from === 'species')
  assert.deepEqual(traits.map((t) => t.name).sort(),
    ['Brave', 'Halfling Nimbleness', 'Luck', 'Naturally Stealthy'])
  const luck = traits.find((t) => t.name === 'Luck')
  assert.match(luck.description, /reroll the die/)
})

test('species: every offered species lands on a sheet without throwing', () => {
  for (const species of content.list('species')) {
    const doc = origin(species.id)
    const sheet = derive(doc, content)
    assert.ok(sheet.speed >= 25, `${species.id} has a speed`)
    assert.ok(sheet.features.some((f) => f.from === 'species'), `${species.id} shows its traits`)
    // every choice the species asks is answered by the filler, not left hanging
    for (const node of allNodes(doc, content)) {
      if (!node.id.startsWith(species.id + '.')) continue
      assert.ok((doc.picks[node.id] ?? []).length > 0, `${node.id} was answered`)
    }
  }
})

test('species: a human is Small or Medium and takes an Origin feat', () => {
  const human = content.get(`${PACK}:human`)
  assert.deepEqual(human.sizeChoice, ['small', 'medium'])
  const doc = origin('human')
  const node = allNodes(doc, content).find((n) => n.id === 'human.l1.feat')
  assert.ok(node, 'the feat question is asked')
  const feat = content.get(`${PACK}:${doc.picks['human.l1.feat'][0]}`)
  assert.ok(feat, 'and the answer resolves to a feat')
  assert.notEqual(feat.deprecated, true)
})

test('species: an elf picks a lineage and a Keen Senses skill, and nothing else', () => {
  const doc = origin('elf')
  const nodes = allNodes(doc, content).filter((n) => n.id.startsWith('elf.'))
  assert.deepEqual(nodes.map((n) => n.id).sort(), ['elf.l1.keen_senses', 'elf.l1.lineage'])

  const keen = content.optionsFor(nodes.find((n) => n.id === 'elf.l1.keen_senses'))
  assert.deepEqual(keen.sort(), ['insight', 'perception', 'survival'])
})

// --------------------------------------------------------------- backgrounds

test('backgrounds: the printed four, each with its own two abilities bump and skills', () => {
  const printed = {
    acolyte: { skills: ['insight', 'religion'], of: ['int', 'wis', 'cha'], feat: 'magic_initiate' },
    criminal: { skills: ['sleight_of_hand', 'stealth'], of: ['dex', 'con', 'int'], feat: 'alert' },
    sage: { skills: ['arcana', 'history'], of: ['con', 'int', 'wis'], feat: 'magic_initiate' },
    soldier: { skills: ['athletics', 'intimidation'], of: ['str', 'dex', 'con'], feat: 'savage_attacker' },
  }
  assert.deepEqual(content.list('background').map((b) => b.id).sort(), Object.keys(printed).sort())

  for (const [id, expected] of Object.entries(printed)) {
    const doc = origin('human', id)
    const sheet = derive(doc, content)
    for (const skill of expected.skills) {
      assert.equal(sheet.skills[skill].proficient, true, `${id} grants ${skill}`)
    }

    const background = content.get(`${PACK}:${id}`)
    assert.equal(background.feat, expected.feat, `${id} grants ${expected.feat}`)
    assert.ok(background.tool, `${id} names a tool`)
    assert.ok(background.equipment.includes('50 GP'), `${id} prints the coin option`)

    const abilityNode = allNodes(doc, content).find((n) => n.id === `${id}.l1.ability`)
    assert.ok(abilityNode, `${id} asks about ability scores`)
    const branches = abilityNode.options.map((o) => o.id).sort()
    assert.deepEqual(branches, ['three_ones', 'two_one'], `${id} offers both splits`)

    const plus2 = allNodes(doc, content).find((n) => n.id === `${id}.l1.ability/two_one/plus2`)
    const options = content.optionsFor(plus2).sort()
    assert.deepEqual(options, [...expected.of].sort(), `${id} raises only its three`)
  }
})
