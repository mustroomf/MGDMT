/**
 * Content check. Loads every pack and — with `--sample` — derives a character
 * from each class, so both kinds of authoring mistake surface:
 *
 *   node dev/check-content.mjs            # load errors only (fast)
 *   node dev/check-content.mjs --sample   # + one character per class, level 3
 *   node dev/check-content.mjs --json     # the same report, for a script
 *
 * Load errors are fatal and named (`ContentError`, with the file). Warnings are
 * the second class of mistake: a misspelled `effects` key or a modifier scope
 * outside the vocabulary does **not** stop a load — the number is just silently
 * not there. `--sample` is the only thing that catches those, so run it before
 * believing a pack is done.
 *
 * Exit code is 1 if anything failed, so this can gate a commit.
 */

import { pathToFileURL } from 'node:url'
import { loadContent } from './load.js'
import { inspectManifest } from './manifest.mjs'
import { derive } from '../engine/derive.js'
import { ABILITIES } from '../engine/schema.js'

/** A character with no answers given: every node is pending, nothing is picked. */
function sampleCharacter(classId, level) {
  const abilities = {}
  for (const a of ABILITIES) abilities[a] = 13
  return {
    id: `sample-${classId}`,
    name: `Sample ${classId}`,
    ruleset: '5.2.1',
    level,
    classes: [{ classId, level }],
    abilities,
  }
}

/**
 * Load the packs and (optionally) derive one character per class.
 *
 * Returns a report instead of printing, so a test can assert on it. `load` is
 * injected: the CLI passes the real filesystem loader, tests pass a stub.
 */
export async function checkContent({ load = loadContent, sample = false, level = 3, root = null } = {}) {
  const report = { ok: true, error: null, packs: [], entityCount: 0, byKind: {}, samples: [], warnings: [] }

  let content
  try {
    content = load()
  } catch (err) {
    report.ok = false
    report.error = { name: err.name, message: err.message }
    return report
  }

  // Content-level warnings raised while loading: a field a kind does not declare (a typo
  // until proven otherwise). Not fatal, but the checker is the place a porter looks, so
  // they belong in the same list as the derived warnings.
  for (const warning of content.warnings ?? []) report.warnings.push(warning)

  report.packs = content.packs.map((p) => ({ id: p.id, name: p.name, version: p.version, ruleset: p.ruleset }))
  for (const [kind, list] of [...content.kinds].sort((a, b) => a[0].localeCompare(b[0]))) {
    report.byKind[kind] = list.length
    report.entityCount += list.length
  }

  // D1, and it needs the filesystem rather than the loaded content: a YAML that
  // `manifest.files` does not name **does not exist** as far as the app is
  // concerned, so nothing downstream can notice it. Reported here because this is
  // the only tool that reads both the directory and the manifest.
  if (root) {
    for (const dir of await packDirs(root)) {
      const check = await inspectManifest(dir)
      const id = dir.split('/').pop()
      if (check.error) {
        report.warnings.push(`${id}: ${check.error}`)
        continue
      }
      for (const file of check.unlisted) {
        report.warnings.push(
          `${id}/${file} is not listed in manifest.files, so the app will not load it `
          + `(run: node dev/manifest.mjs ${dir})`)
      }
      for (const file of check.missing) {
        report.warnings.push(`${id}/${file} is listed in manifest.files but the file is missing`)
      }
      for (const file of check.duplicates) {
        report.warnings.push(`${id}/${file} is listed twice in manifest.files`)
      }
    }
  }

  // A manifest warning is a warning: the file exists on disk and not in the app, or
  // the app expects a file that is gone. Both stop content from working, which is what
  // `ok` means here.
  if (report.warnings.length) report.ok = false

  if (!sample) return report

  // A class with no level table has nothing to walk; a subclass is reached
  // through its class, so both are derived here rather than assumed.
  for (const def of content.list('class')) {
    const levelHere = Math.min(level, 20)
    try {
      const sheet = derive(sampleCharacter(def.id, levelHere), content)
      const warnings = (sheet.warnings ?? []).map((w) => `${def.id} @${levelHere}: ${w}`)
      report.samples.push({ classId: def.id, level: levelHere, warnings: warnings.length })
      report.warnings.push(...warnings)
    } catch (err) {
      report.samples.push({ classId: def.id, level: levelHere, error: err.message })
      report.warnings.push(`${def.id} @${levelHere}: derive failed — ${err.message}`)
    }
  }

  if (report.warnings.length) report.ok = false
  return report
}

/** One directory per pack under `root`. */
async function packDirs(root) {
  const { readdir } = await import('node:fs/promises')
  const { join } = await import('node:path')
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => join(root, entry.name))
    .sort()
}

/* ── CLI ─────────────────────────────────────────────────────────────────── */

// Print only when run directly: `import { checkContent }` (the tests) must not
// dump a report into someone else's output.
const viaCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href

if (viaCli) {
  const argv = process.argv.slice(2)
  const report = await checkContent({ sample: argv.includes('--sample'), level: 3, root: 'packs' })

  if (argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2))
  } else if (report.error) {
    console.error(`${report.error.name}: ${report.error.message}`)
  } else {
    for (const p of report.packs) console.log(`pack ${p.id} · ${p.name} v${p.version} · ruleset ${p.ruleset}`)
    console.log(`${report.entityCount} entities across ${report.packs.length} pack(s)`)
    console.log('  ' + Object.entries(report.byKind).map(([k, n]) => `${k} ${n}`).join(' · '))

    if (report.samples.length) {
      const derived = report.samples.filter((s) => !s.error).length
      const quiet = report.samples.filter((s) => s.warnings === 0 && !s.error)
      console.log(`\nderived ${derived}/${report.samples.length} classes at level 3`)
      console.log(`  clean: ${quiet.length ? quiet.map((s) => s.classId).join(' ') : '(none)'}`)
    }

    if (report.warnings.length) {
      console.log(`\n${report.warnings.length} warning(s) — these do not stop a load, they stop a number from working:`)
      for (const w of report.warnings) console.log(`  - ${w}`)
    }
  }

  if (!report.ok) process.exitCode = 1
}
