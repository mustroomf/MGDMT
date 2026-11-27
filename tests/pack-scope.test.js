/**
 * A character belongs to one pack, and inherits only what is inside it.
 *
 * The operator's rule, 2026-11-27: *"any character can only inherit anything that is
 * inside their pack."* Before this, two installed packs answered a bare id with
 * whichever sorted higher by `loadPriority`, so a homebrew class could silently be
 * served by the SRD's — the same class name, a different character.
 *
 * `content.scoped(pack)` is the view that fixes it, and `derive` uses it whenever the
 * document names a pack. The scope includes the packs that pack *requires*, because a
 * dependency is part of what a book is; it does not include siblings.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildContent } from '../engine/packs.js'
import { blankCharacter } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'

/** Two packs, each with a class of the same bare id and its own species. */
const BASE = `
- id: warden
  kind: class
  source: original
  license: CC0-1.0
  name: Warden
  hitDie: 10
  primary: [str]
  proficiencies: { weapons: [simple], armour: [light] }
  levels:
    - level: 1
      nodes: []
- id: basefolk
  kind: species
  source: original
  license: CC0-1.0
  name: Basefolk
`

const OTHER = `
- id: warden
  kind: class
  source: original
  license: CC0-1.0
  name: Warden of the Pale
  hitDie: 8
  primary: [wis]
  proficiencies: { weapons: [simple], armour: [] }
  levels:
    - level: 1
      nodes: []
- id: palefolk
  kind: species
  source: original
  license: CC0-1.0
  name: Palefolk
`

const files = [
  {
    path: 'base/manifest.json',
    text: JSON.stringify({
      id: 'base', name: 'Base', version: '1', ruleset: '5.1', license: 'CC0-1.0',
      requires: [], loadPriority: 0, files: [],
    }),
  },
  { path: 'base/content/entities.yaml', text: BASE },
  {
    path: 'other/manifest.json',
    text: JSON.stringify({
      id: 'other', name: 'Other', version: '1', ruleset: '5.1', license: 'CC0-1.0',
      requires: [], loadPriority: 10, files: [],
    }),
  },
  { path: 'other/content/entities.yaml', text: OTHER },
]

const content = buildContent(files)

test('pack scope: a bare id resolves inside the pack, not by load priority', () => {
  assert.equal(content.get('warden').name, 'Warden of the Pale', 'unscoped: highest priority wins')
  assert.equal(content.scoped('base').get('warden').name, 'Warden', 'scoped: its own pack wins')
  assert.equal(content.scoped('other').get('warden').name, 'Warden of the Pale')
})

test('pack scope: what another pack has is not there at all', () => {
  const base = content.scoped('base')
  assert.equal(base.get('palefolk'), undefined, 'a sibling pack is not a dependency')
  assert.deepEqual(base.list('species').map((e) => e.id), ['basefolk'])
  assert.equal(content.scoped('other').get('basefolk'), undefined)
})

test('pack scope: a namespaced ref outside the scope is refused, not followed', () => {
  const base = content.scoped('base')
  assert.equal(base.get('base:warden').name, 'Warden', 'its own pack, named outright')
  assert.equal(base.get('other:warden'), undefined, 'a pack it does not require')
})

test('pack scope: requires brings a dependency into scope, own pack first', () => {
  const withDep = buildContent([
    ...files,
    {
      path: 'child/manifest.json',
      text: JSON.stringify({
        id: 'child', name: 'Child', version: '1', ruleset: '5.1', license: 'CC0-1.0',
        requires: ['base'], loadPriority: 99, files: [],
      }),
    },
    {
      path: 'child/content/entities.yaml',
      text: `
- id: warden
  kind: class
  source: original
  license: CC0-1.0
  name: Warden of the Child
  hitDie: 12
  primary: [con]
  proficiencies: { armour: [heavy] }
  levels:
    - level: 1
      nodes: []
`,
    },
  ])
  const child = withDep.scoped('child')
  assert.equal(child.get('warden').name, 'Warden of the Child', 'own entity first')
  assert.equal(child.get('basefolk').name, 'Basefolk', 'the dependency is inherited')
  assert.equal(child.get('palefolk'), undefined, 'a sibling of the dependency is not')
})

test('pack scope: a character derives from its own pack and nothing else', () => {
  const doc = blankCharacter(content.scoped('base'), {
    name: 'Scoped',
    packId: 'base',
    classes: [{ classId: 'base:warden', level: 1 }],
    speciesId: 'basefolk',
    abilities: { str: 14, dex: 12, con: 13, int: 10, wis: 10, cha: 8 },
  })
  assert.equal(doc.pack, 'base', 'the document remembers which pack it came from')
  assert.equal(derive(doc, content).hpMax, 10 + 1, 'the Warden d10 and CON +1')

  // The same class id in the other pack is a d8 and a WIS caster. Deriving through
  // the whole content would have to pick one; the document decides.
  const other = { ...doc, pack: 'other', classes: [{ classId: 'other:warden', level: 1 }], species: 'palefolk' }
  assert.equal(derive(other, content).hpMax, 8 + 1)
})

test('pack scope: a document may not name a pack that is not installed', () => {
  const doc = blankCharacter(content.scoped('base'), {
    name: 'Bad',
    packId: 'base',
    classes: [{ classId: 'base:warden', level: 1 }],
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  })
  assert.doesNotThrow(() => validateCharacter(doc, content))
  assert.throws(() => validateCharacter({ ...doc, pack: 'nope' }, content), /pack/)
})

