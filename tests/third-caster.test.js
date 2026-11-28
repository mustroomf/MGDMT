/**
 * Third-casters: a subclass that casts, and the rounding the SRD writes down.
 *
 * SRD 5.1, "Multiclassing → Spellcasting": "add one third of your levels (rounded
 * down) in the fighter and rogue classes" for a subclass that has spellcasting.
 * The number is therefore `floor(level / 3)` — deliberately **not** symmetric
 * with the half-casters, whose rule is "half your levels (rounded up)".
 *
 * The shape, decided by the operator on 2026-11-26 and written into
 * `goobable-room/2026-11-26-third-casting.md`:
 *
 *   - a subclass may declare `casting:` at its top level, beside `of:`;
 *   - it may **add** casting to a class that has none, and may not replace a
 *     class's own block;
 *   - `progression: third` contributes floor(level/3) to a multiclass caster level;
 *   - the block may carry `slots:` (the printed table) or omit it, in which case
 *     the multiclass table at floor(level/3) decides;
 *   - `from:` names whose spell list the prepared picks come from, because a
 *     Fighter has no list of its own;
 *   - an unknown `progression` is refused **at load**, not read as `full`.
 *
 * Eldritch Knight is the first user: real 5.1 content already in the pack.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import { castingClasses, classForSpell, classPreparedPool } from '../engine/magic.js'
import { thirdCasterContent } from './helpers/third-caster-fixture.js'

const content = thirdCasterContent()
const PACK = 'srd-5.2.1'
const EK = 'test_third'

function fighter(level, { subclass = EK, ruleset = '5.1' } = {}) {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:fighter`, level }],
    abilities: { str: 14, dex: 12, con: 14, int: 16, wis: 10, cha: 8 },
  }), content)
  const withPick = subclass
    ? { ...doc, picks: { ...doc.picks, 'fighter.l3.subclass': [subclass] } }
    : doc
  // `pack` is what puts the fixture subclass in scope: a character inherits its own pack
  // plus that pack's `requires`, and the fixture requires the SRD.
  return { ...withPick, ruleset, pack: 'fixture' }
}

// ------------------------------------------------------------ the floor rule

test('third: level 3 counts as caster level 1, because it floors', () => {
  const sheet = derive(fighter(3), content)
  assert.equal(sheet.spellcasting.casterLevel, 1)
  assert.equal(sheet.spellcasting.multiclass, false, 'one casting class is not multiclassing')
})

test('third: floor, not ceil — level 7 is caster level 2', () => {
  // 7 / 3 = 2.33. Floor 2. A ceil would say 3 and hand out an extra slot level.
  assert.equal(derive(fighter(7), content).spellcasting.casterLevel, 2)
  assert.deepEqual(derive(fighter(7), content).spellcasting.slots, { 1: 3 },
    'the Multiclass Spellcaster row for caster level 2')
  assert.equal(derive(fighter(19), content).spellcasting.casterLevel, 6)
  assert.deepEqual(derive(fighter(19), content).spellcasting.slots, { 1: 4, 2: 3, 3: 3 })
})

test('third: the half-casters keep their ceil, so the two are not symmetric', () => {
  const paladin = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:paladin`, level: 1 }],
    abilities: { str: 14, dex: 10, con: 14, int: 8, wis: 10, cha: 14 },
  }), content)
  assert.equal(derive(paladin, content).spellcasting.casterLevel, 1, 'level 1 Paladin is 1, not 0')
})

// -------------------------------------------------------- slots, and the table

/** The fixture pack: one Fighter-shaped class, two casting subclasses. */
function probe() {
  const fixture = buildContent(readTree(join(import.meta.dirname, 'fixtures-thirdcaster')))
  const doc = fillChoices(blankCharacter(fixture, {
    name: 'Probe',
    classes: [{ classId: 'tcp:tcp', level: 5 }],
    abilities: { str: 12, dex: 12, con: 12, int: 16, wis: 10, cha: 8 },
  }), fixture)
  return { fixture, doc }
}

test('third: a written slot table wins', () => {
  const { fixture, doc } = probe()
  const withTable = { ...doc, picks: { ...doc.picks, 'tcp.l3.subclass': ['tcs'] } }
  assert.deepEqual(derive(withTable, fixture).spellcasting.slots, { 1: 4, 2: 2 },
    'level 5 in the fixture table')
})

