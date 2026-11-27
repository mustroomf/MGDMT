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
import { delimiter, join } from 'node:path'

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

/**
 * Extra pack roots, from `PACKS_EXTRA` (`:` on POSIX, `;` on Windows — the platform's
 * own path delimiter).
 *
 * This is how licensed or private content is played without entering the repository
 * at all: put `packs/<id>/manifest.json` under your own directory, point the variable
 * at it, and the dev server offers it beside the SRD. Nothing is staged — `stage.mjs`
 * copies `packs/` and nothing else — so a paid subclass cannot end up inside a
 * published zip by accident, and there is no `.gitignore` line to remember.
 *
 *   PACKS_EXTRA=~/dnd-packs node dev/serve.mjs
 *   $env:PACKS_EXTRA="$HOME\dnd-packs"; node dev/serve.mjs      # PowerShell
 *
 * It used to accept either separator on every platform; on Windows that split
 * `C:\Users\...` at the drive-letter colon and the pack silently did not load.
 */
export function extraPackRoots(env = process.env) {
  return String(env.PACKS_EXTRA ?? '')
    .split(delimiter)
    .map((part) => part.trim())
    .filter(Boolean)
}

/**
 * Every pack across several roots, in order, each with the directory it came from.
 * A repeated id keeps the **first** root's copy: the repository's own pack outranks a
 * local one of the same name, so `PACKS_EXTRA` can never shadow the SRD.
 */
export function scanPackSourcesSync(roots) {
  const out = []
  const seen = new Set()
  for (const root of roots) {
    for (const id of scanPackIdsSync(root)) {
      if (seen.has(id)) continue
      seen.add(id)
      out.push({ id, dir: join(root, id) })
    }
  }
  return out
}

export async function scanPackSources(roots) {
  const out = []
  const seen = new Set()
  for (const root of roots) {
    for (const id of await scanPackIds(root)) {
      if (seen.has(id)) continue
      seen.add(id)
      out.push({ id, dir: join(root, id) })
    }
  }
  return out
}

/** `{ packs: [...] }`, the shape `app/content-loader.js` fetches. */
export const packsIndexText = (ids) => `${JSON.stringify({ packs: ids }, null, 2)}\n`
