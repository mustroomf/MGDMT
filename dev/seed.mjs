#!/usr/bin/env node
/**
 * Write `dev/legacy-doc.json`: a character in the shape b52 saved it.
 *
 * The pack was renamed in b53 (`srd-5.1` -> `srd-5.2.1`), so every document
 * written before that names its class, species, background and items under the
 * old pack. `engine/migrate.js` rewrites those on read; this fixture is how we
 * keep proving it, in `tests/legacy-ids.test.js` and by eye in `dev/seed.html`.
 *
 *   node dev/seed.mjs          regenerate the fixture
 *   open /dev/seed.html        seed localStorage with it and render the result
 *
 * The JSON is committed on purpose: the page has to work without running a
 * script first, and a fixture that changes silently is not a fixture.
 */

import { join, resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { loadContent } from './load.js'
import { blankCharacter, fillChoices } from '../app/create.js'

const ROOT = resolve(import.meta.dirname, '..')
const content = loadContent(join(ROOT, 'packs'))

const doc = fillChoices(blankCharacter(content, {
  name: 'Borin (saved in b52)',
  classes: [{ classId: 'srd-5.2.1:fighter', level: 4 }],
  speciesId: 'srd-5.2.1:human',
  backgroundId: 'srd-5.2.1:soldier',
  abilities: { str: 16, dex: 13, con: 15, int: 10, wis: 12, cha: 8 },
}), content)

/** The old spelling, applied to every pack-namespaced id the document holds. */
const old = (id) => (typeof id === 'string' && id.startsWith('srd-5.2.1:')
  ? `srd-5.1:${id.slice('srd-5.2.1:'.length)}`
  : id)

const legacy = {
  ...doc,
  id: 'c-legacy',
  ruleset: '5.1',
  species: old(doc.species),
  background: old(doc.background),
  classes: doc.classes.map((c) => ({ ...c, classId: old(c.classId) })),
  items: doc.items.map((it) => ({ ...it, itemId: old(it.itemId) })),
}

const out = join(ROOT, 'dev/legacy-doc.json')
writeFileSync(out, `${JSON.stringify(legacy, null, 2)}\n`)
console.log(`wrote dev/legacy-doc.json — ${legacy.classes[0].classId}, ${legacy.items.length} items, ${Object.keys(legacy.picks).length} answered nodes`)
