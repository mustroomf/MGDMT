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
export function checkContent({ load = loadContent, sample = false, level = 3 } = {}) {
  const report = { ok: true, error: null, packs: [], entityCount: 0, byKind: {}, samples: [], warnings: [] }

  let content
  try {
    content = load()
  } catch (err) {
    report.ok = false
    report.error = { name: err.name, message: err.message }
    return report
  }

  report.packs = content.packs.map((p) => ({ id: p.id, name: p.name, version: p.version, ruleset: p.ruleset }))
  for (const [kind, list] of [...content.kinds].sort((a, b) => a[0].localeCompare(b[0]))) {
    report.byKind[kind] = list.length
    report.entityCount += list.length
  }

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

/* ── CLI ─────────────────────────────────────────────────────────────────── */

// Print only when run directly: `import { checkContent }` (the tests) must not
// dump a report into someone else's output.
const viaCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href

if (viaCli) {
  const argv = process.argv.slice(2)
  const report = checkContent({ sample: argv.includes('--sample'), level: 3 })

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
