/**
 * Characters saved before b53 name their class `srd-5.1:fighter`. The pack is
 * `srd-5.2.1` now, and `content.get` aliases the old spelling, so *lookups*
 * still resolve — but every comparison of a stored id against a content id saw
 * two different things. That is how the leveling screen lost every node: it
 * asked "is this node mine?" with `node.$def === classId` and got false 10
 * times out of 11.
 *
 * The fix is a document migration, not a patch at each comparison: one stale
 * namespace would otherwise have to be forgiven in every future call site.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

class El {
  constructor() {
    this.childNodes = []
    this.style = { setProperty: () => {}, getPropertyValue: () => '' }
    this.dataset = {}
    this.attrs = {}
    this.className = ''
    this.listeners = {}
  }
  append(...kids) { this.childNodes.push(...kids) }
  setAttribute(name, value) { this.attrs[name] = value }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  get textContent() {
    return this.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join('')
  }
  has(className) { return String(this.className).split(/\s+/).includes(className) }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this)
    for (const child of this.childNodes) if (child.findAll) child.findAll(pred, out)
    return out
  }
  click() { for (const fn of this.listeners.click ?? []) return fn() }
}
class TextNode { constructor(data) { this.data = data; this.nodeType = 3 } }
class Frag extends El {
  append(...kids) { this.childNodes.push(...kids.map((k) => (typeof k === 'string' ? new TextNode(k) : k))) }
}
globalThis.Node = El
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (text) => new TextNode(String(text)),
  createDocumentFragment: () => new Frag(),
}
globalThis.location = { hash: '#/home' }

const { loadContent } = await import('../dev/load.js')
const { blankCharacter, fillChoices } = await import('../app/create.js')
const { migrateCharacter, LEGACY_PACK } = await import('../engine/migrate.js')
const { derive } = await import('../engine/derive.js')
const { renderLeveling } = await import('../app/screens/leveling.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function made(level = 4) {
  return fillChoices(blankCharacter(content, {
    name: 'Vess',
    classes: [{ classId: `${PACK}:fighter`, level }],
    speciesId: `${PACK}:human`,
    backgroundId: `${PACK}:soldier`,
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
}

/** The same character as b52 wrote it: every pack id under the old pack name. */
function asSavedInB52(doc) {
  const old = (id) => (typeof id === 'string' && id.startsWith(`${PACK}:`)
    ? `${LEGACY_PACK}:${id.slice(PACK.length + 1)}`
    : id)
  return {
    ...doc,
    species: old(doc.species),
    background: old(doc.background),
    classes: doc.classes.map((c) => ({ ...c, classId: old(c.classId) })),
    items: doc.items.map((it) => ({ ...it, itemId: old(it.itemId) })),
  }
}

const store = () => ({
  content,
  ui: {},
  flash: null,
  emit: () => {},
  saveCharacter: async () => {},
  overlay: { open: () => {} },
})
const inspector = { element: new El(), show: () => {} }
const rootOf = (view) => view?.center ?? view
const rows = (doc) => rootOf(renderLeveling(store(), doc, derive(doc, content), inspector))
  .findAll((el) => el.has('node'))

// ------------------------------------------------------------------- the bug

test('legacy: a pre-b53 save still shows its class leveling nodes', () => {
  const current = rows(made())
  const legacy = rows(migrateCharacter(asSavedInB52(made())))

  assert.ok(current.length >= 8, `the current-save baseline has nodes to lose (${current.length})`)
  assert.equal(
    legacy.length,
    current.length,
    `a save naming the old pack is the same character; ${current.length} nodes became ${legacy.length}`,
  )
})

test('legacy: the node labels are the same ones, not a coincidental count', () => {
  const labels = (doc) => rows(doc).map((el) => el.textContent.replace(/\s+/g, ' ').trim()).sort()
  assert.deepEqual(labels(migrateCharacter(asSavedInB52(made()))), labels(made()))
})

test('legacy: unmigrated, the old save is exactly the bug the table saw', () => {
  // Pinned as a description of the defect, not as desired behaviour: if the
  // storage seam ever stops migrating, this test is what explains the report.
  assert.ok(
    rows(asSavedInB52(made())).length < rows(made()).length,
    'a stale pack id is what hid the nodes — the migration is the fix, not the screen',
  )
})

// --------------------------------------------------------------- the migration

test('legacy: migration rewrites every pack-namespaced id in the document', () => {
  const old = asSavedInB52(made())
  assert.match(old.classes[0].classId, /^srd-5\.1:/, 'the fixture really is stale')
  assert.match(old.items[0].itemId, /^srd-5\.1:/, 'including the inventory')

  const next = migrateCharacter(old)
  assert.equal(next.classes[0].classId, `${PACK}:fighter`)
  assert.equal(next.species, `${PACK}:human`)
  assert.equal(next.background, `${PACK}:soldier`)
  assert.ok(next.items.every((it) => it.itemId.startsWith(`${PACK}:`)), 'every item is renamed')
})

test('legacy: migration leaves a current document alone', () => {
  const doc = made()
  assert.deepEqual(migrateCharacter(doc), doc)
})

test('legacy: after migration every id resolves to itself', () => {
  const next = migrateCharacter(asSavedInB52(made()))
  const ids = [next.species, next.background, ...next.classes.map((c) => c.classId),
    ...next.items.map((it) => it.itemId)]
  for (const id of ids) {
    assert.equal(content.get(id)?.$id, id, `${id} is canonical, so no comparison can be fooled`)
  }
})

test('legacy: a bare id (no pack prefix) is not touched', () => {
  // picks store bare ids — `champion`, not `srd-5.2.1:champion`
  const doc = made()
  const next = migrateCharacter(doc)
  assert.deepEqual(next.picks, doc.picks)
})

// ------------------------------------------------------------- the storage seam

/** localStorage, in a Map. Only what `createPlatform` actually touches. */
function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed))
  return {
    get length() { return map.size },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

const { createPlatform } = await import('../app/platform.js')
const stale = asSavedInB52(made())
const key = `goobable/v1/character/${stale.id}`

test('legacy: reading a stored character hands back canonical ids', async () => {
  const platform = createPlatform(memoryStorage({ [key]: JSON.stringify(stale) }))
  const doc = await platform.load('character', stale.id)
  assert.equal(doc.classes[0].classId, `${PACK}:fighter`)
  assert.ok(doc.items.every((it) => it.itemId.startsWith(`${PACK}:`)))
})

test('legacy: saving rewrites the stored bytes, so the fix is not re-applied forever', async () => {
  const storage = memoryStorage({ [key]: JSON.stringify(stale) })
  const platform = createPlatform(storage)
  const doc = await platform.load('character', stale.id)
  await platform.save('character', doc)
  assert.doesNotMatch(storage.getItem(key), /srd-5\.1:/, 'nothing stale is left at rest')
})

test('legacy: sessions are not touched by the character migration', async () => {
  const platform = createPlatform(memoryStorage())
  const session = await platform.save('session', { id: 's1', name: 'Night 1', log: [] })
  assert.equal(session.name, 'Night 1')
  assert.equal(session.classes, undefined)
})
