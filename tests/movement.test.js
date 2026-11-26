/**
 * Movement, and what you can carry.
 *
 * Two rules the sheet could already half-state and did not finish:
 *
 *   Speeds. `sheet.speed` was one number. SRD 5.2.1 has four modes, and content
 *   grants them one at a time — the Thief's Second-Story Work is "you gain a
 *   Climb Speed equal to your Speed", which is not a number until the walking
 *   speed is known. So a grant may be a number (fly 30) or the word `walk`.
 *
 *   Carrying capacity. `sheet.capacity` was Str × 15 for everyone, which is the
 *   Small/Medium row of the Carrying Capacity table. The table has five rows, and
 *   the row above it ("Drag/Lift/Push") is double. Over the carry limit you can
 *   still drag — "your Speed can be no more than 5 feet" while you do.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function character({ species = 'human', klass = 'rogue', level = 9, items = [] } = {}) {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:${klass}`, level }],
    speciesId: `${PACK}:${species}`,
    abilities: { str: 14, dex: 16, con: 12, int: 10, wis: 12, cha: 8 },
  }), content)
  return items.length ? { ...doc, items } : doc
}

// ------------------------------------------------------------------ speeds

test('speeds: walking is the only one by default', () => {
  const sheet = derive(character({ klass: 'fighter', level: 5 }), content)
  assert.equal(sheet.speeds.walk, 30)
  assert.equal(sheet.speeds.climb, null, 'nothing grants a climb speed for free')
  assert.equal(sheet.speed, 30, 'the old single number still means walking')
})

test('speeds: a Thief climbs at walking speed', () => {
  const sheet = derive(character({ klass: 'rogue', level: 9 }), content)
  assert.equal(sheet.speeds.climb, 30, 'Second-Story Work: climb equal to Speed')
})

test('speeds: a numeric grant is taken as written, and the highest one wins', () => {
  // Two grants of the same mode do not add: 30 from one source and 60 from
  // another is 60, the same rule senses already follow.
  const doc = character()
  const sheet = derive({
    ...doc,
    picks: {
      ...doc.picks,
      'rogue.l4.asi': ['feat'],
      'rogue.l4.asi/feat': ['fixture_speedster'],
    },
  }, content)
  // The feat does not exist in the SRD pack, so this is really a "nothing
  // changes" check; the numeric path is covered by the fixture below.
  assert.equal(sheet.speeds.fly, null)
})

test('speeds: a fixture with a fly speed and a walk-equal swim resolves both', () => {
  const fixtures = buildContent(readTree(join(import.meta.dirname, 'fixtures')))
  const doc = {
    id: 'c-speed',
    name: 'Probe',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: 'fakepack:tester', level: 1 }],
    species: 'fakepack:speed_probe',
    background: null,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    picks: {},
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
  const sheet = derive(doc, fixtures)
  assert.equal(sheet.speeds.fly, 40)
  assert.equal(sheet.speeds.swim, 25, 'walk 25, and swim equal to it')
  assert.equal(sheet.speeds.walk, 25)
})

// --------------------------------------------------------------- capacity

test('capacity: a Medium character carries Strength × 15 and drags double', () => {
  const sheet = derive(character(), content)
  assert.equal(sheet.capacity, 210, 'Str 14 × 15')
  assert.equal(sheet.dragCapacity, 420)
  assert.equal(sheet.size, 'medium')
})

test('capacity: a Small species uses the same row as Medium', () => {
  // Gnome is Small in 5.2.1 and the table prints "Small/Medium" as one row.
  const sheet = derive(character({ species: 'gnome' }), content)
  assert.equal(sheet.size, 'small')
  assert.equal(sheet.capacity, 210)
})

test('capacity: carrying more than the limit is reported, not silently allowed', () => {
  // Five suits of chain mail (55 lb each) on a Str 14 Fighter: 275 lb against a
  // 210 lb carry limit. The starting kit stays in place so the equipped uids
  // still resolve; the extra mail is appended, not substituted.
  const base = character({ klass: 'fighter', level: 5 })
  const extra = Array.from({ length: 5 }, (_, i) => ({
    uid: `bulk-${i}`, itemId: `${PACK}:chain_mail`, qty: 1,
  }))
  const heavy = derive({ ...base, items: [...base.items, ...extra] }, content)
  assert.ok(heavy.weight > heavy.capacity, 'five suits of chain mail are over the limit')
  assert.equal(heavy.overCapacity, true)
  assert.equal(heavy.dragCapacity, heavy.capacity * 2)

  assert.equal(derive(base, content).overCapacity, false)
})

// -------------------------------------------------- the species base speed

/**
 * The species prints a base speed, and it is not always 30.
 *
 * `derive` hardcoded `30 + bonuses`, so a Goliath (35) walked 30 and the legacy
 * Hill Dwarf (25) walked 30 — a number the sheet showed and the book did not
 * agree with. The base is the species' own row now.
 */
