import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import {
  knownSpells, preparedSpells, preparedCap, castSpell, slotsRemaining, slotCost, rollDice,
} from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const WIZARD = 'srd-5.2.1:wizard'

function wizard(level = 5, picks = {}) {
  const base = blankCharacter(content, {
    name: 'Mira',
    classes: [{ classId: WIZARD, level }],
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  })
  // answer the graph deterministically: first options in order
  const doc = fillChoices(base, content, {
    cantrips: 'fire_bolt',
    spellbook: 'magic_missile',
    spellbook2: 'misty_step',
    spellbook3: 'fireball',
  })
  return { ...doc, picks: { ...doc.picks, ...picks } }
}

/** The same wizard with every levelled spell of the book readied explicitly. */
function readied(level = 5) {
  const doc = wizard(level)
  const ids = knownSpells(doc, content).filter((spell) => spell.level > 0).map((spell) => spell.$id)
  return { ...doc, prepared: { [WIZARD]: ids } }
}

test('magic: the wizard is a caster and the slot pools are per spell level', () => {
  const sheet = derive(wizard(5), content)
  const casting = sheet.spellcasting
  assert.equal(casting.ability, 'int')
  assert.equal(casting.casterLevel, 5)
  assert.deepEqual(casting.slots, { 1: 4, 2: 3, 3: 2 }, 'level 5 pools')
  assert.equal(casting.saveDC, 8 + sheet.profBonus + 3, 'INT 16')
  assert.equal(casting.attackBonus, sheet.profBonus + 3)
  assert.equal(casting.cantripsKnown, 4, 'level 4 raises the cantrip count')
  assert.equal(casting.preparedCount, 9, 'Wizard level 5 = 9 prepared spells (SRD 5.2.1 table)')
})

test('magic: caster level is the sum of caster classes, not the first one', () => {
  const doc = {
    ...wizard(3),
    classes: [{ classId: WIZARD, level: 3 }, { classId: 'srd-5.2.1:fighter', level: 4 }],
    level: 7,
    config: { feats: true, multiclassing: true, hpMode: 'average' },
  }
  const sheet = derive(doc, content)
  assert.equal(sheet.spellcasting.casterLevel, 3, 'the fighter adds no caster levels')
  assert.deepEqual(sheet.spellcasting.slots, { 1: 4, 2: 2 })
})

test('magic: a fighter has no casting at all', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Vess', classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  assert.equal(derive(doc, content).spellcasting, null)
})

test('magic: cantrip and spellbook nodes only offer their own level', () => {
  const node = (id) => content.nodes.get(id)
  const cantrips = content.optionsFor(node('wizard.l1.cantrips')).map((id) => content.optionEntity(id))
  assert.ok(cantrips.length >= 4)
  assert.ok(cantrips.every((s) => s.level === 0), 'cantrips only')

  const firsts = content.optionsFor(node('wizard.l1.spellbook')).map((id) => content.optionEntity(id))
  assert.ok(firsts.length >= 3, 'three 1st-level spells in the pack')
  assert.ok(firsts.every((s) => s.level === 1), 'no cantrips, no level 2+')

  const thirds = content.optionsFor(node('wizard.l5.spellbook3')).map((id) => content.optionEntity(id))
  const thirdNames = thirds.map((s) => s.name)
  assert.ok(thirdNames.includes('Fireball'), 'fireball is on offer')
  assert.ok(thirds.every((s) => s.level === 3), 'nothing below or above third level')
})

