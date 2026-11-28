/**
 * The roll registry — `sheet.modifiers`.
 *
 * One derived list of everything that changes a roll, so that a number can always
 * explain itself and so the notebook's cards can read one place instead of
 * recomputing. Two rules this file exists to protect:
 *
 *   1. the registry may never invent a total — a flat sum per scope must equal the
 *      number the sheet already shows;
 *   2. `dice` and `advantage` entries change nothing. They exist so a card can
 *      *mark* where advantage would apply, and so a bonus die can be named without
 *      being silently added.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import { loadContent } from '../dev/load.js'
import { derive, MODIFIER_SCOPES } from '../engine/derive.js'
import { rowsFor, totalOf } from '../engine/modifiers.js'
import { blankCharacter } from '../app/create.js'

const FIXTURE = join(import.meta.dirname, 'fixtures')
const PACKS = join(import.meta.dirname, '..', 'packs')
const real = loadContent(PACKS)

const FIGHTER = 'srd-5.2.1:fighter'

/** The golden fixture from golden.test.js: chain mail, shield, greatsword, Defense. */
function battleMaster11() {
  return {
    id: 'gol',
    name: 'Gol',
    ruleset: '5.1',
    level: 11,
    classes: [{ classId: FIGHTER, level: 11 }],
    species: 'srd-5.2.1:hill_dwarf',
    background: 'srd-5.2.1:soldier',
    abilities: { str: 15, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
    picks: {
      'fighter.l1.skills': ['perception', 'survival'],
      'fighter.l1.fighting_style': ['defense'],
      'soldier.l1.ability': ['two_one'],
      'soldier.l1.ability/two_one/plus2': ['con'],
      'soldier.l1.ability/two_one/plus1': ['dex'],
      'fighter.l3.subclass': ['battlemaster'],
      'fighter.l4.asi': ['plus_two'],
      'fighter.l4.asi/plus_two': ['str'],
      'fighter.l6.asi': ['plus_two'],
      'fighter.l6.asi/plus_two': ['str'],
      'fighter.l8.asi': ['feat'],
      'fighter.l8.asi/feat': ['great_weapon_master'],
      'battlemaster.l3.maneuvers': ['trip_attack', 'menacing_attack', 'precision_attack'],
      'battlemaster.l7.maneuvers': ['riposte', 'goading_attack'],
      'battlemaster.l10.maneuvers': ['sweeping_attack', 'parry'],
    },
    items: [
      { uid: 'i_armour', itemId: 'srd-5.2.1:chain_mail', qty: 1 },
      { uid: 'i_shield', itemId: 'srd-5.2.1:shield', qty: 1 },
      { uid: 'i_sword', itemId: 'srd-5.2.1:greatsword', qty: 1 },
    ],
    equipped: { torso: 'i_armour', off_hand: 'i_shield', main_hand: 'i_sword' },
    coins: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
}

const SCOPES = new Set([
  'attack', 'damage', 'initiative', 'ac', 'dc', 'heal',
  'save:str', 'save:dex', 'save:con', 'save:int', 'save:wis', 'save:cha',
])

const isSkillScope = (scope) => scope.startsWith('check:')

const flat = (sheet, scope) =>
  sheet.modifiers
    .filter((m) => m.scope === scope && m.kind === 'flat')
    .reduce((total, m) => total + m.value, 0)

// ------------------------------------------------------------------ the shape

test('every registry entry is well formed, with the scope in the closed vocabulary', () => {
  const sheet = derive(battleMaster11(), real)
  assert.ok(Array.isArray(sheet.modifiers), 'the sheet carries a modifiers list')
  assert.ok(sheet.modifiers.length > 0, 'and it is not empty')

  for (const entry of sheet.modifiers) {
    const where = `${entry.scope} / ${entry.label}`
    assert.ok(SCOPES.has(entry.scope) || isSkillScope(entry.scope), `unknown scope in ${where}`)
    assert.ok(['flat', 'dice', 'advantage', 'disadvantage'].includes(entry.kind),
      `unknown kind in ${where}`)
    assert.equal(typeof entry.label, 'string', `missing label in ${where}`)
    assert.ok(entry.label.length > 0, `empty label in ${where}`)
    // "leave their mark": every entry names where it came from, or a card cannot
    // say *why* a number is what it is.
    assert.match(entry.source, /^[a-z]+:/, `missing source in ${where}`)
  }
})

test('a flat entry carries a number and nothing else', () => {
  const sheet = derive(battleMaster11(), real)
  for (const entry of sheet.modifiers.filter((m) => m.kind === 'flat')) {
    assert.equal(typeof entry.value, 'number', `${entry.scope} / ${entry.label} is not a number`)
    assert.ok(Number.isFinite(entry.value), `${entry.scope} / ${entry.label} is not finite`)
  }
})

test('dice and advantage entries carry no flat value at all', () => {
  const sheet = derive(battleMaster11(), real)
  for (const entry of sheet.modifiers.filter((m) => m.kind !== 'flat')) {
    assert.equal(entry.value, undefined, `${entry.label} must not carry a flat value`)
  }
})

// ------------------------------------------------------- the registry never lies

test('attack: the flat sum is exactly the attack roll the sheet shows', () => {
  const sheet = derive(battleMaster11(), real)
  const attack = sheet.attacks[0]
  // STR 19 (+4) and proficiency +4
  assert.equal(flat(sheet, 'attack'), attack.toHit.total)
  assert.deepEqual(
    sheet.modifiers.filter((m) => m.scope === 'attack' && m.kind === 'flat').map((m) => m.label),
    ['Strength', 'Proficiency'],
  )
})

test('saves: the flat sum is the save the sheet shows, proficient or not', () => {
  const sheet = derive(battleMaster11(), real)
  for (const ability of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
    assert.equal(flat(sheet, `save:${ability}`), sheet.saves[ability].mod, `save:${ability}`)
  }
  // proficiency is the difference between the two, and it is named
  const str = sheet.modifiers.filter((m) => m.scope === 'save:str')
  assert.ok(str.some((m) => m.label === 'Proficiency'), 'the STR save names proficiency')
})

test('skills: the flat sum is the skill modifier, and proficiency is a named entry', () => {
  const sheet = derive(battleMaster11(), real)
  assert.equal(flat(sheet, 'check:perception'), sheet.skills.perception.mod)
  assert.equal(flat(sheet, 'check:stealth'), sheet.skills.stealth.mod)
  assert.ok(
    sheet.modifiers.some((m) => m.scope === 'check:perception' && m.label === 'Proficiency'),
    'perception is proficient, so proficiency appears',
  )
  assert.ok(
    !sheet.modifiers.some((m) => m.scope === 'check:stealth' && m.label === 'Proficiency'),
    'stealth is not proficient, so it does not',
  )
})

test('initiative: the flat sum is the sheet initiative, from DEX alone', () => {
  const sheet = derive(battleMaster11(), real)
  assert.equal(flat(sheet, 'initiative'), sheet.initiative)
  assert.deepEqual(
    sheet.modifiers.filter((m) => m.scope === 'initiative').map((m) => m.label),
    ['Dexterity'],
  )
})

test('ac: the flat sum is the sheet AC and every part names its source', () => {
  const sheet = derive(battleMaster11(), real)
  assert.equal(flat(sheet, 'ac'), sheet.ac)
  const sources = sheet.modifiers.filter((m) => m.scope === 'ac').map((m) => m.source)
  // 16 chain mail + 2 shield + 1 Defense + 1 DEX... the DEX is capped by the
  // armour, so the parts are base/armour/shield/style and they must all be named.
  assert.ok(sources.some((s) => s.includes('chain_mail')), `armour named: ${sources.join(', ')}`)
  assert.ok(sources.some((s) => s.includes('shield')), 'shield named')
  assert.ok(sources.some((s) => s.includes('defense')), 'the Defensive style named')
})

// ------------------------------------------- the content channel feats will use

/**
 * An item that speaks the new channel. Written in memory so the shared fixture
 * pack is untouched: equipment is the cheapest entity that can carry `effects`,
 * and it exercises the same `absorb()` path a feat will.
 */
const ODD_ITEM = `
- id: odd_ring
  kind: item
  source: fixture
  license: CC0-1.0
  name: Odd Ring
  type: ring
  slot: [ring1]
  effects:
    ac: 1
    modifiers:
      - { scope: attack, kind: advantage, label: Odd edge, condition: 'while the moon is out' }
      - { scope: attack, kind: dice, dice: 1d4, label: Odd luck }
    attackBonus: 2
  weight: 0

- id: odd_blade
  kind: item
  source: fixture
  license: CC0-1.0
  name: Odd Blade
  type: weapon
  slot: [main_hand]
  damage: [{ dice: 1d8, type: slashing }]
  properties: [melee]
  weight: 1
`

const oddContent = buildContent([
  ...readTree(FIXTURE),
  { path: 'fakepack/content/item_odd.yaml', text: ODD_ITEM },
])

function oddChar() {
  return {
    id: 'odd',
    name: 'Odd',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: 'fakepack:tester', level: 1 }],
    species: null,
    background: null,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    picks: {},
    items: [
      { uid: 'u_ring', itemId: 'fakepack:odd_ring', qty: 1 },
      { uid: 'u_blade', itemId: 'fakepack:odd_blade', qty: 1 },
    ],
    equipped: { ring1: 'u_ring', main_hand: 'u_blade' },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
}

test('an entity may contribute modifiers: they appear, and they name the entity', () => {
  const sheet = derive(oddChar(), oddContent)
  const odd = sheet.modifiers.filter((m) => m.source.includes('odd_ring') && m.scope === 'attack')
  assert.deepEqual(odd.map((m) => m.kind).sort(), ['advantage', 'dice'])
  assert.equal(odd.find((m) => m.kind === 'advantage').condition, 'while the moon is out')
  assert.equal(odd.find((m) => m.kind === 'dice').dice, '1d4')
})

test('a dice or advantage entry never moves the flat total', () => {
  const sheet = derive(oddChar(), oddContent)
  // DEX +0 and no proficiency: the attack is +0 however lucky the ring is.
  assert.equal(flat(sheet, 'attack'), sheet.attacks[0].toHit.total)
  assert.ok(sheet.modifiers.some((m) => m.scope === 'attack' && m.kind === 'dice'))
  // the ring's plain `ac: 1` does land
  assert.equal(flat(sheet, 'ac'), sheet.ac)
  assert.equal(sheet.ac, 11)
})

test('a scope outside the vocabulary is refused loudly, not dropped', () => {
  const bad = buildContent([
    ...readTree(FIXTURE),
    {
      path: 'fakepack/content/item_bad.yaml',
      text: `
- id: bad_ring
  kind: item
  source: fixture
  license: CC0-1.0
  name: Bad Ring
  type: ring
  slot: [ring1]
  effects:
    modifiers:
      - { scope: attackRoll, value: 2, label: Nope }
  weight: 0
`,
    },
  ])
  const sheet = derive(
    { ...oddChar(), items: [{ uid: 'u_bad', itemId: 'fakepack:bad_ring', qty: 1 }], equipped: { ring1: 'u_bad' } },
    bad,
  )
  assert.ok(
    sheet.warnings.some((w) => /attackRoll/.test(w)),
    `expected a warning naming the bad scope, got: ${JSON.stringify(sheet.warnings)}`,
  )
  assert.ok(!sheet.modifiers.some((m) => m.scope === 'attackRoll'))
})

test('an unknown key inside effects warns instead of vanishing', () => {
  const sheet = derive(oddChar(), oddContent)
  assert.ok(
    sheet.warnings.some((w) => /attackBonus/.test(w)),
    `expected a warning naming the unknown effect key, got: ${JSON.stringify(sheet.warnings)}`,
  )
})

// ------------------------------------------------- disadvantage, which was missing

/**
 * `MODIFIER_KINDS` was `flat | dice | advantage` — so a rule that *imposes*
 * disadvantage could only be prose. Untrained armour said so in a code comment and
 * pushed a warning; the marks it should have written had no word to write.
 */
test('disadvantage is a word the registry knows, and it says so', () => {
  const sheet = {
    modifiers: [
      { scope: 'check:stealth', kind: 'disadvantage', label: 'Chain Mail', source: 'armour:chain_mail' },
    ],
  }
  const rows = rowsFor(sheet, 'check:stealth', {})
  assert.deepEqual(rows.at(-1), { label: 'Chain Mail', value: 'disadvantage' })
  assert.equal(totalOf(sheet, 'check:stealth'), 0, 'a mark is never a number')

  const conditional = {
    modifiers: [{ scope: 'attack', kind: 'disadvantage', label: 'Heavy load', condition: 'while encumbered' }],
  }
  assert.equal(rowsFor(conditional, 'attack', {}).at(-1).value, 'disadvantage — while encumbered')
})

test('advantage and disadvantage on one scope cancel, and the row says so', () => {
  // SRD 5.2.1, "Advantage": "If circumstances cause a roll to have both Advantage
  // and Disadvantage, you are considered to have neither." Printed, never computed.
  const sheet = {
    modifiers: [
      { scope: 'attack', kind: 'advantage', label: 'Hidden' },
      { scope: 'attack', kind: 'disadvantage', label: 'Untrained armour' },
    ],
  }
  const rows = rowsFor(sheet, 'attack', {})
  assert.equal(rows.length, 1, 'one row, not two that contradict each other')
  assert.match(rows[0].label, /advantage and disadvantage/i)
  assert.match(rows[0].value, /cancel/i)
})

test('untrained armour marks the checks and saves it can name, and says the rest', () => {
  // A Bard is trained in Light armour only (SRD 5.2.1, Bard table), so chain mail is
  // worn untrained — its rule is "Disadvantage on any D20 Test that involves Strength
  // or Dexterity, and you can't cast spells".
  const doc = blankCharacter(real, {
    name: 'Untrained',
    classes: [{ classId: 'srd-5.2.1:bard', level: 1 }],
    abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 },
  })
  const doc2 = {
    ...doc,
    items: [{ uid: 'i_mail', itemId: 'srd-5.2.1:chain_mail', qty: 1 }],
    equipped: { torso: 'i_mail' },
  }
  const sheet = derive(doc2, real)
  // Chain mail also carries its own Stealth mark (the armour table's column), so
  // Stealth can arrive twice with two different reasons. Unique scopes is the claim.
  const marked = [...new Set(sheet.modifiers
    .filter((m) => m.kind === 'disadvantage')
    .map((m) => m.scope))].sort()
  assert.deepEqual(marked, [
    'check:acrobatics', 'check:athletics', 'check:sleight_of_hand', 'check:stealth',
    'save:dex', 'save:str',
  ], 'every Strength and Dexterity check and save the sheet can name')
  // The parts the vocabulary cannot express stay a sentence, and it names them.
  const warning = sheet.warnings.find((w) => /without training/.test(w))
  assert.match(warning, /cast spells/)
  assert.match(warning, /attack/i)
})

