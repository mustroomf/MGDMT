#!/usr/bin/env node
/**
 * Build the update payload for the launch-time check (app/update.js).
 *
 * Writes two files into an output directory:
 *
 *   MGDMT-b<build>.zip   the shipped folder (index.html, app/, engine/, packs/,
 *                        assets/, app.css, BUILD.txt) — same set as desktop/stage
 *   update.json          { build, version, notes, url, sha256 }
 *
 * The archive is what a user unzips over their folder (or what `git pull`
 * replaces); the check itself never extracts anything. Keeping the metadata and
 * the archive beside each other means one static host serves both.
 *
 *   node dev/publish-update.mjs --base https://example.com/mgdmt/ [--out DIR]
 *                              [--notes "b69: ..."] [--version 0.3.0]
 */
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SHIPPED = ['index.html', 'app.css', 'BUILD.txt', 'LICENSE', 'app', 'engine', 'packs', 'assets']

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback
}

const base = arg('base')
if (!base) {
  console.error('usage: node dev/publish-update.mjs --base <public-url-prefix> [--out DIR] [--notes TEXT] [--version X.Y.Z]')
  process.exit(2)
}

const build = Number((/BUILD\s*=\s*'b(\d+)/.exec(readFileSync(join(ROOT, 'app', 'build.js'), 'utf8')) ?? [])[1])
if (!Number.isInteger(build)) {
  console.error('could not read the build number from app/build.js')
  process.exit(1)
}

const outDir = resolve(arg('out', join(ROOT, 'desktop', 'update')))
const version = arg('version')
const notes = arg('notes', '') ?? ''
const zipName = `MGDMT-b${build}.zip`
const zipPath = join(outDir, zipName)

mkdirSync(outDir, { recursive: true })
rmSync(zipPath, { force: true })

// bsdtar ships with Windows 10+ and macOS; Linux usually has zip.
const useTar = process.platform === 'win32' || process.platform === 'darwin'
const command = useTar ? 'tar' : 'zip'
const args = useTar ? ['-a', '-c', '-f', zipPath, ...SHIPPED] : ['-r', '-q', zipPath, ...SHIPPED]
const zipped = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' })
if (zipped.error || zipped.status !== 0) {
  console.error(`could not create ${zipName}: ${zipped.error?.message ?? zipped.stderr ?? `exit ${zipped.status}`}`)
  process.exit(1)
}

const bytes = readFileSync(zipPath)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const url = `${base.replace(/\/+$/, '')}/${zipName}`
const manifest = { build, ...(version ? { version } : {}), notes, url, sha256 }

writeFileSync(join(outDir, 'update.json'), `${JSON.stringify(manifest, null, 2)}\n`)

console.log(`build   b${build}`)
console.log(`archive ${zipPath} (${(statSync(zipPath).size / 1e6).toFixed(1)} MB)`)
console.log(`sha256  ${sha256}`)
console.log(`url     ${url}`)
console.log(`manifest ${join(outDir, 'update.json')}`)
console.log('\nUpload both files to the --base location, then point')
console.log('<meta name="goobable-update-url"> at the manifest URL.')
