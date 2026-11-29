#!/usr/bin/env node
/**
 * Build the folder that gets handed to someone else.
 *
 *   node desktop/stage.mjs              -> desktop/dist
 *   node desktop/stage.mjs <out-dir>    -> somewhere else
 *
 * The desktop exe is a window plus a file server: it answers every request by
 * reading a file from its own directory. So this is not a bundle step, it is a
 * copy — the app has no build step, and the whole point of shipping loose files
 * is that the recipient can open `packs/srd-5.2.1/content/feats.yaml` in Notepad
 * and press F5.
 *
 * What travels is fixed by SHIPPED and nothing else. `dev/`, `tests/`, `docs/`,
 * `src-tauri/` and `.git` stay home: none of them are read at runtime.
 */

import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'

import { packsIndexText, scanPackIdsSync } from '../dev/packs-dir.mjs'

const ROOT = resolve(import.meta.dirname, '..')

/** The only things that are read while the app runs, in serving order. */
export const SHIPPED = ['index.html', 'app.css', 'BUILD.txt', 'LICENSE', 'app', 'engine', 'packs', 'assets']

/** The window itself. It travels inside the folder, not beside it. */
export const EXE = 'MGDMT.exe'

/** README.txt is not in the tree; it is the note written for the recipient. */
const README_SOURCE = join(ROOT, 'desktop', 'README-dist.txt')

/** The recipient-facing guide to adding a pack; shipped beside README.txt. */
const PACKS_GUIDE_SOURCE = join(ROOT, 'desktop', 'ADDING-PACKS.md')

/**
 * Staged files that declare a private provenance. A text scan on purpose: the point
 * is to refuse loudly, not to parse YAML twice.
 */
export async function findPrivateSources(dir) {
  const hits = []
  for (const file of await walk(dir)) {
    if (!/\.ya?ml$/.test(file.path)) continue
    const text = await readFile(join(dir, file.path), 'utf8')
    if (/^\s*source:\s*private\s*$/m.test(text)) hits.push(`packs/${file.path}`)
  }
  return hits
}

/** Every file under `dir`, as POSIX paths relative to `dir`, with sizes. */
async function walk(dir, prefix = '', out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(full, rel, out)
    } else if (entry.isFile()) {
      out.push({ path: rel, bytes: (await stat(full)).size })
    }
  }
  return out
}

/**
 * Copy the shippable entries into `out`, replacing whatever was there.
 *
 * `out` is wiped first on purpose: a stale file left from a previous stage would
 * be served by the exe, and a stale `app/screens/leveling.js` is exactly the
 * "the update did nothing" report this has to be able to avoid.
 */
export async function stage({ root = ROOT, out = join(ROOT, 'desktop', 'dist') } = {}) {
  const dest = resolve(out)
  const base = resolve(root)

  if (dest === base) throw new Error(`refusing to stage over the project root: ${dest}`)
  for (const entry of SHIPPED) {
    const inside = resolve(base, entry)
    if (dest === inside || dest.startsWith(`${inside}${sep}`)) {
      throw new Error(`refusing to stage inside the shipped tree: ${dest}`)
    }
  }

  await rm(dest, { recursive: true, force: true })
  await mkdir(dest, { recursive: true })

  for (const entry of SHIPPED) {
    await cp(join(base, entry), join(dest, entry), { recursive: true })
  }
  await cp(README_SOURCE, join(dest, 'README.txt'))
  await cp(PACKS_GUIDE_SOURCE, join(dest, 'ADDING-PACKS.md'))

  // The exe goes in. A recipient who has to find a second download and put it in the
  // right place is a support ticket, and the note inside the folder already tells them
  // to double-click it — so either the zip is the whole thing or the zip is broken.
  // Missing at build time fails here, loudly, instead of becoming a download nobody
  // can install.
  try {
    await cp(join(base, EXE), join(dest, EXE))
  } catch {
    throw new Error(`refusing to stage without ${EXE} — build it (desktop/release.ps1) into the repository root first`)
  }

  // The one file a browser needs and a filesystem can generate: which packs are
  // installed. It is scanned here rather than committed, because the recipient's
  // folder is the last place a stale hand-written list should survive — a pack they
  // add themselves needs no index edit, but the *shipped* list still has to exist
  // for the moment the window opens.
  const packIds = scanPackIdsSync(join(dest, 'packs'))
  await writeFile(join(dest, 'packs', 'index.json'), packsIndexText(packIds))

  // Nothing a person cannot redistribute may leave in a staged folder. A pack that
  // says `source: private` is somebody's own shelf (a licensed subclass out of a book
  // they bought), and `PACKS_EXTRA` is how it stays outside the repository — but a
  // folder copied into `packs/` by hand would otherwise ship with the zip.
  const privateFiles = await findPrivateSources(join(dest, 'packs'))
  if (privateFiles.length) {
    throw new Error(
      `refusing to stage: ${privateFiles.join(', ')} declare source: private.\n`
      + 'Move that pack out of packs/ and point PACKS_EXTRA at it instead '
      + '(see docs/content/IMPORTING.md §1).',
    )
  }

  const staged = await walk(dest)
  return {
    out: dest,
    files: staged.map((file) => file.path),
    bytes: staged.reduce((sum, file) => sum + file.bytes, 0),
  }
}

// Run as a script: stage, then say what landed where.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const out = process.argv[2]
  const { files, bytes } = await stage(out ? { out } : {})
  const mb = (bytes / 1024 / 1024).toFixed(2)
  console.log(`staged ${files.length} files, ${mb} MB -> ${relative(ROOT, resolve(out ?? join(ROOT, 'desktop', 'dist')))}`)
  console.log('the exe is inside it: unzip, double-click, done.')
}
