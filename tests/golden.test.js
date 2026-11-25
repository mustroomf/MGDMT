import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { derive } from '../engine/derive.js'
import { allNodes, pendingNodes, applyPick, picksOf, availableOptions, optionStates } from '../engine/choices.js'

const PACKS = join(import.meta.dirname, '..', 'packs')
const content = loadContent(PACKS)
const FIGHTER = 'srd-5.2.1:fighter'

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
      // 5.2.1: the +2 CON that used to come from the species now comes from the
      // background, and the player chooses where it lands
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

test('golden: Battle Master 11 — AC, HP, proficiency, attacks', () => {
  const sheet = derive(battleMaster11(), content)
  assert.equal(sheet.profBonus, 4)
  // chain mail 16 (dex capped at 0) + shield 2 + Defense 1
  assert.equal(sheet.ac, 19)
  // level 1: d10 max 10 + CON 3 + dwarven toughness 1 = 14
  // levels 2-11: (6 + CON 3 + 1) x 10 = 100
  assert.equal(sheet.hpMax, 114)
  assert.equal(sheet.attackCount, 3)
  assert.deepEqual(sheet.warnings, [])
})

test('golden: Battle Master 11 — abilities, saves, skills', () => {
  const sheet = derive(battleMaster11(), content)
  // base 15, plus two +2 ASIs; the species gives no STR because in 5.2.1 it
  // gives no ability scores at all
  assert.equal(sheet.abilities.str.score, 19)
  assert.equal(sheet.abilities.str.mod, 4)
  assert.equal(sheet.abilities.con.score, 16) // 14 + Soldier +2
  assert.equal(sheet.abilities.dex.score, 13) // 12 + Soldier +1
  assert.equal(sheet.saves.str.mod, 8) // 4 + prof 4
  assert.equal(sheet.saves.con.mod, 7) // 3 + prof 4
  assert.equal(sheet.saves.dex.proficient, false)

  assert.equal(sheet.skills.athletics.proficient, true) // soldier
  assert.equal(sheet.skills.intimidation.proficient, true) // soldier
  assert.equal(sheet.skills.perception.proficient, true) // fighter grant
  assert.equal(sheet.skills.stealth.proficient, false)
})

test('golden: Battle Master 11 — resources scale from class level, not picks', () => {
  const sheet = derive(battleMaster11(), content)
  const byId = Object.fromEntries(sheet.resources.map((r) => [r.id, r]))
  assert.equal(byId.second_wind.max, 4) // printed: 2 at 1, 3 at 4, 4 at 10
  assert.equal(byId.action_surge.max, 1) // 2 at fighter 17
  assert.equal(byId.indomitable.max, 1) // 1 at 9, 2 at 13
})

test('golden: fighter 20 has four attacks and the top resource tier', () => {
  const c = battleMaster11()
  c.level = 20
  c.classes = [{ classId: FIGHTER, level: 20 }]
  c.picks = {
    ...c.picks,
    'fighter.l12.asi': ['plus_two'],
    'fighter.l12.asi/plus_two': ['str'],
    'fighter.l14.asi': ['plus_two'],
    'fighter.l14.asi/plus_two': ['str'],
    'fighter.l16.asi': ['plus_two'],
    'fighter.l16.asi/plus_two': ['str'],
    'fighter.l19.asi': ['plus_two'],
    'fighter.l19.asi/plus_two': ['str'],
  }
  const sheet = derive(c, content)
  assert.equal(sheet.attackCount, 4)
  assert.equal(sheet.profBonus, 6)
  const byId = Object.fromEntries(sheet.resources.map((r) => [r.id, r]))
  assert.equal(byId.action_surge.max, 2)
  assert.equal(byId.indomitable.max, 3)
})

test('golden: level 1 fighter has a full hit die and one attack', () => {
  const c = battleMaster11()
  c.level = 1
  c.classes = [{ classId: FIGHTER, level: 1 }]
  c.picks = {
    'fighter.l1.skills': ['perception', 'survival'],
    'fighter.l1.fighting_style': ['defense'],
    'soldier.l1.ability': ['two_one'],
    'soldier.l1.ability/two_one/plus2': ['con'],
    'soldier.l1.ability/two_one/plus1': ['dex'],
  }
  const sheet = derive(c, content)
  assert.equal(sheet.hpMax, 14) // 10 + CON 3 + dwarven toughness 1
  assert.equal(sheet.profBonus, 2)
  assert.equal(sheet.attackCount, 1)
  assert.equal(sheet.ac, 19)
})

