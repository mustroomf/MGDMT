/**
 * Item prose.
 *
 * A weapon's card opens with what the thing *is* — "a sharpened sword of decent
 * quality" — and then states what its properties actually do, because a DM
 * reading a card at the table needs the consequence, not the keyword. Two
 * different kinds of text, and the split matters:
 *
 *   description   flavour, authored in the pack, inherited through `extends` so
 *                 a family of weapons speaks with one voice
 *   properties    the SRD's rule text, generated from the `properties` array so
 *                 it can never drift from the data
 *
 * The numbers (damage dice, to hit) stay generated too; they are not this file.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { weaponProperties } from '../engine/equipment.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const weapons = content.list('item').filter((item) => item.type === 'weapon')
const get = (id) => content.get(`srd-5.2.1:${id}`)

test('prose: every printed weapon carries a description', () => {
  const missing = weapons.filter((item) => !(item.description ?? '').trim())
  assert.deepEqual(missing.map((item) => item.id), [], 'no weapon opens an empty card')
  for (const item of weapons) {
    assert.ok(item.description.trim().length >= 40, `${item.id} says something worth reading`)
    assert.doesNotMatch(item.description, /\d+d\d+/, `${item.id} keeps dice out of the prose`)
  }
})

test('prose: a family inherits one description through extends', () => {
  assert.equal(get('greatsword').$base, 'srd-5.2.1:prose_sword')
  assert.equal(get('greatsword').description, get('longsword').description,
    'both swords read the same, because one wrote it')
  assert.equal(get('greataxe').description, get('handaxe').description, 'and so do the axes')
  assert.notEqual(get('longsword').description, get('greataxe').description,
    'a sword and an axe are not the same object')
})

test('prose: every weapon descends from one prose family, and may override it', () => {
  for (const item of weapons) {
    assert.ok(item.$base, `${item.id} descends from a template`)
  }
  assert.equal(get('flametongue').$base, 'srd-5.2.1:longsword')
  assert.notEqual(get('flametongue').description, get('longsword').description,
    'the flaming sword earns its own sentence')
  assert.equal(get('lance').$base, 'srd-5.2.1:prose_polearm')
  assert.notEqual(get('lance').description, get('spear').description, 'the lance argues with the polearm')
  assert.notEqual(get('rapier').description, get('longsword').description, 'a rapier is not a sword you cut with')
  assert.notEqual(get('rapier').description, get('scimitar').description, 'nor is it a sabre')
})

test('prose: description templates stay out of the shop', () => {
  const ids = new Set(content.list('item').map((item) => item.id))
  for (const id of ['prose_sword', 'prose_axe', 'prose_bow']) {
    assert.equal(ids.has(id), false, `${id} is a template, not gear`)
    assert.ok(content.get(`srd-5.2.1:${id}`), 'but it still resolves, so `extends` works')
  }
})

test('prose: properties are explained from the data, one entry each', () => {
  const sword = weaponProperties(get('longsword'))
  assert.deepEqual(sword.map((entry) => entry.id), ['versatile'])
  assert.match(sword[0].text, /one hand or two/i)
  assert.match(sword[0].text, /1d10/, 'the two-handed dice come from the data, not the prose')

  const bow = weaponProperties(get('longbow'))
  assert.deepEqual(bow.map((entry) => entry.id), ['ammunition', 'heavy', 'two-handed', 'range'])
  assert.match(bow.find((e) => e.id === 'range').text, /150\/600/)
  assert.match(bow.find((e) => e.id === 'heavy').text, /Dexterity/i)

  const dagger = weaponProperties(get('dagger'))
  assert.deepEqual(dagger.map((e) => e.id), ['finesse', 'light', 'thrown', 'range'])
  assert.match(dagger.find((e) => e.id === 'finesse').text, /Strength or Dexterity/i)

  assert.deepEqual(weaponProperties(get('mace')), [], 'a plain mace has nothing to explain')
})

test('prose: an unknown property is a load-time gap, not silence', () => {
  // `ranged` is a category, not a property, so it is the only token allowed to
  // have no entry. Anything else appearing in the data must be explained.
  const seen = new Set()
  for (const item of weapons) for (const key of item.properties ?? []) seen.add(key)
  const explained = new Set(weaponProperties({
    properties: [...seen], range: { normal: 1, long: 2 }, versatile: { dice: '1d2' },
  }).map((entry) => entry.id))
  const unexplained = [...seen].filter((key) => key !== 'ranged' && !explained.has(key) && key !== 'range')
  assert.deepEqual(unexplained, [], 'every property the content uses has rule text')
})
