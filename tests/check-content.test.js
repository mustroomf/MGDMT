/**
 * The content checker itself.
 *
 * `dev/check-content.mjs` exists for whoever is importing a book: it turns "the
 * pack is wrong somewhere" into a line naming the file and the key. A tool that
 * reports the wrong thing is worse than no tool, so the three behaviours that
 * matter are pinned here — the real packs are clean, a load error keeps its
 * message, and `--sample` catches the mistakes a load cannot.
 *
 * That last one is the reason the script exists. A misspelled `effects` key does
 * not throw: `absorb()` skips it and pushes a warning onto the Sheet, so the
 * feature loads, renders, and quietly does nothing. Deriving a character is the
 * only way to see it.
 *
 * The fixtures are Sorcerers where they are characters at all, per DESIGN §9.7 —
 * here they are packs, so what matters is that the broken one is broken in the
 * same way a real import breaks.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkContent } from '../dev/check-content.mjs'
import { loadContent } from '../dev/load.js'
import { buildContent } from '../engine/packs.js'
import { join } from 'node:path'
import { readTree } from '../dev/fs-tree.js'

const ROOT = join(import.meta.dirname, '..')

const manifest = (over = {}) => JSON.stringify({
  id: 'imp', name: 'Import', version: '0.1.0', ruleset: '5.2.1',
  license: 'CC-BY-4.0', requires: [], loadPriority: 0, files: ['a.yaml'], ...over,
})

/** A loader that hands back exactly these files, the way `loadContent` would. */
const stub = (yaml, over) => () => buildContent([
  { path: 'imp/manifest.json', text: manifest(over) },
  { path: 'imp/a.yaml', text: yaml },
])

const provenance = 'source: original\nlicense: MIT\n'

test('check: the shipped packs load and every class derives without a warning', async () => {
  const report = await checkContent({ load: loadContent, sample: true })

  assert.equal(report.ok, true, report.warnings.join('; '))
  assert.equal(report.error, null)
  assert.equal(report.packs[0].id, 'srd-5.2.1')

  // A tripwire, not a target: if a pack change moves these, the change is deliberate
  // or it is a bug, and either way somebody has to say which. Everything else about
  // the pack's size is answered by running the checker (`docs/content/IMPORTING.md` §12).
  assert.equal(report.entityCount, 1028) // b88 deleted eleven 5.1 entities; b91 merged two Flame Tongues into one
  assert.equal(report.byKind.class, 12)
  assert.equal(report.byKind.spell, 339)
  assert.equal(report.byKind.item, 324) // b91: one Flame Tongue, not two
  // b83 removed the 5.1 relics: two deprecated subclasses, their maneuver list and 32 maneuvers.
  assert.equal(report.byKind.subclass, 12)
  assert.equal(report.byKind.maneuver, undefined, 'no 5.1 maneuvers ship')

  const bad = report.samples.filter((s) => s.warnings > 0 || s.error)
  assert.deepEqual(bad, [], 'a class derives with warnings')
  assert.equal(report.warnings.length, 0)
})

test('check: a load error keeps the loader’s own message and the file it came from', async () => {
  const report = await checkContent({
    load: stub(`id: c\nkind: class\n${provenance}levels:\n  - level: 1\n    nodes:\n      - id: c.l1\n        kind: pick\n`),
  })

  assert.equal(report.ok, false)
  assert.equal(report.error.name, 'ContentError')
  assert.match(report.error.message, /unknown kind 'pick'/)
  assert.match(report.error.message, /\(at imp\/a\.yaml\)/)
  assert.equal(report.entityCount, 0, 'nothing is reported as loaded when the load failed')
})

test('check: a missing source is the first thing an importer hits', async () => {
  const report = await checkContent({ load: stub('id: c\nkind: class\nname: C\n') })

  assert.equal(report.ok, false)
  assert.match(report.error.message, /provenance rejected/)
  assert.match(report.error.message, /allowlist is srd-5\.2\.1, srd-5\.1, original, fixture/)
})

