import { join } from 'node:path'
import { loadContent } from './load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'

const content = loadContent('packs')
const warn = new Map()
for (const def of content.list('class')) {
  for (const level of [1, 3, 5, 9, 13, 17, 20]) {
    for (const species of content.list('species').slice(0, 3)) {
      let doc
      try {
        doc = fillChoices(blankCharacter(content, {
          name: 'Scan', classes: [{ classId: def.$id, level }],
          speciesId: species.$id, backgroundId: content.list('background')[0]?.$id,
          abilities: { str: 13, dex: 13, con: 13, int: 13, wis: 13, cha: 13 },
        }), content)
      } catch (e) { warn.set(`blank ${def.id}: ${e.message}`, 1); continue }
      const sheet = derive(doc, content)
      for (const w of sheet.warnings) warn.set(w.replace(/'[^']*'/g, "'X'"), (warn.get(w.replace(/'[^']*'/g, "'X'")) ?? 0) + 1)
    }
  }
}
for (const [w, n] of [...warn].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(n, w)
console.log('distinct warnings:', warn.size)
