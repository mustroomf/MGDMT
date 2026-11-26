/**
 * Circle of the Land: one rest-time choice, four printed tables, edited where the
 * spells are.
 *
 * SRD 5.2.1, Druid level 3: "Whenever you finish a Long Rest, choose one type of
 * land: arid, polar, temperate, or tropical. Consult the table below that
 * corresponds to the chosen type; you have the spells listed for your Druid level
 * and lower prepared."
 *
 * So the land is not a build-time decision like a subclass — it is a *rest-time*
 * one — and the operator's decision (2026-11-26) is that it is edited **in the
 * spellbook**, on the list it changes, rather than on the leveling tab. Content
 * says so with `restEditable:` on the node; the node is otherwise an ordinary
 * choice, so the picks, the pruning and the level gate all come for free.
 *
 * The tables are from `refs/srd.txt:2788` and the level rows are "Druid level and
 * lower", which is what `alwaysPrepared: { level: [ids] }` means.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { allNodes, picksOf } from '../engine/choices.js'
import { alwaysPreparedSpells } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function druid(level, land = 'arid') {
  const base = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:druid`, level }],
    speciesId: `${PACK}:human`,
    abilities: { str: 8, dex: 12, con: 14, int: 10, wis: 16, cha: 10 },
  }), content)
  return { ...base, picks: { ...base.picks, 'land.l3.land': [land] } }
}

const alwaysNames = (doc) => alwaysPreparedSpells(doc, content).map((spell) => spell.name)

test('land: the four tables, as printed', () => {
  const at3 = (land) => alwaysNames(druid(3, land)).sort()
  assert.deepEqual(at3('arid'), ['Blur', 'Burning Hands', 'Fire Bolt'])
  assert.deepEqual(at3('polar'), ['Fog Cloud', 'Hold Person', 'Ray of Frost'])
  assert.deepEqual(at3('temperate'), ['Misty Step', 'Shocking Grasp', 'Sleep'])
  assert.deepEqual(at3('tropical'), ['Acid Splash', 'Ray of Sickness', 'Web'])
})

test('land: each row adds one more spell at 5, 7 and 9', () => {
  const arid = (level) => alwaysNames(druid(level, 'arid')).sort()
  assert.deepEqual(arid(5), ['Blur', 'Burning Hands', 'Fire Bolt', 'Fireball'])
  assert.deepEqual(arid(7), ['Blight', 'Blur', 'Burning Hands', 'Fire Bolt', 'Fireball'])
  assert.deepEqual(arid(9), ['Blight', 'Blur', 'Burning Hands', 'Fire Bolt', 'Fireball', 'Wall of Stone'])

  // ...and a different land is a different list, not a longer one.
  assert.deepEqual(alwaysNames(druid(9, 'tropical')).sort(),
    ['Acid Splash', 'Insect Plague', 'Polymorph', 'Ray of Sickness', 'Stinking Cloud', 'Web'])
})

test('land: none of it is granted before level 3', () => {
  const low = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:druid`, level: 2 }],
    speciesId: `${PACK}:human`,
    abilities: { str: 8, dex: 12, con: 14, int: 10, wis: 16, cha: 10 },
  }), content)
  assert.deepEqual(alwaysNames(low), [])
})

test('land: changing the land changes the list, which is the whole point', () => {
  const doc = druid(9, 'polar')
  const changed = { ...doc, picks: { ...doc.picks, 'land.l3.land': ['arid'] } }
  assert.deepEqual(alwaysNames(doc).sort(),
    ['Cone of Cold', 'Fog Cloud', 'Hold Person', 'Ice Storm', 'Ray of Frost', 'Sleet Storm'])
  assert.deepEqual(alwaysNames(changed).sort(),
    ['Blight', 'Blur', 'Burning Hands', 'Fire Bolt', 'Fireball', 'Wall of Stone'])
})

test('land: the node says it is edited on a rest, and where', () => {
  const doc = druid(3)
  const node = allNodes(doc, content).find((entry) => entry.id === 'land.l3.land')
  assert.ok(node, 'the land is a node, not prose')
  assert.equal(node.restEditable, 'spellbook', 'content names where the control lives')
  assert.deepEqual(picksOf(doc, 'land.l3.land'), ['arid'])

  // Every land the node offers is a real entity with its own table.
  const offered = content.get(`${PACK}:land_types`).items
  assert.deepEqual([...offered].sort(), ['arid', 'polar', 'temperate', 'tropical'])
  for (const id of offered) {
    const land = content.get(`${PACK}:${id}`)
    assert.equal(land.of, 'druid', `${id} is keyed to the Druid level`)
    assert.ok(land.alwaysPrepared, `${id} has its table`)
  }
})

// ---------------------------------------------------- where the control lives

test('land: the spellbook carries the picker, and changing it saves the pick', async () => {
  // The screen builds DOM, so this test supplies the same stub the render suite
  // does and drives the real render function.
  const { renderSpellbook } = await import('../app/screens/spellbook.js')
  const { El, Frag } = await import('./dom-stub.js')
  globalThis.Node = El
  globalThis.document = {
    createElement: () => new El(),
    createTextNode: (text) => ({ data: String(text), nodeType: 3, textContent: String(text) }),
    createDocumentFragment: () => new Frag(),
  }

  const doc = druid(9, 'polar')
  const saved = []
  const store = {
    content,
    ui: {},
    characterDocs: [doc],
    route: { id: doc.id },
    saveCharacter: async (next) => { saved.push(next) },
    go: () => {},
    tooltip: { show: () => {}, hide: () => {} },
  }
  const inspector = { element: new El(), show: () => {} }
  const view = renderSpellbook(store, doc, derive(doc, content), inspector)
  const root = Array.isArray(view) ? view[0] : (view.center ?? view)

  const picker = root.findAll((el) => el.attrs?.['aria-label']?.includes('land type'))[0]
  assert.ok(picker, 'the land control is on the spellbook')
  const options = picker.childNodes.filter((el) => el.tagName === 'option' || el.attrs?.value !== undefined)
  const values = options.map((el) => el.attrs.value)
  assert.deepEqual(values, ['arid', 'polar', 'temperate', 'tropical'], 'all four, in SRD order')

  picker.listeners.change[0]({ target: { value: 'tropical' } })
  assert.equal(saved.at(-1).picks['land.l3.land'][0], 'tropical', 'the pick is written')
})
