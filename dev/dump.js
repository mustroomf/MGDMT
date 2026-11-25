#!/usr/bin/env node
/**
 * Headless inspector for the Step 0 engine.
 *
 *   node dev/dump.js                     load report: packs, entity counts, node count
 *   node dev/dump.js fighter 11          walk a Fighter to 11 (first option each time), print the sheet
 *   node dev/dump.js fighter 20 --json   same, machine-readable
 *   node dev/dump.js path/to/save.json   print the sheet for a saved character
 *
 * "First option each time" is deterministic content order, not a recommendation —
 * it exists so the smoke test is one command.
 */

import { dirname, join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { loadContent } from './load.js'
import { derive } from '../engine/derive.js'
import { applyPick, availableOptions, pendingNodes } from '../engine/choices.js'

const ROOT = resolve(dirname(import.meta.dirname))
const content = loadContent(join(ROOT, 'packs'))

const args = process.argv.slice(2)
const asJson = args.includes('--json')
const rest = args.filter((a) => !a.startsWith('--'))

if (rest.length === 0) {
  printLoadReport()
} else if (rest[0].endsWith('.json')) {
  printSheet(readCharacter(rest[0]))
} else {
  const [classId, levelArg] = rest
  const level = Number(levelArg ?? 1)
  if (!Number.isInteger(level) || level < 1 || level > 20) {
    fail(`level must be an integer 1..20, got '${levelArg}'`)
  }
  const character = walkTo(classId, level)
  printSheet(character)
}

// ---------------------------------------------------------------------------

function printLoadReport() {
  const lines = []
  lines.push('packs')
  for (const pack of content.packs) {
    lines.push(`  ${pack.id.padEnd(12)} ${pack.ruleset.padEnd(5)} priority ${String(pack.loadPriority).padStart(3)}  ${pack.name}`)
  }
  lines.push('')
  lines.push('entities')
  for (const [kind, entities] of [...content.kinds].sort()) {
    lines.push(`  ${kind.padEnd(12)} ${String(entities.length).padStart(4)}`)
  }
  lines.push('')
  lines.push(`choice nodes  ${content.nodes.size}`)
  lines.push('')
  lines.push('node ids (the save-file keys)')
  const ids = [...content.nodes.keys()].sort()
  for (const id of ids) lines.push(`  ${id}`)
  console.log(lines.join('\n'))
}

function readCharacter(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function walkTo(classId, level) {
  const ref = classId.includes(':') ? classId : `srd-5.2.1:${classId}`
  const def = content.get(ref)
  if (!def) fail(`unknown class '${classId}'. known classes: ${content.list('class').map((c) => c.id).join(', ')}`)

  const species = content.list('species')[0]?.id
  const background = content.list('background')[0]?.id

  let c = {
    id: `dump-${def.id}-${level}`,
    name: `${def.name} ${level}`,
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: def.$id, level: 1 }],
    species: species ? `${content.list('species')[0].$pack}:${species}` : null,
    background: background ? `${content.list('background')[0].$pack}:${background}` : null,
    abilities: { str: 15, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
    picks: {},
    items: [
      { id: 'chain_mail', name: 'Chain Mail', qty: 1, armorBase: 16, dexCap: 0 },
      { id: 'shield', name: 'Shield', qty: 1, shieldBonus: 2 },
    ],
    equipped: { armor: 'chain_mail', shield: 'shield' },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }

  for (let l = 1; l <= level; l++) {
    c.level = l
    c.classes = [{ classId: def.$id, level: l }]
    for (let guard = 0; guard < 100; guard++) {
      const pending = pendingNodes(c, content)
      if (pending.length === 0) break
      const node = pending[0]
      const options = availableOptions(c, node, content)
      c = applyPick(c, node.id, options.slice(0, node.count ?? 1), content)
    }
    const left = pendingNodes(c, content)
    if (left.length) fail(`level ${l} still has pending nodes: ${left.map((n) => n.id).join(', ')}`)
  }
  return c
}

function printSheet(c) {
  const sheet = derive(c, content)
  if (asJson) {
    console.log(JSON.stringify({ character: c, sheet }, null, 2))
    return
  }

  const L = []
  L.push(`${c.name}  —  ${c.classes.map((e) => `${content.get(e.classId).name} ${e.level}`).join(' / ')}`)
  L.push(`ruleset ${c.ruleset} · level ${sheet.level} · proficiency +${sheet.profBonus}`)
  L.push('')
  L.push(`AC ${sheet.ac}   HP ${sheet.hpMax}   initiative ${fmt(sheet.initiative)}   speed ${sheet.speed} ft   attacks ${sheet.attackCount}`)
  L.push(`passive perception ${sheet.passivePerception}`)
  if (sheet.senses.darkvision) L.push(`darkvision ${sheet.senses.darkvision} ft`)
  L.push('')
  L.push('abilities')
  for (const [a, v] of Object.entries(sheet.abilities)) {
    L.push(`  ${a.toUpperCase()}  ${String(v.score).padStart(2)}  (${fmt(v.mod)})   save ${fmt(sheet.saves[a].mod)}${sheet.saves[a].proficient ? ' *' : ''}`)
  }
  L.push('')
  L.push('skills (proficient only)')
  const prof = Object.entries(sheet.skills).filter(([, v]) => v.proficient)
  if (prof.length === 0) L.push('  —')
  for (const [name, v] of prof) L.push(`  ${name.padEnd(16)} ${fmt(v.mod)}`)
  L.push('')
  L.push('resources')
  const res = sheet.resources
  if (res.length === 0) L.push('  —')
  for (const r of res) L.push(`  ${r.name.padEnd(18)} ${r.max} / ${r.reset}`)
  L.push('')
  L.push('features')
  const feats = sheet.features
  if (feats.length === 0) L.push('  —')
  for (const f of feats) L.push(`  L${String(f.level).padStart(2)}  ${f.name}`)
  L.push('')
  L.push('pending choice nodes')
  const pending = pendingNodes(c, content)
  L.push(pending.length === 0 ? '  none' : pending.map((n) => `  ${n.id}`).join('\n'))
  if (sheet.warnings.length) {
    L.push('')
    L.push('warnings')
    for (const w of sheet.warnings) L.push(`  ${w}`)
  }
  console.log(L.join('\n'))
}

function fmt(n) {
  return n >= 0 ? `+${n}` : `${n}`
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
