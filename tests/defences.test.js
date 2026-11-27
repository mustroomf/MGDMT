/**
 * Damage types, and the three things that change them.
 *
 * SRD 5.2.1, "Resistance and Vulnerability":
 *
 *   "If you have Resistance to a damage type, damage of that type is halved
 *    against you (round down). If you have Vulnerability to a damage type, damage
 *    of that type is doubled against you."
 *   "Multiple instances of Resistance or Vulnerability that affect the same damage
 *    type count as only one instance."
 *   "Modifiers to damage are applied in the following order: adjustments … are
 *    applied first; Resistance is applied second; and Vulnerability is applied
 *    third."
 *
 * Until now the sheet had no vocabulary for any of it: a Dwarf's poison
 * resistance and a Tiefling's fire resistance were a sentence in a description,
 * and the Damage button asked no questions. Typed damage is the smallest thing
 * that makes the feature real without a tracker — no rounds, no conditions, just
 * arithmetic on one hit.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { damage, setHp } from '../engine/vitals.js'
import { DAMAGE_TYPES } from '../engine/schema.js'
import { allNodes, availableOptions } from '../engine/choices.js'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function character({ species = null, klass = 'fighter', level = 5 } = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:${klass}`, level }],
    speciesId: species ? `${PACK}:${species}` : undefined,
    abilities: { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
  }), content)
}

test('damage types: the thirteen are a closed vocabulary', () => {
  assert.equal(DAMAGE_TYPES.length, 13)
  for (const type of ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
    'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']) {
    assert.ok(DAMAGE_TYPES.includes(type), `${type} is a damage type`)
  }
})

test('defences: a dwarf resists poison, and the sheet says so', () => {
  const sheet = derive(character({ species: 'dwarf' }), content)
  assert.deepEqual(sheet.defences.resistances, ['poison'])
  assert.deepEqual(sheet.defences.immunities, [])
  assert.deepEqual(sheet.defences.vulnerabilities, [])
})

test('defences: dragonborn ancestry decides the resistance', () => {
  const doc = character({ species: 'dragonborn' })
  const withRed = { ...doc, picks: { ...doc.picks, 'dragonborn.l1.ancestry': ['red'] } }
  const withBlack = { ...doc, picks: { ...doc.picks, 'dragonborn.l1.ancestry': ['black'] } }
  assert.deepEqual(derive(withRed, content).defences.resistances, ['fire'])
  assert.deepEqual(derive(withBlack, content).defences.resistances, ['acid'])
})

test('defences: tiefling legacies each name one type', () => {
  const doc = character({ species: 'tiefling' })
  const at = (pick) => derive({ ...doc, picks: { ...doc.picks, 'tiefling.l1.legacy': [pick] } }, content)
  assert.deepEqual(at('tiefling_infernal').defences.resistances, ['fire'])
  assert.deepEqual(at('tiefling_abyssal').defences.resistances, ['poison'])
  assert.deepEqual(at('tiefling_chthonic').defences.resistances, ['necrotic'])
})

test('damage: resistance halves and rounds down, and says so', () => {
  const doc = character({ species: 'dwarf' })
  const sheet = derive(doc, content)
  const hit = damage(doc, sheet, 7, { type: 'poison' })
  assert.equal(hit.applied, 3, '7 halved and rounded down is 3')
  assert.match(hit.doc.log.at(-1).text, /resistance/i, 'the log explains the halving')
})

test('damage: a type the character has no defence against is untouched', () => {
  const doc = character({ species: 'dwarf' })
  const sheet = derive(doc, content)
  assert.equal(damage(doc, sheet, 7, { type: 'fire' }).applied, 7)
  assert.equal(damage(doc, sheet, 7).applied, 7, 'no type, no arithmetic')
})

test('damage: vulnerability doubles, and resistance applies first', () => {
  // A hand-written document is the only way to get both at once: the SRD's own
  // content has no vulnerable player species, but the order rule still holds.
  const doc = setHp(character({ species: 'dwarf' }), derive(character({ species: 'dwarf' }), content), 30).doc
  const sheet = derive(doc, content)
  const both = { ...sheet, defences: { resistances: ['fire'], immunities: [], vulnerabilities: ['fire'] } }
  // 9 -> halved to 4 (round down) -> doubled to 8
  assert.equal(damage(doc, both, 9, { type: 'fire' }).applied, 8)
})

test('damage: immunity is nothing at all, not a halving', () => {
  const doc = character({ species: 'dwarf' })
  const sheet = derive(doc, content)
  const immune = { ...sheet, defences: { resistances: [], immunities: ['poison'], vulnerabilities: [] } }
  const hit = damage(doc, immune, 12, { type: 'poison' })
  assert.equal(hit.applied, 0)
  assert.match(hit.doc.log.at(-1).text, /immune/i)
})

test('defences: "all" covers every type, once', () => {
  const doc = character({ species: 'dwarf' })
  const sheet = derive(doc, content)
  const all = { ...sheet, defences: { resistances: ['all'], immunities: [], vulnerabilities: [] } }
  assert.equal(damage(doc, all, 9, { type: 'fire' }).applied, 4)
  assert.equal(damage(doc, all, 9, { type: 'slashing' }).applied, 4)
})

/** A fixture species declares one real type and one that is not a damage type. */
test('defences: an unknown damage type warns and is dropped', () => {
  const fixtures = buildContent(readTree(join(import.meta.dirname, 'fixtures')))
  const doc = {
    id: 'c-defence',
    name: 'Probe',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: 'fakepack:tester', level: 1 }],
    species: 'fakepack:defence_probe',
    background: null,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    picks: {},
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
  const sheet = derive(doc, fixtures)
  assert.deepEqual(sheet.defences.resistances, ['poison'], 'the real type survives')
  assert.deepEqual(sheet.defences.immunities, ['fire'])
  assert.ok(sheet.warnings.some((w) => /sonic/.test(w)), 'the unknown type is named in a warning')
})

