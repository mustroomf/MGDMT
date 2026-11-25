/**
 * Browser-side pack loading. The engine's buildContent() takes already-read
 * text, so this only has to turn HTTP into that shape. No build step: each
 * pack's manifest lists its own files.
 */

import { buildContent } from '../engine/packs.js'

async function fetchText(url) {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`)
  return res.text()
}

export async function loadContent(base = 'packs') {
  const index = JSON.parse(await fetchText(`${base}/index.json`))
  const files = []

  for (const packId of index.packs ?? []) {
    const manifestText = await fetchText(`${base}/${packId}/manifest.json`)
    const manifest = JSON.parse(manifestText)
    files.push({ path: `${packId}/manifest.json`, text: manifestText })
    for (const rel of manifest.files ?? []) {
      files.push({ path: `${packId}/${rel}`, text: await fetchText(`${base}/${packId}/${rel}`) })
    }
  }

  return buildContent(files)
}
