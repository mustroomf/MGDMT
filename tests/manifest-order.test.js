/**
 * `files:` is sorted, so adding a YAML does not rewrite the whole array.
 *
 * Porter's complaint list (b87): "dev/manifest.mjs appends in directory order, so files churns on
 * every add". It sorts today — this test is here so it keeps doing that, because a manifest diff
 * that reorders forty lines hides the one line that changed.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { writeManifest } from '../dev/manifest.mjs'

test('manifest: a new file lands next to its neighbours, and settled entries do not move', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mgdmt-manifest-'))
  try {
    await mkdir(join(dir, 'content'), { recursive: true })
    // A hand-curated order: classes first, then tables. It is deliberate and must survive.
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({
      id: 'x', name: 'X', version: '1', ruleset: '5.2.1', license: 'CC0-1.0',
      files: ['content/classes.yaml'],
    }))
    for (const name of ['zeta.yaml', 'alpha.yaml', 'middle.yaml', 'classes.yaml']) {
      await writeFile(join(dir, 'content', name), '- id: x\n  kind: rules\n')
    }
    await writeManifest(dir)
    const first = JSON.parse(await (await import('node:fs/promises')).readFile(join(dir, 'manifest.json'), 'utf8'))
    assert.deepEqual(first.files,
      ['content/alpha.yaml', 'content/classes.yaml', 'content/middle.yaml', 'content/zeta.yaml'],
      'new entries are inserted beside their neighbours, not appended at the end')

    await writeFile(join(dir, 'content', 'bravo.yaml'), '- id: y\n  kind: rules\n')
    await writeManifest(dir)
    const second = JSON.parse(await (await import('node:fs/promises')).readFile(join(dir, 'manifest.json'), 'utf8'))
    assert.deepEqual(second.files,
      ['content/alpha.yaml', 'content/bravo.yaml', 'content/classes.yaml', 'content/middle.yaml', 'content/zeta.yaml'],
      'and adding one file still moves nothing that was already settled')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