test('magic: the book is what you know, the loadout is what you prepared', () => {
  const doc = wizard(5)
  const known = knownSpells(doc, content)
  assert.ok(known.length >= 3, `learned ${known.length}`)

  // with nothing chosen this morning, the sheet reads the first `prepared` of
  // the book as readied — never the whole book
  const cap = preparedCap(doc, content)
  const ready = preparedSpells(doc, content).filter((spell) => spell.level > 0)
  assert.equal(ready.length, cap, 'exactly the printed number is readied')
  assert.ok(known.length > cap, 'and the book is bigger than that')

  const levelled = known.find((s) => s.level > 0)
  const narrowed = { ...doc, prepared: [levelled.$id] }
  const readied = preparedSpells(narrowed, content)
  assert.ok(readied.some((s) => s.$id === levelled.$id), 'the prepared one is readied')
  assert.ok(readied.every((s) => s.level === 0 || s.$id === levelled.$id),
    'nothing else is readied — except cantrips, which never need preparing')
})

test('magic: a slot is spent per level and cantrips cost nothing', () => {
  const doc = readied(5)
  const sheet = derive(doc, content)
  const fireball = content.get('srd-5.2.1:fireball')
  const bolt = content.get('srd-5.2.1:fire_bolt')
  assert.equal(slotCost(fireball), 3)
  assert.equal(slotCost(bolt), 0)

  const cast = castSpell(doc, fireball.$id, content, sheet, { roll: () => 28 })
  assert.equal(cast.doc.slotsSpent[3], 1)
  assert.match(cast.doc.log.at(-1).text, /cast Fireball — 28 fire damage/)
  assert.equal(cast.doc.log.at(-1).revert.slot, 3)

  const cantrip = castSpell(doc, bolt.$id, content, sheet, { roll: () => 7 })
  assert.deepEqual(cantrip.doc.slotsSpent, {}, 'a cantrip never spends a slot')
})

test('magic: casting stops when the pool is empty', () => {
  const doc = readied(5)
  const sheet = derive(doc, content)
  const drained = { ...doc, slotsSpent: { 3: 2 } }
  const blocked = castSpell(drained, 'srd-5.2.1:fireball', content, sheet)
  assert.match(blocked.error, /no level 3 slots left/)
})

test('magic: an unprepared spell cannot be cast, and remaining pools are readable', () => {
  const doc = wizard(5)
  const sheet = derive(doc, content)
  const known = knownSpells(doc, content)
  const levelled = known.filter((spell) => spell.level > 0)
  const only = { ...doc, prepared: { [WIZARD]: [levelled[0].$id] } }
  const others = levelled.find((spell) => spell.$id !== levelled[0].$id)
  assert.match(castSpell(only, others.$id, content, sheet).error, /not prepared/)

  const pools = slotsRemaining(sheet, { ...doc, slotsSpent: { 1: 1 } })
  assert.deepEqual(pools[0], { level: 1, max: 4, left: 3 })
})

test('magic: healing spells top the caster up and clamp at the maximum', () => {
  // Cure Wounds is a Cleric spell, so it is prepared by a Cleric and uses WIS
  const cleric = fillChoices(blankCharacter(content, {
    name: 'Sera',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 5 }],
    abilities: { str: 10, dex: 12, con: 13, int: 10, wis: 18, cha: 10 },
  }), content)
  const doc = { ...cleric, hp: { current: 10 }, prepared: { 'srd-5.2.1:cleric': ['srd-5.2.1:cure_wounds'] } }
  const sheet = derive(doc, content)
  const cure = content.get('srd-5.2.1:cure_wounds')
  const { doc: after } = castSpell(doc, cure.$id, content, sheet, { roll: () => 8 })
  assert.equal(after.hp.current, 10 + 8 + 4, '2d8 + WIS 4, with the roll stubbed to 8')
  const full = castSpell({ ...doc, hp: { current: sheet.hpMax } }, cure.$id, content, sheet, { roll: () => 50 })
  assert.equal(full.doc.hp.current, sheet.hpMax)
})

test('magic: the dice roller parses the shapes the content uses', () => {
  assert.equal(rollDice('1d10', () => 0.5), 6)
  assert.equal(rollDice('8d6', () => 0), 8)
  assert.equal(rollDice('2d4+2', () => 0.99), 10)
  assert.equal(rollDice('nonsense', () => 0), 0)
})