test('heavy armour marks Stealth, and a trained wearer gets only that mark', () => {
  // The Stealth column belongs to the armour, not to being untrained: a Fighter is
  // trained in Heavy armour and still clanks.
  const doc = blankCharacter(real, {
    name: 'Trained',
    classes: [{ classId: FIGHTER, level: 1 }],
    abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 },
  })
  const sheet = derive({
    ...doc,
    items: [{ uid: 'i_mail', itemId: 'srd-5.2.1:chain_mail', qty: 1 }],
    equipped: { torso: 'i_mail' },
  }, real)
  const marks = sheet.modifiers.filter((m) => m.kind === 'disadvantage')
  assert.deepEqual(marks.map((m) => m.scope), ['check:stealth'])
  assert.match(marks[0].label, /Chain Mail/)
  assert.equal(sheet.warnings.some((w) => /without training/.test(w)), false,
    'trained in heavy, so no untrained warning')
})

// ---------------------------------- what a subclass may carry, which was half-true

/**
 * Where a subclass's `effects:` actually lands: the picks loop in stage 4 absorbs
 * every picked entity's block, and a subclass is picked on a node. Worth a test
 * because the class loop *also* reads the subclass — for `proficiencies` and
 * `unarmoredDefense`, which are not effects keys — so the two paths sit one line
 * apart and it would be easy to absorb the block twice and double every modifier.
 */
