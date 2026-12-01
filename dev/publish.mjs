#!/usr/bin/env node
/**
 * Publish a build: stage the folder, zip it, and write the manifest the app polls.
 *
 *   node dev/publish.mjs                  -> /srv/mgdmt (the live host's folder)
 *   node dev/publish.mjs --out /tmp/rel   -> somewhere else
 *   node dev/publish.mjs --url https://…  -> override the archive URL base
 *   node dev/publish.mjs --macos ~/MGDMT-macos.zip   -> also publish the macOS folder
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

import { markersBalanced, stripMacos, stripMarkers } from './install-page.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const DIST = join(ROOT, 'desktop', 'dist')

const args = process.argv.slice(2)
const flag = (name, fallback = null) => {
  const index = args.indexOf(name)
  return index === -1 ? fallback : (args[index + 1] ?? fallback)
}

const OUT = resolve(flag('--out', '/srv/mgdmt'))
const URL_BASE = (flag('--url', 'https://opa2.xyz/mgdmt')).replace(/\/$/, '')

/**
 * The macOS archive, when there is one.
 *
 * It cannot be built here: a `.app` needs Apple's toolchain, so CI produces it on
 * a macOS runner and this takes the file it produced. Everything else about a
 * publish is unchanged and still runs on this machine, which is why the flag is
 * optional — a Windows-only release is a release.
 */
const MACOS = flag('--macos', null)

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

const digest = async (file) => createHash('sha256').update(await readFile(file)).digest('hex')
const sha256 = await digest(zipPath)

// The macOS archive is built elsewhere — a `.app` needs Apple's toolchain — and handed
// over here. Two zips only stay honest if they are the same build, so the archive is
// opened and its BUILD.txt read before it is accepted: a macOS folder from another
// commit would put a banner in front of people offering the wrong thing.
let macos = null
if (MACOS) {
  const source = resolve(MACOS)
  const inner = execFileSync('unzip', ['-p', source, 'BUILD.txt'], { encoding: 'utf8' })
  if (!new RegExp(`\\bb${build}\\b`).test(inner)) {
    throw new Error(`${MACOS} is not build b${build} — refusing to publish it beside b${build}`)
  }
  const macosName = `MGDMT-macos-b${build}.zip`
  await copyFile(source, join(OUT, macosName))
  await copyFile(source, join(OUT, 'MGDMT-macos.zip'))
  macos = { url: `${URL_BASE}/${macosName}`, sha256: await digest(source) }
}

const manifest = {
  build,
  notes: await notes(),
  url: `${URL_BASE}/${zipName}`,
  sha256,
  ...(macos ? { macos } : {}),
}
await writeFile(join(OUT, 'update.json'), `${JSON.stringify(manifest, null, 2)}\n`)

// The page hands humans a **stable name** (`MGDMT-latest.zip`) rather than a build, so a
// page can never name last week's archive. That makes this publish responsible for
// keeping the copy current — a link to a file nobody rewrites is worse than a link that
// goes stale loudly. The manifest still carries the build-named archive, which is what
// the in-app check compares and verifies by hash.
//
// The macOS paragraph sits between markers so a Windows-only publish drops it rather
// than advertising a file nobody uploaded. Same reason as the filename: a page that
// remembers is a page that lies.
const pageSource = await readFile(join(ROOT, 'desktop', 'install-page.html'), 'utf8')
if (!markersBalanced(pageSource)) {
  throw new Error('install-page.html has an unclosed macos marker — the macOS block would ship unchecked')
}
const page = macos ? stripMarkers(pageSource) : stripMacos(pageSource)
if (!/MGDMT-latest\.zip/.test(page)) {
  throw new Error('install-page.html names no MGDMT-latest.zip — the page would go stale')
}
if (!macos && /MGDMT-macos\.zip/.test(page)) {
  throw new Error('the macOS paragraph is not inside <!-- macos:begin --> markers — it would advertise a missing file')
}
if (macos && !/MGDMT-macos\.zip/.test(page)) {
  throw new Error('install-page.html names no MGDMT-macos.zip — the page would hide the macOS download')
}
await copyFile(zipPath, join(OUT, 'MGDMT-latest.zip'))
await writeFile(join(OUT, 'index.html'), page)

// The README is a static file on two branches, so it cannot be generated per publish the
// way the page is. It names both archives, and a publish without --macos leaves that one
// link dead until the next run that includes it. Warned, not refused: a Windows-only fix
// release is a legitimate thing to ship.
if (!macos && /MGDMT-macos\.zip/.test(await readFile(join(ROOT, 'README.md'), 'utf8'))) {
  console.warn('note: no --macos, so README.md\'s macOS link has nothing behind it until a publish that includes it')
}

console.log(`published b${build} -> ${OUT}`)
console.log(`  ${zipName}  sha256 ${sha256}`)
if (macos) console.log(`  MGDMT-macos-b${build}.zip  sha256 ${macos.sha256}`)
console.log(`  ${URL_BASE}/update.json`)
