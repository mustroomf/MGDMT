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

// ---------------------------------------------------------------- D2 (room brief)

/**
 * `subclass_thief.yaml` has said `of: rogue` since the day it landed, and **no code
 * read it**: the only way a subclass reached a player was the owning class's
 * `list_rogue_subclasses`, a file in the pack that owns the class. So a third-party
 * archetype loaded, validated, and was offered to nobody — a porter's job turned into
 * logic work in a pack they do not own (`room/IMPORT-EASE.md`, D2).
 *
 * `of:` is a declaration now. A subclass is offered on its class's node whether or not
 * the curated list names it, and the curated list still comes first.
 */
test('a subclass declares its class, and is offered without editing the pack that owns it', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { loadContent } = await import('../dev/load.js')
  const { availableOptions, allNodes } = await import('../engine/choices.js')

  const root = await mkdtemp(join(tmpdir(), 'probe-'))
  const packs = join(import.meta.dirname, '..', 'packs')
  const rogueDoc = {
    id: 'r', name: 'R', level: 3,
    classes: [{ classId: 'srd-5.2.1:rogue', level: 3 }], picks: {},
  }
  const offered = (content) => {
    const node = allNodes(rogueDoc, content).find((n) => n.id === 'rogue.l3.subclass')
    return availableOptions(rogueDoc, node, content)
  }

  try {
    // 1. without the probe pack, the picker is exactly what the pack curated
    delete process.env.PACKS_EXTRA
    assert.deepEqual(offered(loadContent(packs)), ['thief'], 'the SRD rogue offers its one archetype')

    await mkdir(join(root, 'probe/content'), { recursive: true })
    await writeFile(join(root, 'probe/manifest.json'), JSON.stringify({
      id: 'probe', name: 'Probe', version: '0.1.0', ruleset: '5.2.1',
      license: 'CC0-1.0', requires: ['srd-5.2.1'], loadPriority: 30,
      files: ['content/subclass_probe.yaml'],
    }))
    await writeFile(join(root, 'probe/content/subclass_probe.yaml'), `
- id: probe_sub
  kind: subclass
  source: original
  license: CC0-1.0
  name: Probe Archetype
  of: rogue
  levels:
    - level: 3
      nodes: []
`)
    // 2. the probe names the rogue and nothing in the SRD pack changed
    process.env.PACKS_EXTRA = root
    const withProbe = loadContent(packs)
    assert.deepEqual(offered(withProbe), ['thief', 'probe_sub'],
      'curated first, then everything that declares this class')

    // 3. and it is offered on the rogue only — a Fighter does not inherit it
    const fighterDoc = { ...rogueDoc, classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }] }
    const fighterNode = allNodes(fighterDoc, withProbe).find((n) => n.id === 'fighter.l3.subclass')
    const fighterOptions = availableOptions(fighterDoc, fighterNode, withProbe)
    assert.equal(fighterOptions.includes('probe_sub'), false, 'of: rogue is not of: fighter')
    assert.ok(fighterOptions.length >= 1, 'and the fighter still has its own')
  } finally {
    delete process.env.PACKS_EXTRA
    await rm(root, { recursive: true, force: true })
  }
})

test('D2 does not resurrect a deprecated subclass, and offers each live one once', async () => {
  const { loadContent } = await import('../dev/load.js')
  const { availableOptions, allNodes } = await import('../engine/choices.js')
  const { join } = await import('node:path')
  const content = loadContent(join(import.meta.dirname, '..', 'packs'))

  // b83 removed the 5.1 relics (Battle Master, Eldritch Knight) — they were `deprecated: true`,
  // never offered, and they held node ids a 2024 pack needs. Every subclass the pack ships is
  // live now, and the `of:` union must still offer each one exactly once.
  const all = content.list('subclass', { includeDeprecated: true })
  const live = content.list('subclass')
  assert.equal(all.length, 12, 'twelve files, all current')
  assert.equal(live.length, 12)

  const offered = []
  for (const def of content.list('class')) {
    const doc = { id: 'x', name: 'X', level: 20, classes: [{ classId: def.$id, level: 20 }], picks: {} }
    const node = allNodes(doc, content).find((n) => n.kind === 'subclass')
    if (!node) continue
    const options = availableOptions(doc, node, content)
    assert.equal(new Set(options).size, options.length, `${def.id} offers no duplicate`)
    offered.push(...options)
    for (const id of options) {
      const sub = content.get(id)
      assert.equal(sub?.kind, 'subclass', `${def.id}: '${id}' resolves to a subclass`)
      assert.equal(sub.deprecated ?? false, false, `${def.id}: '${id}' is not offered while retired`)
      assert.equal(String(sub.of), def.id, `${def.id}: '${id}' declares this class`)
    }
  }
  assert.equal(offered.length, 12, 'every live subclass is offered, and once')
})

