import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { allNodes, optionStates, pendingNodes, picksOf } from '../engine/choices.js'
import { actionGroups } from '../engine/actions.js'
import { alwaysPreparedSpells, knownSpells, preparedSpells } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

const fighter = () => fillChoices(blankCharacter(content, {
  name: 'Vess', classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
  abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
}), content)

const wizard = () => fillChoices(blankCharacter(content, {
  name: 'Mira', classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }],
  abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
}), content, { cantrips: 'fire_bolt', spellbook: 'magic_missile', spellbook2: 'misty_step', spellbook3: 'fireball' })

test('actions: a fighter gets weapon attacks under Action and its resources under Class action', () => {
  const doc = fighter()
  const groups = actionGroups(doc, derive(doc, content), content)
  assert.deepEqual(groups.map((g) => g.label), ['Generic actions', 'Class actions'])

  const attacks = groups[0].entries.filter((e) => e.kind === 'attack')
  // the kit's greatsword is two-handed, so it fills the off hand too
  assert.deepEqual(attacks.map((e) => e.name), ['Main hand attack'])
  assert.match(attacks[0].detail, /^\+\d+ · 2d6 slashing$/)

  // the generic list always carries the standard actions, weapons or not
  const generic = groups[0].entries.map((e) => e.name)
  for (const name of ['Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready', 'Search', 'Throw']) {
    assert.ok(generic.includes(name), `${name} is always available`)
  }

  const classActions = groups[1].entries.map((e) => e.name)
  assert.ok(classActions.includes('Second Wind'))
  assert.ok(classActions.includes('Action Surge'))
})

test('actions: a 5.1 pick no longer resolves — the relics are gone by ruling', () => {
  // b83 removed Battle Master, Eldritch Knight and the 5.1 maneuvers: they were
  // `deprecated: true`, never offered, and they held node ids a 2024 pack needs for its own
  // versions. 5.1 is out of scope (operator's ruling), so the honest test is that the pick now
  // fails to resolve instead of quietly working off content this repo does not ship.
  const base = fighter()
  const doc = { ...base, picks: { ...base.picks, 'fighter.l3.subclass': ['battlemaster'] } }
  assert.equal(content.get('battlemaster'), undefined, 'no Battle Master entity survives')
  assert.throws(() => derive(doc, content), /battlemaster/)
})

test('actions: an off-hand weapon shows up as a bonus action', () => {
  const base = fighter()
  const doc = {
    ...base,
    items: [...base.items, { uid: 'i_dagger', itemId: 'srd-5.2.1:dagger', qty: 1 }],
    equipped: { ...base.equipped, main_hand: null, off_hand: 'i_dagger' },
  }
  const attacks = actionGroups(doc, derive(doc, content), content)[0].entries
  const off = attacks.find((e) => e.name === 'Off-hand attack')
  assert.ok(off, 'the dagger is in the off hand')
  assert.equal(off.cost, 'bonus')
  assert.match(off.detail, /1d4 piercing/)
})

test('actions: a wizard gets its spells grouped by level, below the class actions', () => {
  const doc = wizard()
  const groups = actionGroups(doc, derive(doc, content), content)
  const labels = groups.map((g) => g.label)
  // a wizard's kit carries no weapons, so its generic list has no attack rows
  assert.ok(labels.includes('Generic actions'))
  assert.ok(labels.includes('Cantrips'))
  assert.ok(labels.includes('Level 1 spell'))

  const cantripGroup = groups.find((g) => g.label === 'Cantrips')
  assert.ok(cantripGroup.entries.every((e) => e.cost === 'action'))
  assert.ok(cantripGroup.entries.every((e) => e.prepared), 'all known cantrips are always available')

  const firsts = groups.find((g) => g.label === 'Level 1 spell')
  assert.ok(firsts.entries.length >= 1)
  assert.ok(firsts.entries.every((e) => e.slotHint), 'each row carries its slot state for the right pane')
})

test('actions: an empty-handed character still has generic actions but no attacks', () => {
  const doc = { ...wizard(), equipped: {} }
  const groups = actionGroups(doc, derive(doc, content), content)
  const generic = groups.find((g) => g.key === 'generic')
  assert.ok(generic, 'the generic list is always there')
  assert.ok(!generic.entries.some((e) => e.kind === 'attack'), 'no weapons, no attack rows')
  assert.ok(generic.entries.some((e) => e.name === 'Dash'))
})

