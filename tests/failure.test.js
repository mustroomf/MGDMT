/**
 * A broken pack file has to say which file, in the window.
 *
 * The recipient's first edit will be a YAML number, and the first typo turns
 * boot into a stack trace in a `<pre>` — which reads as "the app is gone" rather
 * than "line 12 of feats.yaml". The parser already knows the file and the line;
 * this is the surface that shows only that, plus the one instruction that
 * recovers (press F5 after fixing it).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

// Minimal element: enough for renderFailure's clear-and-append.
class El {
  constructor() { this.childNodes = []; this.className = '' }
  append(...kids) { this.childNodes.push(...kids) }
  set textContent(v) { this.childNodes = [v] }
  get textContent() { return this.childNodes.map((c) => c?.textContent ?? c).join(' ') }
}
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (t) => String(t),
}
const { renderFailure } = await import('../app/failure.js')

test('failure: the message is on screen, not a stack', () => {
  const host = new El()
  host.append('Loading…')
  renderFailure(host, new Error("bad dedent in 'srd-5.2.1/content/feats.yaml' at line 12"))
  assert.match(host.textContent, /srd-5\.2\.1\/content\/feats\.yaml/)
  assert.match(host.textContent, /line 12/)
  assert.doesNotMatch(host.textContent, /Loading…/, 'the placeholder is cleared')
  assert.match(host.textContent, /F5/, 'it says how to retry')
})

test('failure: a non-Error still renders', () => {
  const host = new El()
  renderFailure(host, 'pack index.json missing')
  assert.match(host.textContent, /pack index\.json missing/)
})

test('failure: a suffix that repeats the file already named is dropped', () => {
  // The pack loader appends "(at <path>)" while the YAML error has already
  // written "<path>:<line>:" — the recipient then reads the same path twice, and
  // the second copy is what wraps onto a second line.
  const host = new El()
  renderFailure(host, new Error('YAML srd-5.2.1/content/feats.yaml:400: unexpected indentation (at srd-5.2.1/content/feats.yaml)'))
  assert.match(host.textContent, /feats\.yaml:400/)
  assert.doesNotMatch(host.textContent, /\(at /)
})

test('failure: a suffix naming something new is kept', () => {
  const host = new El()
  renderFailure(host, new Error('could not read the pack list (at packs/index.json)'))
  assert.match(host.textContent, /\(at packs\/index\.json\)/)
})
