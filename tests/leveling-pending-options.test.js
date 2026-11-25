/**
 * The list under an unanswered row says "still open" by itself.
 *
 *   "Can you make the options under unfinished selections list all yellow, cuz
 *    the lists can get very long, and there could be multiple incomplete
 *    selections"
 *
 * The frame around a class was not enough for two reasons: a cantrip or spell
 * list runs past the window, so the row that owns it scrolls away — and a folded
 * branch puts a *second* list on screen at the same time, so "which of these two
 * am I still working on?" has to be answerable per list. The mark therefore
 * lives on the list, not only on the frame above it.
 *
 * Every fixture here is a Sorcerer, because a prepared caster is the case whose
 * lists are long enough to scroll and whose rows hide the frame.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

/* ── a DOM small enough to build the screen in ─────────────────────────── */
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
globalThis.Node = El
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (text) => new TextNode(String(text)),
  createDocumentFragment: () => new El(),
}
globalThis.location = { hash: '#/home' }

const { loadContent } = await import('../dev/load.js')
const { blankCharacter, fillChoices } = await import('../app/create.js')
const { derive } = await import('../engine/derive.js')
const { applyPick, availableOptions, allNodes, picksOf } = await import('../engine/choices.js')
const { renderLeveling } = await import('../app/screens/leveling.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const P = 'srd-5.2.1'

const sorcerer = (level = 4) => fillChoices(blankCharacter(content, {
  name: 'Nyx',
  classes: [{ classId: `${P}:sorcerer`, level }],
  speciesId: `${P}:human`,
  backgroundId: `${P}:soldier`,
  abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 16 },
}), content)

const store = (openNode = null) => ({
  content, ui: { openNode }, flash: null, emit: () => {},
  overlay: { open: () => {} }, saveCharacter: async () => {}, working: null,
})
const inspector = { element: new El(), show: () => {} }

/** Every rendered options list, in reading order, for one open row. */
const lists = (doc, openNode) => {
  const view = renderLeveling(store(openNode), doc, derive(doc, content), inspector)
  return (view.center ?? view).findAll((el) => el.has('node__options'))
}

/** The node's own id list, in the order the screen would offer it. */
const offers = (doc, nodeId) =>
  availableOptions(doc, allNodes(doc, content).find((node) => node.id === nodeId), content)

// ────────────────────────────────── a list with room in it marks itself

test('pending list: a list that still has room carries the mark', () => {
  // Two cantrips out of four — exactly the half-finished state the report is
  // about, and enough to make the list long.
  const doc = applyPick(sorcerer(4), 'sorcerer.l1.cantrips', ['acid_splash', 'chill_touch'], content)
  const [list] = lists(doc, 'sorcerer.l1.cantrips')
  assert.ok(list, 'the row is open, so its list is on screen')
  assert.ok(list.has('node__options--pending'), 'a half-answered list is marked')
})

test('pending list: a finished list drops the mark', () => {
  const doc = sorcerer(4) // fillChoices answers all four cantrips
  assert.equal(picksOf(doc, 'sorcerer.l1.cantrips').length, 4, 'the fixture really is answered')
  const [list] = lists(doc, 'sorcerer.l1.cantrips')
  assert.ok(list, 'the row can still be opened to change the answer')
  assert.equal(list.has('node__options--pending'), false, 'a finished list is not marked')
})

test('pending list: an empty list is marked from the first frame', () => {
  const doc = applyPick(sorcerer(4), 'sorcerer.l1.cantrips', [], content)
  const [list] = lists(doc, 'sorcerer.l1.cantrips')
  assert.ok(list.has('node__options--pending'), 'nothing chosen yet is the open case')
})

// ───────────────────────── a second list on screen marks itself as well

test('pending list: a folded branch marks its own list, without a click', () => {
  const doc = applyPick(sorcerer(4), 'sorcerer.l4.asi', ['feat'], content)
  const [list] = lists(doc, null)
  assert.ok(list, 'the feat list shows because the branch is unanswered')
  assert.ok(list.has('node__options--pending'), 'and it says so on the list itself')
})

test('pending list: two unfinished lists each carry their own mark', () => {
  let doc = applyPick(sorcerer(4), 'sorcerer.l4.asi', ['feat'], content)
  doc = applyPick(doc, 'sorcerer.l1.cantrips', ['acid_splash'], content)
  const shown = lists(doc, 'sorcerer.l1.cantrips')
  assert.equal(shown.length, 2, 'the open cantrip list and the folded feat list')
  for (const list of shown) {
    assert.ok(list.has('node__options--pending'), 'neither one relies on the other')
  }
})

// ────────────────────────────── the mark reaches the whole list

test('pending list: the level headings sit inside the marked list', () => {
  // A spell list is read by level; the headings have to be inside the same
  // element that carries the mark, or half the list stays grey.
  const doc = applyPick(sorcerer(4), 'sorcerer.l2.prepared',
    offers(sorcerer(4), 'sorcerer.l2.prepared').slice(0, 1), content)
  const [list] = lists(doc, 'sorcerer.l2.prepared')
  assert.ok(list.has('node__options--pending'), 'one spell of two still leaves the list open')
  assert.ok(list.findAll((el) => el.has('node__level')).length > 0, 'the headings are in there')
})
