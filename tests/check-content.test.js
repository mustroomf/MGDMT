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

test('check: the shipped packs load and every class derives without a warning', () => {
  const report = checkContent({ load: loadContent, sample: true })

  assert.equal(report.ok, true, report.warnings.join('; '))
  assert.equal(report.error, null)
  assert.equal(report.packs[0].id, 'srd-5.2.1')

  // A tripwire, not a target: if a pack change moves these, the change is deliberate
  // or it is a bug, and either way somebody has to say which. Everything else about
  // the pack's size is answered by running the checker (`docs/IMPORTING.md` §12).
  assert.equal(report.entityCount, 795)
  assert.equal(report.byKind.class, 12)
  assert.equal(report.byKind.spell, 339)
  assert.equal(report.byKind.item, 61)

  const bad = report.samples.filter((s) => s.warnings > 0 || s.error)
  assert.deepEqual(bad, [], 'a class derives with warnings')
  assert.equal(report.warnings.length, 0)
})

test('check: a load error keeps the loader’s own message and the file it came from', () => {
  const report = checkContent({
    load: stub(`id: c\nkind: class\n${provenance}levels:\n  - level: 1\n    nodes:\n      - id: c.l1\n        kind: pick\n`),
  })

  assert.equal(report.ok, false)
  assert.equal(report.error.name, 'ContentError')
  assert.match(report.error.message, /unknown kind 'pick'/)
  assert.match(report.error.message, /\(at imp\/a\.yaml\)/)
  assert.equal(report.entityCount, 0, 'nothing is reported as loaded when the load failed')
})

test('check: a missing source is the first thing an importer hits', () => {
  const report = checkContent({ load: stub('id: c\nkind: class\nname: C\n') })

  assert.equal(report.ok, false)
  assert.match(report.error.message, /provenance rejected/)
  assert.match(report.error.message, /allowlist is srd-5\.2\.1, srd-5\.1, original, fixture/)
})

test('check: a misspelled effect key loads fine and only --sample finds it', () => {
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

  const quiet = checkContent({ load })
  assert.equal(quiet.ok, true, 'a load cannot see this mistake — that is the point')

  const sampled = checkContent({ load, sample: true })
  assert.equal(sampled.ok, false)
  assert.match(sampled.warnings[0], /impclass @3: node 'imp\.l1' declares an effect key 'armorClass'/)
})

test('check: a typo in a `from` filter is silent at load and at derive', () => {
  // `school` is not a filter `matchesFilter` knows, so it is ignored: the picker
  // offers every skill instead of the three the book names. Nothing anywhere
  // reports it, which is why the doc lists the filters exhaustively.
  const report = checkContent({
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

  assert.equal(report.ok, true, 'this is the quietest failure in the format')
})
