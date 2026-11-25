import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import { pendingNodes, applyPick, subNodeId, picksOf } from '../engine/choices.js'
import { validateCharacter } from '../engine/schema.js'

const FIXTURE = join(import.meta.dirname, 'fixtures')
const content = buildContent(readTree(FIXTURE))

const TESTER = 'fakepack:tester'
const OTHER = 'fakepack:other'

function char(over = {}) {
  const base = {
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
  }
  return { ...base, ...over }
}

const ids = (nodes) => nodes.map((n) => n.id)

test('feature nodes are never pending', () => {
  const pending = ids(pendingNodes(char(), content))
  assert.deepEqual(pending, ['tester.l1.skills'])
})

test('a counted choice stays pending until the count is met', () => {
  let c = char()
  c = applyPick(c, 'tester.l1.skills', ['athletics', 'perception'], content)
  assert.deepEqual(ids(pendingNodes(c, content)), [])
})

test('either exposes its chosen sub-node under a derived key', () => {
  let c = char({ level: 2, classes: [{ classId: TESTER, level: 2 }] })
  c = applyPick(c, 'tester.l1.skills', ['athletics', 'perception'], content)
  assert.deepEqual(ids(pendingNodes(c, content)), ['tester.l2.track'])

  c = applyPick(c, 'tester.l2.track', ['feat'], content)
  assert.equal(subNodeId('tester.l2.track', 'feat'), 'tester.l2.track/feat')
  assert.deepEqual(ids(pendingNodes(c, content)), ['tester.l2.track/feat'])

  c = applyPick(c, 'tester.l2.track/feat', ['prodigy'], content)
  assert.deepEqual(ids(pendingNodes(c, content)), [])
  assert.deepEqual(picksOf(c, 'tester.l2.track'), ['feat'])
  assert.deepEqual(picksOf(c, 'tester.l2.track/feat'), ['prodigy'])
})

test('either sub-node only exists after its option is chosen', () => {
  const c = char({ level: 2, classes: [{ classId: TESTER, level: 2 }] })
  const all = ids(pendingNodes(c, content))
  assert.ok(!all.includes('tester.l2.track/plus'))
  assert.ok(!all.includes('tester.l2.track/feat'))
})

test('requires keeps a gated node out until the prerequisite pick exists', () => {
  let c = char({ level: 4, classes: [{ classId: TESTER, level: 4 }] })
  assert.ok(!ids(pendingNodes(c, content)).includes('tester.l4.tricks'))

  c = { ...c, picks: { ...c.picks, 'tester.l3.subclass': ['tsub'] } }
  const withSub = ids(pendingNodes(c, content))
  assert.ok(withSub.includes('tester.l4.tricks'))
})

test('subclass levels are walked through the subclass, not the class', () => {
  let c = char({
    level: 3,
    classes: [{ classId: TESTER, level: 3 }],
  })
  const before = ids(pendingNodes(c, content))
  assert.ok(!before.includes('tsub.l3.extra'))

  c = { ...c, picks: { ...c.picks, 'tester.l3.subclass': ['tsub'] } }
  const after = ids(pendingNodes(c, content))
  assert.ok(after.includes('tsub.l3.extra'))
  assert.ok(!after.includes('tsub.l3.flourish'), 'subclass feature node must not be pending')
})

test('subclass nodes above the character level are not walked', () => {
  const c = char({
    level: 2,
    classes: [{ classId: TESTER, level: 2 }],
    picks: { 'tester.l3.subclass': ['tsub'] },
  })
  assert.ok(!ids(pendingNodes(c, content)).includes('tsub.l3.extra'))
})

test('multiclass walks every class without key collisions', () => {
  const c = char({
    level: 3,
    classes: [
      { classId: TESTER, level: 2 },
      { classId: OTHER, level: 1 },
    ],
    config: { feats: true, multiclassing: true, hpMode: 'average' },
  })
  const pending = ids(pendingNodes(c, content))
  assert.ok(pending.includes('other.l1.mark'))
  assert.ok(pending.includes('tester.l1.skills'))
  assert.ok(pending.includes('tester.l2.track'))
})

test('applyPick rejects more picks than the node allows', () => {
  assert.throws(
    () => applyPick(char(), 'tester.l1.skills', ['a', 'b', 'c'], content),
    /tester\.l1\.skills.*at most 2/i,
  )
})

test('applyPick rejects an option outside the node list', () => {
  assert.throws(
    () => applyPick(char(), 'tester.l1.skills', ['not_a_skill', 'perception'], content),
    /not_a_skill/,
  )
})

test('applyPick rejects a node id that does not exist', () => {
  assert.throws(() => applyPick(char(), 'nope.nope', ['x'], content), /unknown choice node/i)
})

