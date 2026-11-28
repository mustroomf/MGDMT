/**
 * `manifest.files` — generated, not remembered.
 *
 * A pack's manifest names every YAML it contains, and the app reads exactly that
 * list (`app/content-loader.js` walks `manifest.files ?? []`, and so does
 * `dev/load.js`). There is no way to enumerate a folder over `fetch`, so the list
 * has to exist — but a human keeping it in sync is a maintenance chore that fails
 * **silently**: a file nobody named simply does not exist, and nothing says so
 * (`docs/content/IMPORTING.md` §11.2).
 *
 * So: `node dev/manifest.mjs packs/my-book` rewrites the list from the directory,
 * sorted, and leaves every other key alone. The manifest stays a static file, the
 * browser path is untouched, and the repo still has no build step.
 *
 * The doctrine this serves, from `room/IMPORT-EASE.md`:
 *
 *   A porter reads the book, never the engine.
 */

import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

const YAML = /\.ya?ml$/

/** Every YAML under `content/`, relative to the pack and POSIX-separated. */
export async function manifestFiles(packDir) {
  const out = []
  const walk = async (dir) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
        continue
      }
      if (!entry.isFile() || !YAML.test(entry.name)) continue
      out.push(relative(packDir, full).split(sep).join('/'))
    }
  }
  await walk(join(packDir, 'content'))
  return out.sort((a, b) => a.localeCompare(b))
}

/**
 * Rewrite `files:` in the manifest at `packDir`. Everything else in the JSON is
 * preserved in its existing order, and the file keeps the repo's formatting
 * (`JSON.stringify(_, null, 2)` + trailing newline), so regenerating a correct
 * manifest is byte-identical.
 */
export async function writeManifest(packDir) {
  const path = join(packDir, 'manifest.json')
  const manifest = JSON.parse(await readFile(path, 'utf8'))
  const declared = Array.isArray(manifest.files) ? manifest.files.map(String) : []
  const found = await manifestFiles(packDir)
  const foundSet = new Set(found)
  const declaredSet = new Set(declared)

  // Order is the author's and stays the author's — and it is *semantic*: files are loaded in the
  // order listed, and for a duplicate id the last one wins, so re-sorting a pack can change which
  // entity a bare id resolves to. Sorting the whole array (tried, and reverted within the hour)
  // silently reordered `items.yaml` against `items_magic.yaml` and changed what a Fighter's mastery
  // picks offered.
  //
  // What *was* wrong (porter, b87) is that a new file landed at the very end, so one add produced a
  // diff that moved nothing and still looked like churn. New entries are therefore inserted **next
  // to their neighbours** instead: before the first existing entry that sorts after them. Settled
  // entries do not move, and adding one file is one line.
  const files = declared.filter((file) => foundSet.has(file))
  for (const file of found) {
    if (declaredSet.has(file)) continue
    const at = files.findIndex((existing) => existing.localeCompare(file) > 0)
    if (at < 0) files.push(file)
    else files.splice(at, 0, file)
  }

  manifest.files = files
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`)
  return files
}

/**
 * Both directions of the mismatch, for `dev/check-content.mjs`:
 *
 * - `unlisted` — a YAML under `content/` that `files:` does not name, so the app
 *   will not load it. This is the silent one.
 * - `missing` — a `files:` entry with no file behind it, which fails the load with
 *   an `ENOENT` that names the pack but not the cause.
 */
export async function inspectManifest(packDir) {
  const path = join(packDir, 'manifest.json')
  let manifest
  try {
    manifest = JSON.parse(await readFile(path, 'utf8'))
  } catch (err) {
    return { ok: false, error: `manifest.json does not parse: ${err.message}`, unlisted: [], missing: [] }
  }

  const declared = Array.isArray(manifest.files) ? manifest.files.map(String) : []
  const found = await manifestFiles(packDir)
  const declaredSet = new Set(declared)
  const foundSet = new Set(found)

  const unlisted = found.filter((file) => !declaredSet.has(file))
  const missing = []
  for (const file of declared) {
    try {
      if (!(await stat(join(packDir, file))).isFile()) missing.push(file)
    } catch {
      missing.push(file)
    }
  }
  // A manifest that lists the same file twice would load it twice; harmless today and
  // a sign of a hand edit, so it is reported with the rest.
  const duplicates = declared.filter((file, index) => declared.indexOf(file) !== index)

  return { ok: !unlisted.length && !missing.length && !duplicates.length, unlisted, missing, duplicates, found }
}

/* ── CLI ─────────────────────────────────────────────────────────────────── */

const viaCli = process.argv[1] && import.meta.url.endsWith(process.argv[1].split(sep).pop())

if (viaCli) {
  const targets = process.argv.slice(2).filter((arg) => !arg.startsWith('-'))
  if (!targets.length) {
    console.error('usage: node dev/manifest.mjs <pack-dir> [<pack-dir> …]')
    process.exitCode = 2
  } else {
    for (const dir of targets) {
      try {
        const files = await writeManifest(dir)
        console.log(`${dir}: ${files.length} file(s)`)
        for (const file of files) console.log(`  ${file}`)
      } catch (err) {
        console.error(`${dir}: ${err.message}`)
        process.exitCode = 1
      }
    }
  }
}
