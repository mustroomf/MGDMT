import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { markersBalanced, stripMacos, stripMarkers } from '../dev/install-page.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const page = await readFile(join(ROOT, 'desktop', 'install-page.html'), 'utf8')

test('the shipped install page has balanced macOS markers', () => {
  // An unclosed marker strips nothing, and the page then advertises an archive that a
  // Windows-only publish never uploaded. publish.mjs refuses on this; this test says so
  // before a publish has to.
  assert.equal(markersBalanced(page), true)
  assert.ok(page.includes('<!-- macos:begin -->'))
})

test('a Windows-only publish drops every macOS trace except the subtitle', () => {
  const stripped = stripMacos(page)
  assert.equal(stripped.includes('MGDMT-macos.zip'), false)
  assert.equal(stripped.includes('xattr'), false)
  assert.equal(stripped.includes('macos:begin'), false)
  // The Windows download survives, or the publish has nothing to point at.
  assert.ok(stripped.includes('MGDMT-latest.zip'))
  // And the page still says what the product is.
  assert.ok(stripped.includes('Windows'))
})

test('stripping leaves no orphaned punctuation where the markers were', () => {
  const stripped = stripMacos(page)
  assert.equal(/Windows\s+\./.test(stripped), false)
  assert.equal(/for Windows\s*\n\s*\./.test(stripped), false)
})

test('the source page offers both archives, so a full publish keeps both', () => {
  assert.ok(page.includes('MGDMT-macos.zip'))
  assert.ok(page.includes('MGDMT-latest.zip'))
})

test('a page without markers passes through untouched', () => {
  const plain = '<h2>Install</h2><a href="MGDMT-latest.zip">zip</a>'
  assert.equal(stripMacos(plain), plain)
  assert.equal(markersBalanced(plain), true)
})

test('keeping the macOS block leaves no marker text in the page', () => {
  // The generated page must not carry `<!-- macos:end -->` in the middle of a sentence:
  // it is invisible in a browser and confusing to anyone reading the source.
  const kept = stripMarkers(page)
  assert.equal(kept.includes('macos:begin'), false)
  assert.equal(kept.includes('macos:end'), false)
  assert.ok(kept.includes('MGDMT-macos.zip'))
  assert.ok(/for Windows, or/.test(kept))
})
