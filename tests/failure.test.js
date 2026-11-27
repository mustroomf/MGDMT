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
  constructor() { this.childNodes = []; this.className = ''; this.listeners = {} }
  append(...kids) { this.childNodes.push(...kids) }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  click() { return Promise.all((this.listeners.click ?? []).map((fn) => fn({ currentTarget: this }))) }
  set textContent(v) { this.childNodes = [v] }
  get textContent() { return this.childNodes.map((c) => c?.textContent ?? c).join(' ') }
  get kids() { return this.childNodes.flatMap((c) => (c instanceof El ? [c] : [])) }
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

test('failure: the copy button puts the message, the build and the address on the clipboard', async () => {
  // The recipient is on a screen they did not ask for, so a hand-picked fragment is
  // what we used to get back. The build number is the half that makes a report
  // actionable; the address is what tells us which copy they are running.
  const copied = []
  // `globalThis.navigator` is a getter with no setter in Node, so it is replaced
  // through the property descriptor and put back the same way.
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const set = (key, value) => Object.defineProperty(globalThis, key, {
    value, configurable: true, writable: true,
  })
  set('navigator', { clipboard: { writeText: async (t) => { copied.push(t) } } })
  set('location', { href: 'http://goobable.localhost/#/library' })
  try {
    const host = new El()
    renderFailure(host, new Error("bad dedent in 'feats.yaml' at line 12"))
    const button = host.kids[0].kids.find((k) => k.className.includes('failure__copy'))
    assert.ok(button, 'there is a copy button')
    assert.equal(button.textContent, 'Copy')
    await button.click()
    assert.equal(copied.length, 1)
    assert.match(copied[0], /bad dedent in 'feats\.yaml' at line 12/)
    assert.match(copied[0], /build: b\d+/, 'the build is in the report')
    assert.match(copied[0], /http:\/\/goobable\.localhost\/#\/library/)
    assert.equal(button.textContent, 'Copied')
  } finally {
    Object.defineProperty(globalThis, 'navigator', navDesc)
    delete globalThis.location
  }
})

test('failure: a missing clipboard labels the button instead of throwing', async () => {
  // No clipboard (an insecure origin, an old WebView): the screen must still work,
  // and it must not pretend it copied.
  const host = new El()
  renderFailure(host, new Error('boom'))
  const button = host.kids[0].kids.find((k) => k.className.includes('failure__copy'))
  await button.click()
  assert.equal(button.textContent, 'Press Ctrl+C')
})