test('check: a misspelled effect key loads fine and only --sample finds it', async () => {
  const yaml = `id: impclass
kind: class
name: Imported
hitDie: 8
${provenance}saves: [dex, cha]
levels:
  - level: 1
    nodes:
      - id: imp.l1
        kind: feature
        label: Thing
        effects:
          armorClass: 5
`
  const load = stub(yaml)

  const quiet = await checkContent({ load })
  assert.equal(quiet.ok, true, 'a load cannot see this mistake — that is the point')

  const sampled = await checkContent({ load, sample: true })
  assert.equal(sampled.ok, false)
  assert.match(sampled.warnings[0], /impclass @3: node 'imp\.l1' declares an effect key 'armorClass'/)
})

test('check: a typo in a `from` filter is reported, not ignored in silence', async () => {
  // `school` is not a filter `matchesFilter` knows, so it is ignored at runtime: the picker
  // offers every skill instead of the three the book names. That used to be the quietest
  // failure in the format — a pack author's filter simply did nothing, and looked like it
  // worked. The loader names it now, on the same channel as an unknown field.
  const report = await checkContent({
    load: stub(`id: impclass
kind: class
name: Imported
hitDie: 8
${provenance}saves: [dex, cha]
levels:
  - level: 1
    nodes:
      - id: imp.l1
        kind: choice
        from: { category: skill, school: abjuration }
        count: 1
`),
    sample: true,
  })

  // `ok` is false because `ok` means "clean"; the pack still loaded, and `error` is the
  // fatal channel. That is the same contract as an unknown field (b82).
  assert.equal(report.error, null, 'a warning, not a refusal: the pack loads and can be played')
  assert.equal(report.packs.length, 1, 'the pack is in the report')
  assert.match(
    report.warnings.join('\n'),
    /imp\.l1.*filters on 'school', which no filter reads/s,
    'the warning names the node and the key',
  )
  assert.match(report.warnings.join('\n'), /imp\/a\.yaml/, 'and the file it came from')
})

// ------------------------------------------------- D1: the manifest is generated

/**
 * `manifest.files` was a hand-kept list of a directory, and missing an entry meant
 * the file **did not exist** while nothing said so (`docs/content/IMPORTING.md` §11.2). D1
 * generates it instead — `dev/manifest.mjs <pack-dir>` — and teaches this checker to
 * report both directions of the mismatch, because a silent omission is the whole
 * problem (`room/IMPORT-EASE.md`, D1).
 */
