/**
 * Which class owns a prepared spell.
 *
 * Operator's bug (2026-11-28, screenshot): a Rogue (Arcane Trickster) / Sorcerer multiclass
 * showed sixteen spells in the ROGUE group and none in the SORCERER group. The pack data was
 * clean — the misattribution was code: `classForSpell` answered "the first caster whose list
 * contains this spell", so any spell on both lists (Detect Magic, Disguise Self, Burning Hands)
 * went to whichever class came first in the document, and the second class's own picks were
 * attributed away. Worse, the winner's cap then truncated its *real* spells, so the sheet both
 * duplicated and lost entries.
 *
 * The pick already knows whose it is: `doc.picks` is keyed by the granting node
 * (`sorcerer.l1.prepared`, `arcane_trickster.l3.prepared`), and every node records the entity
 * that declared it. Attribution reads that key and nothing else.
 *
 * A *flat* `doc.prepared` array is the one shape with no key to consult — it predates the
 * per-class map — so there the spell's list membership is still the best available guess, and
 * the rule is stated rather than hidden.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { preparedLevelled, preparedByClass } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function wizardAndSorcerer() {
  return fillChoices(blankCharacter(content, {
    name: 'Multiclass',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }, { classId: 'srd-5.2.1:sorcerer', level: 5 }],
    abilities: { str: 8, dex: 14, con: 12, int: 17, wis: 10, cha: 15 },
  }), content)
}

test('spellbook: a pick belongs to the class whose node granted it', () => {
  const doc = wizardAndSorcerer()

  // The fixture's own picks: the sorcerer took Detect Magic and Disguise Self — both of which
  // are on the wizard list too, which is why the old rule handed them to the wizard.
  assert.deepEqual(doc.picks['sorcerer.l1.prepared'], ['detect_magic', 'disguise_self'])

  const split = preparedLevelled(doc, content)
  const wizard = split.byClass.find((entry) => entry.classId === 'srd-5.2.1:wizard')
  const sorcerer = split.byClass.find((entry) => entry.classId === 'srd-5.2.1:sorcerer')
  assert.ok(wizard && sorcerer, 'both casters have a group')

  const sorcererIds = sorcerer.spells.map((spell) => spell.id)
  assert.ok(sorcererIds.includes('detect_magic'), sorcererIds.join(', '))
  assert.ok(sorcererIds.includes('disguise_self'), sorcererIds.join(', '))
  assert.ok(!wizard.spells.map((spell) => spell.id).includes('detect_magic'),
    'and the wizard does not also own them')

  // Nothing appears on both lists.
  const wizardIds = new Set(wizard.spells.map((spell) => spell.id))
  for (const id of sorcererIds) assert.ok(!wizardIds.has(id), `${id} is on both lists`)
})

test('spellbook: the wizard keeps its own spellbook picks instead of losing them to a cap', () => {
  const doc = wizardAndSorcerer()
  const split = preparedLevelled(doc, content)
  const wizard = split.byClass.find((entry) => entry.classId === 'srd-5.2.1:wizard')
  const names = wizard.spells.map((spell) => spell.id)

  // `alarm`, `burning_hands`, `charm_person`, `chromatic_orb`, `color_spray` are the wizard's
  // level-1 book picks; before the fix the sorcerer's two spells filled two of those slots.
  for (const id of ['alarm', 'burning_hands', 'charm_person', 'chromatic_orb']) {
    assert.ok(names.includes(id), `${id} survived — got ${names.join(', ')}`)
  }
  assert.equal(wizard.spells.length, Math.min(wizard.cap, names.length),
    'the wizard is at or under its cap, not over it')
})

test('spellbook: a legacy flat prepared array is attributed by its picks where they are clear', () => {
  const doc = wizardAndSorcerer()
  const flat = {
    ...doc,
    prepared: ['detect_magic', 'alarm', 'burning_hands'],
  }
  const map = preparedByClass(flat, content)
  assert.deepEqual(map['srd-5.2.1:sorcerer'], ['srd-5.2.1:detect_magic'],
    'detect_magic was picked at a sorcerer node, so it belongs to the sorcerer')
  assert.deepEqual(map['srd-5.2.1:wizard'], ['srd-5.2.1:alarm', 'srd-5.2.1:burning_hands'])
})

/**
 * Creation must not overwrite a choice the player already made.
 *
 * Found while reproducing the operator's screenshot: a character created with
 * `picks: { 'rogue.l3.subclass': ['arcane_trickster'] }` came back with the **SRD's thief**.
 * `fillChoices` walks the build one level at a time from level 1, and `applyPick` ends in
 * `prunePicks`, which drops any pick whose node does not exist *yet* — so a level-3 subclass was
 * deleted at level 2 and refilled with the default at level 3. Anyone creating a character with a
 * pack's subclass (or any high-level pick) lost it silently; the very thing a new pack is for.
 */
test('create: fillChoices keeps the subclass the caller already picked', async () => {
  const { thirdCasterContent } = await import('./helpers/third-caster-fixture.js')
  const { blankCharacter, fillChoices } = await import('../app/create.js')
  const third = thirdCasterContent()

  const doc = blankCharacter(third, {
    name: 'Picked',
    packId: 'fixture',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    abilities: { str: 14, dex: 12, con: 14, int: 15, wis: 10, cha: 8 },
    picks: { 'fighter.l3.subclass': ['test_third'] },
  })
  assert.deepEqual(doc.picks['fighter.l3.subclass'], ['test_third'], 'blank keeps it')

  const filled = fillChoices(doc, third)
  assert.deepEqual(filled.picks['fighter.l3.subclass'], ['test_third'],
    'and filling the rest of the build does not swap it for the default')
})

test('create: a pick that is genuinely impossible is still dropped', async () => {
  const { thirdCasterContent } = await import('./helpers/third-caster-fixture.js')
  const { blankCharacter, fillChoices } = await import('../app/create.js')
  const third = thirdCasterContent()

  const doc = blankCharacter(third, {
    name: 'Impossible',
    packId: 'fixture',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    abilities: { str: 14, dex: 12, con: 14, int: 15, wis: 10, cha: 8 },
    // `evoker` exists but belongs to the Wizard, so it is never an option here. (A pick
    // naming nothing at all is refused earlier, at creation — loudly, which is right.)
    picks: { 'fighter.l3.subclass': ['evoker'] },
  })
  const filled = fillChoices(doc, third)
  assert.notDeepEqual(filled.picks['fighter.l3.subclass'], ['evoker'],
    'prunePicks keeps its job: a subclass of another class does not survive')
})
