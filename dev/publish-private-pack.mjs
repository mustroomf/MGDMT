/**
 * Publish a private pack for hand delivery — the password-protected channel.
 *
 * Some packs cannot ship in the repo: their content is not ours to publish. They still need to
 * reach the people who own the book, so this is a separate channel on the same host:
 *
 *     https://opa2.xyz/mgdmt/pack/<slug>.zip        (basic auth, user `goobable`)
 *
 * Three rules this script enforces, because a download that does not load is worse than no
 * download at all:
 *
 *   1. **It must be a pack**: a directory whose root has `manifest.json`.
 *   2. **It must load**: the real loader builds it, with the SRD alongside if it requires it.
 *      A file missing from `manifest.files`, a dangling `ref`, a bad `rarity` — all refused here
 *      rather than discovered by the person who downloaded it.
 *   3. **It must not be promised to the app's update check.** The pack lands in
 *      `/srv/mgdmt-private`, which `/mgdmt*` does not serve; the app never fetches from here.
 *
 *     node dev/publish-private-pack.mjs <pack-dir> [--slug name] [--password-file path]
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const OUT = '/srv/mgdmt-private'
const PUBLIC = 'https://opa2.xyz/mgdmt/pack'

const args = process.argv.slice(2)
const dir = args.find((a) => !a.startsWith('--'))
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

if (!dir) {
  console.error('usage: node dev/publish-private-pack.mjs <pack-dir> [--slug name]')
  process.exit(1)
}

const packDir = resolve(dir)
const slug = flag('slug', basename(packDir))

/** Load the pack the way the app will, SRD included when the manifest requires it. */
async function load(packPath) {
  const { readTree } = await import('./fs-tree.js')
  const { buildContent } = await import('../engine/packs.js')

  const manifestPath = join(packPath, 'manifest.json')
  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch (err) {
    throw new Error(`${packPath} has no readable manifest.json (${err.code ?? err.message}) — a
directory is a pack only when it has one`)
  }

  const files = [{
    path: `${manifest.id}/manifest.json`,
    text: JSON.stringify(manifest),
  }]
  for (const rel of manifest.files) {
    let text
    try {
      text = await readFile(join(packPath, rel), 'utf8')
    } catch {
      throw new Error(`manifest.files names '${rel}', which is not in ${packPath} — `
        + 'the app reads that list and nothing else, so a file it does not name does not exist')
    }
    files.push({ path: `${manifest.id}/${rel}`, text })
  }
  // Its dependencies come from the repo's own packs, which is what a recipient will have too.
  const srdFiles = (await Promise.resolve(readTree(join(ROOT, 'packs'))))
    .filter((f) => f.path.startsWith('srd-5.2.1/'))
  const content = buildContent([...srdFiles, ...files])
  return { manifest, content }
}

let loaded
try {
  loaded = await load(packDir)
} catch (err) {
  // A file named in `files:` but absent, a dangling ref, a bad field — all of it is refused
  // here, because the person who downloads this cannot debug it.
  console.error(`refused: ${err.message}`)
  process.exit(1)
}
const { manifest, content } = loaded
const warnings = content.warnings
if (warnings.length) {
  console.error(`${warnings.length} warning(s) — fix these before publishing:`)
  for (const warning of warnings.slice(0, 20)) console.error(`  ${warning}`)
  process.exit(1)
}
console.log(`loads: ${manifest.id} (${manifest.name}) — ${content.list('item').length} items, `
  + `${content.list('spell').length} spells, ${content.list('subclass').length} subclasses`)

// Zip from the parent so the archive contains one directory and can be unzipped straight into
// `packs/`. That directory must be named after the manifest's `id`, not the URL slug: the loader
// requires `id` to equal the directory name, so a pretty filename would ship a pack the app
// silently ignores.
const folder = manifest.id
const staging = join('/tmp', `mgdmt-pack-${slug}`)
await rm(staging, { recursive: true, force: true })
await mkdir(staging, { recursive: true })
await cp(packDir, join(staging, folder), { recursive: true })
const zipPath = join('/tmp', `${slug}.zip`)
await rm(zipPath, { force: true })
execFileSync('zip', ['-qr', zipPath, folder], { cwd: staging })

await mkdir(OUT, { recursive: true })
const target = join(OUT, `${slug}.zip`)
await cp(zipPath, target)

const bytes = (await stat(target)).size
const sha256 = createHash('sha256').update(await readFile(target)).digest('hex')
await writeFile(`${target}.sha256`, `${sha256}  ${slug}.zip\n`)
await rm(staging, { recursive: true, force: true })
await rm(zipPath, { force: true })

const passwordFile = flag('password-file', '/root/.mgdmt-pack-password')
let password = '(see ' + passwordFile + ')'
try {
  password = (await readFile(passwordFile, 'utf8')).trim()
} catch { /* the file is optional; the route holds the hash either way */ }

console.log(`\n${PUBLIC}/${slug}.zip`)
console.log(`  ${(bytes / 1024).toFixed(0)} KB · sha256 ${sha256}`)
console.log(`  user: goobable   password: ${password}`)
console.log('\nThe recipient unzips it into their `packs/` directory and presses F5.')
console.log('Nothing in the app links here: this is a hand delivery, not an update channel.')
