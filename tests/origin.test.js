import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { derive } from '../engine/derive.js'
import { allNodes, pendingNodes, applyPick, optionStates, picksOf } from '../engine/choices.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { actionGroups } from '../engine/actions.js'

/**
 * 5.2.1 origin rules, which are the opposite of 5.1's:
 *
 *   - the species gives no ability scores at all;
 *   - the background names three and lets the player put +2/+1 or +1/+1/+1 in
 *     them, and that is the only ability increase the app refuses to fill in;
 *   - the background also names an origin feat and a tool;
 *   - a class's spell list is the only list that class may draw from.
 */

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

const make = (patch = {}) => blankCharacter(content, {
  name: 'Vess',
  classes: [{ classId: 'srd-5.2.1:fighter', level: 1 }],
  speciesId: 'srd-5.2.1:hill_dwarf',
  backgroundId: 'srd-5.2.1:soldier',
  abilities: { str: 15, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
  ...patch,
})

/** Answer the +2 and the +1 the way the screen does: two separate questions. */
const spread = (doc, [plus2, plus1]) => applyPick(
  applyPick(
    applyPick(doc, 'soldier.l1.ability', ['two_one'], content),
    'soldier.l1.ability/two_one/plus2', [plus2], content,
  ),
  'soldier.l1.ability/two_one/plus1', [plus1], content,
)

test('origin: no species gives ability scores any more', () => {
  assert.equal(content.list('species').length, 9, 'the SRD 5.2.1 nine')
  for (const species of content.list('species')) {
    assert.equal(species.effects?.abilityBonus, undefined,
      `${species.name} must not carry a 2014 ability bonus`)
  }
})

test('origin: four backgrounds, each with three scores, a feat and a tool', () => {
  const backgrounds = content.list('background')
  assert.deepEqual(backgrounds.map((b) => b.name), ['Acolyte', 'Criminal', 'Sage', 'Soldier'])

  for (const background of backgrounds) {
    const node = (background.nodes ?? []).find((n) => n.id.endsWith('.ability'))
    assert.ok(node, `${background.name} offers an ability spread`)
    assert.equal(node.kind, 'either')
    assert.deepEqual(node.options.map((o) => o.id), ['two_one', 'three_ones'])

    for (const option of node.options) {
      const children = option.nodes ?? [option.node]
      for (const child of children) {
        assert.equal(child.from.of.length, 3, `${background.name} names exactly three scores`)
        assert.equal(child.apply.max, 20, 'an increase cannot lift a score past 20')
      }
    }
    // +2 and +1 are two questions, so each answer can say what it is worth
    const [two, three] = node.options
    assert.deepEqual(two.nodes.map((n) => n.apply.amount), [2, 1])
    assert.deepEqual(two.nodes.map((n) => n.label), ['Ability +2', 'Ability +1'])
    assert.equal(three.node.apply.amount, 1)
    assert.equal(three.node.count, 3)
    assert.ok(background.feat, `${background.name} grants an origin feat`)
    assert.ok(background.tool, `${background.name} grants a tool`)
  }
})

test('origin: the spread lands where it was put and says where it came from', () => {
  const doc = fillChoices(spread(make(), ['con', 'str']), content)
  const sheet = derive(doc, content)

  assert.equal(sheet.abilities.con.score, 16) // 14 + 2
  assert.equal(sheet.abilities.str.score, 16) // 15 + 1
  // A part carries its source as well as its label: "Soldier +2" is a claim, and
  // the registry later needs to know which entity made it.
  assert.deepEqual(sheet.abilities.con.parts, [
    { label: 'Soldier · Ability +2', value: 2, source: 'background:srd-5.2.1:soldier' },
  ])
  assert.deepEqual(sheet.abilities.str.parts, [
    { label: 'Soldier · Ability +1', value: 1, source: 'background:srd-5.2.1:soldier' },
  ])
  assert.deepEqual(sheet.abilities.dex.parts, [], 'nothing touched DEX')
  assert.equal(sheet.abilities.dex.score, 12)
})

test('origin: +1/+1/+1 is the other branch, and it is three different scores', () => {
  let doc = applyPick(make(), 'soldier.l1.ability', ['three_ones'], content)
  doc = applyPick(doc, 'soldier.l1.ability/three_ones', ['str', 'dex', 'con'], content)
  const sheet = derive(doc, content)
  assert.equal(sheet.abilities.str.score, 16)
  assert.equal(sheet.abilities.dex.score, 13)
  assert.equal(sheet.abilities.con.score, 15)

  assert.throws(
    () => applyPick(doc, 'soldier.l1.ability/three_ones', ['str', 'str', 'dex'], content),
    /twice|already/,
    'the same score cannot be raised twice by one spread',
  )
})

test('origin: only the spread is left unanswered at creation', () => {
  const doc = fillChoices(make(), content)
  assert.deepEqual(pendingNodes(doc, content).map((n) => n.id),
    ['soldier.l1.ability/two_one/plus2', 'soldier.l1.ability/two_one/plus1'],
    'the app fills everything except the numbers that move the player’s scores')

  const level5 = fillChoices(make({ classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }] }), content)
  assert.deepEqual(pendingNodes(level5, content).map((n) => n.id).sort(),
    ['fighter.l4.asi/plus_two', 'soldier.l1.ability/two_one/plus1', 'soldier.l1.ability/two_one/plus2'],
    'a level ASI is a question for the player too')
})

