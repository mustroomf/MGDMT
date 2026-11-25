/**
 * The level-up list, as a person reads it.
 *
 * Two reports:
 *
 *   "put feat options under the feat so on display it doesn't show two 'Feats'
 *    when there really is just one"
 *   "make the entire list of options yellow as long as the list is incomplete,
 *    so the user doesn't have to scroll up or click blindly"
 *
 * The Ability Score Improvement is an `either` node whose `feat` branch is a
 * `grant` node with the *same label* — so it rendered as two rows called "Feat"
 * and hid the five printed feats behind a second click. Folding keeps one row and
 * hangs the feats underneath.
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
const { applyPick, pendingNodes } = await import('../engine/choices.js')
const { renderLeveling } = await import('../app/screens/leveling.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const P = 'srd-5.2.1'

function fighter(level = 4) {
  return fillChoices(blankCharacter(content, {
    name: 'Vess',
    classes: [{ classId: `${P}:fighter`, level }],
    speciesId: `${P}:human`,
    backgroundId: `${P}:soldier`,
    abilities: { str: 16, dex: 13, con: 15, int: 10, wis: 12, cha: 8 },
  }), content)
}

/**
 * Answer everything this character still owes: the ASI, and the background's
 * split scores (the Soldier's "+1 to two" needs the two abilities named).
 */
function settled(doc) {
  let out = applyPick(doc, 'fighter.l4.asi', ['plus_two'], content)
  out = applyPick(out, 'fighter.l4.asi/plus_two', ['str'], content)
  // The Soldier's spread offers Str, Dex or Con — the printed three.
  out = applyPick(out, 'soldier.l1.ability/two_one/plus2', ['dex'], content)
  return applyPick(out, 'soldier.l1.ability/two_one/plus1', ['con'], content)
}

const store = () => ({
  content, ui: {}, flash: null, emit: () => {},
  overlay: { open: () => {} }, saveCharacter: async () => {}, working: null,
})
const inspector = { element: new El(), show: () => {} }
const screen = (doc) => {
  const view = renderLeveling(store(), doc, derive(doc, content), inspector)
  return view.center ?? view
}
/** Node rows whose label is `name`; the glyph in front of it is not the label. */
const rowsNamed = (doc, name) => screen(doc)
  .findAll((el) => el.has('node'))
  .filter((el) => el.textContent.replace(/\s+/g, ' ').replace(/^[○●·]/, '').trim().startsWith(name))

// ───────────────────────────────────────────────────── one "Feat", not two

test('feat branch: the ASI is one row, and the feat list is not a second one', () => {
  const doc = applyPick(fighter(4), 'fighter.l4.asi', ['feat'], content)
  assert.equal(rowsNamed(doc, 'Ability Score Improvement').length, 1, 'the row that owns the question')
  assert.equal(rowsNamed(doc, 'Feat').length, 0, 'no second row with the branch title')
})

test('feat branch: the printed feats hang under that row, without a click', () => {
  const doc = applyPick(fighter(4), 'fighter.l4.asi', ['feat'], content)
  const nested = screen(doc).findAll((el) => el.has('node-wrap--nested'))
  assert.equal(nested.length, 1, 'exactly one folded branch is open')
  const text = nested[0].textContent.replace(/\s+/g, ' ')
  for (const feat of ['Alert', 'Magic Initiate', 'Savage Attacker', 'Skilled', 'Grappler']) {
    assert.match(text, new RegExp(feat), `${feat} is offered in place`)
  }
})

test('feat branch: choosing +2 leaves no feat list on screen', () => {
  const doc = settled(fighter(4))
  assert.equal(screen(doc).findAll((el) => el.has('node-wrap--nested')).length, 0,
    'the branch was not taken, so nothing hangs under the row')
})

test('feat branch: a taken feat is named on the row, not on a separate line', () => {
  let doc = applyPick(fighter(4), 'fighter.l4.asi', ['feat'], content)
  doc = applyPick(doc, 'fighter.l4.asi/feat', ['savage_attacker'], content)
  const [row] = rowsNamed(doc, 'Ability Score Improvement')
  assert.match(row.textContent, /Savage Attacker/, 'the answer, not the question')
})

// ────────────────────────────────────────── the list tints while it is open

test('incomplete: a class with an unanswered node tints its whole list', () => {
  const doc = fighter(4)
  assert.ok(pendingNodes(doc, content).length > 0, 'a level-4 fighter still owes an ASI')
  const frame = screen(doc).findAll((el) => el.has('klass--incomplete'))
  assert.equal(frame.length, 1, 'the fighter frame is marked')
})

test('incomplete: the tint clears once nothing is waiting', () => {
  const doc = settled(fighter(4))
  assert.deepEqual(pendingNodes(doc, content).map((n) => n.id), [], 'nothing left to answer')
  assert.equal(screen(doc).findAll((el) => el.has('klass--incomplete')).length, 0, 'and no tint')
})

test('incomplete: the fold does not hide the child’s unanswered state', () => {
  // The ASI branch is answered ("feat") but the feat itself is not: the parent
  // row has to stay unresolved, or the list would look finished.
  const doc = applyPick(fighter(4), 'fighter.l4.asi', ['feat'], content)
  const [row] = rowsNamed(doc, 'Ability Score Improvement')
  assert.ok(row.has('node--unresolved'), 'the folded branch keeps the parent waiting')
  assert.equal(screen(doc).findAll((el) => el.has('klass--incomplete')).length, 1, 'and the list is tinted')
})