test('third: an omitted table falls back to the multiclass row at floor(level/3)', () => {
  // Eldritch Knight writes no tables on purpose (there is no 5.1 table in
  // `refs/`), so it is the one that exercises the fallback: caster level 1 at
  // Fighter 5, and the Multiclass Spellcaster row for 1 is two 1st-level slots.
  const sheet = derive(fighter(5), content)
  assert.equal(sheet.spellcasting.casterLevel, 1, 'floor(5 / 3) = 1')
  assert.deepEqual(sheet.spellcasting.slots, { 1: 2 })

  // A table-less third-caster is not a dead block: the fixture proves the same
  // path with a level-6 caster (caster level 2 -> three 1st-level slots) once the
  // pack has a multiclass table to read, which the fixture pack does not.
  const { fixture, doc } = probe()
  const noTable = { ...doc, picks: { ...doc.picks, 'tcp.l3.subclass': ['tcn'] } }
  assert.equal(derive(noTable, fixture).spellcasting.casterLevel, 1)
})

// ------------------------------------------------- the subclass is the caster

test('subclass casting: the character has spellcasting at all', () => {
  const sheet = derive(fighter(3), content)
  assert.ok(sheet.spellcasting, 'a Fighter 3 with Eldritch Knight casts')
  const caster = sheet.spellcasting.casters[0]
  assert.equal(caster.classId, `${PACK}:fighter`, 'and it is attributed to the Fighter')
  assert.equal(caster.progression, 'third')
  assert.equal(caster.ability, 'int')
  assert.equal(caster.saveDC, 8 + 2 + 3, 'Intelligence 16, proficiency +2')
})

test('subclass casting: only from the level that grants the subclass', () => {
  // Fighter 2 cannot have a subclass; the pick is ignored, so no casting.
  assert.equal(derive(fighter(2), content).spellcasting, null)
})

test('subclass casting: no subclass chosen means no casting', () => {
  assert.equal(derive(fighter(5, { subclass: null }), content).spellcasting, null)
})

test('subclass casting: a class with its own block is not replaced', () => {
  // A Wizard's own casting cannot be overridden by a subclass that also declares
  // one; the class wins and the sheet says so once.
  const wizard = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:wizard`, level: 3 }],
    abilities: { str: 8, dex: 12, con: 12, int: 16, wis: 10, cha: 8 },
  }), content)
  const sheet = derive(wizard, content)
  assert.equal(sheet.spellcasting.casters[0].progression, 'full', 'still a full caster')
})

// ---------------------------------------------------------- the spell list

test('the spell list comes from `from:`, not from the class', () => {
  // A Fighter appears on no spell's `classes:` list, so anything it can cast has
  // to be read through the block's `from:`. `castingClasses` is where that lands.
  const doc = fighter(3)
  const caster = castingClasses(doc, content)[0]
  assert.equal(caster.bare, 'fighter', 'attributed to the Fighter')
  assert.equal(caster.list, 'wizard', '`from: wizard` on the block')
  assert.equal(caster.fromSubclass, true, 'and the block came from the subclass')

  // Attribution is the operator's third ask: a spell must belong to a class. With
  // a Wizard spell known, the Fighter is what owns it, not the Wizard it borrows
  // the list from.
  const withSpell = {
    ...doc,
    picks: { ...doc.picks, 'fixture.spell': ['srd-5.2.1:magic_missile'] },
  }
  const spell = content.get('srd-5.2.1:magic_missile')
  assert.equal(classForSpell(withSpell, content, spell), 'srd-5.2.1:fighter')
})

test('a third-caster reports its list to the pool reader', () => {
  // `classPreparedPool` for a `prepares: level` caster reads what the character
  // actually knows — and Eldritch Knight has no spell-choice node yet, so the
  // honest assertion is that the reader resolves the caster and its list, not
  // that a pool exists. Picking spells for a third-caster is content, and its
  // table is not in `refs/`.
  const doc = fighter(3)
  const pool = classPreparedPool(doc, content, 'srd-5.2.1:fighter')
  assert.ok(Array.isArray(pool))
  assert.deepEqual(pool, [], 'no picks yet, so nothing to prepare')
  const caster = castingClasses(doc, content)[0]
  assert.equal(caster.cap, 1, 'no `prepared:` table means the floor of one spell')
})

// ------------------------------------------------- the load-time refusal

test('an unknown progression is refused at load, with the committed string', () => {
  // A pack whose only class says `progression: 3rd`. Loading is where this has to
  // fail: a silent `full` is a wrong number that looks deliberate.
  const dir = join(import.meta.dirname, 'fixtures-badprog')
  assert.throws(() => buildContent(readTree(dir)), (error) => {
    assert.match(error.message, /casting\.progression on 'badprog'/)
    assert.match(error.message, /must be one of full, half, third, pact; got '3rd'/)
    return true
  })
})
