/**
 * Changing a character's ruleset pack.
 *
 * A character belongs to one pack, so pointing it at another is a removal: everything it picked
 * came out of the pack it names, and the target can only answer for what it prints. This file pins
 * the four things that make that safe to offer in a dropdown —
 *
 *   1. the confirmation count comes from the same call that performs the swap;
 *   2. a dropped choice re-opens instead of leaving a half-filled node;
 *   3. what the target *can* answer for survives untouched, including current hit points, pools and
 *      an item the document itself owns (`custom:`);
 *   4. a different ruleset is refused rather than converted.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { pendingNodes } from '../engine/choices.js'
import { derive } from '../engine/derive.js'
import { packsFor, swapPack, swapRefusal } from '../engine/hotswap.js'

/** The SRD plus a second 5.2.1 pack, which is what a licensed pack looks like from here. */
const ALT = `
- id: alt_feat
  kind: feat
  name: Alt Feat
  source: fixture
  license: CC0-1.0
  category: general
  description: Only the alt pack prints this.
- id: alt_sword
  kind: item
  name: Alt Sword
  source: fixture
  license: CC0-1.0
  type: weapon
  weaponClass: martial_melee
  damage: [{ dice: 1d8, type: slashing }]
  weight: 3
`

function twoPacks({ altRuleset = '5.2.1', requires = ['srd-5.2.1'] } = {}) {
  return buildContent([
    ...readTree(join(import.meta.dirname, '..', 'packs')).filter((f) => f.path.startsWith('srd-5.2.1/')),
    {
      path: 'alt/manifest.json',
      text: JSON.stringify({
        id: 'alt', name: 'Alt 5.2.1', version: '1', ruleset: altRuleset,
        license: 'CC0-1.0', requires, loadPriority: 20, files: ['content/x.yaml'],
      }),
    },
    { path: 'alt/content/x.yaml', text: ALT },
  ])
}

const content = twoPacks()

/** A Fighter 8 built under the alt pack, holding one alt feat and one alt weapon. */
function altFighter() {
  const base = fillChoices(blankCharacter(content, {
    name: 'Sable',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 8 }],
    speciesId: 'srd-5.2.1:human',
    backgroundId: 'srd-5.2.1:soldier',
    abilities: { str: 15, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
  }), content)

  return {
    ...base,
    pack: 'alt',
    picks: { ...base.picks, 'fighter.l8.asi': ['feat'], 'fighter.l8.asi/feat': ['alt_feat'] },
    items: [
      { uid: 'u_alt', itemId: 'alt:alt_sword', qty: 1 },
      { uid: 'u_rope', itemId: 'custom:rope', qty: 2 },
    ],
    customItems: [{ id: 'rope', name: 'Rope' }],
    equipped: { main_hand: 'u_alt' },
    hp: { current: 999 },   // above any maximum: the swap clamps, it does not heal
    resourcesSpent: { second_wind: 1 },
  }
}

test('hotswap: the count is computed by the swap, so the sentence cannot lie', () => {
  const before = altFighter()
  const result = swapPack(before, content, 'srd-5.2.1')
  assert.equal(result.error, undefined)

  assert.equal(result.removed.picks, 1, 'the feat the SRD does not print')
  assert.equal(result.removed.items, 1, 'and the weapon it does not print')
  assert.equal(result.total, 2)
  assert.equal(result.character.pack, 'srd-5.2.1')
})

test('hotswap: a dropped choice re-opens instead of leaving a half-filled node', () => {
  const swapped = swapPack(altFighter(), content, 'srd-5.2.1').character
  const pending = pendingNodes(swapped, content).map((node) => node.id)
  assert.ok(pending.includes('fighter.l8.asi/feat'), 'the feat question is asked again')
  assert.equal(swapped.picks['fighter.l8.asi/feat'], undefined, 'and holds nothing')
})

