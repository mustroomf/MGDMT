/**
 * Proficiencies — the wall that 2014 content kept hitting.
 *
 * Before this, no weapon, armour, tool or language proficiency existed anywhere:
 * no `effects` key, no sheet field, no class field. And `deriveAttacks` added the
 * proficiency bonus to **every** equipped weapon, so a Wizard with a longsword
 * got +prof and "not proficient" was not a representable state.
 *
 * What the rules actually say (SRD 5.2.1, "Armor Training"):
 *
 *   "If you wear Light, Medium, or Heavy armor and lack training with it, you
 *    have Disadvantage on any D20 Test that involves Strength or Dexterity, and
 *    you can't cast spells. If you use a Shield and lack training with it, you
 *    don't gain its AC bonus."
 *
 * Two of those three are numbers this engine can already express — the shield's
 * AC and the attack bonus — and they are enforced here. Disadvantage is not in
 * the modifier vocabulary yet (there is `advantage` and no `disadvantage`), so
 * untrained armour produces a warning instead of a silent wrong number.
 *
 * The shape, in content:
 *
 *   proficiencies:
 *     weapons: [simple, martial]        a whole category
 *     weapons: ["martial:light"]        martial weapons *that have Light*
 *     weapons: [longsword]              one weapon by id
 *     armour:  [light, medium, shield]  the four training categories
 *     tools:   [thieves_tools]          free-form: tools are prose, not entities
 *     languages: [common, dwarfish]
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function character(bare, level, extra = {}) {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `srd-5.2.1:${bare}`, level }],
    abilities: { str: 14, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
  }), content)
  return { ...doc, ...extra }
}

/** Equip one item id into the first slot that will take it. */
function wearing(doc, itemId, slot) {
  const def = content.get(itemId)
  const uid = `u-${doc.items.length}`
  return {
    ...doc,
    items: [...doc.items, { uid, itemId, qty: 1 }],
    equipped: { ...doc.equipped, [slot]: uid },
    __def: def,
  }
}

const attack = (sheet, slot) => sheet.attacks.find((entry) => entry.slot === slot)

test('proficiencies: a class hands its training to the sheet', () => {
  const wizard = derive(character('wizard', 5), content)
  assert.deepEqual(wizard.proficiencies.weapons, ['simple'])
  assert.deepEqual(wizard.proficiencies.armour, [], 'a Wizard is trained in no armour')

  const fighter = derive(character('fighter', 5), content)
  assert.deepEqual(fighter.proficiencies.weapons, ['simple', 'martial'])
  assert.deepEqual(fighter.proficiencies.armour, ['light', 'medium', 'heavy', 'shield'])
  assert.ok(fighter.proficiencies.tools.length === 0)
})

test('proficiencies: a category, a property and a named weapon all match', () => {
  const rogue = derive(character('rogue', 5), content)
  assert.deepEqual(rogue.proficiencies.weapons, ['simple', 'martial:finesse', 'martial:light'])

  // A shortsword is martial *and* has Finesse and Light → covered twice over.
  const withSword = wearing(character('rogue', 5), 'shortsword', 'main_hand')
  assert.equal(attack(derive(withSword, content), 'main_hand').proficient, true)

  // A longbow is martial with neither property → not covered.
  const withBow = wearing(character('rogue', 5), 'longbow', 'main_hand_ranged')
  assert.equal(attack(derive(withBow, content), 'main_hand_ranged').proficient, false)
})

test('proficiencies: no proficiency bonus on a weapon you are not trained with', () => {
  // The bug this replaces: every equipped weapon got +prof unconditionally.
  const armed = wearing(character('wizard', 5), 'longsword', 'main_hand')
  const sheet = derive(armed, content)
  const row = attack(sheet, 'main_hand')
  assert.equal(row.proficient, false)
  const labels = row.toHit.parts.map((part) => part.label)
  assert.ok(!labels.includes('Proficiency'), 'a Wizard has no Proficiency part on a longsword')
  assert.equal(row.toHit.total, sheet.abilities.str.mod, 'ability only')

  // ...and a simple weapon keeps it, so the test cannot pass by removing the part
  // from everything.
  const staff = wearing(character('wizard', 5), 'quarterstaff', 'main_hand')
  const staffRow = attack(derive(staff, content), 'main_hand')
  assert.equal(staffRow.proficient, true)
  assert.equal(staffRow.toHit.total, sheet.abilities.str.mod + sheet.profBonus)
})

test('proficiencies: a shield gives no AC to someone untrained with it', () => {
  const wizard = character('wizard', 5)
  const bare = derive(wizard, content).ac
  const shielded = derive(wearing(wizard, 'shield', 'off_hand'), content)
  assert.equal(shielded.ac, bare, 'untrained shield: no AC bonus at all')
  assert.ok(shielded.warnings.some((w) => /shield/i.test(w)), 'and it says so')

  // A Fighter's starting kit already contains a shield, so compare the same
  // character with it and without it rather than adding a second one.
  const fighter = character('fighter', 5)
  const withShield = derive(fighter, content).ac
  const shieldless = { ...fighter, equipped: { ...fighter.equipped, off_hand: null } }
  assert.equal(withShield, derive(shieldless, content).ac + 2, 'a Fighter does get the +2')
})

test('proficiencies: untrained armour warns instead of silently changing a number', () => {
  const wizard = character('wizard', 5)
  const sheet = derive(wearing(wizard, 'chain_mail', 'torso'), content)
  const note = sheet.warnings.find((w) => /chain mail/i.test(w))
  assert.ok(note, 'wearing heavy armour untrained must be visible')
  assert.match(note, /disadvantage/i)
  assert.match(note, /spells/i)

  // Training silences it.
  const fighter = derive(wearing(character('fighter', 5), 'chain_mail', 'torso'), content)
  assert.ok(!fighter.warnings.some((w) => /chain mail/i.test(w)))
})

test('proficiencies: light and medium training covers the light armour they name', () => {
  const cleric = derive(wearing(character('cleric', 5), 'leather_armor', 'torso'), content)
  assert.deepEqual(cleric.proficiencies.armour, ['light', 'medium', 'shield'])
  assert.ok(!cleric.warnings.some((w) => /leather/i.test(w)))
})

test('proficiencies: two classes pool their training, the dip only what it grants', () => {
  // SRD 5.2.1, Multiclassing → Proficiencies: a class you add later grants the
  // short "As a Multiclass Character" list, not the class table. So a Fighter
  // *dip* is light/medium/shield and Martial weapons — no Heavy armour.
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [
      { classId: 'srd-5.2.1:wizard', level: 3 },
      { classId: 'srd-5.2.1:fighter', level: 2 },
    ],
    abilities: { str: 14, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
  }), content)
  const sheet = derive(doc, content)
  assert.deepEqual(sheet.proficiencies.armour, ['light', 'medium', 'shield'])
  assert.deepEqual(sheet.proficiencies.weapons, ['simple', 'martial'], 'deduped, not doubled')
})

test('proficiencies: tools and languages are prose, kept as written', () => {
  const rogue = derive(character('rogue', 5), content)
  assert.deepEqual(rogue.proficiencies.tools, ['Thieves’ Tools'])
  const druid = derive(character('druid', 5), content)
  assert.deepEqual(druid.proficiencies.tools, ['Herbalism Kit'])
})
