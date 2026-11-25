import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import {
  allNodes, applyPick, availableOptions, optionStates, picksOf, prunePicks,
} from '../engine/choices.js'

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
    species: null,
    background: null,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    picks: {},
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

const nodeOf = (c, id) => allNodes(c, content).find((n) => n.id === id)

test('a taken feat is unavailable and says why, but stays in the list for greying', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 2 }, { classId: OTHER, level: 2 }],
    config: { feats: true, multiclassing: true, hpMode: 'average' },
    picks: { 'tester.l2.track': ['feat'], 'tester.l2.track/feat': ['prodigy'] },
  })

  const featNode = nodeOf(c, 'other.l2.gift')
  const states = optionStates(c, featNode, content)
  const prodigy = states.find((s) => s.id === 'prodigy')

  assert.equal(prodigy.available, false)
  assert.equal(prodigy.reason, 'taken')
  assert.equal(prodigy.takenBy, 'tester.l2.track/feat')
  assert.equal(states.filter((s) => s.available).length, states.length - 1, 'only prodigy is blocked')
})

test('re-picking a taken feat is refused with a sentence a UI can show', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 2 }, { classId: OTHER, level: 2 }],
    config: { feats: true, multiclassing: true, hpMode: 'average' },
    picks: { 'tester.l2.track': ['feat'], 'tester.l2.track/feat': ['prodigy'] },
  })
  assert.throws(
    () => applyPick(c, 'other.l2.gift', ['prodigy'], content),
    /prodigy.*already been chosen.*cannot be chosen again/i,
  )
})

test('a repeatable option escapes the uniqueness rule', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 2 }, { classId: OTHER, level: 2 }],
    config: { feats: true, multiclassing: true, hpMode: 'average' },
    picks: { 'tester.l2.track': ['feat'], 'tester.l2.track/feat': ['adaptable'] },
  })
  const next = applyPick(c, 'other.l2.gift', ['adaptable'], content)
  assert.deepEqual(picksOf(next, 'other.l2.gift'), ['adaptable'])
})


test('uniqueness defaults to the option vocabulary, with no group field authored', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 4 }],
    picks: { 'tester.l3.subclass': ['tsub'], 'tester.l4.tricks': ['alpha'] },
  })
  const extra = nodeOf(c, 'tsub.l3.extra')
  const states = optionStates(c, extra, content)

  assert.equal(states.find((s) => s.id === 'alpha').available, false)
  assert.equal(states.find((s) => s.id === 'beta').available, true)
})

test('availableOptions is the filtered view a picker walks', () => {
  const c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 4 }],
    picks: { 'tester.l3.subclass': ['tsub'], 'tester.l4.tricks': ['alpha', 'beta'] },
  })
  assert.deepEqual(availableOptions(c, nodeOf(c, 'tsub.l3.extra'), content), ['gamma', 'delta'])
})

test('clearing a subclass pick prunes the picks that hung off it', () => {
  let c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 4 }],
    picks: {
      'tester.l3.subclass': ['tsub'],
      'tsub.l3.extra': ['gamma'],
      'tester.l4.tricks': ['alpha', 'beta'],
    },
  })
  c = applyPick(c, 'tester.l3.subclass', [], content)

  assert.equal(c.picks['tsub.l3.extra'], undefined, 'subclass picks must be pruned')
  assert.deepEqual(picksOf(c, 'tester.l4.tricks'), [], 'gated picks must be pruned too')
  assert.deepEqual(picksOf(c, 'tester.l3.subclass'), [])
})

test('prunePicks leaves a consistent character untouched', () => {
  const c = char({ picks: { 'tester.l1.skills': ['athletics', 'perception'] } })
  assert.deepEqual(prunePicks(c, content).picks, { 'tester.l1.skills': ['athletics', 'perception'] })
})
