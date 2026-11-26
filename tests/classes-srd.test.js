/**
 * The two classes added after the first four, pinned to the SRD 5.2.1 tables.
 *
 * Every number here is read off the printed table, so a typo in the YAML shows
 * up as a failing number rather than as a surprise at the table.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive, maxAtLevel } from '../engine/derive.js'
import { canPrepare, spellPool } from '../engine/magic.js'
import { defaultEquipped } from '../engine/schema.js'
import { optionStates } from '../engine/choices.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function make(classId, level, abilities = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `srd-5.2.1:${classId}`, level }],
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...abilities },
  }), content)
}

const rageMax = (level) => maxAtLevel(content.get('srd-5.2.1:barbarian').resources[0].max, level)
const bardCantrips = (level) => maxAtLevel(content.get('srd-5.2.1:bard').casting.cantripsKnown, level)
const bardPrepared = (level) => maxAtLevel(content.get('srd-5.2.1:bard').casting.prepared, level)
const bardSlots = (level) => maxAtLevel(content.get('srd-5.2.1:bard').casting.slots, level)

// ---------------------------------------------------------------- barbarian

test('barbarian: d12, Strength and Constitution, 10 + Dex + Con unarmored', () => {
  const sheet = derive(make('barbarian', 1, { dex: 14, con: 16 }), content)
  assert.equal(content.get('srd-5.2.1:barbarian').hitDie, 12)
  assert.equal(sheet.saves.str.proficient, true)
  assert.equal(sheet.saves.con.proficient, true)
  assert.equal(sheet.ac, 15, '10 + 2 + 3')
})

test('barbarian: the Rages column, level by level', () => {
  assert.deepEqual([1, 2, 3, 5, 6, 11, 12, 16, 17, 20].map(rageMax), [2, 2, 3, 3, 4, 4, 5, 5, 6, 6])
  assert.equal(derive(make('barbarian', 3), content).resources.find((r) => r.id === 'rage').max, 3)
})

test('barbarian: Extra Attack at 5, subclass at 3', () => {
  assert.equal(derive(make('barbarian', 4), content).attackCount, 1)
  assert.equal(derive(make('barbarian', 5), content).attackCount, 2)
  const l3 = make('barbarian', 3)
  assert.ok(l3.picks['barbarian.l3.subclass']?.length, 'the subclass node is answered')
  assert.ok(derive(l3, content).features.some((f) => f.name === 'Frenzy'))
})

// --------------------------------------------------------------------- bard

test('bard: d8, Dexterity and Charisma, cantrips 2/3/4', () => {
  assert.equal(content.get('srd-5.2.1:bard').hitDie, 8)
  const sheet = derive(make('bard', 1), content)
  assert.equal(sheet.saves.dex.proficient, true)
  assert.equal(sheet.saves.cha.proficient, true)
  assert.deepEqual([1, 4, 10].map(bardCantrips), [2, 3, 4])
})

test('bard: prepared count follows the class table, not a fixed pool', () => {
  assert.deepEqual(
    [1, 5, 10, 15, 20].map(bardPrepared),
    [4, 9, 15, 18, 22],
  )
  assert.equal(derive(make('bard', 10), content).spellcasting.preparedCount, 15)
})

test('bard: slots per spell level match the table', () => {
  assert.deepEqual(bardSlots(1), { 1: 2 })
  assert.deepEqual(bardSlots(5), { 1: 4, 2: 3, 3: 2 })
  assert.deepEqual(bardSlots(9), { 1: 4, 2: 3, 3: 3, 4: 3, 5: 1 })
  assert.deepEqual(derive(make('bard', 20), content).spellcasting.slots[9], 1)
})

test('bard: Bardic Inspiration is the Charisma modifier, minimum one', () => {
  const uses = (cha) => derive(make('bard', 1, { cha }), content)
    .resources.find((r) => r.id === 'bardic_inspiration').max
  assert.equal(uses(16), 3)
  assert.equal(uses(8), 1)
})

test('wizard: a spellbook caster prepares only what it picked', () => {
  const doc = make('wizard', 5)
  // picks are stored as the bare option id, the pool is entities: compare $ids
  const picks = new Set(Object.values(doc.picks).flat()
    .map((pick) => content.optionEntity(pick)?.$id))
  const pool = spellPool(doc, content).map((s) => s.$id)
  assert.ok(pool.length > 0)
  for (const id of pool) assert.ok(picks.has(id), `${id} came from the book, not from the list`)
  assert.ok(!pool.includes('srd-5.2.1:guiding_bolt'), 'a Cleric spell is never in a Wizard book')
})

test('cleric: the same class prepares from its list', () => {
  const doc = make('cleric', 3)
  const pool = spellPool(doc, content).map((s) => s.id)
  assert.ok(pool.includes('guiding_bolt'), 'a Cleric spell nobody picked is still preparable')
  assert.ok(!pool.includes('fireball'))
})

// -------------------------------------------------------------------- druid

test('druid: d8, Intelligence and Wisdom, prepared from the list', () => {
  assert.equal(content.get('srd-5.2.1:druid').hitDie, 8)
  const sheet = derive(make('druid', 5), content)
  assert.equal(sheet.saves.int.proficient, true)
  assert.equal(sheet.saves.wis.proficient, true)
  assert.equal(sheet.spellcasting.preparedCount, 9)
  assert.deepEqual(sheet.spellcasting.slots, { 1: 4, 2: 3, 3: 2 })
})

test('druid: Wild Shape uses start at level 2, not level 1', () => {
  const uses = (level) => derive(make('druid', level), content)
    .resources.find((r) => r.id === 'wild_shape')?.max ?? 0
  assert.deepEqual([1, 2, 6, 16, 17].map(uses), [0, 2, 3, 3, 4])
})

// --------------------------------------------------------------------- monk

test('monk: Unarmored Defense is 10 + Dex + Wis, and a Shield cancels it', () => {
  const bare = derive(make('monk', 1, { dex: 16, wis: 16 }), content)
  assert.equal(bare.ac, 16, '10 + 3 Dex + 3 Wis')
  const shielded = derive({
    ...make('monk', 1, { dex: 16, wis: 16 }),
    items: [{ uid: 'u0', itemId: 'srd-5.2.1:shield', qty: 1 }],
    equipped: { ...defaultEquipped(), off_hand: 'u0' },
  }, content)
  // 10 + 3 Dex, and nothing else. The Wisdom is gone because Unarmored Defense
  // ends while holding a shield — and the shield itself adds nothing here,
  // because a Monk has no Shield training (SRD 5.2.1, Armor Training: "If you
  // use a Shield and lack training with it, you don't gain its AC bonus").
  // Until b62 the +2 was added to everyone; see tests/proficiencies.test.js.
  assert.equal(shielded.ac, 13, 'the Wisdom does not apply, and an untrained shield gives no AC')
})

test('monk: Focus Points are one per level, from level 2', () => {
  const focus = (level) => derive(make('monk', level), content)
    .resources.find((r) => r.id === 'focus')?.max ?? 0
  assert.deepEqual([1, 2, 5, 20].map(focus), [0, 2, 5, 20])
})

test('monk: Unarmored Movement is a class table, not a flat effect', () => {
  const speed = (level) => derive(make('monk', level), content).speed
  assert.deepEqual([1, 2, 6, 10, 14, 18, 20].map(speed), [30, 40, 45, 50, 55, 60, 60])
})

test('monk: Extra Attack at 5 and the Open Hand subclass at 3', () => {
  assert.equal(derive(make('monk', 4), content).attackCount, 1)
  assert.equal(derive(make('monk', 5), content).attackCount, 2)
  assert.ok(derive(make('monk', 3), content).features.some((f) => f.name === 'Open Hand Technique'))
})

test('multiclass: two Spellcasting classes read the combined table', () => {
  const doc = blankCharacter(content, {
    name: 'Split',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }, { classId: 'srd-5.2.1:cleric', level: 5 }],
    abilities: { str: 8, dex: 12, con: 12, int: 16, wis: 16, cha: 10 },
  })
  const sheet = derive(doc, content)
  // "All your levels in the Bard, Cleric, Druid, Sorcerer, and Wizard classes":
  // 5 + 5 = caster level 10, so the Multiclass Spellcaster row for 10.
  assert.equal(sheet.spellcasting.casterLevel, 10)
  assert.deepEqual(sheet.spellcasting.slots, { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2 })
})

// ------------------------------------------------------------------ paladin

test('paladin: d10, Wisdom and Charisma, half-caster slots', () => {
  assert.equal(content.get('srd-5.2.1:paladin').hitDie, 10)
  const sheet = derive(make('paladin', 5), content)
  assert.equal(sheet.saves.wis.proficient, true)
  assert.equal(sheet.saves.cha.proficient, true)
  assert.deepEqual(sheet.spellcasting.slots, { 1: 4, 2: 2 })
  assert.equal(sheet.spellcasting.cantripsKnown, 0, 'a Paladin has no cantrips')
  assert.equal(derive(make('paladin', 20), content).spellcasting.slots[5], 2)
})

test('paladin: Lay On Hands is five per level, Channel Divinity steps at 11', () => {
  const res = (id, level) => derive(make('paladin', level), content)
    .resources.find((r) => r.id === id).max
  assert.equal(res('lay_on_hands', 3), 15)
  assert.equal(res('lay_on_hands', 20), 100)
  assert.deepEqual([3, 10, 11].map((l) => res('channel_divinity', l)), [2, 2, 3])
})

// ------------------------------------------------------------------- ranger

test('ranger: d10, Strength and Dexterity, Extra Attack at 5', () => {
  assert.equal(content.get('srd-5.2.1:ranger').hitDie, 10)
  const sheet = derive(make('ranger', 5), content)
  assert.equal(sheet.saves.str.proficient, true)
  assert.equal(sheet.saves.dex.proficient, true)
  assert.equal(sheet.attackCount, 2)
  assert.deepEqual(sheet.spellcasting.slots, { 1: 4, 2: 2 })
  assert.equal(sheet.spellcasting.preparedCount, 6)
})

test('ranger: the pool is the Ranger list', () => {
  const pool = spellPool(make('ranger', 5), content).map((s) => s.id)
  assert.ok(pool.includes('cure_wounds'))
  assert.ok(!pool.includes('fireball'))
})

// ------------------------------------------------------------------ sorcerer

test('sorcerer: d6, Constitution and Charisma, 4 cantrips and 2 prepared', () => {
  assert.equal(content.get('srd-5.2.1:sorcerer').hitDie, 6)
  const sheet = derive(make('sorcerer', 1), content)
  assert.equal(sheet.saves.con.proficient, true)
  assert.equal(sheet.saves.cha.proficient, true)
  assert.equal(sheet.spellcasting.cantripsKnown, 4)
  assert.equal(sheet.spellcasting.preparedCount, 2)
  assert.equal(derive(make('sorcerer', 10), content).spellcasting.cantripsKnown, 6)
})

test('sorcerer: Sorcery Points are one per level, from level 2', () => {
  const points = (level) => derive(make('sorcerer', level), content)
    .resources.find((r) => r.id === 'sorcery_points')?.max ?? 0
  assert.deepEqual([1, 2, 5, 20].map(points), [0, 2, 5, 20])
})

test('sorcerer: Draconic Resilience gives 10 + Dex + Cha unarmored', () => {
  const sheet = derive(make('sorcerer', 3, { dex: 14, cha: 16 }), content)
  assert.ok(sheet.features.some((f) => f.name === 'Draconic Resilience'))
  assert.equal(sheet.ac, 15, '10 + 2 + 3 and no armour at level 3')
})

// ------------------------------------------------------------------- warlock

test('warlock: d8, Wisdom and Charisma, pact slots all of one level', () => {
  assert.equal(content.get('srd-5.2.1:warlock').hitDie, 8)
  const sheet = derive(make('warlock', 5), content)
  assert.equal(sheet.saves.wis.proficient, true)
  assert.equal(sheet.saves.cha.proficient, true)
  assert.deepEqual(sheet.spellcasting.slots, {}, 'Pact Magic is not a Spellcasting pool')
  assert.deepEqual(sheet.spellcasting.pact, { level: 3, count: 2, reset: 'short_rest' },
    'two level-3 slots, not a ladder')
  assert.equal(sheet.spellcasting.slotReset, 'short_rest')
})

test('warlock: the pact pool is the Pact Magic table', () => {
  const pact = (level) => derive(make('warlock', level), content).spellcasting.pact
  assert.deepEqual(pact(1), { level: 1, count: 1, reset: 'short_rest' })
  assert.deepEqual(pact(11), { level: 5, count: 3, reset: 'short_rest' })
  assert.deepEqual(pact(17), { level: 5, count: 4, reset: 'short_rest' })
})

test('warlock: invocation counts follow the table', () => {
  const count = (level) => Object.entries(make('warlock', level).picks)
    .filter(([id]) => id.includes('invocations'))
    .reduce((n, [, picks]) => n + picks.length, 0)
  assert.equal(count(1), 1)
  assert.equal(count(5), 5)
  assert.equal(count(18), 10)
})

test('preparing: a low-level spell can use a higher slot, so it stays preparable', () => {
  const warlock5 = derive(make('warlock', 5), content)
  const hex = content.get('srd-5.2.1:hex')
  const charm = content.get('srd-5.2.1:charm_person')
  // Pact Magic gives only level-3 slots at level 5; a level-1 spell is still
  // castable with one, so it must not vanish from the picker.
  assert.equal(canPrepare(hex, warlock5), true)
  assert.equal(canPrepare(charm, warlock5), true)

  const wizard3 = derive(make('wizard', 3), content)
  assert.equal(canPrepare(content.get('srd-5.2.1:fireball'), wizard3), false, 'no 3rd-level slot yet')
  assert.equal(canPrepare(content.get('srd-5.2.1:magic_missile'), wizard3), true)
  assert.equal(canPrepare(content.get('srd-5.2.1:mage_hand'), wizard3), false, 'cantrips are never prepared')
})

test('bard: the list is fixed between levels, so the pool is what was picked', () => {
  const doc = make('bard', 1)
  const pool = spellPool(doc, content).map((s) => s.id)
  const picked = Object.values(doc.picks).flat().filter((p) => p !== 'lore' && !p.startsWith('lore.'))
  assert.ok(pool.length > 0)
  for (const id of pool) assert.ok(picked.includes(id), `${id} was picked, not added from the list`)
})

// "Whenever you gain a Bard/Sorcerer/Warlock level, you can replace one spell on
// your list" — the list is level-locked, unlike Cleric/Druid which change theirs
// on a Long Rest. That difference is the whole point of `prepares`.
test('who may re-choose, and when', () => {
  const mode = (cls) => derive(make(cls, 3), content).spellcasting.prepares
  assert.equal(mode('cleric'), 'rest')
  assert.equal(mode('druid'), 'rest')
  assert.equal(mode('paladin'), 'rest')
  assert.equal(mode('ranger'), 'rest')
  assert.equal(mode('wizard'), 'book', 'a spellbook, re-chosen after a rest')
  assert.equal(mode('bard'), 'level')
  assert.equal(mode('sorcerer'), 'level')
  assert.equal(mode('warlock'), 'level')
})

test('a level-locked caster can only use what it picked', () => {
  const doc = make('sorcerer', 5)
  const picked = new Set(Object.values(doc.picks).flat()
    .map((pick) => content.optionEntity(pick)?.id)
    .filter(Boolean))
  const pool = spellPool(doc, content).map((s) => s.id)
  assert.ok(pool.length > 0)
  for (const id of pool) assert.ok(picked.has(id), `${id} was picked, not pulled from the list`)
  assert.ok(!pool.includes('guiding_bolt'), 'a Cleric spell is never in a Sorcerer list')
})

// The Sorcerer page prints ten Metamagic options, alphabetically. A missing one
// is invisible in every other test — the picker just offers nine.
test('sorcerer: every printed Metamagic option is in the pack, with its cost', () => {
  const list = content.get('srd-5.2.1:metamagic')
  const printed = [
    'Careful Spell', 'Distant Spell', 'Empowered Spell', 'Extended Spell', 'Heightened Spell',
    'Quickened Spell', 'Seeking Spell', 'Subtle Spell', 'Transmuted Spell', 'Twinned Spell',
  ]
  const names = list.items.map((id) => content.get(`srd-5.2.1:${id}`)?.name)
  assert.deepEqual(names, printed, 'the list is alphabetical and complete')

  const cost = (id) => content.get(`srd-5.2.1:${id}`).cost
  assert.deepEqual(
    list.items.map((id) => [content.get(`srd-5.2.1:${id}`).name, cost(id)]),
    [['Careful Spell', 1], ['Distant Spell', 1], ['Empowered Spell', 1], ['Extended Spell', 1],
     ['Heightened Spell', 2], ['Quickened Spell', 2], ['Seeking Spell', 1], ['Subtle Spell', 1],
     ['Transmuted Spell', 1], ['Twinned Spell', 1]],
  )
})

test('sorcerer: Twinned Spell raises the effective level by one, as printed', () => {
  const twinned = content.get('srd-5.2.1:twinned_spell')
  assert.equal(twinned.kind, 'metamagic')
  assert.match(twinned.description, /increase the spell's effective level by 1/i)
  assert.match(twinned.description, /additional creature/i)
})

// The Warlock page prints 28 Eldritch Invocations, alphabetically, most with a
// level prerequisite. Two from memory is how a list quietly shrinks.
test('warlock: every printed Eldritch Invocation is in the pack', () => {
  const printed = [
    'Agonizing Blast', 'Armor of Shadows', 'Ascendant Step', "Devil's Sight", 'Devouring Blade',
    'Eldritch Mind', 'Eldritch Smite', 'Eldritch Spear', 'Fiendish Vigor', 'Gaze of Two Minds',
    'Gift of the Depths', 'Gift of the Protectors', 'Investment of the Chain Master',
    'Lessons of the First Ones', 'Lifedrinker', 'Mask of Many Faces', 'Master of Myriad Forms',
    'Misty Visions', 'One with Shadows', 'Otherworldly Leap', 'Pact of the Blade', 'Pact of the Chain',
    'Pact of the Tome', 'Repelling Blast', 'Thirsting Blade', 'Visions of Distant Realms',
    'Whispers of the Grave', 'Witch Sight',
  ]
  const list = content.get('srd-5.2.1:eldritch_invocations')
  const names = list.items.map((id) => content.get(`srd-5.2.1:${id}`)?.name)
  assert.deepEqual(names, printed)
})

test('warlock: an invocation with a level prerequisite waits for that level', () => {
  // "may this character take it right now", already-taken counting as no
  const at = (level, id) => {
    const doc = make('warlock', level)
    const node = { id: 'probe', kind: 'choice', from: 'eldritch_invocations', count: 1, $pack: 'srd-5.2.1' }
    const state = optionStates(doc, node, content).find((s) => s.id === id)
    return { ok: state.available, blockedByLevel: state.reason === 'level' }
  }
  assert.equal(at(5, 'witch_sight').blockedByLevel, true, 'Witch Sight is level 15+')
  assert.equal(at(14, 'witch_sight').ok, false)
  assert.notEqual(at(15, 'witch_sight').blockedByLevel, true)
  assert.equal(at(5, 'devil_sight').blockedByLevel, false, 'level 2+ is already met at 5')
})

test('sorcerer: the metamagic text keeps the printed clauses', () => {
  const d = (id) => content.get(`srd-5.2.1:${id}`).description
  assert.match(d('transmuted_spell'), /Thunder/, 'Thunder is on the printed list of types')
  assert.match(d('subtle_spell'), /Material/, 'the Material exception is part of the option')
  assert.match(d('quickened_spell'), /already cast a level 1\+/, 'the once-per-turn restriction')
  assert.match(d('empowered_spell'), /already used a\s+different Metamagic/)
  assert.match(d('seeking_spell'), /already used a\s+different Metamagic/)
  assert.match(d('extended_spell'), /Advantage on saves? to maintain/i)
  assert.match(d('distant_spell'), /at least 5 feet/)
})

// The feats chapter prints 4 Origin, 2 General, 4 Fighting Style and 7 Epic Boon
// feats. Our pickers offer whatever `kind: feat` exists, so a short list is a
// silent gap and an invented one is a lie.
test('every printed feat is in the pack, and the fighting styles are the printed four', () => {
  const names = content.list('feat').map((f) => f.name)
  for (const printed of [
    'Alert', 'Magic Initiate', 'Savage Attacker', 'Skilled',
    // Ability Score Improvement is a printed feat but is modelled as the ASI
    // node's +2/+1 branch, not as a feat you can pick here.
    'Grappler',
    'Boon of Combat Prowess', 'Boon of Dimensional Travel', 'Boon of Fate',
    'Boon of Irresistible Offense', 'Boon of Spell Recall', 'Boon of the Night Spirit', 'Boon of Truesight',
  ]) {
    assert.ok(names.some((n) => n.startsWith(printed)), `${printed} is missing`)
  }

  // 5.2.1 makes the fighting styles feats, and prints exactly four.
  const list = content.get('srd-5.2.1:fighting_styles').items.map((id) => content.get(`srd-5.2.1:${id}`).name)
  assert.deepEqual(list, ['Archery', 'Defense', 'Great Weapon Fighting', 'Two-Weapon Fighting'])
})

test('the epic boons are a list a level-19 character can choose from', () => {
  const boons = content.get('srd-5.2.1:epic_boons')
  assert.equal(boons.items.length, 7)
  for (const id of boons.items) {
    const feat = content.get(`srd-5.2.1:${id}`)
    assert.equal(feat.category, 'epic_boon')
    assert.match(feat.description, /Level 19\+/)
  }
})