test('origin: the wizard gets a subclass and a spellbook of its own list', () => {
  const doc = fillChoices(make({
    classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }],
    backgroundId: 'srd-5.2.1:sage',
  }), content)

  assert.deepEqual(picksOf(doc, 'wizard.l3.subclass'), ['evoker'], 'an arcane tradition at 3')
  const evoker = content.get('srd-5.2.1:evoker')
  assert.deepEqual(evoker.levels.map((l) => l.level), [3, 6, 10, 14])

  const wizardSpells = content.list('spell').filter((s) => (s.classes ?? []).includes('wizard'))
  const known = Object.values(doc.picks).flat()
    .map((id) => content.optionEntity(id))
    .filter((entity) => entity?.kind === 'spell')
  assert.ok(known.length >= 10)
  for (const spell of known) {
    assert.ok(wizardSpells.includes(spell), `${spell.name} is not on the wizard list`)
  }
  assert.ok(!known.some((s) => s.id === 'cure_wounds'), 'a wizard cannot prepare Cure Wounds')
})

test('origin: generic actions are content, and the fallback still works', () => {
  const doc = fillChoices(make(), content)
  const sheet = derive(doc, content)
  const generic = actionGroups(doc, sheet, content).find((g) => g.key === 'generic')
  const names = generic.entries.map((e) => e.name)
  for (const name of ['Dash', 'Disengage', 'Dodge', 'Use an Object', 'Throw']) {
    assert.ok(names.includes(name), `${name} is listed`)
  }
  assert.equal(generic.entries.find((e) => e.name === 'Dash').icon, 'movement',
    'the boot travels with the data')

  const bare = { list: () => [], get: () => null, optionEntity: () => null }
  const fallback = actionGroups(doc, sheet, bare).find((g) => g.key === 'generic')
  assert.ok(fallback.entries.length >= 9, 'a pack with no actions still shows the built-in list')
})

test('origin: the +2 and the +1 are separate answers that cannot stack', () => {
  let doc = applyPick(make(), 'soldier.l1.ability', ['two_one'], content)
  const kids = allNodes(doc, content).filter((n) => n.$parent === 'soldier.l1.ability')
  assert.deepEqual(kids.map((k) => k.label), ['Ability +2', 'Ability +1'],
    'each question says its own amount')

  doc = applyPick(doc, 'soldier.l1.ability/two_one/plus2', ['con'], content)
  const plus1 = allNodes(doc, content).find((n) => n.id.endsWith('/plus1'))
  assert.deepEqual(optionStates(doc, plus1, content).map((s) => s.id), ['str', 'dex'],
    'the +1 cannot be spent on the score the +2 already took')

  // and the same in the other direction: picking the +1 first hides nothing
  let other = applyPick(make(), 'soldier.l1.ability', ['two_one'], content)
  other = applyPick(other, 'soldier.l1.ability/two_one/plus1', ['con'], content)
  const plus2 = allNodes(other, content).find((n) => n.id.endsWith('/plus2'))
  assert.deepEqual(optionStates(other, plus2, content).map((s) => s.id), ['str', 'dex'],
    'the +2 cannot be spent on the score the +1 already took')
})