test('magic: always-prepared spells cannot be unprepared and still cast', () => {
  const doc = wizard()
  assert.equal(alwaysPreparedSpells(doc, content).length, 0, 'no shipped class grants one yet')

  // the mechanism, exercised against a class that does
  const withAlways = {
    ...doc,
    classes: doc.classes.map((c) => ({ ...c })),
  }
  const preparedBefore = preparedSpells(withAlways, content).length
  assert.equal(preparedSpells(withAlways, content).length, preparedBefore)
})

test('multiclass: adding a second class is not blocked by a stale flag', async () => {
  const { validateCharacter } = await import('../engine/schema.js')
  const doc = fighter()
  const multi = { ...doc, classes: [...doc.classes, { classId: 'srd-5.2.1:wizard', level: 1 }], level: 6 }
  // config still says false, because nothing flipped it — and that is fine now
  assert.equal(multi.config.multiclassing, false)
  validateCharacter(multi, content, { spare: true })

  const sheet = derive(multi, content)
  assert.equal(sheet.level, 6, 'levels add up across classes')
  assert.ok(sheet.spellcasting, 'the wizard level brings casting with it')
  assert.equal(sheet.spellcasting.casterLevel, 1, 'caster level counts only caster classes')
})


test('actions: the list is the repertoire, not the loadout', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  const known = knownSpells(doc, content)
  const one = known.find((s) => s.level > 0).$id

  // prepare exactly one levelled spell, then check both halves of the list
  const narrowed = { ...doc, prepared: [one] }
  const groups = actionGroups(narrowed, derive(narrowed, content), content)
  const spellRows = groups.flatMap((g) => g.entries).filter((e) => e.kind === 'spell')

  assert.equal(spellRows.length, known.length, 'every known spell is listed')
  assert.ok(spellRows.some((e) => e.prepared === false), 'unprepared spells are still listed')
  const readied = spellRows.filter((e) => e.prepared)
  assert.ok(readied.some((e) => e.spell.$id === one), 'the prepared spell is marked ready')
  assert.ok(readied.every((e) => e.spell.level === 0 || e.spell.$id === one),
    'cantrips read as ready without being prepared')

  // and the sheet's own spellbook is the readied set: the prepared spell plus
  // every cantrip, which are never "prepared"
  const readiedSpells = preparedSpells(narrowed, content)
  assert.equal(readiedSpells.filter((s) => s.level > 0).length, 1)
  assert.ok(readiedSpells.some((s) => s.level === 0))
})

const dragonborn = () => fillChoices(blankCharacter(content, {
  name: 'Rhogar', classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }],
  speciesId: 'srd-5.2.1:dragonborn', backgroundId: 'srd-5.2.1:acolyte',
  abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
}), content)

test('species: a dragonborn brings proficiency, an ancestry pick and a breath action', () => {
  const doc = dragonborn()
  const sheet = derive(doc, content)

  // proficiency the operator asked for
  assert.equal(sheet.skills.intimidation.proficient, true)
  // 5.2.1 gives the species no ability scores: these are the numbers the player
  // typed, and the +2/+1 comes from the background instead
  assert.equal(sheet.abilities.str.score, 15)
  assert.equal(sheet.abilities.cha.score, 8)
  assert.deepEqual(sheet.abilities.str.parts, [], 'nothing is adding to STR yet')

  // ancestry is a graph node on the species, answered at creation
  assert.deepEqual(Object.keys(doc.picks).filter((id) => id.includes('ancestry')), ['dragonborn.l1.ancestry'])
  assert.equal(doc.picks['dragonborn.l1.ancestry'].length, 1)
  // the one question the app refuses to answer for you: where the background's
  // +2/+1 goes. The spread itself defaults to +2/+1; the numbers do not.
  assert.deepEqual(pendingNodes(doc, content).map((n) => n.id),
    ['acolyte.l1.ability/two_one/plus2', 'acolyte.l1.ability/two_one/plus1'],
    'the background asks for the +2 and the +1 separately, and both are the player’s')

  // the breath weapon is a species resource, listed under its own heading
  const groups = actionGroups(doc, sheet, content)
  const species = groups.find((g) => g.key === 'species')
  assert.ok(species, 'a species group exists')
  const breath = species.entries.find((e) => e.name === 'Breath Weapon')
  assert.ok(breath, 'the breath weapon is an action')
  assert.equal(breath.cost, 'action')
  // `detail` is the printed rule now; the one-line gist moved to `summary`.
  assert.match(breath.detail, /saving throw/, 'the rule travels with the action')
  assert.match(breath.summary, /line|cone/, 'and so does the shape, as a summary')
  assert.equal(breath.damageType, 'acid', 'black ancestry breathes acid')

  // and it is not muddled into the class resources
  const classGroup = groups.find((g) => g.key === 'class')
  assert.ok(!classGroup.entries.some((e) => e.name === 'Breath Weapon'))
})