// -------------------------------------------------------- finding the packs at all

test('packs are found by looking, not by a hand-written list', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { scanPackIds, scanPackIdsSync, packsIndexText } = await import('../dev/packs-dir.mjs')

  const root = await mkdtemp(join(tmpdir(), 'packs-'))
  try {
    await mkdir(join(root, 'one'), { recursive: true })
    await writeFile(join(root, 'one', 'manifest.json'), '{"id":"one"}')
    await mkdir(join(root, 'two'), { recursive: true })
    await writeFile(join(root, 'two', 'manifest.json'), '{"id":"two"}')
    // A directory without a manifest is not a pack — and must not break the scan.
    await mkdir(join(root, 'not-a-pack'), { recursive: true })
    await writeFile(join(root, 'index.json'), '{"packs":[]}')

    assert.deepEqual(await scanPackIds(root), ['one', 'two'])
    assert.deepEqual(scanPackIdsSync(root), ['one', 'two'], 'sync and async agree')
    assert.match(packsIndexText(['one', 'two']), /"packs": \[\s*"one",\s*"two"\s*\]/)
    assert.deepEqual(await scanPackIds(join(root, 'missing')), [], 'a missing root is empty, not a throw')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// ------------------------------------------- a pack you own, on your own machine

test('a private pack loads with any licence, and cannot be staged', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { findPrivateSources } = await import('../desktop/stage.mjs')
  // `source: private` is the one provenance that does not have to name a licence the
  // repository may redistribute — it exists for a subclass out of a book somebody
  // bought, played on their own machine.
  const pack = `
- id: lampwright
  kind: class
  source: private
  license: LicenseRef-Proprietary
  name: Lampwright
  hitDie: 8
  primary: [int]
  proficiencies: { weapons: [simple], armour: [light] }
  levels:
    - level: 1
      nodes: []
`
  const withPack = buildContent([...files, {
    path: 'shelf/manifest.json',
    text: JSON.stringify({
      id: 'shelf', name: 'Shelf', version: '1', ruleset: '5.1',
      license: 'LicenseRef-Proprietary', requires: [], loadPriority: 20, files: [],
    }),
  }, { path: 'shelf/content/entities.yaml', text: pack }])
  assert.equal(withPack.get('lampwright').name, 'Lampwright', 'private content loads')

  // …and a staged folder refuses to carry it.
  const dir = await mkdtemp(join(tmpdir(), 'staged-'))
  try {
    await mkdir(join(dir, 'book/content'), { recursive: true })
    await writeFile(join(dir, 'book/content/things.yaml'), pack)
    assert.deepEqual(await findPrivateSources(dir), ['packs/book/content/things.yaml'])
    await writeFile(join(dir, 'book/content/things.yaml'), pack.replace('source: private', 'source: original'))
    assert.deepEqual(await findPrivateSources(dir), [], 'an ordinary source is fine')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('pack scope: a pack extends a class\'s option list without touching the class', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { loadContent } = await import('../dev/load.js')
  const { availableOptions, allNodes } = await import('../engine/choices.js')

  // The real thing: the SRD's Wizard offers its own subclasses through
  // `from: wizard_subclasses`, a list that lives in the SRD pack. A private pack
  // declares a list with the same bare id, extends the SRD one, and adds one entry —
  // no edit to a pack it does not own.
  const root = await mkdtemp(join(tmpdir(), 'shelf-'))
  try {
    await mkdir(join(root, 'shelf/content'), { recursive: true })
    await writeFile(join(root, 'shelf/manifest.json'), JSON.stringify({
      id: 'shelf', name: 'Shelf', version: '1', ruleset: '5.2.1',
      license: 'LicenseRef-Proprietary', requires: ['srd-5.2.1'], loadPriority: 20,
      files: ['content/subclass.yaml', 'content/list.yaml'],
    }))
    await writeFile(join(root, 'shelf/content/subclass.yaml'), `
- id: lamp_guild
  kind: subclass
  source: private
  license: LicenseRef-Proprietary
  name: School of the Lamp
  of: wizard
  levels:
    - level: 3
      nodes: []
`)
    await writeFile(join(root, 'shelf/content/list.yaml'), `
- id: wizard_subclasses
  kind: list
  source: private
  license: LicenseRef-Proprietary
  name: Wizard Subclasses
  extends: srd-5.2.1:wizard_subclasses
  items: [evoker, lamp_guild]
`)

    process.env.PACKS_EXTRA = root
    const content = loadContent(join(import.meta.dirname, '..', 'packs'))
    try {
      const doc = {
        id: 'x', name: 'X', level: 3, pack: 'shelf',
        classes: [{ classId: 'srd-5.2.1:wizard', level: 3 }], picks: {},
      }
      const node = allNodes(doc, content).find((n) => n.kind === 'subclass')
      assert.deepEqual(availableOptions(doc, node, content), ['evoker', 'lamp_guild'],
        'the pack\'s list wins for its own characters')

      const srd = { ...doc, pack: 'srd-5.2.1' }
      const srdNode = allNodes(srd, content).find((n) => n.kind === 'subclass')
      assert.deepEqual(availableOptions(srd, srdNode, content), ['evoker'],
        'and an SRD character is not handed somebody else\'s subclass')
    } finally {
      delete process.env.PACKS_EXTRA
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
