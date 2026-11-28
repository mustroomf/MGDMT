/**
 * A pack may stand alone. `requires: []` is not a placeholder, it is a shape.
 *
 * Operator's question (2026-11-28): "if anyone wants to start from scratch they should be able to
 * change the required field of their pack to nil? Is that allowed". It is — the shipped SRD pack
 * does exactly that — and this test is the proof the reference now links to: a pack with an empty
 * `requires`, one class and one species, loaded with **no SRD at all**, derives a complete
 * character.
 *
 * It is also the test that keeps the engine honest about it: anything that quietly assumed
 * `srd-5.2.1` was installed would fail here.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { buildContent } from '../engine/packs.js'
import { derive } from '../engine/derive.js'

const CLASS = `
- id: duelist
  kind: class
  source: fixture
  license: CC0-1.0
  name: Duelist
  hitDie: 10
  primaryAbility: [dex]
  saves: [dex, cha]
  levels:
    - level: 1
      nodes:
        - { id: duelist.l1.skills, kind: grant, skills: { count: 2, from: [acrobatics, athletics] } }
        - { id: duelist.l1.style, kind: feature, ref: duelist_style }
- id: duelist_style
  kind: feature
  source: fixture
  license: CC0-1.0
  name: Flair
  description: You add your Charisma modifier to initiative rolls.
`

const SPECIES = `
- id: human_local
  kind: species
  source: fixture
  license: CC0-1.0
  name: Human
  size: medium
  speed: 30
  description: The usual kind of human.
`

test('packs: requires [] is a standalone pack, and it derives with no SRD installed', () => {
  const content = buildContent([
    {
      path: 'solo/manifest.json',
      text: JSON.stringify({
        id: 'solo', name: 'Solo Rules', version: '0.1.0', ruleset: '5.2.1',
        license: 'CC0-1.0', requires: [], loadPriority: 0,
        files: ['content/class.yaml', 'content/species.yaml'],
      }),
    },
    { path: 'solo/content/class.yaml', text: CLASS },
    { path: 'solo/content/species.yaml', text: SPECIES },
  ])

  assert.deepEqual(content.packs.map((p) => p.id), ['solo'], 'nothing else is loaded')
  assert.equal(content.get('srd-5.2.1:fighter'), undefined, 'and the SRD really is absent')

  const doc = {
    id: 'x', name: 'Solo', level: 1, ruleset: '5.2.1', pack: 'solo',
    classes: [{ classId: 'solo:duelist', level: 1 }],
    species: 'solo:human_local', background: null,
    abilities: { str: 10, dex: 16, con: 12, int: 10, wis: 10, cha: 14 },
    picks: { 'duelist.l1.skills': ['acrobatics', 'athletics'] },
    items: [], equipped: {},
    config: { feats: false, multiclassing: false, hpMode: 'average' },
  }
  const sheet = derive(doc, content)

  assert.equal(sheet.level, 1)
  assert.equal(sheet.profBonus, 2)
  assert.equal(sheet.hpMax, 11, 'd10 + CON 1 on average')
  assert.equal(sheet.ac, 13, '10 + DEX 3')
  assert.deepEqual(sheet.warnings, [], 'a standalone pack derives clean')
  assert.equal(sheet.features.length, 1, 'its own feature is there')
})

test('packs: a standalone pack cannot lean on content it does not ship', () => {
  // The same class, pointing at a feature that lives in the SRD this pack does not require.
  const build = () => buildContent([
    {
      path: 'solo/manifest.json',
      text: JSON.stringify({
        id: 'solo', name: 'Solo Rules', version: '0.1.0', ruleset: '5.2.1',
        license: 'CC0-1.0', requires: [], loadPriority: 0, files: ['content/class.yaml'],
      }),
    },
    { path: 'solo/content/class.yaml', text: CLASS.replace('ref: duelist_style', 'ref: extra_attack') },
  ])

  // Refused, with the missing name in the message: a half-standalone pack cannot half-work.
  assert.throws(build, (err) => {
    assert.match(err.message, /extra_attack/)
    assert.match(err.message, /which no pack defines/)
    return true
  })
})
