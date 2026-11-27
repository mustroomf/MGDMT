/**
 * Node-side content loading, mirroring `app/content-loader.js`.
 *
 * The pack list is **scanned**, not read from `packs/index.json`: a directory with a
 * `manifest.json` is a pack, and a list that has to be maintained by hand is a list
 * that is wrong the first time someone drops a pack in. The browser still fetches
 * `index.json`, because it cannot list an HTTP directory — `dev/serve.mjs` generates
 * that response and `desktop/stage.mjs` writes the file into a staged folder.
 */

import fs from 'node:fs'
import path from 'node:path'
import { buildContent } from '../engine/packs.js'
import { extraPackRoots, scanPackSourcesSync } from './packs-dir.mjs'

export function loadContent(root = 'packs') {
  const files = []

  // `PACKS_EXTRA` adds roots outside the repository — see `dev/packs-dir.mjs`. The
  // repository's own pack wins a name collision, so a local pack cannot shadow the
  // SRD by accident.
  for (const { id: packId, dir } of scanPackSourcesSync([root, ...extraPackRoots()])) {
    const manifestText = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')
    const manifest = JSON.parse(manifestText)
    files.push({ path: `${packId}/manifest.json`, text: manifestText })
    for (const rel of manifest.files ?? []) {
      files.push({ path: `${packId}/${rel}`, text: fs.readFileSync(path.join(dir, rel), 'utf8') })
    }
  }

  return buildContent(files)
}