const PALE_WARDEN = `
- id: pale_warden
  kind: subclass
  source: fixture
  license: CC0-1.0
  name: Pale Warden
  of: tester
  effects:
    ac: 1
    modifiers:
      - { scope: check:stealth, kind: advantage, label: Lantern glow }
  levels:
    - level: 3
      nodes: []
`

const wardenContent = buildContent([
  ...readTree(FIXTURE),
  { path: 'fakepack/content/item_odd.yaml', text: ODD_ITEM },
  { path: 'fakepack/content/subclass_pale_warden.yaml', text: PALE_WARDEN },
  // The class node offers its subclasses from a list, so a new one has to be in it
  // or the pick resolves nowhere — the same trap P2's docs describe for real packs.
  {
    path: 'fakepack/content/list_subclasses.yaml',
    text: 'id: tester_subclasses\nkind: list\nname: Tester Subclasses\nsource: fixture\n'
      + 'license: CC0-1.0\nitems: [tsub, pale_warden]\n',
  },
])

test('a subclass contributes effects exactly once, through the pick', () => {
  const base = oddChar()
  const doc = {
    ...base,
    // The subclass node sits at level 3, and a pick above the character's level is
    // not a feature yet — so the character has to be level 3 for this to be a test
    // of anything at all.
    level: 3,
    classes: [{ classId: 'fakepack:tester', level: 3 }],
    picks: { ...base.picks, 'tester.l3.subclass': ['pale_warden'] },
  }
  const sheet = derive(doc, wardenContent)
  assert.equal(sheet.ac, 12, 'the subclass ac: 1 landed on top of 11')
  // `check:stealth` also carries its flat Dexterity modifier, so filter the marks.
  const marks = sheet.modifiers.filter((m) => m.scope === 'check:stealth' && m.kind !== 'flat')
  assert.equal(marks.length, 1)
  assert.equal(marks[0].kind, 'advantage')
  assert.match(marks[0].source, /pale_warden/)
})