test('hotswap: what the target can answer for survives, and hit points clamp down', () => {
  const before = altFighter()
  const sheetBefore = derive(before, content)
  const after = swapPack(before, content, 'srd-5.2.1').character
  const sheetAfter = derive(after, content)

  assert.deepEqual(after.abilities, before.abilities, 'the six scores are the document, not a pick')
  assert.deepEqual(after.classes, before.classes, 'the class is in both packs')
  assert.equal(after.picks['fighter.l1.fighting_style'][0], before.picks['fighter.l1.fighting_style'][0])

  // A `custom:` item belongs to the document, so no pack can fail to answer for it.
  assert.deepEqual(after.items.map((row) => row.itemId), ['custom:rope'])
  assert.deepEqual(after.equipped, {}, 'and the slot that pointed at the dropped item is cleared')

  assert.equal(sheetAfter.hpMax, sheetBefore.hpMax, 'the maximum is a derivation, unchanged')
  assert.equal(after.hp.current, sheetAfter.hpMax, 'the current total is clamped to it, not reset')
  assert.ok(after.hp.current < 999, 'and a number above the maximum comes down')
  assert.deepEqual(after.resourcesSpent, { second_wind: 1 }, 'pools are not refilled')
})

test('hotswap: it is a document, so the input is untouched', () => {
  const before = altFighter()
  const snapshot = JSON.stringify(before)
  swapPack(before, content, 'srd-5.2.1')
  assert.equal(JSON.stringify(before), snapshot, 'the preview writes nothing')
})

test('hotswap: a different ruleset is refused, not converted', () => {
  const alt51 = twoPacks({ altRuleset: '5.1' })
  const doc = { ...altFighter(), pack: 'srd-5.2.1' }
  const refusal = swapRefusal(doc, alt51, 'alt')
  assert.match(refusal, /conversion/, 'a 5.1 pack is a conversion, and the message says so')
  assert.ok(swapPack(doc, alt51, 'alt').error, 'and the swap refuses it too')
})

test('hotswap: a pack whose dependency is missing is refused by name', () => {
  // The loader already refuses to *build* a pack with an uninstalled dependency, so this branch is
  // defence for the case the loader cannot see: the pack list is handed to the screen and a folder
  // has since gone. It is a two-field function, so it is tested against two fields.
  const content = {
    packs: [
      { id: 'srd-5.2.1', name: 'SRD 5.2.1', ruleset: '5.2.1', requires: [] },
      { id: 'alt', name: 'Alt', ruleset: '5.2.1', requires: ['not_installed'] },
    ],
  }
  const refusal = swapRefusal({ pack: 'srd-5.2.1' }, content, 'alt')
  assert.match(refusal, /not_installed/, 'the missing pack is named')
  assert.match(swapRefusal({ pack: 'srd-5.2.1' }, content, 'nope'), /no pack called 'nope'/)
})

test('hotswap: only packs of the same ruleset are offered', () => {
  const offered = packsFor({ pack: 'srd-5.2.1' }, content).map((pack) => pack.id)
  assert.deepEqual(offered, ['srd-5.2.1', 'alt'], 'both, because both are 5.2.1')

  const mixed = twoPacks({ altRuleset: '5.1' })
  assert.deepEqual(
    packsFor({ pack: 'srd-5.2.1' }, mixed).map((pack) => pack.id),
    ['srd-5.2.1'],
    'a 5.1 pack is not in the same list',
  )
})

test('hotswap: nothing to lose means no dialog, and the swap still happens', () => {
  const doc = { ...altFighter(), picks: {}, items: [], customItems: [], equipped: {}, hp: { current: 5 } }
  const result = swapPack(doc, content, 'srd-5.2.1')
  assert.equal(result.total, 0, 'the UI shows no confirmation when this is 0')
  assert.equal(result.character.pack, 'srd-5.2.1')
})

test('hotswap: going back up keeps what survived', () => {
  const down = swapPack(altFighter(), content, 'srd-5.2.1').character
  const up = swapPack(down, content, 'alt')
  assert.equal(up.error, undefined)
  assert.equal(up.total, 0, 'nothing else falls off on the way back')
  assert.equal(up.character.pack, 'alt')
  assert.deepEqual(up.character.classes, down.classes, 'the class survives both directions')
  assert.deepEqual(up.character.abilities, down.abilities)
  assert.deepEqual(up.character.items.map((row) => row.itemId), ['custom:rope'])
})
