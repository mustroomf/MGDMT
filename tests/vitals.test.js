/**
 * Vitals and rests — the difference between a character that exists and a
 * character you can play.
 *
 * Everything derived is a *maximum*. What changes during a session is the
 * remainder, and the remainder is the only thing worth storing:
 *
 *   hp.current        hit points left
 *   hp.temp           temporary hit points, eaten before `current`
 *   slotsSpent        { spellLevel: n }      (already stored, see engine/magic.js)
 *   pactSpent         n                      (already stored, same file)
 *   resourcesSpent    { resourceId: n }      pool uses spent
 *   hitDiceSpent      { classId: n }         dice spent to heal on a short rest
 *
 * `hitDiceSpent` is keyed the same way `sheet.hitDice` is — the class's own
 * bare id — because that is the object being spent down. Handlers that take a
 * class id accept the namespaced form too and normalise it.
 *
 * The rest rules these pin (SRD 5.2.1, "Resting"):
 *
 *   Short Rest  1 hour. Spend Hit Dice to regain HP. Pact Magic slots and every
 *               feature that recharges on a short rest come back. Spellcasting
 *               slots, HP and Hit Dice do not come back on their own.
 *   Long Rest   8 hours. All HP back, all slots and uses back, and you regain
 *               **half your total Hit Dice** (minimum one). Temp HP is gone.
 *
 * Nothing here touches conditions, concentration or the session tracker: those
 * are the overlay's business, and this module only ever edits the document.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive, resourceMax } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'
import {
  damage, heal, setHp, setTempHp, spendResource, refundResource,
  hitDiceLeft, spendHitDie, shortRest, longRest, withMaxGain,
  parseHpExpression,
} from '../engine/vitals.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function character(classes, extra = {}) {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: classes.map(([bare, level]) => ({ classId: `srd-5.2.1:${bare}`, level })),
    abilities: { str: 10, dex: 12, con: 14, int: 16, wis: 12, cha: 10 },
  }), content)
  return { ...doc, ...extra }
}

const wizard = (level = 5, extra = {}) => character([['wizard', level]], extra)

/** The top face of a die, so a d6 reads 6 and the arithmetic is checkable. */
const rollMax = (die) => Number(die.replace(/^.*d/, ''))

test('vitals: damage comes off the current total and stops at zero', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  assert.equal(doc.hp.current, sheet.hpMax, 'a fresh character starts full')

  const hit = damage(doc, sheet, 4)
  assert.equal(hit.doc.hp.current, sheet.hpMax - 4)
  assert.equal(hit.applied, 4)

  const dead = damage(hit.doc, sheet, 999)
  assert.equal(dead.doc.hp.current, 0, 'damage floors at zero, it does not go negative')
  assert.equal(dead.applied, sheet.hpMax - 4, 'only what was left was applied')
})

test('vitals: temporary hit points absorb damage first and do not stack', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  const withTemp = setTempHp(doc, sheet, 5).doc
  assert.equal(withTemp.hp.temp, 5)

  const hit = damage(withTemp, sheet, 3)
  assert.equal(hit.doc.hp.temp, 2, 'temp takes it, not the real pool')
  assert.equal(hit.doc.hp.current, sheet.hpMax)

  const through = damage(hit.doc, sheet, 4)
  assert.equal(through.doc.hp.temp ?? 0, 0, 'spent down to nothing')
  assert.equal(through.doc.hp.current, sheet.hpMax - 2, 'the overflow reaches HP')

  // Temporary hit points never add: a second source replaces, it does not sum.
  assert.equal(setTempHp(withTemp, sheet, 3).doc.hp.temp, 3)
  assert.equal(setTempHp(withTemp, sheet, 0).doc.hp.temp ?? 0, 0, 'and zero clears them')
})

test('vitals: healing stops at the maximum and reports what it actually gave', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  const hurt = damage(doc, sheet, 10)
  const back = heal(hurt.doc, sheet, 4)
  assert.equal(back.doc.hp.current, sheet.hpMax - 6)
  assert.equal(back.healed, 4)

  const over = heal(back.doc, sheet, 999)
  assert.equal(over.doc.hp.current, sheet.hpMax)
  assert.equal(over.healed, 6, 'the report is the HP gained, not the number asked for')
})

