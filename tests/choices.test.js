/**
 * Choices: pools, siblings and what a pick is allowed to be.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'


/**
 * Two ability picks inside one question must land on two abilities.
 *
 * The 2024 PHB prints a background's "+1 / +1 / +1" as three one-pick nodes under one `either`
 * option, and "+2 / +1" as two. Every one of them carries `apply`, and `effectiveGroup` used to
 * treat every node with `apply` as its own pool — correct for a class's Ability Score Improvement
 * at level 4 and another at 8 (both may raise Strength), wrong here: nothing stopped a player
 * putting all three +1s on Constitution, and the creation screen's shorthand did exactly that
 * until b86 taught it otherwise.
 *
 * The line: siblings inside one question share a pool; increments at different levels do not.
 */
test('choices: ability picks in one question share a pool, at different levels they do not', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const { readTree } = await import('../dev/fs-tree.js')
  const { join } = await import('node:path')
  const { blankCharacter } = await import('../app/create.js')
  const { allNodes, optionStates, applyPick } = await import('../engine/choices.js')

  const content = buildContent([
    ...readTree(join(import.meta.dirname, '..', 'packs')).filter((f) => f.path.startsWith('srd-5.2.1/')),
    {
      path: 'trio/manifest.json',
      text: JSON.stringify({
        id: 'trio', name: 'Trio', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
        requires: ['srd-5.2.1'], loadPriority: 10, files: ['content/bg.yaml'],
      }),
    },
    {
      path: 'trio/content/bg.yaml',
      text: `
- id: origin_trio
  kind: background
  source: original
  license: CC0-1.0
  name: Trio
  description: Three ones.
  nodes:
    - id: origin_trio.l1.ability
      kind: either
      label: Ability Scores
      options:
        - id: one_one_one
          label: +1 / +1 / +1
          nodes:
            - { id: one_a, kind: choice, label: A, count: 1, from: { category: ability, of: [str, con, wis] }, apply: { to: ability, amount: 1, max: 20 } }
            - { id: one_b, kind: choice, label: B, count: 1, from: { category: ability, of: [str, con, wis] }, apply: { to: ability, amount: 1, max: 20 } }
            - { id: one_c, kind: choice, label: C, count: 1, from: { category: ability, of: [str, con, wis] }, apply: { to: ability, amount: 1, max: 20 } }
`,
    },
  ])

  let doc = blankCharacter(content, {
    name: 'Trio', packId: 'trio',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 1 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'trio:origin_trio',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  })
  doc = { ...doc, picks: { ...doc.picks, 'origin_trio.l1.ability': ['one_one_one'] } }

  const branch = 'origin_trio.l1.ability/one_one_one/'
  const nodeA = allNodes(doc, content).find((n) => n.id === `${branch}one_a`)
  assert.ok(nodeA, 'the branch nodes are in play once the either is answered')

  doc = applyPick(doc, nodeA.id, ['con'], content)

  const nodeB = allNodes(doc, content).find((n) => n.id === `${branch}one_b`)
  const states = optionStates(doc, nodeB, content)
  const con = states.find((s) => s.id === 'con')
  assert.equal(con?.available, false, 'Constitution is not offered twice')
  assert.equal(con?.reason, 'taken', 'and the reason names the rule')
  assert.equal(con?.takenBy, nodeA.id, 'the sibling that holds it is named, so the UI can say where')

  // A class ASI at 4 and another at 8 may still both raise Strength — they are not siblings.
  const asis = allNodes(doc, content).filter((n) => /\.l(4|8)\.asi/.test(n.id))
  for (const node of asis) {
    assert.notEqual(node.group, asis[0].group, `${node.id} has its own pool`)
  }
})

/**
 * A background's own kit and purse.
 *
 * The 2024 PHB gives a background equipment and gold ("Choose A or B: (A) … or (B) 50 GP"); a pack
 * could declare `equipment:` — the field was allowed since b60 — and nothing read it, so every
 * porter's background arrived empty-handed. `kitFor` now merges the pack's background on top of the
 * class kit, because the class table in `app/create.js` is a transcription and the pack is data.
 */
test('create: a background contributes its own equipment and gold', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const { readTree } = await import('../dev/fs-tree.js')
  const { join } = await import('node:path')
  const { blankCharacter, kitFor } = await import('../app/create.js')

  const content = buildContent([
    ...readTree(join(import.meta.dirname, '..', 'packs')).filter((f) => f.path.startsWith('srd-5.2.1/')),
    {
      path: 'kit/manifest.json',
      text: JSON.stringify({
        id: 'kit', name: 'Kit', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
        requires: ['srd-5.2.1'], loadPriority: 10, files: ['content/bg.yaml'],
      }),
    },
    {
      path: 'kit/content/bg.yaml',
      text: `
- id: origin_farmer
  kind: background
  source: original
  license: CC0-1.0
  name: Farmer
  description: You grew up close to the land.
  equipment:
    - { item: srd-5.2.1:torch, qty: 2 }
    - { item: srd-5.2.1:backpack }
  gold: 50
`,
    },
  ])

  const kit = kitFor(content, 'srd-5.2.1:fighter', 'kit:origin_farmer')
  const torches = kit.carry.filter((entry) => entry.itemId === 'srd-5.2.1:torch')
    .reduce((n, entry) => n + entry.qty, 0)
  assert.equal(torches, 7, 'the background’s two torches join the fighter’s five')
  assert.equal(kit.carry.filter((e) => e.itemId === 'srd-5.2.1:backpack').length, 2,
    'and its backpack stacks beside the class one rather than replacing it')
  assert.equal(kit.coins.gp, 65, 'class 15 gp + background 50 gp')

  const doc = blankCharacter(content, {
    name: 'Farmhand', packId: 'kit',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 1 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'kit:origin_farmer',
    abilities: { str: 12, dex: 12, con: 12, int: 12, wis: 12, cha: 12 },
  })
  assert.equal(doc.coins.gp, 65, 'and a created character starts with it')
  assert.ok(doc.items.some((item) => item.itemId === 'srd-5.2.1:torch'), 'the torch is an item row')
})
