import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import { derive } from '../engine/derive.js'

const FIXTURE = join(import.meta.dirname, 'fixtures')
const content = buildContent(readTree(FIXTURE))

const TESTER = 'fakepack:tester'
const OTHER = 'fakepack:other'

function char(over = {}) {
  return {
    id: 'c1',
    name: 'Test',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: TESTER, level: 1 }],
    species: 'fakepack:probe',
    background: null,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    picks: {},
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

// ------------------------------------------------------------------ senses

test('a plain darkvision grant sets the range', () => {
  assert.equal(derive(char(), content).senses.darkvision, 60)
})

test('a second, larger grant raises the range but does not add to it', () => {
  const c = char({
    level: 2,
    classes: [{ classId: TESTER, level: 2 }],
    picks: { 'tester.l2.track': ['feat'], 'tester.l2.track/feat': ['deep_sight'] },
  })
  // 60 from the species and 120 from the feat is 120, never 180: two grants of
  // the same sense do not accumulate.
  assert.equal(derive(c, content).senses.darkvision, 120)
})

test('an "increases by" effect stacks on top of whatever you already have', () => {
  const c = char({
    level: 2,
    classes: [{ classId: TESTER, level: 2 }],
    picks: { 'tester.l2.track': ['feat'], 'tester.l2.track/feat': ['far_sight'] },
  })
  // 60 granted + 30 from "your darkvision range increases by 30 feet"
  assert.equal(derive(c, content).senses.darkvision, 90)
})

test('repeatable increase effects accumulate', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 2 }, { classId: OTHER, level: 2 }],
    config: { feats: true, multiclassing: true, hpMode: 'average' },
    picks: {
      'tester.l2.track': ['feat'],
      'tester.l2.track/feat': ['adaptable'],
      'other.l2.gift': ['adaptable'],
    },
  })
  assert.equal(derive(c, content).senses.darkvision, 80) // 60 + 10 + 10
})

test('a character with no darkvision source reports none', () => {
  assert.equal(derive(char({ species: null }), content).senses.darkvision, null)
})

// ------------------------------------------------------------- multiclass

test('saving throw proficiencies come only from the starting class', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 2 }, { classId: OTHER, level: 2 }],
    config: { feats: true, multiclassing: true, hpMode: 'average' },
  })
  const sheet = derive(c, content)
  assert.equal(sheet.saves.dex.proficient, true, 'tester is the starting class')
  assert.equal(sheet.saves.wis.proficient, true)
  assert.equal(sheet.saves.int.proficient, false, 'the second class grants no save proficiency')
})

// ---------------------------------------------------------------- features

test('feature nodes surface their referenced entity on the sheet', () => {
  const sheet = derive(char(), content)
  const talent = sheet.features.find((f) => f.id === 'talent')
  assert.ok(talent, 'tester.l1.talent should appear in sheet.features')
  assert.equal(talent.name, 'Talent')
  assert.equal(talent.level, 1)
  assert.equal(talent.description.trim(), 'Nothing to decide here.')
})