/**
 * `source: private` skips the licence check — and, until this test, **everything after
 * it**: `$id`, `$where`, rarity validation, the casting check. Every private entity
 * landed in the registry under the key `pack:undefined`, so the second entity in a file
 * silently replaced the first, and any subclass with a node died on "duplicate choice
 * node id … defined in 'undefined'". A private pack with exactly one entity and no nodes
 * — the shape the b74/b75 tests used — could not show it.
 */
test('a private pack keeps its ids: several entities, a node and the same validation', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { loadContent } = await import('../dev/load.js')
  const { availableOptions, allNodes } = await import('../engine/choices.js')

  const root = await mkdtemp(join(tmpdir(), 'shelf-'))
  try {
    await mkdir(join(root, 'shelf/content'), { recursive: true })
    await writeFile(join(root, 'shelf/manifest.json'), JSON.stringify({
      id: 'shelf', name: 'Shelf', version: '1', ruleset: '5.2.1',
      license: 'LicenseRef-Proprietary', requires: ['srd-5.2.1'], loadPriority: 20,
      files: ['content/things.yaml'],
    }))
    await writeFile(join(root, 'shelf/content/things.yaml'), `
- id: shelf_blade
  kind: item
  source: private
  license: LicenseRef-Proprietary
  name: Shelf Blade
  type: weapon
  slot: main_hand
  rarity: rare
- id: shelf_class_feature
  kind: feature
  source: private
  license: LicenseRef-Proprietary
  name: Shelf Feature
  description: A feature nobody but this shelf has.
- id: shelf_rogue
  kind: subclass
  source: private
  license: LicenseRef-Proprietary
  name: Shelf Rogue
  of: rogue
  levels:
    - level: 3
      nodes:
        - id: shelf_rogue.l3.feature
          kind: feature
          ref: shelf_class_feature
`)

    process.env.PACKS_EXTRA = root
    const content = loadContent(join(import.meta.dirname, '..', 'packs'))
    try {
      const shelf = content.scoped('shelf')
      // Three entities in one file, three ids, no collision.
      assert.equal(shelf.get('shelf_blade')?.name, 'Shelf Blade')
      assert.equal(shelf.get('shelf_class_feature')?.name, 'Shelf Feature')
      assert.equal(shelf.get('shelf_rogue')?.name, 'Shelf Rogue')
      assert.equal(shelf.get('shelf_blade').$id, 'shelf:shelf_blade', 'the id is the namespaced one')

      // The node was indexed under the subclass, so a Rogue character sees the file.
      const doc = {
        id: 'x', name: 'X', level: 3, pack: 'shelf',
        classes: [{ classId: 'srd-5.2.1:rogue', level: 3 }], picks: {},
      }
      const node = allNodes(doc, content).find((n) => n.kind === 'subclass')
      assert.ok(availableOptions(doc, node, content).includes('shelf_rogue'))

      // And the checks that follow the licence check still run for private content.
      await writeFile(join(root, 'shelf/content/bad.yaml'), `
- id: bad_item
  kind: item
  source: private
  license: LicenseRef-Proprietary
  name: Bad Item
  type: gear
  rarity: mythic
`)
      await writeFile(join(root, 'shelf/manifest.json'), JSON.stringify({
        id: 'shelf', name: 'Shelf', version: '1', ruleset: '5.2.1',
        license: 'LicenseRef-Proprietary', requires: ['srd-5.2.1'], loadPriority: 20,
        files: ['content/things.yaml', 'content/bad.yaml'],
      }))
      assert.throws(() => loadContent(join(import.meta.dirname, '..', 'packs')), /rarity/)
    } finally {
      delete process.env.PACKS_EXTRA
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

/**
 * The naming convention for two editions of one class.
 *
 * Operator's ruling (2026-11-28): the pack that declares the baseline ruleset owns the plain
 * class ids, and a pack for an earlier edition puts the year on the class **and on every node
 * id** — `fighter2014`, `fighter2014.l1.skills`. Node ids are global and permanent, so without a
 * suffix the second pack either collides or, worse, silently redefines a save key that already
 * means something.
 *
 * The loader cannot invent the name for you, but it can say what to do — the error is the only
 * place a porter meets this rule, so it has to carry it.
 */
test('node ids: two editions of one class collide, and the error names the convention', async () => {
  const { buildContent } = await import('../engine/packs.js')

  const classFile = (id) => `
- id: ${id}
  kind: class
  source: fixture
  license: CC0-1.0
  name: Fighter
  hitDie: 10
  levels:
    - level: 1
      nodes:
        - { id: ${id}.l1.skills, kind: grant, skills: { count: 1, from: [athletics] } }
`
  const pack = (id, text) => [
    { path: `${id}/manifest.json`, text: JSON.stringify({
      id, name: id, version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
      requires: [], loadPriority: 0, files: ['content/class.yaml'],
    }) },
    { path: `${id}/content/class.yaml`, text },
  ]

  // Same class id, same node ids: refused, and the message is where the rule lives.
  const clash = () => buildContent([
    ...pack('a', classFile('fighter')),
    ...pack('b', classFile('fighter')),
  ])
  assert.throws(clash, (err) => {
    assert.match(err.message, /duplicate choice node id 'fighter\.l1\.skills'/)
    assert.match(err.message, /fighter2014/, 'the error carries the convention, not just the clash')
    assert.match(err.message, /§6\.1/, 'and points at the section that explains it')
    return true
  })

  // With the year on the class and the nodes, both editions coexist.
  const both = buildContent([
    ...pack('a', classFile('fighter')),
    ...pack('b', classFile('fighter2014')),
  ])
  assert.ok(both.get('fighter'), 'the baseline keeps the plain name')
  assert.ok(both.get('fighter2014'), 'the older edition carries the year')
  assert.deepEqual(both.warnings, [], both.warnings.join('\n'))
})

/**
 * An open list grows; a closed one does not.
 *
 * `fighter.l1.fighting_style` draws from `fighting_styles` — four curated ids. A ported style
 * therefore loaded, validated and was offered to nobody (the porter's ten 2024 styles). A list now
 * opts in with `open: true`, and only then does another pack's member of that kind join it.
 *
 * Opt-in rather than automatic, because most lists are a *subset* of a kind: `epic_boons` names
 * eleven feats, and growing that list by kind would drop all 19 SRD feats into an epic-boon picker.
 */
test('packs: an open list accepts a pack’s styles, a closed one keeps its members', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const { readTree } = await import('../dev/fs-tree.js')
  const { join } = await import('node:path')

  const files = [
    {
      path: 'st/manifest.json',
      text: JSON.stringify({
        id: 'st', name: 'St', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
        requires: ['srd-5.2.1'], loadPriority: 10, files: ['content/s.yaml', 'content/closed.yaml'],
      }),
    },
    {
      path: 'st/content/s.yaml',
      text: `
- id: blind_fighting_2024
  kind: style
  source: original
  license: CC0-1.0
  name: Blind Fighting
  description: You have Blindsight.
- id: closed_styles
  kind: list
  source: original
  license: CC0-1.0
  name: Closed styles
  items: [archery]
`,
    },
    ...(await readTree(join(import.meta.dirname, '..', 'packs'))).filter((f) => f.path.startsWith('srd-5.2.1/')),
  ]
  const content = buildContent(files)

  const open = content.optionsFor({ id: 'fighter.l1.fighting_style', from: 'fighting_styles' })
  assert.ok(open.includes('blind_fighting_2024'), `the pack’s style is offered: ${open.join(', ')}`)
  assert.ok(!open.includes('duelist'), 'and the 5.1 Dueling style is not in the pack')
  assert.equal(content.get('srd-5.2.1:duelist'), undefined, 'removed, not filtered out of the picker')
  assert.equal(content.get('srd-5.2.1:protection'), undefined)

  const closed = content.optionsFor({ id: 'x', from: 'closed_styles' })
  assert.deepEqual(closed, ['archery'], 'a list without `open: true` is exactly its members')
})