test('vitals: a resource cannot be spent past its maximum', () => {
  // Fighter 5 — Second Wind, a long-rest pool, and the only class pool that is
  // plainly a counter rather than a spell-slot ladder.
  const doc = character([['fighter', 5]])
  const sheet = derive(doc, content)
  const pool = sheet.resources.find((entry) => entry.id === 'second_wind')
  assert.ok(pool, 'the fixture has a pool to spend')

  const once = spendResource(doc, sheet, 'second_wind')
  assert.equal(once.doc.resourcesSpent.second_wind, 1)

  const exhausted = { ...once.doc, resourcesSpent: { second_wind: pool.max } }
  assert.equal(spendResource(exhausted, sheet, 'second_wind').error, `no ${pool.name} left`)

  const back = refundResource(once.doc, sheet, 'second_wind')
  assert.equal(back.doc.resourcesSpent.second_wind ?? 0, 0, 'a zero is pruned, not stored')

  assert.equal(spendResource(doc, sheet, 'nope').error, 'no such resource')
})

test('vitals: a hit die heals its own size plus the Constitution modifier', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  const con = sheet.abilities.con.mod
  assert.equal(con, 2, 'CON 14')

  const spent = spendHitDie(doc, sheet, content, 'wizard', { roll: rollMax })
  assert.equal(spent.healed, 6 + con, 'd6 wizard die plus CON')
  assert.equal(spent.doc.hitDiceSpent.wizard, 1)
  assert.equal(spent.doc.hp.current, sheet.hpMax, 'already full, so nothing is gained')

  const hurt = damage(doc, sheet, 20)
  const healed = spendHitDie(hurt.doc, sheet, content, 'wizard', { roll: rollMax })
  assert.equal(healed.doc.hp.current, sheet.hpMax - 20 + 6 + con)
})

test('vitals: a hit die can be named either way and heals at least one', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  const namespaced = spendHitDie(doc, sheet, content, 'srd-5.2.1:wizard', { roll: rollMax })
  assert.equal(namespaced.doc.hitDiceSpent.wizard, 1, 'normalised to the sheet key')

  // A CON penalty must not turn healing negative.
  const frail = {
    ...character([['wizard', 5]], { abilities: { str: 10, dex: 12, con: 3, int: 16, wis: 12, cha: 10 } }),
  }
  const frailSheet = derive(frail, content)
  const hurt = damage(frail, frailSheet, 20)
  const healed = spendHitDie(hurt.doc, frailSheet, content, 'wizard', { roll: () => 1 })
  assert.equal(healed.healed, 1, '1 on the die and a −4 CON still returns 1')
})

test('vitals: a hit die cannot be spent when none are left', () => {
  const doc = wizard(1)
  const sheet = derive(doc, content)
  const used = spendHitDie(doc, sheet, content, 'wizard', { roll: rollMax })
  assert.equal(hitDiceLeft(used.doc, sheet, 'wizard'), 0)

  assert.equal(spendHitDie(used.doc, sheet, content, 'wizard', { roll: rollMax }).error, 'no Hit Dice left')
  assert.equal(hitDiceLeft(doc, sheet, 'sorcerer'), 0, 'a class you do not have has no dice')
})

test('vitals: a short rest returns pact slots and short-rest uses, and nothing else', () => {
  // A Warlock is the case that matters: Pact Magic is *the* short-rest pool.
  const doc = character([['warlock', 5]], {
    pools: [
      { id: 'grit', name: 'Grit', max: 2, reset: 'short_rest' },
      { id: 'luck', name: 'Luck', max: 1, reset: 'long_rest' },
    ],
  })
  const sheet = derive(doc, content)
  assert.ok(sheet.spellcasting.pact, 'warlock has a pact pool')

  const battered = {
    ...doc,
    hp: { current: 3 },
    slotsSpent: { 1: 1 },
    pactSpent: 2,
    resourcesSpent: { grit: 2, luck: 1 },
  }
  const rested = shortRest(battered, sheet).doc
  assert.equal(rested.pactSpent, 0, 'pact slots are a short-rest pool')
  assert.equal(rested.slotsSpent[1], 1, 'ordinary slots are not')
  assert.equal(rested.hp.current, 3, 'a short rest without spending dice heals nothing')
  assert.equal(rested.resourcesSpent.grit ?? 0, 0, 'a short-rest use comes back')
  assert.equal(rested.resourcesSpent.luck, 1, 'a long-rest one does not')
})

test('vitals: a long rest restores everything, including half the hit dice', () => {
  const doc = wizard(6)
  const sheet = derive(doc, content)
  const battered = {
    ...doc,
    hp: { current: 1, temp: 4 },
    slotsSpent: { 1: 2, 2: 1 },
    resourcesSpent: { arcane_recovery: 1 },
    hitDiceSpent: { wizard: 6 },
  }
  const rested = longRest(battered, sheet).doc
  assert.equal(rested.hp.current, sheet.hpMax)
  assert.equal(rested.hp.temp ?? 0, 0, 'temporary HP does not survive a rest')
  assert.deepEqual(rested.slotsSpent, {})
  assert.equal(rested.pactSpent ?? 0, 0)
  assert.deepEqual(rested.resourcesSpent, {})
  assert.equal(rested.hitDiceSpent.wizard, 3, 'half of six dice come back')
})

