/**
 * The reference's examples are executed, not trusted.
 *
 * §9 said `speeds:` worked while §15 said there were no per-mode speeds, and both sat in one
 * file for three builds. Prose cannot be checked for that; code can. Every fenced YAML block in
 * the reference marked `<!-- loads -->` is one or more **complete entities**, and this test
 * loads them in a scratch pack: a changed schema or a typo in a doc example fails here, not in
 * a porter's afternoon.
 *
 * Blocks without the marker are fragments (a `nodes:` list, a `from:` value) and are skipped —
 * they cannot stand alone, and pretending otherwise would mean inventing a context for them.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const REF = join(ROOT, 'docs', 'content', 'REF-PACK-FORMAT.md')

test('docs: every example the reference marks as loadable, loads', async () => {
  const text = await readFile(REF, 'utf8')
  const marked = [...text.matchAll(/<!-- loads -->\s*```yaml\n([\s\S]*?)```/g)].map((m) => m[1])
  assert.ok(marked.length >= 4, `found the marked examples (${marked.length})`)

  const { buildContent } = await import('../engine/packs.js')
  const { readFile: read } = await import('node:fs/promises')

  // The examples assume the SRD is installed — `extends: longsword` is how a book adds a magic
  // weapon — so the scratch pack requires it and the real pack travels with it.
  const srdDir = join(ROOT, 'packs', 'srd-5.2.1')
  const srdManifest = JSON.parse(await read(join(srdDir, 'manifest.json'), 'utf8'))
  const srdFiles = [
    { path: 'srd-5.2.1/manifest.json', text: JSON.stringify(srdManifest) },
    ...await Promise.all(srdManifest.files.map(async (rel) => ({
      path: `srd-5.2.1/${rel}`, text: await read(join(srdDir, rel), 'utf8'),
    }))),
  ]
  const manifest = {
    id: 'doc', name: 'Doc examples', version: '0.1.0', ruleset: '5.2.1',
    license: 'CC0-1.0', requires: ['srd-5.2.1'], loadPriority: 10, files: [],
  }

  const problems = []
  marked.forEach((yaml, index) => {
    const file = `content/example_${index}.yaml`
    const files = [
      ...srdFiles,
      { path: 'doc/manifest.json', text: JSON.stringify({ ...manifest, files: [file] }) },
      { path: `doc/${file}`, text: yaml },
    ]
    try {
      const content = buildContent(files)
      for (const warning of content.warnings) problems.push(`example ${index}: ${warning}`)
    } catch (err) {
      problems.push(`example ${index} does not load: ${err.message}`)
    }
  })

  assert.deepEqual(problems, [], problems.join('\n'))
})

/**
 * The guide's complete pack is loaded too, not just described.
 *
 * `IMPORTING.md` §13 calls itself "four files, verbatim, checked with
 * `node dev/check-content.mjs --sample`" — but nothing in the suite loaded it, so a schema
 * change would leave the guide's one end-to-end example broken while every test stayed green.
 * A guide's promise is only worth the check behind it.
 */
test('docs: the guide\'s complete example pack loads, exactly as printed', async () => {
  const text = await readFile(join(ROOT, 'docs', 'content', 'IMPORTING.md'), 'utf8')
  const labelled = [...text.matchAll(/`(packs\/[^`]+|content\/[^`]+\.yaml)`\s*\n\s*```(json|yaml)\n([\s\S]*?)```/g)]
  assert.ok(labelled.length >= 5, `found the guide's files (${labelled.length})`)

  const manifest = labelled.find((m) => m[2] === 'json')
  const parsed = JSON.parse(manifest[3])
  const packId = parsed.id
  const files = [
    { path: `${packId}/manifest.json`, text: manifest[3] },
    ...labelled.filter((m) => m[2] === 'yaml').map((m) => ({
      path: `${packId}/${m[1].split('/').pop()}`, text: m[3],
    })),
  ]

  // The guide's manifest names `content/…` paths; the blocks are labelled by filename alone.
  const declared = parsed.files
  for (const rel of declared) {
    const name = rel.split('/').pop()
    assert.ok(files.some((f) => f.path.endsWith(name)), `the guide prints no block for ${rel}`)
  }

  const { buildContent } = await import('../engine/packs.js')
  const { readFile: read } = await import('node:fs/promises')
  const srdDir = join(ROOT, 'packs', 'srd-5.2.1')
  const srdManifest = JSON.parse(await read(join(srdDir, 'manifest.json'), 'utf8'))
  const srdFiles = [
    { path: 'srd-5.2.1/manifest.json', text: JSON.stringify(srdManifest) },
    ...await Promise.all(srdManifest.files.map(async (rel) => ({
      path: `srd-5.2.1/${rel}`, text: await read(join(srdDir, rel), 'utf8'),
    }))),
  ]

  // Files must be at the paths the manifest names, so rebuild with explicit names.
  const byName = new Map(files.map((f) => [f.path.split('/').pop(), f.text]))
  const packFiles = [
    { path: `${packId}/manifest.json`, text: manifest[3] },
    ...declared.map((rel) => ({ path: `${packId}/${rel}`, text: byName.get(rel.split('/').pop()) })),
  ]

  const content = buildContent([...srdFiles, ...packFiles])
  assert.deepEqual(content.warnings, [], content.warnings.join('\n'))
  assert.ok(content.get(`${packId}:lantern_glimmer`), 'the guide\'s first spell is in the pack')
})
