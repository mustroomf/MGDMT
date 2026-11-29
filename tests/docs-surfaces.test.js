/**
 * The kind index cannot drift, and cannot lie.
 *
 * `docs/content/REF-PACK-FORMAT.md` §5.0 is the first thing a porter reads, and its job is to
 * answer "where does this entity show up, and what makes it show up?". That answer used to live
 * only in `engine/actions.js`, which is how a complete maneuver route got reported as missing.
 *
 * Two failure modes, both cheap to catch and both expensive to miss:
 *
 *   1. a kind lands in `ENTITY_FIELDS` with no row — the reference silently omits it, and the
 *      next porter invents a field or a route;
 *   2. a row names a screen the app does not have (`Spellbok · Actions`), which is worse than
 *      saying `nowhere`, because it reads as a promise.
 *
 * The third check is the anti-rot one the field tables already use: the block in the doc must
 * equal what the generator renders.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { ENTITY_FIELDS } from '../engine/schema.js'
import { KIND_SURFACES, SURFACES, kindIndexIsCurrent, renderKindIndex } from '../dev/doc-surfaces.mjs'

const DOC = join(import.meta.dirname, '..', 'docs', 'content', 'REF-PACK-FORMAT.md')

test('kinds: every kind the schema knows has a row in the index', () => {
  const missing = Object.keys(ENTITY_FIELDS).filter((kind) => !KIND_SURFACES[kind])
  assert.deepEqual(missing, [], `no row for: ${missing.join(', ')} — add it to dev/doc-surfaces.mjs`)
})

test('kinds: the index has no row for a kind that does not exist', () => {
  const extra = Object.keys(KIND_SURFACES).filter((kind) => !ENTITY_FIELDS[kind])
  assert.deepEqual(extra, [], `row for an unknown kind: ${extra.join(', ')}`)
})

test('kinds: every row says what it is, where it lands, and what puts it there', () => {
  for (const [kind, row] of Object.entries(KIND_SURFACES)) {
    assert.ok(row.what && row.what.length > 10, `${kind} needs a "what it is"`)
    assert.ok(SURFACES.includes(row.screen), `${kind} names an unknown screen: ${row.screen}`)
    assert.ok(row.trigger && row.trigger.length > 20, `${kind} needs a "what puts it there"`)
  }
})

test('kinds: a route that points at a screen points at a screen that exists', () => {
  // `nowhere` is a legal answer and is spelled exactly that way; anything else names a screen.
  for (const [kind, row] of Object.entries(KIND_SURFACES)) {
    if (row.screen === 'nowhere') continue
    assert.match(row.screen, /^[A-Z]/, `${kind}: "${row.screen}" does not start like a screen name`)
  }
})

test('kinds: the block in REF matches the generator', async () => {
  assert.ok(
    await kindIndexIsCurrent(DOC),
    'REF-PACK-FORMAT §5.0 is stale — run `node dev/doc-surfaces.mjs`',
  )
})

test('kinds: the rendered table carries one row per kind', () => {
  const rows = renderKindIndex()
    .split('\n')
    .filter((line) => /^\| `[a-z]+` \|/.test(line))
  assert.equal(rows.length, Object.keys(KIND_SURFACES).length)
})
