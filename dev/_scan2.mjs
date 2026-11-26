// Second audit sweep: what content says in prose that the engine has no shape for.
import { join } from 'node:path'
import { loadContent } from './load.js'

const content = loadContent('packs')
const PATTERNS = [
  [/Resistance to (\w+)/i, 'resistance'],
  [/Immunity to/i, 'immunity'],
  [/Vulnerability to/i, 'vulnerability'],
  [/Speed increases by/i, 'speed bonus'],
  [/bonus to (AC|Armor Class)/i, 'ac bonus'],
  [/\+(\d) bonus to (attack|damage)/i, 'attack/damage'],
  [/Advantage on ([\w ]+) (checks|rolls|saves)/i, 'advantage'],
  [/Darkvision with a range/i, 'darkvision'],
  [/Fly Speed|Climb Speed|Swim Speed/i, 'speed mode'],
]
const hits = new Map()
const scan = (entity) => {
  const text = [entity.description, ...(entity.traits ?? []).map((t) => t.text ?? t.description ?? '')].filter(Boolean).join('\n')
  for (const [re, kind] of PATTERNS) {
    if (re.test(text)) {
      const key = `${kind} :: ${entity.kind} ${entity.id}`
      hits.set(key, (hits.get(key) ?? 0) + 1)
    }
  }
}
for (const kind of ['feature', 'feat', 'species', 'lineage', 'subclass', 'class', 'item']) {
  for (const entity of content.list(kind)) scan(entity)
}
for (const [k] of [...hits].sort()) console.log(k)