test('character level must equal the sum of class levels', () => {
  assert.throws(
    () => validateCharacter(char({ level: 5, classes: [{ classId: TESTER, level: 2 }] }), content),
    /level 5.*class levels total 2/i,
  )
})

test('duplicate choice-node ids across packs fail loudly', () => {
  assert.throws(
    () =>
      buildContent([
        { path: 'p1/manifest.json', text: '{"id":"p1","name":"P1","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":0}' },
        { path: 'p1/content/a.yaml', text: 'id: a\nkind: class\nsource: fixture\nlicense: CC0-1.0\nlevels:\n  - level: 1\n    nodes:\n      - id: dup.node\n        kind: feature\n' },
        { path: 'p2/manifest.json', text: '{"id":"p2","name":"P2","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":1}' },
        { path: 'p2/content/b.yaml', text: 'id: b\nkind: class\nsource: fixture\nlicense: CC0-1.0\nlevels:\n  - level: 1\n    nodes:\n      - id: dup.node\n        kind: feature\n' },
      ]),
    /duplicate choice node id/i,
  )
})

test('non-allowlisted provenance is rejected at load', () => {
  assert.throws(
    () =>
      buildContent([
        { path: 'p1/manifest.json', text: '{"id":"p1","name":"P1","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":0}' },
        { path: 'p1/content/a.yaml', text: 'id: a\nkind: class\nsource: some-ogl-book\nlicense: OGL-1.0a\nlevels: []\n' },
      ]),
    /provenance/i,
  )
})

test('unknown entity fields survive the loader', () => {
  const c = buildContent([
    { path: 'p1/manifest.json', text: '{"id":"p1","name":"P1","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":0}' },
    { path: 'p1/content/a.yaml', text: 'id: a\nkind: class\nsource: fixture\nlicense: CC0-1.0\nfutureField: { keep: me }\nlevels: []\n' },
  ])
  assert.deepEqual(c.get('p1:a').futureField, { keep: 'me' })
})

test('a feature node whose ref resolves nowhere fails at load', () => {
  assert.throws(
    () =>
      buildContent([
        { path: 'p1/manifest.json', text: '{"id":"p1","name":"P1","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":0}' },
        { path: 'p1/content/a.yaml', text: 'id: a\nkind: class\nsource: fixture\nlicense: CC0-1.0\nlevels:\n  - level: 1\n    nodes:\n      - id: a.l1.x\n        kind: feature\n        ref: nowhere\n' },
      ]),
    /ref 'nowhere'/,
  )
})

test('a node whose from list is missing fails at load', () => {
  assert.throws(
    () =>
      buildContent([
        { path: 'p1/manifest.json', text: '{"id":"p1","name":"P1","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":0}' },
        { path: 'p1/content/a.yaml', text: 'id: a\nkind: class\nsource: fixture\nlicense: CC0-1.0\nlevels:\n  - level: 1\n    nodes:\n      - id: a.l1.x\n        kind: choice\n        from: no_such_list\n        count: 1\n' },
      ]),
    /no_such_list/,
  )
})

test('a requires sugar pointing at a node kind the class lacks fails at load', () => {
  assert.throws(
    () =>
      buildContent([
        { path: 'p1/manifest.json', text: '{"id":"p1","name":"P1","version":"1","ruleset":"5.1","license":"CC0-1.0","requires":[],"loadPriority":0}' },
        { path: 'p1/content/a.yaml', text: 'id: a\nkind: class\nsource: fixture\nlicense: CC0-1.0\nlevels:\n  - level: 1\n    nodes:\n      - id: a.l1.x\n        kind: choice\n        from: some_list\n        requires: { subclass: nope }\n' },
        { path: 'p1/content/l.yaml', text: 'id: some_list\nkind: list\nsource: fixture\nlicense: CC0-1.0\nitems: [a]\n' },
      ]),
    /requires a 'subclass'/,
  )
})

test('a node group stops the same option being taken twice', () => {
  let c = char({
    level: 4,
    classes: [{ classId: TESTER, level: 4 }],
    picks: { 'tester.l3.subclass': ['tsub'] },
  })
  c = applyPick(c, 'tester.l4.tricks', ['alpha', 'beta'], content)
  assert.throws(
    () => applyPick(c, 'tsub.l3.extra', ['alpha'], content),
    /alpha.*cannot be chosen again.*tester\.l4\.tricks/i,
  )
  // a free option is still allowed
  const ok = applyPick(c, 'tsub.l3.extra', ['gamma'], content)
  assert.deepEqual(picksOf(ok, 'tsub.l3.extra'), ['gamma'])
})
