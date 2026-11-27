/**
 * Export and import of the whole library.
 *
 * The point is the origin: `localStorage` is per host, so the same person on the
 * same machine at a different address has a different set of characters. A round
 * trip through a file has to be lossless, and an import must never overwrite the
 * library it lands in.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { validateCharacter } from '../engine/schema.js'
import {
  characterFilename, exportCharacter, exportCharacters, importCharacters, transferFilename,
} from '../app/transfer.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

/** The smallest platform that behaves like `createPlatform` over a Map. */
function fakePlatform(seed = {}) {
  const store = new Map(Object.entries(seed).map(([id, doc]) => [id, JSON.stringify(doc)]))
  return {
    store,
    async list(kind) {
      return [...store.keys()]
        .filter((key) => key.startsWith(`${kind}/`))
        .map((key) => ({ id: key.slice(kind.length + 1), name: key, updatedAt: 0 }))
    },
    async load(kind, id) {
      const raw = store.get(`${kind}/${id}`)
      return raw ? JSON.parse(raw) : null
    },
    async save(kind, doc) {
      store.set(`${kind}/${doc.id}`, JSON.stringify(doc))
      return doc
    },
  }
}

function character(id, over = {}) {
  return {
    id,
    name: `Char ${id}`,
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: 'srd-5.2.1:fighter', level: 1 }],
    species: 'srd-5.2.1:human',
    background: null,
    abilities: { str: 12, dex: 12, con: 12, int: 12, wis: 12, cha: 12 },
    picks: {},
    items: [],
    equipped: {},
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

test('transfer: an export carries every character, and nothing else', async () => {
  const platform = fakePlatform({ 'character/a': character('a'), 'character/b': character('b') })
  const payload = await exportCharacters(platform, { at: Date.UTC(2026, 10, 26, 12, 0, 0) })
  assert.equal(payload.kind, 'goobable/characters')
  assert.equal(payload.version, 1)
  assert.deepEqual(payload.characters.map((doc) => doc.id).sort(), ['a', 'b'])
  assert.match(payload.exportedAt, /^2026-11-26T12:00:00/)
})

test('transfer: the filename sorts by date and has no spaces', () => {
  const name = transferFilename(Date.UTC(2026, 10, 26, 9, 4, 5))
  assert.equal(name, 'goobable-characters-2026-11-26-09-04-05.json')
})

test('transfer: one character exports alone, in the shape the library importer reads', async () => {
  const platform = fakePlatform({ 'character/a': character('a'), 'character/b': character('b') })
  const payload = await exportCharacter(platform, 'a', { at: Date.UTC(2026, 10, 26, 12, 0, 0) })
  assert.equal(payload.kind, 'goobable/characters', 'the same kind, so the same importer')
  assert.equal(payload.version, 1)
  assert.deepEqual(payload.characters.map((doc) => doc.id), ['a'], 'only the one asked for')
  assert.deepEqual(payload.characters[0], character('a'), 'and all of it')

  // The file has to survive the library's own import path, or it is not an export.
  const target = fakePlatform()
  const result = await importCharacters(target, JSON.stringify(payload), {
    validate: (doc) => validateCharacter(doc, content),
  })
  assert.deepEqual(result.added.map((entry) => entry.name), ['Char a'])
})

test('transfer: a character that is not there exports nothing, rather than an empty file', async () => {
  const platform = fakePlatform({ 'character/a': character('a') })
  assert.equal(await exportCharacter(platform, 'gone'), null)
})

test('transfer: a single-character filename carries the name', () => {
  const at = Date.UTC(2026, 10, 26, 9, 4, 5)
  assert.equal(characterFilename(character('a', { name: 'Vesna the Bold' }), at),
    'goobable-vesna-the-bold-2026-11-26-09-04-05.json')
  assert.equal(characterFilename(character('a', { name: '  ' }), at),
    'goobable-character-2026-11-26-09-04-05.json', 'an unnamed character still gets a name')
  assert.equal(characterFilename({ name: 'Sir Roderick, of the Vale!' }, at),
    'goobable-sir-roderick-of-the-vale-2026-11-26-09-04-05.json',
    'punctuation and runs of space collapse to one dash')
})

test('transfer: a round trip into an empty library is lossless', async () => {
  const source = fakePlatform({
    'character/a': character('a', { level: 3, classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }] }),
  })
  const payload = await exportCharacters(source)

  const target = fakePlatform()
  const result = await importCharacters(target, JSON.stringify(payload), {
    validate: (doc) => validateCharacter(doc, content),
  })
  assert.equal(result.added.length, 1)
  assert.deepEqual(result.skipped, [])
  const back = await target.load('character', 'a')
  assert.equal(back.level, 3, 'the numbers survive')
  assert.equal(back.name, 'Char a')
})

test('transfer: an id that already exists is imported beside it, never over it', async () => {
  const payload = { kind: 'goobable/characters', version: 1, characters: [character('a', { name: 'From file' })] }
  const target = fakePlatform({ 'character/a': character('a', { name: 'Already here' }) })

  const result = await importCharacters(target, JSON.stringify(payload))
  assert.equal(result.added.length, 1)
  assert.equal(result.added[0].id, 'a-2', 'a fresh id')
  assert.equal((await target.load('character', 'a')).name, 'Already here', 'the local copy is untouched')
  assert.equal((await target.load('character', 'a-2')).name, 'From file')
})

test('transfer: a bad file is refused with a sentence, not a stack trace', async () => {
  const platform = fakePlatform()
  assert.match((await importCharacters(platform, 'not json')).error, /not JSON/)
  assert.match((await importCharacters(platform, '{"kind":"goobable/sessions"}')).error, /no characters/)
})

test('transfer: one broken character does not cost you the others', async () => {
  const payload = {
    kind: 'goobable/characters',
    version: 1,
    characters: [character('ok'), { id: 'broken', name: 'Broken', level: 99, classes: [] }],
  }
  const platform = fakePlatform()
  const result = await importCharacters(platform, JSON.stringify(payload), {
    validate: (doc) => validateCharacter(doc, content),
  })
  assert.equal(result.added.length, 1)
  assert.equal(result.added[0].id, 'ok')
  assert.equal(result.skipped.length, 1)
  assert.match(result.skipped[0].name, /Broken/)
})