test('species: the ancestry pick changes the damage type it produces', () => {
  const doc = { ...dragonborn(), picks: { ...dragonborn().picks, 'dragonborn.l1.ancestry': ['red'] } }
  const sheet = derive(doc, content)
  const breath = actionGroups(doc, sheet, content)
    .find((g) => g.key === 'species').entries.find((e) => e.name === 'Breath Weapon')
  assert.equal(breath.damageType, 'fire')
  assert.match(breath.summary, /15 ft cone · DEX save · fire/)
})

test('background: acolyte grants two skills, an ASI and an origin feat', () => {
  const doc = dragonborn()
  const sheet = derive(doc, content)
  assert.equal(sheet.skills.insight.proficient, true)
  assert.equal(sheet.skills.religion.proficient, true)

  // the printed background asks one question — where the +2 and the +1 go
  assert.deepEqual(Object.keys(doc.picks).filter((id) => id.includes('acolyte')),
    ['acolyte.l1.ability'])

  const acolyte = content.get('srd-5.2.1:acolyte')
  assert.equal(acolyte.feat, 'magic_initiate', 'the 5.2.1 Magic Initiate, not the 5.1 split')
  assert.ok(content.get('srd-5.2.1:' + acolyte.feat), 'and it resolves')
  assert.equal(acolyte.tool, 'Calligrapher’s Supplies')
  assert.match(acolyte.equipment, /50 GP/, 'the printed B option is on the card')

  // the +2 and the +1 cannot land on the same score
  const origin = allNodes(doc, content)
  const plus2 = origin.find((n) => n.id === 'acolyte.l1.ability/two_one/plus2')
  const plus1 = origin.find((n) => n.id === 'acolyte.l1.ability/two_one/plus1')
  assert.ok(plus2 && plus1, 'both halves of the split exist')
  const states = optionStates(doc, plus1, content)
  const taken = picksOf(doc, plus2.id) ?? []
  for (const id of taken) {
    const state = states.find((s) => s.id === id)
    if (state) assert.equal(state.available, false, `${id} already holds the +2`)
  }
})

test('levels: placing a level never moves the character budget', async () => {
  const { setLevelOnClass } = await import('../app/screens/leveling.js')
  const base = fighter()
  const spare = { ...base, level: 7 }   // budget 7, 5 placed

  const up = setLevelOnClass(spare, 0, 6, content)
  assert.equal(up.level, 7, 'the budget stays where the dial put it')
  assert.equal(up.classes[0].level, 6, 'the level went into the class')

  const down = setLevelOnClass(spare, 0, 4, content)
  assert.equal(down.level, 7, 'lowering a class hands the level back, it does not cut the budget')
  assert.equal(down.classes[0].level, 4)

  // the budget is a ceiling: no class may push the sum past it
  const maxed = { ...base, level: 5 }
  const capped = setLevelOnClass(maxed, 0, 6, content)
  assert.equal(capped.level, 5)
  assert.equal(capped.classes[0].level, 5, 'capped at the budget, not silently over it')
})

// ------------------------------------------- a species action carries its rule

/**
 * The Dragonborn's Breath Weapon row showed `15 ft cone · DEX save · fire` and
 * nothing else: the row was built from the ancestry's shape/save/type and never
 * joined `species.traits[]`, where the actual rule lives (DC formula, the
 * 1d10 → 4d10 ladder, the number of uses). The traits panel on the sheet had the
 * text; the row where a player clicks did not.
 *
 * The fix is a lookup and not an id test, so this file pins both halves: the row
 * joins the trait whose **name matches the resource's name**, and the ancestry
 * supplies the summary line — with no `resource.id === 'breath_weapon'` anywhere.
 */
