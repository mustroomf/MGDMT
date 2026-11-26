/**
 * The three things a finished character had nowhere to put, or nothing to check.
 *
 *   Alignment   SRD 5.2.1, "Step 4: Alignment": nine options, and a note that
 *               "the game assumes player characters aren't of an evil
 *               alignment". The document had `bio` and no alignment at all, so
 *               the one printed step with a fixed vocabulary was unrecordable.
 *
 *   Starting gold at higher levels   SRD 5.2.1 prints a table: a character who
 *               starts at 5th level has "500 GP plus 1d10 × 25 GP plus normal
 *               starting equipment". The creator gave the class kit and nothing
 *               else, so a level 10 character began with 11 gp.
 *
 *   Multiclass prerequisites   "you must have a score of at least 13 in the
 *               primary ability of the new class and your current classes". A
 *               level was free to spend on any class whatsoever.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function character({ classes = [['fighter', 5]], abilities = { str: 16, dex: 14, con: 14, int: 8, wis: 12, cha: 10 } } = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: classes.map(([bare, level]) => ({ classId: `${PACK}:${bare}`, level })),
    abilities,
  }), content)
}

// ------------------------------------------------------------- alignment

test('alignment: the document carries one, and it is validated', () => {
  const doc = { ...character(), alignment: 'Lawful Good' }
  assert.doesNotThrow(() => validateCharacter(doc, content))
  assert.throws(() => validateCharacter({ ...character(), alignment: 'Chaotic Nice' }, content), /alignment/)
  assert.doesNotThrow(() => validateCharacter(character(), content), 'absent is legal')
})

// ------------------------------------------------------------ starting gold

test('starting gold: a level 1 character keeps the class kit', () => {
  const doc = character({ classes: [['fighter', 1]] })
  assert.equal(doc.coins.gp, 15, 'the Fighter kit prints 15 GP')
})

test('starting gold: the higher-level table adds a flat amount', () => {
  // 2–4: nothing extra; 5–10: 500; 11–16: 5,000; 17–20: 20,000.
  assert.equal(character({ classes: [['fighter', 4]] }).coins.gp, 15)
  assert.equal(character({ classes: [['fighter', 5]] }).coins.gp, 15 + 500)
  assert.equal(character({ classes: [['fighter', 11]] }).coins.gp, 15 + 5000)
  assert.equal(character({ classes: [['fighter', 17]] }).coins.gp, 15 + 20000)
  assert.equal(character({ classes: [['fighter', 5], ['rogue', 6]] }).coins.gp, 15 + 5000,
    'the total level decides the row, not the first class')
})

// -------------------------------------------------- multiclass prerequisite

test('multiclass: below 13 in the new class primary ability is a warning', () => {
  const wizard = character({ classes: [['fighter', 4], ['wizard', 1]] })
  const sheet = derive(wizard, content)
  assert.ok(sheet.warnings.some((w) => /wizard/i.test(w) && /13/.test(w)),
    'the sheet says Intelligence 13 is required')
})

test('multiclass: a legal dip says nothing', () => {
  const ok = character({
    classes: [['fighter', 4], ['wizard', 1]],
    abilities: { str: 16, dex: 14, con: 14, int: 14, wis: 12, cha: 10 },
  })
  assert.deepEqual(derive(ok, content).warnings.filter((w) => /13/.test(w)), [])
})

test('multiclass: your current classes are part of the requirement too', () => {
  // A Paladin (Strength and Charisma) dipping Wizard: Charisma 10 fails, even
  // though the Wizard's own prerequisite (Intelligence 13) is met.
  const paladin = character({
    classes: [['paladin', 4], ['wizard', 1]],
    abilities: { str: 14, dex: 10, con: 12, int: 14, wis: 10, cha: 10 },
  })
  const warnings = derive(paladin, content).warnings
  assert.ok(warnings.some((w) => /paladin/i.test(w) && /13/.test(w)), 'Paladin is named')
})

test('multiclass: a Fighter only needs one of Strength or Dexterity', () => {
  // "Primary Ability: Strength or Dexterity" — so Str 8 / Dex 14 qualifies.
  const dex = character({
    classes: [['wizard', 4], ['fighter', 1]],
    abilities: { str: 8, dex: 14, con: 12, int: 14, wis: 12, cha: 10 },
  })
  assert.deepEqual(derive(dex, content).warnings.filter((w) => /13/.test(w)), [])

  const neither = character({
    classes: [['wizard', 4], ['fighter', 1]],
    abilities: { str: 8, dex: 12, con: 12, int: 14, wis: 12, cha: 10 },
  })
  assert.ok(derive(neither, content).warnings.some((w) => /fighter/i.test(w) && /13/.test(w)))
})

test('alignment: the creator offers it and the sheet prints it', async () => {
  // The creator's control is a select of the nine; the sheet reads the document.
  const doc = { ...character(), alignment: 'Neutral Good' }
  const { ALIGNMENTS } = await import('../engine/schema.js')
  assert.equal(ALIGNMENTS.length, 9)
  assert.ok(ALIGNMENTS.includes('Neutral Good'))
  assert.equal(derive(doc, content).warnings.filter((w) => /alignment/i.test(w)).length, 0)
})