test('vitals: a long rest always returns at least one hit die', () => {
  const doc = wizard(1)
  const sheet = derive(doc, content)
  const battered = { ...doc, hitDiceSpent: { wizard: 1 } }
  assert.equal(longRest(battered, sheet).doc.hitDiceSpent.wizard ?? 0, 0, 'one die, one back')
})

test('vitals: an exact total can be typed in, clamped, and leaves temp alone', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  // The DM reads a monster's hit off the dice and wants to type the result — not
  // to compute the difference first. That is a set, not a damage.
  const set = setHp(doc, sheet, 10)
  assert.equal(set.doc.hp.current, 10)

  const kept = setHp({ ...doc, hp: { current: 5, temp: 3 } }, sheet, 9)
  assert.equal(kept.doc.hp.current, 9)
  assert.equal(kept.doc.hp.temp, 3, 'typing a total is not damage, so temp is untouched')

  assert.equal(setHp(doc, sheet, 999).doc.hp.current, sheet.hpMax, 'clamped up to the maximum')
  assert.equal(setHp(doc, sheet, -5).doc.hp.current, 0, 'and floored at zero')
  assert.equal(setHp(doc, sheet, 10).doc.log.at(-1).kind, 'hp')
})

test('vitals: every mutation is logged with what it replaced', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  const hit = damage(doc, sheet, 7)
  const entry = hit.doc.log.at(-1)
  assert.equal(entry.kind, 'damage')
  assert.equal(entry.revert.hp, sheet.hpMax, 'the log carries the HP it replaced')

  assert.equal(longRest(hit.doc, sheet).doc.log.at(-1).kind, 'rest')
})

test('vitals: the new fields survive validation and reject nonsense', () => {
  const doc = wizard()
  assert.doesNotThrow(() => validateCharacter(
    { ...doc, hp: { ...doc.hp, temp: 3 }, resourcesSpent: { x: 1 }, hitDiceSpent: { wizard: 2 } },
    content))

  assert.throws(() => validateCharacter({ ...doc, hp: { ...doc.hp, temp: -1 } }, content), /hp\.temp/)
  assert.throws(() => validateCharacter({ ...doc, resourcesSpent: { x: -2 } }, content), /resourcesSpent/)
  assert.throws(
    () => validateCharacter({ ...doc, hitDiceSpent: { wizard: 99 } }, content),
    /hitDiceSpent/)
})

// --------------------------------------- one field instead of two buttons

/**
 * "12+12 or 12-4" — the amount field takes an expression and the *sign* is the
 * intent: positive damages, negative heals. Two buttons and a label were doing the
 * work of one character, and a table says "twelve, then four more" far more often
 * than it says "sixteen".
 *
 * The parser is here rather than in the screen because it is arithmetic on the
 * character, and because `eval` is not an option: this string arrives from a text
 * field.
 */
test('expression: the four shapes the field accepts', async () => {
  const { parseHpExpression } = await import('../engine/vitals.js')
  assert.equal(parseHpExpression('12+12'), 24)
  assert.equal(parseHpExpression('12-4'), 8)
  assert.equal(parseHpExpression('-7'), -7)
  assert.equal(parseHpExpression('12 + 4'), 16, 'spaces are free')
  assert.equal(parseHpExpression('1+2-3+4'), 4)
  assert.equal(parseHpExpression(''), null, 'nothing typed, nothing applied')
})

test('expression: anything that is not arithmetic is refused, not guessed', async () => {
  const { parseHpExpression } = await import('../engine/vitals.js')
  for (const bad of ['abc', '12x3', '1/2', '2*3', '12+', '--4', '12.5']) {
    assert.equal(parseHpExpression(bad), null, `'${bad}' is not an expression`)
  }
})