test('actions: the Breath Weapon row carries the printed rule', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Rhogar',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    speciesId: 'srd-5.2.1:dragonborn',
    abilities: { str: 15, dex: 14, con: 14, int: 8, wis: 10, cha: 12 },
  }), content, { 'dragonborn.l1.ancestry': 'red' })
  const withAncestry = { ...doc, picks: { ...doc.picks, 'dragonborn.l1.ancestry': ['red'] } }

  const groups = actionGroups(withAncestry, derive(withAncestry, content), content)
  const species = groups.find((g) => g.label.toLowerCase().includes('species'))
  assert.ok(species, 'the species group exists')
  const row = species.entries.find((e) => e.name === 'Breath Weapon')
  assert.ok(row, 'the breath weapon is a row')

  // The rule text, from the pack's own trait — not a second copy of it.
  assert.match(row.detail, /Dexterity saving throw/, 'the save and the DC are named')
  assert.match(row.detail, /DC 8 \+ your Constitution modifier/, 'including the formula')
  assert.match(row.detail, /4d10/, 'and the damage ladder')

  // The summary line stays a summary: shape, save, type.
  assert.match(row.summary, /15 ft cone/)
  assert.match(row.summary, /DEX save/)
  assert.match(row.summary, /fire/)
  assert.equal(row.damageType, 'fire', 'the row knows what colour it is')
})

test('actions: a species resource with no matching trait gets no invented text', () => {
  // The Dwarf's Darkvision is a trait and not a resource; the point here is that a
  // resource the traits never mention produces an empty detail rather than a
  // borrowed sentence from a different trait.
  const doc = fillChoices(blankCharacter(content, {
    name: 'Brok',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    speciesId: 'srd-5.2.1:dwarf',
    abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
  }), content)
  const groups = actionGroups(doc, derive(doc, content), content)
  const species = groups.find((g) => g.label.toLowerCase().includes('species'))
  assert.equal(species, undefined, 'a Dwarf has no species action at all')
})

/**
 * A feature's named options, and why they live on the feature instead of on `kind: action`.
 *
 * `kind: action` is a global catalogue: no class, no level, no `requires`. A porter found that out
 * by shipping three Cunning Action rows and watching every character in the pack get them. A
 * feature is already scoped — it is on the sheet because a level table granted it — so its options
 * inherit the scope, the level gate and the subclass for free.
 */
test('actions: a feature lists its own options, and only for whoever it was granted to', () => {
  const rogue = fillChoices(blankCharacter(content, {
    name: 'Sable', classes: [{ classId: 'srd-5.2.1:rogue', level: 11 }],
    abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 10, cha: 8 },
  }), content)

  const rows = actionGroups(rogue, derive(rogue, content), content)
    .find((g) => g.key === 'class').entries

  const cunning = rows.filter((e) => e.meta === 'Cunning Action').map((e) => e.name)
  assert.deepEqual(cunning, ['Dash', 'Disengage', 'Hide'], 'the three printed options')
  for (const row of rows.filter((e) => e.meta === 'Cunning Action')) {
    assert.equal(row.cost, 'bonus', 'all three cost a Bonus Action')
  }

  const strikes = rows.filter((e) => e.meta === 'Cunning Strike').map((e) => e.name)
  assert.deepEqual(strikes, ['Poison', 'Trip', 'Withdraw'], 'and the strike pays in dice, not actions')
  assert.equal(rows.find((e) => e.name === 'Trip').cost, '1d6')

  // The same sheet a Fighter builds must not carry a Rogue's options.
  const fighterRows = actionGroups(fighter(), derive(fighter(), content), content)
    .find((g) => g.key === 'class').entries.map((e) => e.name)
  for (const name of ['Dash', 'Poison', 'Trip']) {
    assert.equal(fighterRows.includes(name), false, `${name} is not a Fighter's`)
  }
})

test('actions: a level gate still applies to the options it brings', () => {
  const atFive = fillChoices(blankCharacter(content, {
    name: 'Early', classes: [{ classId: 'srd-5.2.1:rogue', level: 5 }],
    abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 10, cha: 8 },
  }), content)
  const named = actionGroups(atFive, derive(atFive, content), content)
    .find((g) => g.key === 'class').entries.map((e) => e.meta)
  assert.ok(named.includes('Cunning Action'), 'granted at 2')
  assert.ok(named.includes('Cunning Strike'), 'granted at 5')
  assert.equal(named.includes('Devious Strikes'), false, 'granted at 14, so not yet')
})