test('walking a fighter 1 to 20 answering every pending node never desyncs', () => {
  let c = {
    id: 'walk',
    name: 'Walker',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: FIGHTER, level: 1 }],
    species: 'srd-5.2.1:hill_dwarf',
    background: 'srd-5.2.1:soldier',
    abilities: { str: 15, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
    picks: {},
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }

  for (let level = 1; level <= 20; level++) {
    c.level = level
    c.classes = [{ classId: FIGHTER, level }]
    for (let guard = 0; guard < 50; guard++) {
      const pending = pendingNodes(c, content)
      if (pending.length === 0) break
      const node = pending[0]
      const options = availableOptions(c, node, content)
      const count = node.count ?? 1
      c = applyPick(c, node.id, options.slice(0, count), content)
    }
    assert.deepEqual(pendingNodes(c, content).map((n) => n.id), [], `level ${level} left nodes pending`)
    const sheet = derive(c, content)
    assert.equal(sheet.level, level)
    assert.ok(sheet.hpMax > 0)
    assert.ok(sheet.ac >= 10)
  }

  assert.equal(c.level, 20)
  const sheet20 = derive(c, content)
  assert.equal(sheet20.attackCount, 4)
  // seven ASIs pushed STR from 15; the 5.1 cap must clamp it to 20
  assert.equal(sheet20.abilities.str.score, 20)
})

test('picks survive a JSON round trip unchanged', () => {
  const c = battleMaster11()
  const back = JSON.parse(JSON.stringify(c))
  assert.deepEqual(back.picks, c.picks)
  assert.deepEqual(picksOf(back, 'fighter.l8.asi/feat'), ['great_weapon_master'])
  assert.equal(derive(back, content).ac, 19)
})

test('a missing character does not throw; the sheet reports warnings', () => {
  const c = battleMaster11()
  c.species = 'srd-5.2.1:not_a_thing'
  const sheet = derive(c, content)
  assert.match(sheet.warnings.join('\n'), /not installed/)
})

test('golden: the same fighting style cannot be taken at a second node', () => {
  let c = battleMaster11()
  c.level = 10
  c.classes = [{ classId: FIGHTER, level: 10 }]
  c.picks = {
    ...c.picks,
    'fighter.l3.subclass': ['champion'],
  }
  delete c.picks['battlemaster.l3.maneuvers']
  delete c.picks['battlemaster.l7.maneuvers']
  delete c.picks['battlemaster.l10.maneuvers']

  // Champion 10 grants a second fighting style; Defense is already taken at 1.
  assert.throws(
    () => applyPick(c, 'champion.l10.fighting_style', ['defense'], content),
    /defense.*already been chosen.*cannot be chosen again/i,
  )

  const styleNode = allNodes(c, content).find((n) => n.id === 'champion.l10.fighting_style')
  const states = optionStates(c, styleNode, content)
  assert.equal(states.find((s) => s.id === 'defense').available, false, 'UI greys it')
  assert.equal(states.find((s) => s.id === 'archery').available, true)

  const next = applyPick(c, 'champion.l10.fighting_style', ['archery'], content)
  assert.equal(derive(next, content).ac, 19, 'one Defense (+1) and no archery AC')
})

test('golden: two ASIs may raise the same ability, and the cap still holds', () => {
  let c = battleMaster11()
  c.level = 8
  c.classes = [{ classId: FIGHTER, level: 8 }]
  c.picks = {
    'fighter.l1.skills': ['perception', 'survival'],
    'fighter.l1.fighting_style': ['defense'],
    'fighter.l3.subclass': ['battlemaster'],
    'fighter.l4.asi': ['plus_two'],
    'fighter.l4.asi/plus_two': ['str'],
    'fighter.l6.asi': ['plus_two'],
    'fighter.l6.asi/plus_two': ['str'],
    'fighter.l8.asi': ['plus_two'],
  }
  c = applyPick(c, 'fighter.l8.asi/plus_two', ['str'], content)
  assert.equal(derive(c, content).abilities.str.score, 20, '15 + 2 + 2 + 2, capped')
})