/**
 * The invariant, with content in it.
 *
 * `flatExtra`'s note says a flat modifier has to land in the sheet's total as well as in
 * the registry — "otherwise the number and its explanation disagree". It did not, for
 * saves and skills: the Cloak of Protection printed a `save:str +1` row while the save
 * stayed the same, and the old test passed because the fixture carried no such modifier.
 * This is that test with one.
 */
test('a content modifier on a save or a skill moves the number the sheet prints', () => {
  // Both halves against one in-memory pack, so the only variable is the modifier.
  // (A shipped item would drag the real pack in, and then a failure could be either.)
  const content = buildContent([
    ...readTree(FIXTURE),
    {
      path: 'fakepack/content/item_wards.yaml',
      text: `
- id: ward_ring
  kind: item
  source: fixture
  license: CC0-1.0
  name: Ward Ring
  type: ring
  slot: [ring1]
  effects:
    modifiers:
      - { scope: save:str, kind: flat, value: 1, label: Ward Ring }
      - { scope: save:cha, kind: flat, value: 1, label: Ward Ring }
      - { scope: check:stealth, kind: flat, value: 2, label: Ward Ring }
`,
    },
  ])
  const bare = { ...oddChar(), items: [], equipped: {} }
  const plain = derive(bare, content)
  const warded = derive({
    ...bare,
    items: [{ uid: 'u_ring', itemId: 'fakepack:ward_ring', qty: 1 }],
    equipped: { ring1: 'u_ring' },
  }, content)

  for (const ability of ['str', 'cha']) {
    assert.equal(warded.saves[ability].mod, plain.saves[ability].mod + 1,
      `${ability} save carries the ring`)
    assert.equal(flat(warded, `save:${ability}`), warded.saves[ability].mod,
      `${ability}: the registry sum is the number the sheet shows`)
  }
  assert.equal(warded.saves.dex.mod, plain.saves.dex.mod, 'and no other save moves')

  assert.equal(warded.skills.stealth.mod, plain.skills.stealth.mod + 2)
  assert.equal(flat(warded, 'check:stealth'), warded.skills.stealth.mod,
    'the skill sums agree the same way')
})