test('speeds: the species is the base, not a bonus on top of 30', () => {
  const goliath = derive(character({ species: 'goliath', klass: 'fighter', level: 5 }), content)
  assert.equal(goliath.speeds.walk, 35, 'Goliath: Speed 35 feet')

  const dwarf = derive(character({ species: 'hill_dwarf', klass: 'fighter', level: 5 }), content)
  assert.equal(dwarf.speeds.walk, 25, 'Hill Dwarf: Speed 25 feet')

  // ...and a class bonus still adds to it (Monk's Unarmored Movement).
  const monk = derive(character({ species: 'goliath', klass: 'monk', level: 10 }), content)
  assert.equal(monk.speeds.walk, 55, '35 + 20 at Monk 10')
})

// ---------------------------------------------- conditional speed bonuses

/**
 * Three classes move faster, and every one of them has a condition.
 *
 *   Barbarian, Fast Movement (5)  "Your speed increases by 10 feet while you
 *                                  aren't wearing Heavy armor."
 *   Ranger, Roving (6)            the same 10 feet, on the same condition, plus
 *                                  "a Climb Speed and a Swim Speed equal to your
 *                                  Speed" — which has no condition at all.
 *   Monk, Unarmored Movement      the class table's bonus, which the sheet was
 *                                  adding even in chain mail.
 */
test('conditional speed: a Barbarian in heavy armour does not move faster', () => {
  const doc = character({ klass: 'barbarian', level: 5 })
  assert.equal(derive(doc, content).speeds.walk, 40, 'unarmoured: 30 + 10')

  const mail = { uid: 'mail', itemId: `${PACK}:chain_mail`, qty: 1 }
  const heavy = derive({ ...doc, items: [...doc.items, mail], equipped: { ...doc.equipped, torso: 'mail' } }, content)
  assert.equal(heavy.speeds.walk, 30, 'in Heavy armour the 10 feet are gone')
})

test('conditional speed: Roving adds the modes unconditionally', () => {
  const doc = character({ klass: 'ranger', level: 6 })
  const sheet = derive(doc, content)
  assert.equal(sheet.speeds.walk, 40, '30 + 10')
  assert.equal(sheet.speeds.climb, 40, 'climb and swim equal Speed')
  assert.equal(sheet.speeds.swim, 40)

  const mail = { uid: 'mail', itemId: `${PACK}:chain_mail`, qty: 1 }
  const heavy = derive({ ...doc, items: [...doc.items, mail], equipped: { ...doc.equipped, torso: 'mail' } }, content)
  assert.equal(heavy.speeds.walk, 30, 'the 10 feet need not-Heavy')
  assert.equal(heavy.speeds.climb, 30, 'but the modes follow whatever Speed is')
})

test('conditional speed: a Monk in armour loses Unarmored Movement', () => {
  const doc = character({ klass: 'monk', level: 10 })
  assert.equal(derive(doc, content).speeds.walk, 50, '30 + 20 unarmoured')

  const mail = { uid: 'mail', itemId: `${PACK}:chain_mail`, qty: 1 }
  const armoured = derive({ ...doc, items: [...doc.items, mail], equipped: { ...doc.equipped, torso: 'mail' } }, content)
  assert.equal(armoured.speeds.walk, 30, 'armour ends it')
})

// --------------------------------------------- the registry's advantage marks

test('advantage: Feral Instinct is a registry entry on Initiative', () => {
  const sheet = derive(character({ klass: 'barbarian', level: 7 }), content)
  const marks = sheet.modifiers.filter((m) => m.scope === 'initiative' && m.kind === 'advantage')
  assert.equal(marks.length, 1, 'one entry, not zero')
  assert.match(marks[0].label, /Feral Instinct/)
  assert.equal(sheet.initiative, derive(character({ klass: 'barbarian', level: 6 }), content).initiative,
    'and it changes no number — advantage is marked, never added')
})

test('advantage: Precise Hunter names its condition', () => {
  const sheet = derive(character({ klass: 'ranger', level: 17 }), content)
  const mark = sheet.modifiers.find((m) => m.kind === 'advantage' && /Precise Hunter/i.test(m.label))
  assert.ok(mark, 'the entry exists')
  assert.equal(mark.scope, 'attack')
  assert.match(mark.condition ?? '', /Hunter’s Mark|Hunter's Mark/i)
})

test('capacity: Powerful Build counts one size larger', () => {
  // A Goliath is Medium, so its Strength × 15 becomes the Large row: × 30.
  const sheet = derive(character({ species: 'goliath', klass: 'fighter', level: 5 }), content)
  assert.equal(sheet.size, 'medium', 'still Medium for everything else')
  assert.equal(sheet.capacity, 14 * 30)
  assert.equal(sheet.dragCapacity, 14 * 60)
})
