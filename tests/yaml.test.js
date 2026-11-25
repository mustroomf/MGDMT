import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from '../engine/yaml.js'

test('parses nested maps and scalar types', () => {
  const v = parse(`
name: Fighter
hitDie: 10
alive: true
empty: null
ratio: 0.5
dice: 8d6
`)
  assert.deepEqual(v, {
    name: 'Fighter',
    hitDie: 10,
    alive: true,
    empty: null,
    ratio: 0.5,
    dice: '8d6',
  })
})

test('quoted numeric stays a string', () => {
  assert.equal(parse('max: "1"').max, '1')
  assert.equal(parse('max: 1').max, 1)
})

test('parses a sequence of scalars', () => {
  assert.deepEqual(parse('saves: [str, con]').saves, ['str', 'con'])
})

test('parses a block sequence of maps with following keys', () => {
  const v = parse(`
levels:
  - level: 1
    nodes:
      - id: a
        kind: feature
      - id: b
        kind: choice
        count: 2
  - level: 2
    nodes: []
`)
  assert.equal(v.levels.length, 2)
  assert.equal(v.levels[0].nodes.length, 2)
  assert.equal(v.levels[0].nodes[1].count, 2)
  assert.deepEqual(v.levels[1].nodes, [])
})

test('block scalar keeps newlines; strip form keeps none', () => {
  assert.equal(parse('d: |\n  one\n  two\n').d, 'one\ntwo\n')
  assert.equal(parse('d: |-\n  one\n  two\n').d, 'one\ntwo')
})

test('flow map with nested flow sequence', () => {
  const v = parse('requires: { subclass: battlemaster }')
  assert.deepEqual(v.requires, { subclass: 'battlemaster' })
})

test('comments are stripped outside quotes only', () => {
  const v = parse(`
# leading comment
name: Fireball  # trailing note
prose: "a # b"
`)
  assert.equal(v.name, 'Fireball')
  assert.equal(v.prose, 'a # b')
})

test('tab indentation fails loudly with a line number', () => {
  assert.throws(() => parse('a:\n\tb: 1\n', { source: 'x.yaml' }), /x\.yaml:2:.*tab/i)
})

test('bad dedent fails loudly with a line number', () => {
  assert.throws(() => parse('a:\n  b: 1\n c: 2\n', { source: 'x.yaml' }), /x\.yaml:3:/)
})
