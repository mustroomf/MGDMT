/**
 * Which packs are installed.
 *
 * A pack is a directory under `packs/` that has a `manifest.json`. That is the whole
 * rule, and it is read from the filesystem wherever there is one — so dropping a
 * folder in is enough, and nobody has to remember to add it to a list.
 *
 * `packs/index.json` used to be that list, maintained by hand. It was wrong twice in
 * one day (a replica pack that "wasn't there", and a probe pack during a screenshot),
 * which is what a hand-maintained list of a directory always does. The file still
 * exists *as an artefact*: `desktop/stage.mjs` writes it into a staged folder,
 * because a browser cannot list an HTTP directory. It is generated, never edited.
 */

import { readdir, stat } from 'node:fs/promises'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const isFile = async (path) => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/**
 * Pack ids in the order the loader wants to try them: alphabetical by directory.
 * Order does not decide precedence — `requires` and `loadPriority` do, in
 * `engine/packs.js` — so this only has to be deterministic.
 */
export async function scanPackIds(root) {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    if (await isFile(join(root, entry.name, 'manifest.json'))) out.push(entry.name)
  }
  return out
}

/** The same, for the synchronous loaders (`dev/load.js`, `desktop/stage.mjs`). */
export function scanPackIdsSync(root) {
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    try {
      if (statSync(join(root, entry.name, 'manifest.json')).isFile()) out.push(entry.name)
    } catch {
      // no manifest: not a pack, keep walking
    }
  }
  return out
}

/** `{ packs: [...] }`, the shape `app/content-loader.js` fetches. */
export const packsIndexText = (ids) => `${JSON.stringify({ packs: ids }, null, 2)}\n`