test('expression: the typed sum becomes the current total', async () => {
  const { applyHpTotal } = await import('../engine/vitals.js')
  const base = character([['fighter', 5]])
  const doc = setHp(base, derive(base, content), 20).doc
  const sheet = derive(doc, content)

  // "The health is 100, you click it, type 100+15, and it is 115."
  assert.equal(applyHpTotal(doc, sheet, '20+10').doc.hp.current, 30)
  assert.equal(applyHpTotal(doc, sheet, '20-10').doc.hp.current, 10)
  assert.equal(applyHpTotal(doc, sheet, '20+10+5').doc.hp.current, 35)
  // No arithmetic at all is just a value, which is how it is usually typed.
  assert.equal(applyHpTotal(doc, sheet, '33').doc.hp.current, 33)
  // A typo says so and leaves the character alone.
  assert.match(applyHpTotal(doc, sheet, 'lots').error, /not a number/)
  // And the maximum is the ceiling, as with any other write.
  assert.equal(applyHpTotal(doc, sheet, '500').doc.hp.current, sheet.hpMax)
})

// ------------------------------------------ levelling raises the remainder too

/**
 * Operator's ask (2026-11-28): a level-up that raises the maximum should raise the current
 * total by the same amount.
 *
 * The rule the test pins is **damage, not the number**: what a level-up must not change is how
 * much harm the character has taken. 61 of 73 (12 down) becomes 69 of 81 — still 12 down — which
 * is the only reading that stays true whether the character is at full, wounded, or one hit from
 * death. Two edges: at full the new total is full, and **a character at 0 HP is not revived by
 * levelling** — that is a table's call to make, not a rules side effect.
 */
test('hp: a rising maximum carries the remainder with it', () => {
  const base = fillChoices(blankCharacter(content, {
    name: 'Riser',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 4 }],
    abilities: { str: 14, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
  }), content)
  const before = derive(base, content)
  const hurt = { ...base, hp: { ...(base.hp ?? {}), current: before.hpMax - 12 } }

  const levelled = { ...hurt, level: 5, classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }] }
  const after = derive(levelled, content)
  assert.ok(after.hpMax > before.hpMax, 'a level really did raise the maximum')

  const carried = withMaxGain(hurt, levelled, content)
  const sheet = derive(carried, content)
  const gained = after.hpMax - before.hpMax
  assert.equal(sheet.hpMax, after.hpMax)
  assert.equal(carried.hp.current, before.hpMax - 12 + gained,
    'current rose by exactly the maximum')
  assert.equal(sheet.hpMax - carried.hp.current, 12, 'and the damage taken is unchanged')

  // At full, a level-up leaves you full. (Built from `base`, not from `hurt`: a doc that carries
  // the wound would carry it through, which is the whole rule under test.)
  const levelledFull = { ...base, level: 5, classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }] }
  const full = withMaxGain(base, levelledFull, content)
  assert.equal(derive(full, content).hpMax, after.hpMax)
  assert.equal(full.hp.current, after.hpMax, 'full stays full')

  // At 0 HP, levelling is not a resurrection.
  const down = { ...hurt, hp: { ...hurt.hp, current: 0 } }
  assert.equal(withMaxGain(down, { ...levelled, hp: down.hp }, content).hp.current, 0,
    'a dying character stays down')

  // Losing a level takes the same amount back, and never below zero.
  const lowered = withMaxGain(levelled, hurt, content)
  assert.equal(lowered.hp.current, hurt.hp.current - (after.hpMax - before.hpMax))
  const tiny = { ...levelled, hp: { current: 1 } }
  assert.equal(withMaxGain(tiny, { ...hurt, hp: { current: 1 } }, content).hp.current, 0,
    'a level-down floors at zero instead of going negative')

  // A document whose maximum did not move is returned untouched.
  assert.equal(withMaxGain(hurt, { ...hurt, name: 'Renamed' }, content).hp.current, hurt.hp.current)
})

/**
 * A pool whose size is an ability modifier — "Wisdom modifier (minimum of once)".
 *
 * The 2024 PHB prints that line on most class and subclass features, and `resourceMax` could
 * already express it (`mod:` + `min:`), but the porter's pack had no way to know: the reference
 * documented `flat`, `perLevel` and `at`, and nothing else. `ability:` is now an alias for `mod:`,
 * which is the word the book uses.
 */
test('resources: uses.max can be an ability modifier with a floor', () => {
  const spec = { ability: 'wis', min: 1 }
  assert.equal(resourceMax(spec, 5, { wis: 3 }), 3, 'WIS +3 gives three uses')
  assert.equal(resourceMax(spec, 5, { wis: 0 }), 1, 'WIS +0 floors at one')
  assert.equal(resourceMax(spec, 5, { wis: -2 }), 1, 'and a negative modifier floors at one too')
  assert.equal(resourceMax({ mod: 'wis', min: 1 }, 5, { wis: 3 }), 3, '`mod:` still works')
  assert.equal(resourceMax({ ability: 'wis', flat: 1, min: 1 }, 5, { wis: 2 }), 3,
    'and it adds to a flat base')
})