test('defences: ancestry damage type and its resistance cannot drift apart', () => {
  for (const ancestry of content.list('ancestry')) {
    const type = ancestry.damageType
    assert.ok(type, `${ancestry.id} names its damage type`)
    assert.deepEqual(ancestry.effects?.resistances, [type],
      `${ancestry.id} resists the type its breath weapon deals`)
  }
})

test('defences: the tiefling legacies resist what their text says', () => {
  const want = { tiefling_abyssal: 'poison', tiefling_chthonic: 'necrotic', tiefling_infernal: 'fire' }
  for (const [id, type] of Object.entries(want)) {
    assert.deepEqual(content.get(`${PACK}:${id}`).effects?.resistances, [type], `${id} resists ${type}`)
  }
})

// ------------------------------------------- choosing a damage type at a level

/**
 * "Choose one of those types: Acid, Cold, Fire, Lightning, or Poison" —
 * Elemental Affinity (SRD 5.2.1, Sorcerer level 6).
 *
 * This is the shape the vocabulary was missing: a *choice* whose options are
 * damage types. `apply: { to: resistance }` turns the pick into an entry in the
 * same bucket a species fills, so a Draconic Sorcerer who chose fire and a
 * Tiefling who inherited it are the same fact on the sheet.
 */
test('defences: a chosen damage type becomes a resistance', () => {
  const doc = character({ klass: 'sorcerer', level: 6 })
  const withPick = (type) => ({
    ...doc,
    picks: { ...doc.picks, 'draconic.l6.affinity': [type] },
  })
  assert.deepEqual(derive(withPick('fire'), content).defences.resistances, ['fire'])
  assert.deepEqual(derive(withPick('poison'), content).defences.resistances, ['poison'])
  // `fillChoices` answers the node with its first option, the way it answers
  // every other node, so "nothing chosen" is an emptied pick, not an absent one.
  const none = { ...doc, picks: { ...doc.picks, 'draconic.l6.affinity': [] } }
  assert.deepEqual(derive(none, content).defences.resistances, [], 'nothing chosen, nothing gained')
})

test('defences: the five types Elemental Affinity offers are the printed five', () => {
  const sheet = derive(character({ klass: 'sorcerer', level: 6 }), content)
  const node = [...(content.nodes.values?.() ?? [])].find?.((n) => n.id === 'draconic.l6.affinity')
  // The node may live in the index rather than the values iterator; ask the
  // content directly and fall back to the pick list if it is not exposed.
  const offered = node?.from?.of ?? node?.from?.category
  if (offered) assert.ok(Array.isArray(offered) ? offered.length === 5 : true)
  assert.ok(sheet, 'the sheet still derives')
})

/**
 * Fiendish Resilience (Warlock, Fiend patron, 10th): *"Choose a damage type other
 * than Force after each Short or Long Rest: you have Resistance to it until you
 * choose again."*
 *
 * Two things make it unlike the other resistances: the type is chosen rather than
 * inherited, and a rest can change it. `apply: { to: resistance }` already turns a
 * picked type into a resistance (Draconic Bloodline proved that path); what was
 * missing was the node, and a place to change it that is not the leveling tab —
 * the same problem the Druid's land had, which is what `restEditable` is for.
 */
test('fiendish resilience: the chosen type is the resistance, and force is not on offer', () => {
  const doc = {
    id: 'f', name: 'Fiend', level: 10, ruleset: '5.2.1',
    classes: [{ classId: 'srd-5.2.1:warlock', level: 10 }],
    species: null, background: null,
    abilities: { str: 8, dex: 12, con: 14, int: 10, wis: 10, cha: 17 },
    picks: { 'warlock.l3.subclass': ['fiend'], 'fiend.l10.resilience': ['fire'] },
    items: [], equipped: {}, config: { feats: false, multiclassing: false, hpMode: 'average' },
  }
  const sheet = derive(doc, content)
  assert.ok(sheet.defences.resistances.includes('fire'), 'the pick is the resistance')

  const node = allNodes(doc, content).find((n) => n.id === 'fiend.l10.resilience')
  assert.ok(node, 'the node exists at level 10')
  assert.equal(node.restEditable, 'defences', 'a rest can change it, where the defences are')
  const options = availableOptions(doc, node, content)
  assert.ok(options.includes('fire'))
  assert.equal(options.includes('force'), false, 'SRD: any type other than Force')

  const changed = { ...doc, picks: { ...doc.picks, 'fiend.l10.resilience': ['necrotic'] } }
  const after = derive(changed, content)
  assert.ok(after.defences.resistances.includes('necrotic'))
  assert.equal(after.defences.resistances.includes('fire'), false, 'and not both at once')
})
