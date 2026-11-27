#!/usr/bin/env node
/**
 * Publish a build: stage the folder, zip it, and write the manifest the app polls.
 *
 *   node dev/publish.mjs                  -> /srv/mgdmt (the live host's folder)
 *   node dev/publish.mjs --out /tmp/rel   -> somewhere else
 *   node dev/publish.mjs --url https://…  -> override the archive URL base
 *
 * What it does, in order, and nothing else:
 *
 *   1. `desktop/stage.mjs` builds `desktop/dist` — the folder a user actually runs.
 *   2. `zip` packs it to `<out>/MGDMT-bNN.zip`.
 *   3. sha256 of that zip goes into `<out>/update.json`, together with the build
 *      number read out of `app/build.js` and the newest paragraph of `BUILD.txt`.
 *
 * The manifest is the whole update channel: the app reads `build` to decide whether
 * it is behind, `url` for the link, `sha256` for the tooltip a person can check
 * against. Publishing twice for one build is harmless — the zip is replaced and the
 * manifest edited, and every client compares numbers rather than timestamps.
 *
 * It also writes `index.html`, the install page, from `desktop/install-page.html`
 * with the archive name rewritten to this build. The page is the one place a human
 * reads a filename, and a page that names last week's zip is a page that has to be
 * remembered — so the ritual writes it instead of a person remembering it.
 *
 * Nothing here restarts or reloads anything: the folder is served statically.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const DIST = join(ROOT, 'desktop', 'dist')

const args = process.argv.slice(2)
const flag = (name, fallback = null) => {
  const index = args.indexOf(name)
  return index === -1 ? fallback : (args[index + 1] ?? fallback)
}

const OUT = resolve(flag('--out', '/srv/mgdmt'))
const URL_BASE = (flag('--url', 'https://opa2.xyz/mgdmt')).replace(/\/$/, '')

/** `b71 · 2026-11-27` -> 71. The manifest compares integers, never strings. */
async function buildNumber() {
  const source = await readFile(join(ROOT, 'app', 'build.js'), 'utf8')
  const match = /BUILD\s*=\s*'b(\d+)/.exec(source)
  if (!match) throw new Error("app/build.js has no BUILD = 'bN …' line")
  return Number(match[1])
}

/** The newest release note, first sentence only — a banner is not a changelog. */
async function notes() {
  const text = await readFile(join(ROOT, 'BUILD.txt'), 'utf8')
  const entry = /changes:\s*([\s\S]*?)(?:\n\n|\n$)/.exec(text)?.[1] ?? ''
  const first = entry.replace(/\s+/g, ' ').split('. ')[0].trim()
  return first.endsWith('.') ? first : `${first}.`
}

const build = await buildNumber()
const zipName = `MGDMT-b${build}.zip`

execFileSync(process.execPath, [join(ROOT, 'desktop', 'stage.mjs')], { stdio: 'inherit' })

await mkdir(OUT, { recursive: true })
const zipPath = join(OUT, zipName)
execFileSync('zip', ['-qr', zipPath, '.'], { cwd: DIST })

const sha256 = createHash('sha256').update(await readFile(zipPath)).digest('hex')
const manifest = {
  build,
  notes: await notes(),
  url: `${URL_BASE}/${zipName}`,
  sha256,
}
await writeFile(join(OUT, 'update.json'), `${JSON.stringify(manifest, null, 2)}\n`)

// The page hands humans a **stable name** (`MGDMT-latest.zip`) rather than a build, so a
// page can never name last week's archive. That makes this publish responsible for
// keeping the copy current — a link to a file nobody rewrites is worse than a link that
// goes stale loudly. The manifest still carries the build-named archive, which is what
// the in-app check compares and verifies by hash.
const pageSource = await readFile(join(ROOT, 'desktop', 'install-page.html'), 'utf8')
if (!/MGDMT-latest\.zip/.test(pageSource)) {
  throw new Error('install-page.html names no MGDMT-latest.zip — the page would go stale')
}
await copyFile(zipPath, join(OUT, 'MGDMT-latest.zip'))
await writeFile(join(OUT, 'index.html'), pageSource)

console.log(`published b${build} -> ${OUT}`)
console.log(`  ${zipName}  sha256 ${sha256}`)
console.log(`  ${URL_BASE}/update.json`)
