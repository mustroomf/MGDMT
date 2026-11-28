/**
 * A third-caster subclass for tests that need one.
 *
 * Eldritch Knight used to be the pack's only `progression: third` subclass, and b83 removed it
 * with the other 5.1 relics: they were `deprecated: true`, never offered, and they held the node
 * ids a 2024 pack needs for its own versions of them. Tests that exercise the *engine's* rounding
 * rule (and the spellbook's subclass-caster section) should not depend on a book's content that
 * may be replaced, so they build this fixture pack instead.
 *
 * The fixture is a pack, not a special case: it `requires` the SRD, so a character whose
 * `pack` is `fixture` inherits both.
 */

import { join } from 'node:path'

import { readTree } from '../../dev/fs-tree.js'
import { buildContent } from '../../engine/packs.js'

export const FIXTURE_PACK = 'fixture'

const THIRD_CASTER = `
- id: test_third
  kind: subclass
  source: fixture
  license: CC0-1.0
  name: Test Third
  of: fighter
  casting: { progression: third, ability: int, from: wizard }
  levels:
    - level: 3
      nodes:
        - { id: test_third.l3.cast, kind: feature, ref: extra_attack }
`

/** The real packs, plus the fixture subclass, in one content object. */
export function thirdCasterContent(root = join(import.meta.dirname, '..', '..')) {
  const packs = join(root, 'packs')
  return buildContent([
    ...readTree(packs).filter((f) => f.path.startsWith('srd-5.2.1/')),
    {
      path: `${FIXTURE_PACK}/manifest.json`,
      text: JSON.stringify({
        id: FIXTURE_PACK, name: 'Fixture', version: '1', ruleset: '5.2.1',
        license: 'CC0-1.0', requires: ['srd-5.2.1'], loadPriority: 10,
        files: ['content/third.yaml'],
      }),
    },
    { path: `${FIXTURE_PACK}/content/third.yaml`, text: THIRD_CASTER },
  ])
}
