import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { canEquip, equip, unequip, equippedList, attunedCount, useItem } from '../engine/equipment.js'
import { defaultEquipped } from '../engine/schema.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const FIGHTER = 'srd-5.2.1:fighter'

function fighter(level = 5) {
  return fillChoices(blankCharacter(content, {
    name: 'Vess',
    classes: [{ classId: FIGHTER, level }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
}

/** A document with an explicit bag, so each test states its own world. */
function bag(items, equipped = {}) {
  return {
    ...fighter(5),
    items: items.map((itemId, i) => ({ uid: `u${i}`, itemId: `srd-5.2.1:${itemId}`, qty: 1 })),
    equipped: { ...defaultEquipped(), ...equipped },
  }
}

test('equipment: the starting kit comes out of the pack, with instance ids', () => {
  const doc = fighter()
  assert.ok(doc.items.length >= 5)
  assert.ok(doc.items.every((i) => typeof i.uid === 'string' && i.itemId.startsWith('srd-5.2.1:')))
  assert.equal(new Set(doc.items.map((i) => i.uid)).size, doc.items.length, 'uids are unique')
  assert.equal(equippedList(doc, content).length, 3, 'mail, shield and greatsword are worn')
  // Fighter kit A prints 15 GP; the character is level 5, so the "Starting
  // Equipment at Higher Levels" row adds 500 more.
  assert.equal(doc.coins.gp, 515)
  assert.equal(doc.hp.current, derive(doc, content).hpMax, 'starts full')
})

test('equipment: a wrong slot is refused with a reason', () => {
  const doc = bag(['longsword', 'shield'])
  assert.match(canEquip(doc, 'u1', 'main_hand', content), /belongs in off_hand/)
  assert.match(canEquip(doc, 'u0', 'torso', content), /belongs in main_hand/)
  assert.match(equip(doc, 'u0', 'torso', content).error, /belongs in main_hand/)
})

test('equipment: misc takes any equipable item, many times', () => {
  const doc = bag(['backpack', 'torch', 'backpack'])
  const one = equip(doc, 'u0', 'misc', content).doc
  const two = equip(one, 'u2', 'misc', content).doc
  assert.deepEqual(two.equipped.misc, ['u0', 'u2'])
  assert.equal(canEquip(two, 'u1', 'misc', content), null, 'a torch may live in misc')
})

test('equipment: things that cannot be worn are refused anywhere', () => {
  const doc = bag(['rope', 'potion_of_healing'])
  assert.match(canEquip(doc, 'u0', 'misc', content), /cannot be worn/)
})

test('equipment: two-handed melee clears the off hand and leaves the ranged slots', () => {
  const doc = bag(['greatsword', 'dagger', 'longbow'],
    { main_hand: 'u0', off_hand: 'u1', main_hand_ranged: 'u2' })
  const after = equip(doc, 'u0', 'main_hand', content).doc
  assert.equal(after.equipped.main_hand, 'u0')
  assert.equal(after.equipped.off_hand, null, 'the off hand is taken by the greatsword')
  assert.equal(after.equipped.main_hand_ranged, 'u2', 'a two-handed bow slot is untouched')
})

test('equipment: two-handed ranged clears only its own pair', () => {
  const doc = bag(['longbow', 'hand_crossbow', 'longsword'],
    { main_hand: 'u2', main_hand_ranged: 'u0', off_hand_ranged: 'u1' })
  const after = equip(doc, 'u0', 'main_hand_ranged', content).doc
  assert.equal(after.equipped.off_hand_ranged, null)
  assert.equal(after.equipped.main_hand, 'u2', 'the melee hand keeps its sword')
})

test('equipment: four weapon slots coexist, and the attunement cap is a rule the sheet states', () => {
  const doc = bag(['longsword', 'dagger', 'longbow', 'hand_crossbow'])
  let next = doc
  for (const [uid, slot] of [['u0', 'main_hand'], ['u1', 'off_hand'], ['u2', 'main_hand_ranged'], ['u3', 'off_hand_ranged']]) {
    next = equip(next, uid, slot, content).doc
  }
  assert.deepEqual(
    ['main_hand', 'off_hand', 'main_hand_ranged', 'off_hand_ranged'].map((s) => next.equipped[s]),
    ['u0', 'u1', 'u2', 'u3'],
  )

  const attune = bag(['ring_of_protection', 'cloak_of_elvenkind', 'flametongue', 'ring_of_protection'],
    { ring1: 'u0', back: 'u1', main_hand: 'u2' })
  assert.equal(attunedCount(attune, content), 3)
  assert.equal(canEquip(attune, 'u3', 'ring2', content), null,
    'the fourth is not refused — see the warning test below')
})

test('equipment: a fourth attunement is a warning, not a refusal', () => {
  // Operator ruling (2026-11-28): the cap is the rule, and a rule the table can break
  // at their own table should not be an error the app refuses to write. So it still
  // *says* the rule — the count, and that a fourth is one too many — and then lets the
  // document hold it, because a DM's table is the authority and a sheet that cannot
  // record the truth is worse than one that disagrees with the book.
  const attune = bag(['ring_of_protection', 'cloak_of_elvenkind', 'flametongue', 'ring_of_protection'],
    { ring1: 'u0', back: 'u1', main_hand: 'u2' })
  assert.equal(attunedCount(attune, content), 3)
  assert.equal(canEquip(attune, 'u3', 'ring2', content), null, 'nothing stands in the way')

  const got = equip(attune, 'u3', 'ring2', content)
  assert.equal(got.error, undefined)
  assert.equal(attunedCount(got.doc, content), 4, 'the fourth is worn')
  assert.ok(got.warnings.some((w) => /four items are attuned/.test(w)),
    `and the sheet says so: ${got.warnings}`)

  const sheet = derive(got.doc, content)
  assert.ok(sheet.warnings.some((w) => /attuned/.test(w)),
    'the warning reaches the sheet, not just the return value')
})

test('equipment: unequip frees a singleton and one entry from misc', () => {
  const doc = bag(['backpack', 'backpack', 'shield'], { misc: ['u0', 'u1'], off_hand: 'u2' })
  assert.equal(unequip(doc, 'off_hand', 'u2', content).doc.equipped.off_hand, null)
  assert.deepEqual(unequip(doc, 'misc', 'u0', content).doc.equipped.misc, ['u1'])
  assert.match(unequip(doc, 'off_hand', 'u0', content).error, /holds something else/)
})

test('equipment: AC reads the torso, the shield and every worn bonus', () => {
  const doc = bag(['chain_mail', 'shield', 'ring_of_protection'],
    { torso: 'u0', off_hand: 'u1', ring1: 'u2' })
  // chain mail 16 (dex capped at 0) + shield 2 + Defense 1 + ring 1
  assert.equal(derive(doc, content).ac, 20)
})

test('equipment: four attack profiles, each slot on its own', () => {
  const doc = bag(['longsword', 'dagger', 'longbow', 'hand_crossbow'],
    { main_hand: 'u0', off_hand: 'u1', main_hand_ranged: 'u2', off_hand_ranged: 'u3' })
  const sheet = derive(doc, content)
  const slots = sheet.attacks.map((a) => a.slot)
  assert.deepEqual(slots, ['main_hand', 'off_hand', 'main_hand_ranged', 'off_hand_ranged'])
  const ranged = sheet.attacks.filter((a) => a.ranged).map((a) => a.slot)
  assert.deepEqual(ranged, ['main_hand_ranged', 'off_hand_ranged'])
  const dagger = sheet.attacks.find((a) => a.slot === 'off_hand')
  assert.equal(dagger.offHand, true, 'the off hand is flagged, not assumed')
  assert.deepEqual(dagger.damage, [{ dice: '1d4', type: 'piercing' }])
})

test('equipment: versatile uses the bigger die only while the off hand is empty', () => {
  const twoHanded = bag(['longsword'], { main_hand: 'u0' })
  assert.equal(derive(twoHanded, content).attacks[0].versatileDice, '1d10')
  const withShield = bag(['longsword', 'shield'], { main_hand: 'u0', off_hand: 'u1' })
  assert.equal(derive(withShield, content).attacks[0].versatileDice, null)
})

test('equipment: a stacking flametongue carries both damage types', () => {
  const doc = bag(['flametongue'], { main_hand: 'u0' })
  const attack = derive(doc, content).attacks[0]
  assert.deepEqual(attack.damage, [
    { dice: '1d8', type: 'slashing' },
    { dice: '2d6', type: 'fire' },
  ])
})

test('equipment: drinking a potion heals, logs, and spends the dose', () => {
  const doc = { ...bag(['potion_of_healing']), hp: { current: 5 } }
  const { doc: after } = useItem(doc, 'u0', content, { roll: (spec) => (spec === '2d4' ? 10 : 0), hpMax: 49 })
  assert.equal(after.hp.current, 5 + 10 + 2, '2d4 (10) + 2')
  assert.equal(after.items.length, 0, 'the last dose is gone')
  assert.equal(after.log.length, 1)
  assert.equal(after.log[0].revert.hp, 5, 'the log can put the old value back')
  assert.match(after.log[0].text, /healed 12/, '10 from the dice + 2 flat')
})

test('equipment: healing clamps at the maximum, and unusable things refuse', () => {
  const doc = { ...bag(['potion_of_healing', 'torch']), hp: { current: 20 } }
  const { doc: after } = useItem(doc, 'u0', content, { roll: () => 6, hpMax: 21 })
  assert.equal(after.hp.current, 21)
  assert.match(useItem(bag(['rope']), 'u0', content).error, /not usable/)
  assert.match(useItem(doc, 'nope', content).error, /not carried/)
})
