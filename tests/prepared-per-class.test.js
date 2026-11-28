/**
 * Prepared spells are per class.
 *
 * SRD 5.2.1, "Multiclassing → Spellcasting": "You determine what spells you can
 * prepare for each class individually, as if you were a single-classed member of
 * that class. If you are a level 4 Ranger / level 3 Sorcerer, for example, you
 * can prepare five level 1 Ranger spells, and you can prepare six Sorcerer
 * spells of level 1 or 2 (as well as four Sorcerer cantrips). Each spell you
 * prepare is associated with one of your classes."
 *
 * So `doc.prepared` is a map from class to spell ids, each class carries its own
 * printed cap, and a spell belongs to exactly one of them.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'
import { grantedSpellIds } from '../engine/choices.js'
import {
  castingClasses, castSpell, classPreparedPool, isPrepared, preparedByClass, preparedLevelled,
  preparedSpells, prepareSpell, unprepareSpell,
} from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const CLERIC = 'srd-5.2.1:cleric'
const WIZARD = 'srd-5.2.1:wizard'

function mix(classes) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: classes.map(([bare, level]) => ({ classId: `srd-5.2.1:${bare}`, level })),
    abilities: { str: 8, dex: 12, con: 12, int: 16, wis: 16, cha: 10 },
  }), content)
}

/** Every levelled spell a class list offers, cheapest id first. */
// Skip anything a subclass grants: this file is about caps and buckets, and a
// granted spell is never counted against one.
const listOf = (bare, n, doc) => {
  const granted = doc ? grantedSpellIds(doc, content) : new Set()
  return content.list('spell')
    .filter((spell) => (spell.classes ?? []).includes(bare) && spell.level === 1
      && !granted.has(spell.$id))
    .slice(0, n)
    .map((spell) => spell.$id)
}

test('prepared: each casting class gets its own bucket and its own printed cap', () => {
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const casters = castingClasses(doc, content)
  assert.deepEqual(casters.map((c) => [c.classId, c.cap]), [[CLERIC, 9], [WIZARD, 9]])
})

test('prepared: a class cannot spend another class\'s cap', () => {
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const [cure, ...rest] = listOf('cleric', 10, doc)
  const tooMany = { ...doc, prepared: { [CLERIC]: [cure, ...rest], [WIZARD]: [] } }
  const split = preparedLevelled(tooMany, content)
  const cleric = split.byClass.find((entry) => entry.classId === CLERIC)
  const wizard = split.byClass.find((entry) => entry.classId === WIZARD)
  assert.equal(cleric.spells.length, 10)
  assert.equal(cleric.over.length, 1, 'the eleventh Cleric spell is over the Cleric cap')
  assert.equal(wizard.spells.length, 0)
  assert.equal(split.againstCap.length, 9, 'nine count against a cap, one does not')
  assert.equal(split.over.length, 1)
})

test('prepared: a legacy flat array is assigned to the class that owns each spell', () => {
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const cure = 'srd-5.2.1:cure_wounds'
  const missile = 'srd-5.2.1:magic_missile'
  const legacy = { ...doc, prepared: [cure, missile] }
  assert.deepEqual(preparedByClass(legacy, content), { [CLERIC]: [cure], [WIZARD]: [missile] })
})

test('prepared: a spell on two lists goes to the class whose node picked it', () => {
  // Detect Magic is printed by both the Cleric and the Wizard. The *pick* decides: this fixture's
  // Wizard took it in its spellbook, so that is where it belongs. Until b85 the rule was "the
  // first casting class in document order", which sent a Sorcerer's own picks to the Rogue and
  // was the operator's screenshot bug.
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const both = 'srd-5.2.1:detect_magic'
  assert.ok(content.get(both).classes.includes('cleric'))
  assert.ok(content.get(both).classes.includes('wizard'))
  assert.ok(doc.picks['wizard.l2.spellbook'].includes('detect_magic'), 'the wizard picked it')
  assert.deepEqual(preparedByClass({ ...doc, prepared: [both] }, content),
    { [CLERIC]: [], [WIZARD]: [both] })
})

test('prepared: with no pick to consult, the first casting class still wins', () => {
  // The fallback, kept and named: a flat array naming a spell nobody picked has no evidence
  // beyond its list membership, so document order decides — the same rule as before b85.
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const unpicked = 'srd-5.2.1_absent_never_matches'
  void unpicked
  const both = content.list('spell').find((spell) => {
    const onBoth = spell.classes?.includes('cleric') && spell.classes?.includes('wizard')
    const picked = Object.values(doc.picks ?? {}).flat()
    return onBoth && !picked.includes(spell.id) && !picked.includes(spell.$id) && spell.level > 0
  })
  assert.ok(both, 'the pack has a cleric+wizard spell this fixture did not pick')
  assert.deepEqual(preparedByClass({ ...doc, prepared: [both.$id] }, content),
    { [CLERIC]: [both.$id], [WIZARD]: [] })
})

test('prepared: an unprepared list still answers isPrepared for either class', () => {
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const day = { ...doc, prepared: { [CLERIC]: ['srd-5.2.1:cure_wounds'], [WIZARD]: [] } }
  assert.equal(isPrepared(day, content, 'srd-5.2.1:cure_wounds'), true)
  assert.equal(isPrepared(day, content, 'srd-5.2.1:magic_missile'), false,
    'an empty bucket means nothing from that class is ready')
})

