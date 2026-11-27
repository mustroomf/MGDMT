/**
 * Items the document owns.
 *
 * A table invents gear constantly and none of it can be a pack entity — a pack is
 * shipped data with a license and a `source`. So a custom item lives in
 * `customItems[]` on the document and is referenced from `items[]` through a
 * `custom:` id, which means one resolver has to know about both or the item
 * vanishes from weight, from the equipment picker and from its own row.
 *
 * Prices: every item reads through `priceOf`, and an item with no `value:` at all
 * costs 0 rather than nothing at all. The pack's own `value: { sp: 5 }` shape and a
 * typed "2" both land on the same number.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'
import { canEquip, equip, equippedList } from '../engine/equipment.js'
import {
  addToInventory, adjustQty, customItem, itemFor, makeCustomItem, priceOf,
} from '../engine/custom-items.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

const fighter = (extra = {}) => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }],
    abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
  }), content)
  return { ...doc, ...extra }
}

test('custom: only the name is required', () => {
  const doc = fighter()
  const bare = makeCustomItem(doc, { name: 'Brass Key' })
  assert.ok(bare.doc, 'a nameless weight and price are still an item')
  assert.equal(bare.item.name, 'Brass Key')
  assert.equal(bare.item.weight, undefined, 'no weight entered means no weight')
  assert.equal(bare.item.value, undefined, 'and no price')
  assert.equal(priceOf(bare.item), 0, 'which reads as 0, not as nothing')

  const empty = makeCustomItem(doc, { name: '   ' })
  assert.equal(empty.error, 'an item needs a name')
})

test('custom: the fields land in the pack’s own shape', () => {
  const doc = fighter()
  const { item } = makeCustomItem(doc, {
    name: 'Silver Locket', description: '  a portrait inside  ', weight: '0.5', price: '2',
  })
  assert.equal(item.id, 'silver_locket')
  assert.equal(item.description, 'a portrait inside', 'trimmed')
  assert.equal(item.weight, 0.5, 'a typed decimal is a number')
  assert.deepEqual(item.value, { gp: 2 }, 'stored the way the pack stores a price')
  assert.equal(priceOf(item), 2)
})

test('custom: ids are slugs and never collide', () => {
  let doc = fighter()
  const first = makeCustomItem(doc, { name: 'Rope' })
  doc = first.doc
  const second = makeCustomItem(doc, { name: 'Rope' })
  assert.equal(first.item.id, 'rope')
  assert.equal(second.item.id, 'rope_2', 'a second Rope is its own object')
  assert.equal(second.doc.customItems.length, 2)
})

test('custom: the item resolves from the document, and the pack still wins for pack ids', () => {
  const doc = makeCustomItem(fighter(), { name: 'Brass Key', weight: '1' }).doc
  assert.equal(itemFor(doc, content, 'custom:brass_key').name, 'Brass Key')
  assert.equal(customItem(doc, 'brass_key').name, 'Brass Key', 'the bare slug also resolves')
  assert.equal(itemFor(doc, content, 'srd-5.2.1:longsword').name, 'Longsword')
  assert.equal(itemFor(doc, content, 'custom:nope'), null)
})

test('custom: an added item is carried, weighed and equippable', () => {
  let doc = makeCustomItem(fighter(), { name: 'Brass Key', weight: '2' }).doc
  const before = derive(doc, content).weight
  doc = addToInventory(doc, 'custom:brass_key').doc
  assert.equal(doc.items.at(-1).itemId, 'custom:brass_key')
  assert.equal(derive(doc, content).weight, before + 2, 'weight reads through the resolver')

  assert.equal(canEquip(doc, doc.items.at(-1).uid, 'misc', content), null, 'gear may sit in misc')
  // `canEquip` needs a doc-aware def lookup, which is the whole point of itemFor.
  const worn = equip(doc, doc.items.at(-1).uid, 'misc', content).doc
  assert.equal(equippedList(worn, content).some((w) => w.def.name === 'Brass Key'), true,
    'and once worn it is in the equipped list, because that reads itemFor too')

  assert.doesNotThrow(() => validateCharacter({ ...doc, ruleset: '5.2.1' }, content),
    'and the document validates: a custom id is not "unknown"')
})

test('custom: adding the same item twice stacks it', () => {
  let doc = makeCustomItem(fighter(), { name: 'Torch' }).doc
  doc = addToInventory(doc, 'custom:torch').doc
  const firstUid = doc.items.at(-1).uid
  doc = addToInventory(doc, 'custom:torch').doc
  const torches = doc.items.filter((inst) => inst.itemId === 'custom:torch')
  assert.equal(torches.length, 1, 'one row')
  assert.equal(torches[0].qty, 2, 'two torches')
  assert.equal(torches[0].uid, firstUid)
})

test('custom: + and − change the count, and the last − removes the row', () => {
  let doc = fighter()
  const uid = doc.items[0].uid
  const start = doc.items[0].qty

  doc = adjustQty(doc, uid, 1).doc
  assert.equal(doc.items.find((i) => i.uid === uid).qty, start + 1)

  doc = adjustQty(doc, uid, -1).doc
  assert.equal(doc.items.find((i) => i.uid === uid).qty, start)

  let spent = doc
  for (let n = 0; n < start; n++) spent = adjustQty(spent, uid, -1).doc
  assert.equal(spent.items.some((i) => i.uid === uid), false, 'gone at zero')
})

test('custom: taking off the last one also clears the slot it was in', () => {
  let doc = fighter()
  const worn = doc.items.find((inst) => inst.itemId.endsWith('greatsword'))
  const equippedDoc = equip(doc, worn.uid, 'main_hand', content).doc
  assert.equal(equippedDoc.equipped.main_hand, worn.uid)

  const emptied = adjustQty(equippedDoc, worn.uid, -1 * worn.qty).doc
  assert.equal(emptied.items.some((i) => i.uid === worn.uid), false)
  assert.equal(emptied.equipped.main_hand, null, 'no slot points at an instance that is gone')
})

test('price: every item has one, and 0 is the fallback', () => {
  assert.equal(priceOf({ value: { gp: 15 } }), 15)
  assert.equal(priceOf({ value: { sp: 5 } }), 0.5, 'silver converts')
  assert.equal(priceOf({ value: { cp: 150 } }), 1.5)
  assert.equal(priceOf({ value: { gp: 1, sp: 5 } }), 1.5, 'and sums')
  assert.equal(priceOf({}), 0, 'an item with no value costs nothing, not null')
  assert.equal(priceOf(null), 0)
  // Nothing in the pack may render a blank price cell.
  for (const def of content.list('item')) {
    const gp = priceOf(def)
    assert.equal(typeof gp, 'number', def.id)
    assert.ok(Number.isFinite(gp) && gp >= 0, def.id)
  }
})
