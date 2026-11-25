/**
 * The download that cannot race.
 *
 * Two different bugs were living in the same escape hatch:
 *
 *   · `downloadText` built an anchor, clicked it while it was still detached —
 *     a click on an element that is not in the document is ignored by WebView2
 *     and Safari;
 *   · the Characters screen had its own copy of the same code and revoked the
 *     blob URL on the same tick it clicked, which cancels the transfer.
 *
 * The desktop exe is the case that makes both fatal: the whole point of Export
 * all is that a character survives the machine it was made on.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

const calls = []
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.parent = null }
  set href(v) { this.attrs.href = v }
  set download(v) { this.attrs.download = v }
  click() { calls.push(['click', this.parent !== null]) }
  remove() { this.parent = null; calls.push(['remove']) }
}
// Real `document.body` has both append() and appendChild(); the app uses append.
const body = {
  kids: [],
  append(...els) { for (const el of els) { el.parent = body; body.kids.push(el) } },
  appendChild(el) { body.append(el) },
  removeChild(el) { el.parent = null; body.kids = body.kids.filter((k) => k !== el) },
}
globalThis.document = { body, createElement: (tag) => new El(tag) }
globalThis.URL = {
  createObjectURL: () => { calls.push(['create']); return 'blob:x' },
  revokeObjectURL: () => { calls.push(['revoke']) },
}
const { downloadText } = await import('../app/platform.js')

test('download: the anchor is in the document before it is clicked', () => {
  calls.length = 0
  downloadText('goobable.json', '{"a":1}')
  assert.deepEqual(calls.filter((c) => c[0] !== 'create'), [['click', true], ['remove']])
})

test('download: the blob URL is revoked after the click, on a later tick', async () => {
  calls.length = 0
  downloadText('goobable.json', '{"a":1}')
  assert.equal(calls.some((c) => c[0] === 'revoke'), false, 'nothing revoked synchronously')
  await new Promise((resolve) => setTimeout(resolve, 1200))
  assert.deepEqual(calls.at(-1), ['revoke'])
})
