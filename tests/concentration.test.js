/**
 * Concentration — the one live state every caster has and the sheet never held.
 *
 * The spell card has printed "Concentration, up to 1 minute" since the cards
 * landed, so the *tag* was there; what was missing was the answer to "what am I
 * concentrating on right now", which is the question a table asks twice a round.
 * `engine/vitals.js` says conditions, exhaustion, concentration and death saves
 * were left out "on purpose" when the live sheet shipped — the first three are
 * the tracker's business, but concentration needs no round structure at all: it
 * is one name, replaced when you cast another, and dropped by one control.
 *
 * Stored as a bare spell id, so a rename or a pack change cannot leave a stale
 * copy of the spell's text in the save.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'
import { clearConcentration, setConcentration } from '../engine/vitals.js'
import { concentrationSpells } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const CLERIC = 'srd-5.2.1:cleric'

function cleric(level = 5) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: CLERIC, level }],
    abilities: { str: 8, dex: 12, con: 12, int: 12, wis: 16, cha: 10 },
  }), content)
}

test('concentration: setting and clearing are document transforms', () => {
  const doc = cleric()
  const { doc: set } = setConcentration(doc, 'bless')
  assert.equal(set.concentration, 'bless')
  assert.equal(doc.concentration, undefined, 'the input document is untouched')
  assert.equal(clearConcentration(set).doc.concentration, undefined, 'clearing drops the key')
})

test('concentration: the sheet names the spell it holds', () => {
  const sheet = derive(setConcentration(cleric(), 'bless').doc, content)
  assert.equal(sheet.concentration?.name, 'Bless')
  assert.equal(derive(cleric(), content).concentration, null, 'nothing by default')
})

test('concentration: a spell the pack does not know is a warning, not a crash', () => {
  const doc = setConcentration(cleric(), 'not_a_spell').doc
  const sheet = derive(doc, content)
  assert.equal(sheet.concentration, null)
  assert.ok(sheet.warnings.some((w) => /concentration/i.test(w)), 'the warning names it')
})

test('concentration: schema accepts a spell id and refuses anything else', () => {
  const ok = setConcentration(cleric(), 'bless').doc
  assert.doesNotThrow(() => validateCharacter(ok, content))

  const junk = { ...cleric(), concentration: 7 }
  assert.throws(() => validateCharacter(junk, content), /concentration/)

  // An id the pack no longer has is a warning on the sheet, not a load failure:
  // dropping a spell from a pack must not brick the characters holding it.
  assert.doesNotThrow(() => validateCharacter({ ...cleric(), concentration: 'not_a_spell' }, content))
})

test('concentration: only prepared concentration spells are offered', () => {
  // `fillChoices` fills the Cleric's prepared list to its cap, so the picker is
  // read off what is actually readied rather than off the class list.
  const doc = cleric(5)
  const names = concentrationSpells(doc, content).map((spell) => spell.name)
  assert.ok(names.includes('Bless'), 'Bless needs concentration')
  assert.ok(names.includes('Guidance'), 'cantrips can concentrate too')
  assert.ok(!names.includes('Cure Wounds'), 'Cure Wounds does not')
})
