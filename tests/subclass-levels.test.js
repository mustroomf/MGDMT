/**
 * Every subclass has a feature at every level the class table says it does.
 *
 * The numbers below are the "Subclass feature" rows of the SRD 5.2.1 class
 * tables, plus the level-3 row where the subclass itself is chosen. They are
 * what decides whether a level-17 Cleric has anything to read: a subclass that
 * stops at level 3 is invisible until someone reaches level 6 and finds the
 * sheet unchanged.
 *
 * refs/srd.txt line numbers, for re-checking a row:
 *   barbarian 1763/1767/1771 + 1785   bard 1950/1958 + 2001
 *   cleric 2229/2240 + 2281           druid 2519/2523/2527
 *   fighter 2879/2882/2887/2890       monk 3013/3018/3024
 *   paladin 3208/3216/3221 + 3299     ranger 3479/3483/3487
 *   rogue 3705/3711/3715/3719         sorcerer 3885/3895/3900 + 3932
 *   warlock 4254/4258 + …             wizard see the Evoker rows
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'
const def = (id) => content.get(`${PACK}:${id}`)

const PRINTED = {
  barbarian: [3, 6, 10, 14],
  bard: [3, 6, 14],
  cleric: [3, 6, 17],
  druid: [3, 6, 10, 14],
  fighter: [3, 7, 10, 15, 18],
  monk: [3, 6, 11, 17],
  paladin: [3, 7, 15, 20],
  ranger: [3, 7, 11, 15],
  rogue: [3, 9, 13, 17],
  sorcerer: [3, 6, 14, 18],
  warlock: [3, 6, 10, 14],
  wizard: [3, 6, 10, 14],
}

test('subclasses: every offered subclass covers its printed levels', () => {
  for (const [klass, levels] of Object.entries(PRINTED)) {
    const list = def(`${klass}_subclasses`)
    const offered = list.items ?? []
    assert.ok(offered.length > 0, `${klass} offers a subclass`)
    for (const id of offered) {
      const sub = def(id)
      assert.ok(sub, `${klass} list points at '${id}'`)
      assert.equal(sub.of, klass, `${id} belongs to ${klass}`)
      const have = (sub.levels ?? []).map((entry) => entry.level)
      assert.deepEqual(have, levels, `${id} has features at levels ${levels.join(',')}`)
    }
  }
})

test('subclasses: every level a subclass declares carries at least one node', () => {
  for (const [klass] of Object.entries(PRINTED)) {
    for (const id of def(`${klass}_subclasses`).items ?? []) {
      for (const entry of def(id).levels ?? []) {
        assert.ok((entry.nodes ?? []).length > 0, `${id} level ${entry.level} is not empty`)
      }
    }
  }
})

// ------------------------------------------------------------ the misfiled one

/**
 * Steady Aim is a Rogue class feature (SRD 5.2.1 Rogue table, level 3: "Rogue
 * Subclass, Steady Aim"), not a Thief feature. It sat in the Thief file, which
 * meant a Rogue only had it because a Rogue must take Thief — true today, a lie
 * the moment the pack offers a second archetype.
 */
test('rogue: Steady Aim is a class feature, not a Thief feature', () => {
  const rogue = def('rogue')
  const thief = def('thief')
  const refs = (entry) => (entry.nodes ?? []).map((node) => node.ref ?? node.id)
  const l3 = rogue.levels.find((entry) => entry.level === 3)
  assert.ok(refs(l3).includes('steady_aim'), 'rogue level 3 grants Steady Aim')
  assert.ok(!refs(thief.levels.find((e) => e.level === 3)).includes('steady_aim'),
    'the Thief file does not grant Steady Aim')
})

// ------------------------------------------------------------- what the sheet says

function sheetFor(bare, level) {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:${bare}`, level }],
    abilities: { str: 12, dex: 14, con: 14, int: 12, wis: 14, cha: 10 },
  }), content)
  return derive(doc, content)
}

test('life domain: levels 6 and 17 reach the sheet', () => {
  const names = sheetFor('cleric', 17).features.map((feature) => feature.name)
  assert.ok(names.includes('Blessed Healer'), 'Blessed Healer at 6')
  assert.ok(names.includes('Supreme Healing'), 'Supreme Healing at 17')
})

test('thief: levels 9, 13 and 17 reach the sheet, and Steady Aim is not doubled', () => {
  const names = sheetFor('rogue', 17).features.map((feature) => feature.name)
  for (const want of ['Second-Story Work', 'Supreme Sneak', 'Use Magic Device', "Thief's Reflexes"]) {
    assert.ok(names.includes(want), `${want} is on the sheet`)
  }
  assert.equal(names.filter((name) => name === 'Steady Aim').length, 1,
    'Steady Aim appears exactly once')
})
