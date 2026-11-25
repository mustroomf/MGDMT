/** Node-side content loading, mirroring app/content-loader.js. */

import fs from 'node:fs'
import path from 'node:path'
import { buildContent } from '../engine/packs.js'

export function loadContent(root = 'packs') {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8'))
  const files = []

  for (const packId of index.packs ?? []) {
    const manifestText = fs.readFileSync(path.join(root, packId, 'manifest.json'), 'utf8')
    const manifest = JSON.parse(manifestText)
    files.push({ path: `${packId}/manifest.json`, text: manifestText })
    for (const rel of manifest.files ?? []) {
      files.push({ path: `${packId}/${rel}`, text: fs.readFileSync(path.join(root, packId, rel), 'utf8') })
    }
  }

  return buildContent(files)
}
