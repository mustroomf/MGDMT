/**
 * The folder we hand to someone else.
 *
 * The exe is a window plus a file server, so the shippable folder *is* the app:
 * whatever is in it gets served, and anything missing from it is a blank screen
 * for the recipient. That makes this the one test that decides what travels —
 * `dev/` (harnesses and screenshots), `tests/`, `docs/`, `src-tauri/` and `.git`
 * all stay behind, because none of them are read at runtime and every one of
 * them is somebody else's mess to scroll past.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stage, SHIPPED } from '../desktop/stage.mjs'

test('stage: the shipped folder is the app, and only the app', async () => {
  const out = join(await mkdtemp(join(tmpdir(), 'goobable-stage-')), 'dist')
  const { files, bytes } = await stage({ out })

  for (const entry of [...SHIPPED, 'README.txt']) {
    assert.ok(files.some((f) => f === entry || f.startsWith(`${entry}/`)), `${entry} is staged`)
  }
  assert.equal((await stat(join(out, 'index.html'))).isFile(), true)
  // The exe is inside the folder. `README.txt` tells the recipient to double-click it,
  // so a zip without it is a note pointing at a file that is not there — which is
  // exactly what shipped before this assertion existed.
  assert.ok(files.includes('MGDMT.exe'), 'the window travels with the app')
  assert.ok((await stat(join(out, 'MGDMT.exe'))).size > 5_000_000, 'and it is the real exe')
  assert.ok(bytes > 1_000_000, `the payload is ~1.2 MB, got ${bytes}`)

  // The dev tree must not travel: harnesses, tests, docs, git, scratch.
  for (const forbidden of ['dev', 'tests', 'docs', 'src-tauri', '.git', 'node_modules']) {
    assert.equal(files.some((f) => f === forbidden || f.startsWith(`${forbidden}/`)), false,
      `${forbidden} is not in the shipped folder`)
  }
})

test('stage: README.txt is the dist readme, verbatim', async () => {
  const out = join(await mkdtemp(join(tmpdir(), 'goobable-stage-')), 'dist')
  await stage({ out })
  const shipped = await readFile(join(out, 'README.txt'), 'utf8')
  const source = await readFile(join(import.meta.dirname, '..', 'desktop', 'README-dist.txt'), 'utf8')
  assert.equal(shipped, source)
})
