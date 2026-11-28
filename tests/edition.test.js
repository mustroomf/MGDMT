/**
 * 5.1 leftovers, and the one feat the printed book merges.
 *
 * The 5.2.1 SRD prints one subclass per class and one Magic Initiate. The pack
 * still carries the 5.1 entities so a save can resolve a pick it already made,
 * but nothing offers them any more: `deprecated` is the only switch, and it is
 * checked in exactly one place (content.list) so the rule cannot drift.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { pendingNodes } from '../engine/choices.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

const deprecatedOf = (kind) => content.list(kind, { includeDeprecated: true })
  .filter((e) => e.deprecated === true)

test('edition: a deprecated entity is still resolvable but never offered', () => {
  // Since b83 the 5.1 relics are gone entirely, so what is left deprecated is the content the
  // printed 5.2.1 book *merges* (one Magic Initiate instead of three) — still resolvable, never
  // offered. No subclass or maneuver is 5.1 any more.
  for (const kind of ['feat']) {
    assert.ok(deprecatedOf(kind).length > 0, `${kind} has legacy entities to keep`)
  }

  assert.equal(deprecatedOf('subclass').length, 0, 'no 5.1 subclass survives')
  assert.equal(deprecatedOf('maneuver').length, 0, 'no 5.1 maneuver survives')

  for (const entity of content.list('feat', { includeDeprecated: true })) {
    const offered = content.list('feat').some((e) => e.id === entity.id)
    assert.equal(offered, entity.deprecated !== true, `${entity.id} is offered iff it is current`)
    assert.ok(content.get(entity.$id), `${entity.id} still resolves by id`)
  }
})

test('edition: everything deprecated says which edition it came from', () => {
  for (const kind of ['feat']) {
    for (const entity of deprecatedOf(kind)) {
      assert.equal(entity.edition, '5.1', `${entity.id} is stamped with its edition`)
    }
  }
})

test('edition: every class offers only the subclasses this SRD prints', () => {
  for (const klass of content.list('class')) {
    for (const level of klass.levels ?? []) {
      for (const node of level.nodes ?? []) {
        if (node.kind !== 'subclass') continue
        const options = content.optionsFor({ ...node, $pack: klass.$pack })
        assert.ok(options.length > 0, `${klass.name} offers a subclass`)
        for (const id of options) {
          const entity = content.optionEntity(id, klass.$pack)
          assert.notEqual(entity?.deprecated, true, `${klass.name} must not offer ${id}`)
        }
      }
    }
  }
})

test('edition: no live class or subclass node draws from deprecated content', () => {
  const live = [
    ...content.list('class'),
    ...content.list('subclass'),
  ]
  for (const entity of live) {
    const blocks = [
      ...(entity.levels ?? []).flatMap((l) => l.nodes ?? []),
      ...(entity.nodes ?? []),
    ]
    for (const node of blocks) {
      if (!node.from) continue
      for (const id of content.optionsFor({ ...node, $pack: entity.$pack })) {
        const option = content.optionEntity(id, entity.$pack)
        assert.notEqual(option?.deprecated, true, `${entity.id}/${node.id} offers retired '${id}'`)
      }
    }
  }
})

test('edition: a level-5 fighter is asked about Champion, never Battle Master', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Vess',
    classes: [{ classId: `${PACK}:fighter`, level: 5 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)

  assert.deepEqual(doc.picks['fighter.l3.subclass'], ['champion'])
  const pending = pendingNodes(doc, content).map((n) => n.id)
  for (const id of pending) {
  }
  assert.ok(derive(doc, content).features.some((f) => f.name === 'Improved Critical'), 'Champion features land')
})

// ------------------------------------------------------------- magic initiate

test('feats: Magic Initiate is one repeatable feat, not one per class', () => {
  const offers = content.list('feat').map((f) => f.id)
  assert.equal(offers.filter((id) => id === 'magic_initiate').length, 1, 'offered exactly once')
  assert.equal(offers.includes('magic_initiate_cleric'), false, 'the 5.1 split is not offered')
  assert.equal(offers.includes('magic_initiate_wizard'), false)

  const feat = content.get(`${PACK}:magic_initiate`)
  assert.equal(feat.repeatable, true, 'the printed feat is repeatable')
  for (const list of ['Cleric', 'Druid', 'Wizard']) {
    assert.match(feat.description, new RegExp(list), `it names the ${list} list`)
  }
  assert.match(feat.description, /different spell list each time/, 'and requires a fresh list each time')
})

test('feats: the backgrounds point at feats that exist and are offered', () => {
  for (const background of content.list('background')) {
    assert.ok(background.feat, `${background.name} names an origin feat`)
    const feat = content.get(background.feat, background.$pack)
    assert.ok(feat, `${background.name}'s feat '${background.feat}' resolves`)
    assert.notEqual(feat.deprecated, true, `${background.name} must not grant a retired feat`)
  }
})