test('check: a content file the manifest does not name is reported, not ignored', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { inspectManifest } = await import('../dev/manifest.mjs')

  const root = await mkdtemp(join(tmpdir(), 'manifest-'))
  try {
    await mkdir(join(root, 'book/content'), { recursive: true })
    await writeFile(join(root, 'book/manifest.json'), JSON.stringify({
      id: 'book', name: 'Book', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
      requires: [], loadPriority: 0, files: ['content/a.yaml', 'content/gone.yaml'],
    }))
    await writeFile(join(root, 'book/content/a.yaml'), 'id: a\nkind: item\nname: A\n')
    await writeFile(join(root, 'book/content/b.yaml'), 'id: b\nkind: item\nname: B\n')

    const report = await inspectManifest(join(root, 'book'))
    assert.deepEqual(report.unlisted, ['content/b.yaml'], 'b.yaml exists and nobody named it')
    assert.deepEqual(report.missing, ['content/gone.yaml'], 'gone.yaml is listed and absent')
    assert.equal(report.ok, false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('check: generating a manifest lists the directory, sorted, and is a no-op on the SRD', async () => {
  const { mkdtemp, mkdir, writeFile, readFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { writeManifest, manifestFiles } = await import('../dev/manifest.mjs')

  const root = await mkdtemp(join(tmpdir(), 'manifest-'))
  try {
    await mkdir(join(root, 'book/content'), { recursive: true })
    await writeFile(join(root, 'book/manifest.json'), JSON.stringify({
      id: 'book', name: 'Book', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
      requires: [], loadPriority: 0, files: [],
    }, null, 2) + '\n')
    await writeFile(join(root, 'book/content/z.yaml'), 'id: z\n')
    await writeFile(join(root, 'book/content/a.yaml'), 'id: a\n')
    await mkdir(join(root, 'book/content/nested'), { recursive: true })
    await writeFile(join(root, 'book/content/nested/m.yaml'), 'id: m\n')

    const files = await writeManifest(join(root, 'book'))
    assert.deepEqual(files, ['content/a.yaml', 'content/nested/m.yaml', 'content/z.yaml'],
      'sorted, recursive, and only YAML')
    const manifest = JSON.parse(await readFile(join(root, 'book/manifest.json'), 'utf8'))
    assert.deepEqual(manifest.files, files)
    assert.equal(manifest.id, 'book', 'everything else in the manifest is left alone')

    // The shipped pack is already correct: same set, and regenerating it changes no
    // byte. Order is the author's, not the scanner's — a hand-curated grouping
    // (classes, then lists, then spell tables) survives the tool.
    const srd = join(import.meta.dirname, '..', 'packs', 'srd-5.2.1')
    // Line endings are not content: a Windows checkout with core.autocrlf=true hands
    // this file CRLF, while writeManifest writes LF. Compare the bytes that matter.
    const normalise = (text) => text.replace(/\r\n/g, '\n')
    const before = await readFile(join(srd, 'manifest.json'), 'utf8')
    const declared = JSON.parse(before).files
    assert.deepEqual([...(await manifestFiles(srd))].sort(), [...declared].sort(),
      'the list on disk is the list found, in whatever order the author chose')
    await writeManifest(srd)
    assert.equal(normalise(await readFile(join(srd, 'manifest.json'), 'utf8')), normalise(before),
      'regenerating is a no-op (line endings aside)')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

/**
 * The repo root has to carry `packs/index.json`, and it has to be true.
 *
 * The exe is a file server for the folder beside it, so the clone-and-double-click path
 * in `README.md` (and the copy in `docs/DESKTOP.md`) needs that file to exist on disk:
 * a browser cannot enumerate a folder, and the exe cannot either. `c21377d` removed it —
 * correctly, it was a hand-maintained list — and nothing generated it at the root, so
 * every clone since b73 booted to "404 Not Found — packs/index.json" (ported by the
 * porter, confirmed here).
 *
 * It is generated now (`dev/packs-index.mjs`) and this test is what keeps it generated:
 * add a pack and forget to run it, and the mismatch fails here instead of in a window.
 */
test('check: packs/index.json at the root lists exactly the installed packs', async () => {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { scanPackIds } = await import('../dev/packs-dir.mjs')

  const root = join(import.meta.dirname, '..')
  const found = (await scanPackIds(join(root, 'packs'))).sort()

  let committed
  try {
    committed = JSON.parse(await readFile(join(root, 'packs', 'index.json'), 'utf8')).packs
  } catch (err) {
    assert.fail(`packs/index.json is missing from the repo root (${err.code}) — the exe `
      + 'that serves a clone cannot boot without it. Run: node dev/packs-index.mjs')
  }
  assert.deepEqual([...committed].sort(), found,
    'regenerate with: node dev/packs-index.mjs')
})

// ------------------------------------------------ a misspelled field is a warning

/**
 * The operator's ask (2026-11-28): a field the entity is not supposed to have should not
 * fail a boot and should not vanish — it belongs with the other warnings, visible in the
 * Library tab. `ration: rare` used to load perfectly: the value was preserved as an extra
 * key, the item silently had no rarity, and nothing anywhere said so.
 *
 * A warning, never an error: unknown keys are preserved on purpose so a pack can carry
 * fields a future version will read. `x-` / `x_` marks one as deliberate and silences it.
 */
test('check: a field the entity does not declare is reported, and the entity still loads', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const manifest = JSON.stringify({
    id: 'imp', name: 'Import', version: '0.1.0', ruleset: '5.2.1',
    license: 'CC-BY-4.0', requires: [], loadPriority: 0, files: ['a.yaml'],
  })
  const load = (yaml) => buildContent([
    { path: 'imp/manifest.json', text: manifest },
    { path: 'imp/a.yaml', text: yaml },
  ])

  const content = load(`
- id: odd_ring
  kind: item
  source: original
  license: CC0-1.0
  name: Odd Ring
  type: ring
  slot: [ring1]
  ration: rare
  x_note: a deliberate extension
`)
  const ring = content.get('odd_ring')
  assert.equal(ring.ration, 'rare', 'the key is kept, not deleted')

  const warnings = content.warnings
  assert.equal(warnings.length, 1, `one warning, and the x_ key is exempt: ${warnings.join(' | ')}`)
  assert.match(warnings[0], /odd_ring/, 'the entity is named')
  assert.match(warnings[0], /ration/, 'the field is named')
  assert.match(warnings[0], /item/, 'and the kind, so the reader knows which table to look in')

  // A field that belongs to another kind is just as wrong as a misspelling.
  const wrongKind = load(`
- id: odd_spell
  kind: spell
  source: original
  license: CC0-1.0
  name: Odd Spell
  level: 1
  school: evocation
  classes: [wizard]
  castingTime: { value: 1, unit: action }
  range: { kind: ranged, feet: 60 }
  components: { v: true }
  duration: { kind: instantaneous }
  rarity: rare
`)
  assert.ok(wrongKind.warnings.some((w) => /rarity/.test(w)), wrongKind.warnings.join(' | '))
})

test('check: the checker reports an unknown field, and the shipped pack has none', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const stubWarned = () => buildContent([
    { path: 'imp/manifest.json', text: JSON.stringify({
      id: 'imp', name: 'I', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
      requires: [], loadPriority: 0, files: ['a.yaml'],
    }) },
    { path: 'imp/a.yaml', text: 'id: x\nkind: item\nsource: original\nlicense: CC0-1.0\nname: X\n'
      + 'type: ring\nslot: [ring1]\nration: rare\n' },
  ])

  const report = await checkContent({ load: stubWarned })
  assert.equal(report.ok, false, 'a warning fails the gate')
  assert.ok(report.warnings.some((w) => /ration/.test(w)), report.warnings.join(' | '))

  // The authority: every field the shipped pack declares is one the engine knows.
  const shipped = await checkContent({ load: loadContent })
  assert.deepEqual(shipped.warnings, [], 'the SRD pack declares no unknown field')
})

/**
 * Values that are references, not words.
 *
 * The operator's own novice pack declared `feat: feat_tough`, an id no pack has ever printed,
 * and `proficiencies.tools: ["Carpenter's Tools"]` (tool ids are
 * `carpenters_tools`). Both loaded silently, both did nothing. The b82 field check cannot see
 * these — the *field* was spelled correctly; the *value* was not a thing.
 *
 * A warning, not an error, like the field check: the pack still loads, and the Library tab says
 * what is wrong before a player wonders why their Farmer has no feat.
 */
test('check: a reference that resolves to nothing is reported, and so is a display name', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const content = buildContent([
    {
      path: 'imp/manifest.json',
      text: JSON.stringify({
        id: 'imp', name: 'Import', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
        requires: ['srd-5.2.1'], loadPriority: 10, files: ['content/bg.yaml'],
      }),
    },
    {
      path: 'imp/content/bg.yaml',
      text: `
- id: origin_farmer
  kind: background
  source: original
  license: CC0-1.0
  name: Farmer
  description: You grew up close to the land.
  feat: feat_tough
  effects:
    skills: [animal_handling]
    proficiencies:
      tools: ["Carpenter's Tools"]
`,
    },
    ...(await readTree(join(ROOT, 'packs'))).filter((f) => f.path.startsWith('srd-5.2.1/')),
  ])

  const warnings = content.warnings.join('\n')
  assert.match(warnings, /origin_farmer/, 'the entity is named')
  assert.match(warnings, /feat_tough/, 'the dangling feat is named')
  assert.match(warnings, /Carpenter's Tools|Carpenter/, 'and the tool written as a display name')
})

/**
 * Two more places a value can name nothing.
 *
 * The porter's list: `alwaysPrepared` ids (Oath of Glory's `yolandes_regal_presence` resolves to
 * nothing, so the spell simply never appears) and `kind: list` items. Both loaded silently, and the
 * b85 value pass covered only `feat:` and proficiency ids.
 */
test('check: an alwaysPrepared id and a list item that resolve to nothing are reported', async () => {
  const content = buildContent([
    {
      path: 'sub/manifest.json',
      text: JSON.stringify({
        id: 'sub', name: 'Sub', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
        requires: ['srd-5.2.1'], loadPriority: 10, files: ['content/glory.yaml'],
      }),
    },
    {
      path: 'sub/content/glory.yaml',
      text: `
- id: oath_glory
  kind: subclass
  of: paladin
  source: original
  license: CC0-1.0
  name: Oath of Glory
  description: You and your companions are the stuff of legend.
  alwaysPrepared:
    3: [enhance_ability, guiding_bolt]
    5: [yolandes_regal_presence]

- id: glory_list
  kind: list
  source: original
  license: CC0-1.0
  name: Glory spells
  items: [bless, cure_wounds, also_not_a_spell]
`,
    },
    ...(await readTree(join(ROOT, 'packs'))).filter((f) => f.path.startsWith('srd-5.2.1/')),
  ])

  const warnings = content.warnings.join('\n')
  assert.match(warnings, /yolandes_regal_presence/, 'the alwaysPrepared id is named')
  assert.match(warnings, /also_not_a_spell/, 'and the list item')
  assert.doesNotMatch(warnings, /'bless'|'cure_wounds'/, 'a real spell is not reported')
})

/**
 * `--sample` must derive every subclass, not just every class.
 *
 * A subclass that loads but never reaches a sheet is invisible to a checker that only derives
 * classes — the Arcane Trickster's casting block was never derived once, which is how a shared
 * spell list survived (b85). So the sampler picks each subclass in turn and asks the sheet whether
 * the class actually became a caster when the subclass says it should.
 */
test('check: --sample derives every subclass, not just every class', async () => {
  const { checkContent } = await import('../dev/check-content.mjs')

  const files = [
    {
      path: 'sub/manifest.json',
      text: JSON.stringify({
        id: 'sub', name: 'Sub', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
        requires: ['srd-5.2.1'], loadPriority: 10, files: ['content/broken.yaml'],
      }),
    },
    {
      // A subclass whose casting block names an ability that does not exist. A class-only sampler
      // never opens it, so the pack looks clean; a subclass sampler derives it and the failure is
      // named. (The Arcane Trickster survived exactly this way: loaded, never derived.)
      path: 'sub/content/broken.yaml',
      text: `
- id: broken_trickster
  kind: subclass
  of: rogue
  source: original
  license: CC0-1.0
  name: Broken Trickster
  description: Casts with luck.
  casting:
    progression: third
    ability: luck
    prepares: level
    from: wizard
    slots: { 3: { 1: 1 } }
    prepared: { 3: 1 }
  levels:
    - level: 3
      nodes: []
`,
    },
    ...(await readTree(join(ROOT, 'packs'))).filter((f) => f.path.startsWith('srd-5.2.1/')),
  ]

  const report = await checkContent({ sample: true, level: 3, load: () => buildContent(files) })

  const derived = report.samples.filter((sample) => sample.subclassId)
  assert.ok(derived.length >= 12, `subclasses were derived: ${derived.length}`)
  assert.ok(derived.some((sample) => sample.subclassId === 'broken_trickster'),
    'including the pack’s own')
  assert.match(report.warnings.join('\n'), /broken_trickster @3: derive failed/,
    'and a broken subclass is reported against itself, not against the class')
})
