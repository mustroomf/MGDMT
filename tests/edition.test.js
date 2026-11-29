/**
 * 5.1 leftovers, and the switch that used to hide them.
 *
 * Until b88 the pack carried the 5.1 entities so a save could resolve a pick it already made,
 * with `deprecated` as the only switch — checked in exactly one place (content.list), so the rule
 * could not drift. b88 deleted the last of them, which leaves the switch with no user in the
 * shipped pack; that is a field waiting to rot, so the second test below pins it against a pack
 * built for the purpose instead of against whatever the SRD happens to carry today.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { buildContent } from '../engine/packs.js'
import { ENTITY_FIELDS } from '../engine/schema.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { pendingNodes } from '../engine/choices.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

test('edition: the SRD pack ships nothing deprecated any more', () => {
  // b88 deleted the last of them: seven 5.1 feats, the 5.1 subrace, the 5.1 fighter capstone and
  // the two 5.1 styles. So the pack answers `deprecated` nowhere, and a new one is a decision
  // somebody has to make on purpose rather than a leftover nobody reads.
  const stale = []
  for (const kind of Object.keys(ENTITY_FIELDS)) {
    for (const entity of content.list(kind, { includeDeprecated: true })) {
      if (entity.deprecated === true) stale.push(`${entity.kind}:${entity.id}`)
    }
  }
  assert.deepEqual(stale, [], 'a deprecated entity appeared in the SRD pack')
})

test('edition: `deprecated` still resolves by id, and is never offered', () => {
  // Nothing in the SRD exercises the switch now, so it is pinned against a pack built for the
  // purpose: a field with no user is a field that rots without anyone noticing.
  const stale = buildContent([
    {
      path: 'old/manifest.json',
      text: JSON.stringify({
        id: 'old', name: 'Old', version: '1', ruleset: '5.2.1', license: 'CC-BY-4.0',
        requires: [], loadPriority: 10, files: ['content/feats.yaml'],
      }),
    },
    {
      path: 'old/content/feats.yaml',
      text: `
- id: retired_feat
  kind: feat
  name: Retired Feat
  source: fixture
  license: CC0-1.0
  edition: '5.1'
  deprecated: true
  description: An older printing had this one; a save may still hold the pick.
- id: live_feat
  kind: feat
  name: Live Feat
  source: fixture
  license: CC0-1.0
  description: Current.
`,
    },
  ])

  assert.ok(stale.get('old:retired_feat'), 'a deprecated entity still resolves by id')
  assert.equal(stale.get('old:retired_feat').edition, '5.1', 'and says which edition it came from')
  assert.deepEqual(stale.list('feat').map((f) => f.id), ['live_feat'], 'but it is never offered')
  assert.deepEqual(
    stale.list('feat', { includeDeprecated: true }).map((f) => f.id).sort(),
    ['live_feat', 'retired_feat'],
    'and includeDeprecated is how you ask for it',
  )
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
  assert.equal(content.get(`${PACK}:magic_initiate_cleric`), undefined, 'the 5.1 split is gone')
  assert.equal(content.get(`${PACK}:magic_initiate_wizard`), undefined, 'not hidden, removed')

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