test('prepared: prepareSpell refuses past that class cap and names the class', () => {
  const doc = mix([['cleric', 1], ['wizard', 1]]) // Cleric 1 prints 4 prepared
  let day = { ...doc, prepared: { [CLERIC]: [], [WIZARD]: [] } }
  const options = listOf('cleric', 5)
  for (const id of options.slice(0, 4)) {
    const out = prepareSpell(day, content, CLERIC, id)
    assert.ok(out.doc, `preparing ${id} is allowed`)
    day = out.doc
  }
  const out = prepareSpell(day, content, CLERIC, options[4])
  assert.match(out.error, /Cleric/)
  assert.match(out.error, /capped/i)
})

test('prepared: prepareSpell refuses a spell that class cannot prepare', () => {
  const doc = mix([['cleric', 3], ['wizard', 3]])
  const day = { ...doc, prepared: { [CLERIC]: [], [WIZARD]: [] } }
  const out = prepareSpell(day, content, CLERIC, 'srd-5.2.1:magic_missile')
  assert.match(out.error, /not on the Cleric list/)
})

test('prepared: prepareSpell and unprepareSpell round-trip one bucket', () => {
  const doc = mix([['cleric', 3], ['wizard', 3]])
  const start = { ...doc, prepared: { [CLERIC]: [], [WIZARD]: [] } }
  const added = prepareSpell(start, content, CLERIC, 'srd-5.2.1:cure_wounds').doc
  assert.deepEqual(added.prepared[CLERIC], ['srd-5.2.1:cure_wounds'])
  const removed = unprepareSpell(added, content, CLERIC, 'srd-5.2.1:cure_wounds')
  assert.deepEqual(removed.prepared[CLERIC], [])
})

test('prepared: the derived total is the sum of the class caps', () => {
  const doc = mix([['cleric', 3], ['wizard', 3]])
  const sheet = derive(doc, content)
  assert.equal(sheet.spellcasting.preparedCount, 12, 'Cleric 3 = 6, Wizard 3 = 6')
})

test('prepared: casting from a multiclass list uses the class that owns the spell', () => {
  const doc = mix([['cleric', 3], ['wizard', 3]])
  const day = { ...doc, prepared: { [CLERIC]: ['srd-5.2.1:cure_wounds'], [WIZARD]: ['srd-5.2.1:magic_missile'] } }
  const sheet = derive(day, content)
  const out = castSpell(day, 'srd-5.2.1:cure_wounds', content, sheet, { roll: () => 4 })
  assert.equal(out.error, undefined)
  assert.equal(out.doc.slotsSpent[1], 1, 'one level-1 slot from the combined ladder')
  assert.equal(preparedSpells(out.doc, content).some((s) => s.$id === 'srd-5.2.1:magic_missile'), true)
})

test('prepared: the validator accepts a class map and still accepts the legacy array', () => {
  const doc = mix([['cleric', 3]])
  assert.doesNotThrow(() => validateCharacter({ ...doc, prepared: { [CLERIC]: [] } }, content))
  assert.doesNotThrow(() => validateCharacter({ ...doc, prepared: [] }, content), 'old saves load')
  assert.throws(() => validateCharacter({ ...doc, prepared: { 'srd-5.2.1:rogue': [] } }, content), /prepared/)
  assert.throws(() => validateCharacter({ ...doc, prepared: { [CLERIC]: 'x' } }, content), /prepared/)
  assert.throws(() => validateCharacter({
    ...doc, prepared: { [CLERIC]: ['srd-5.2.1:cure_wounds', 'srd-5.2.1:cure_wounds'] },
  }, content), /prepared/)
})

test('prepared: each class reaches only its own spell levels, not the combined ladder', () => {
  // "This table might give you spell slots of a higher level than the spells you
  // prepare … if you are a level 4 Ranger / level 3 Sorcerer … you can't prepare
  // any level 2 Ranger spells."
  const doc = mix([['ranger', 4], ['sorcerer', 3]])
  const sheet = derive(doc, content)
  assert.deepEqual(sheet.spellcasting.slots, { 1: 4, 2: 3, 3: 2 }, 'caster level 5')
  const ranger = castingClasses(doc, content).find((entry) => entry.classId === 'srd-5.2.1:ranger')
  const sorcerer = castingClasses(doc, content).find((entry) => entry.classId === 'srd-5.2.1:sorcerer')
  assert.equal(ranger.maxSpellLevel, 1, 'Ranger 4 has only level-1 slots of its own')
  assert.equal(sorcerer.maxSpellLevel, 2, 'Sorcerer 3 reaches level 2')

  const day = { ...doc, prepared: { 'srd-5.2.1:ranger': [], 'srd-5.2.1:sorcerer': [] } }
  const level2 = content.list('spell').find((spell) => spell.level === 2
    && (spell.classes ?? []).includes('ranger'))
  const out = prepareSpell(day, content, 'srd-5.2.1:ranger', level2.$id)
  assert.match(out.error, /ranger/i)
  assert.match(out.error, /level 1/)
})

test('prepared: a class pool holds its own list, and a book caster holds only its book', () => {
  const doc = mix([['cleric', 5], ['wizard', 5]])
  const clericPool = classPreparedPool(doc, content, CLERIC)
  const wizardPool = classPreparedPool(doc, content, WIZARD)
  assert.ok(clericPool.length > 20, 'a Cleric may prepare from the whole Cleric list')
  assert.ok(clericPool.every((spell) => spell.classes.includes('cleric')))
  assert.ok(wizardPool.length < clericPool.length, 'the Wizard is limited to what is in the book')
  assert.ok(wizardPool.every((spell) => spell.classes.includes('wizard')))
})
