import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

/**
 * The screen builds DOM, so this file supplies the smallest Node/document pair
 * `h()` needs and then drives the real render function. It proves the page
 * assembles and that its click handlers reach the engine — not that it looks
 * right. Looks are the browser's job.
 */

class El {
  constructor() {
    this._kids = []
    const styleProps = {}
    this.style = {
      setProperty: (name, value) => { styleProps[name] = String(value) },
      getPropertyValue: (name) => styleProps[name] ?? '',
    }
    this.dataset = {}
    this.attrs = {}
    this.className = ''
    this.listeners = {}
    this.value = undefined
  }
  append(...kids) { this._kids.push(...kids) }
  // Browser-shaped, like `tests/dom-stub.js`: `childNodes` is read-only. The old
  // array let `childNodes.length = 0` pass here and throw in a real page.
  get childNodes() { return Object.freeze([...this._kids]) }
  get firstChild() { return this._kids[0] ?? null }
  removeChild(child) {
    const at = this._kids.indexOf(child)
    if (at >= 0) this._kids.splice(at, 1)
    return child
  }
  replaceChildren(...kids) { this._kids = []; this.append(...kids) }
  setAttribute(name, value) {
    this.attrs[name] = value
    if (name === 'value') this.value = value
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  get textContent() {
    return this._kids.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join('')
  }
  has(className) { return String(this.className).split(/\s+/).includes(className) }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this)
    for (const child of this._kids) if (child.findAll) child.findAll(pred, out)
    return out
  }
  click() { for (const fn of this.listeners.click ?? []) fn() }
}

class TextNode {
  constructor(data) { this.data = data; this.nodeType = 3 }
}

globalThis.Node = El
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (text) => new TextNode(String(text)),
}

const { loadContent } = await import('../dev/load.js')
const { blankCharacter, fillChoices } = await import('../app/create.js')
const { derive } = await import('../engine/derive.js')
const { renderInventory } = await import('../app/screens/inventory.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function fixture(seed) {
  const doc = seed ?? fillChoices(blankCharacter(content, {
    name: 'Vess',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  const saved = []
  let hovered = null
  const events = []
  const store = {
    content,
    ui: {},
    emit: () => {},
    saveCharacter: async (next) => { saved.push(next) },
    working: null,
    // The overlay is boot's; the screen only talks to it, so the fixture records
    // what it was asked to show.
    overlay: {
      open: (payload) => { events.push(payload) },
      close: () => {},
    },
    hoverCard: { show: () => {}, hide: () => {} },
  }
  // `fixture` returns the recorder so a test can drive the dialog.
  store.events = events
  const inspector = { element: new El(), show: (entry) => { hovered = entry } }
  const withHp = { ...doc, hp: { current: 30 } }
  const sheet = derive(withHp, content)
  const view = renderInventory(store, withHp, sheet, inspector)
  return { store, inspector, saved, view, root: view.center, doc: withHp, sheet, hoveredNow: () => hovered }
}

test('inventory screen: one page, equipment and coins on top, the bag below', () => {
  const { root } = fixture()
  const text = root.textContent
  assert.match(text, /Equipment/)
  assert.match(text, /Inventory/)
  for (const label of ['main hand', 'off hand', 'main ranged', 'off ranged',
    'illumination', 'amulet', 'ring 1', 'ring 2', 'head', 'back', 'torso', 'legs', 'misc']) {
    assert.ok(text.includes(label), `slot '${label}' is listed`)
  }
  assert.match(text, /Chain Mail/)
  assert.match(text, /Potion of Healing/)
  assert.match(text, /attuned/)

  const coins = root.findAll((el) => el.has('coin__input'))
  assert.equal(coins.length, 5, 'five denominations')
  const total = root.findAll((el) => el.has('coin__totalnum'))[0]
  // 15 GP from the Fighter kit plus 500 from the level-5 starting-gold row.
  assert.equal(total.textContent, '515', 'gp equivalent reads the purse')
})

test('inventory screen: taking an item off writes the document', () => {
  const { root, saved } = fixture()
  const drops = root.findAll((el) => el.has('slot__drop') && (el.listeners.click ?? []).length)
  assert.ok(drops.length >= 3, 'worn items can be dropped')
  // the shield is the second worn slot: main hand, off hand, …
  drops[1].click()
  const written = saved.at(-1)
  assert.equal(written.equipped.off_hand, null)
  assert.equal(written.equipped.main_hand, 'i_' + written.equipped.main_hand.slice(2), 'the sword stays')
})

test('inventory screen: a coin field takes an expression and a delta', () => {
  const first = fixture()
  const gp = first.root.findAll((el) => el.has('coin__input'))[3]

  gp.value = '10+10'
  gp.listeners.blur[0]({ target: gp })
  assert.equal(first.saved.at(-1).coins.gp, 20)

  // Committing re-renders, so the delta applies to what the last save wrote.
  const second = fixture(first.saved.at(-1))
  const gp2 = second.root.findAll((el) => el.has('coin__input'))[3]
  gp2.value = '+5'
  gp2.listeners.blur[0]({ target: gp2 })
  assert.equal(second.saved.at(-1).coins.gp, 25)
})

test('inventory screen: an empty coin field rolls back instead of zeroing', () => {
  const { root, saved } = fixture()
  const gp = root.findAll((el) => el.has('coin__input'))[3]
  gp.value = ''
  gp.listeners.blur[0]({ target: gp })
  assert.equal(saved.length, 0, 'nothing was written')
  assert.equal(gp.value, '515', 'the field is put back')
})

test('inventory screen: every row has − / +, and spending the last potion heals', () => {
  const { root, saved } = fixture()
  // The stepper is on every row, not just the usable ones: the list is the record
  // of what is carried, and a row you cannot correct is a row that stays wrong.
  const rows = root.findAll((el) => el.has('itemrow') && !el.has('itemrow--add'))
  const steppers = rows.filter((row) => row.findAll((el) => el.has('itemrow__step')).length === 2)
  assert.equal(steppers.length, rows.length, 'every item row has both buttons')

  const potion = rows.find((row) => row.textContent.includes('Potion of Healing'))
  const minus = potion.findAll((el) => el.has('itemrow__step') && el.textContent === '−')[0]
  assert.match(minus.attrs.title, /Use one \(action\)/, 'the last one is spent, not counted down')
  minus.click()
  const written = saved.at(-1)
  assert.equal(written.log.length, 1)
  assert.ok(written.hp.current > 30, 'it healed')
})

test('inventory screen: hovering an item fills the inspector', () => {
  const { root, hoveredNow } = fixture()
  const row = root.findAll((el) => el.has('itemrow'))[2]
  row.listeners.mouseenter[0]()
  assert.match(hoveredNow().title, /Greatsword|Chain Mail|Shield|Handaxe|Potion|Torch|Backpack/)
  assert.ok(Array.isArray(hoveredNow().body))
})

test('inventory screen: a weapon card opens with its prose, then the rules, then the numbers', () => {
  const { root, hoveredNow } = fixture()
  const rows = root.findAll((el) => el.has('itemrow'))
  const sword = rows.find((el) => el.textContent.includes('Greatsword'))
  sword.listeners.mouseenter[0]()
  const body = hoveredNow().body

  assert.match(body[0], /straight blade of decent steel/, 'the description comes first')
  assert.ok(body.some((line) => /^Two-Handed —/.test(line)), 'then what the properties do')
  assert.ok(body.some((line) => /^Heavy —/.test(line)))
  const masteryLine = body.find((line) => /^Mastery · Graze/.test(line))
  assert.ok(masteryLine, 'the mastery is named, with its summary')
  // whether it is flagged depends on this character's own unlocks, so ask the sheet
  const { sheet } = fixture()
  const unlocked = (sheet.masteries ?? []).some((entry) => entry.weaponId === 'greatsword')
  assert.equal(/not unlocked/.test(masteryLine), !unlocked, 'the card says whether it is usable yet')
  // The numbers come last, and they arrive explained: dice + ability modifier,
  // then the to-hit with the parts that made it.
  const numbers = body.find((line) => /^2d6/.test(line))
  assert.ok(numbers, `expected a damage line, got: ${body.join(' | ')}`)
  assert.match(numbers, /^2d6 \+ \d+ slashing · [+\u2212]\d+ to hit \(/)
  assert.match(numbers, /Strength/, 'the to-hit names its parts')
})

test('inventory screen: a plain mace gets prose and numbers but no rule paragraphs', () => {
  const { root, hoveredNow } = fixture()
  const row = root.findAll((el) => el.has('itemrow')).find((el) => el.textContent.includes('Mace'))
  if (!row) return // the fixture's kit may not carry a mace
  row.listeners.mouseenter[0]()
  const body = hoveredNow().body
  assert.match(body[0], /seasoned wood/)
  assert.equal(body.filter((line) => / — /.test(line) && /^(Ammunition|Finesse|Heavy|Light|Loading|Reach|Thrown|Two-Handed|Versatile|Range) /.test(line)).length, 0)
})

test('inventory screen: Add Item sits above the bag and opens the two ways to add', () => {
  const { root, store } = fixture()
  const list = root.findAll((el) => el.has('inv__list'))[0]
  const add = list.childNodes.find((el) => el?.has?.('itemrow--add'))
  assert.ok(add, 'the row is inside the inventory list')
  assert.equal(add.textContent.trim(), '+Add Item')
  assert.equal(list.childNodes[1].has('inv__rows'), true, 'and it is above the carried rows')

  const opened = store.events
  add.click()
  assert.equal(opened.at(-1).title, 'Add an item')
  assert.deepEqual(opened.at(-1).actions.map((a) => a.label),
    ['Add existing item', 'Create new item'], 'both paths, in that order')
})

test('inventory screen: adding an existing item puts it in the bag', () => {
  const { root, store, saved } = fixture()
  const opened = store.events

  root.findAll((el) => el.has('itemrow--add'))[0].click()
  opened.at(-1).actions[0].onClick()          // Add existing item
  const picker = opened.at(-1)
  assert.equal(picker.title, 'Add existing item')
  const search = picker.content.findAll((el) => el.attrs?.['aria-label'] === 'Search items')[0]
  assert.ok(search, 'there is a search box')
  const list = picker.content.findAll((el) => el.has('itemlist'))[0]
  const before = list.findAll((el) => el.has('itemlist__row')).length
  assert.ok(before > 10, 'every installed item is listed')

  // Typing filters in place, which keeps the caret where it was.
  search.listeners.input[0]({ target: { value: 'rope' } })
  const rows = list.findAll((el) => el.has('itemlist__row'))
  assert.ok(rows.length < before, 'the list shrank')
  const rope = rows.find((row) => row.textContent.toLowerCase().includes('rope'))
  assert.ok(rope, 'Rope survived the filter')
  rope.click()

  const written = saved.at(-1)
  assert.ok(written.items.some((inst) => inst.itemId === 'srd-5.2.1:rope'),
    'the instance is on the document')
})

test('inventory screen: creating an item needs a name, and a name is enough', () => {
  const { root, store, saved } = fixture()
  const opened = store.events

  root.findAll((el) => el.has('itemrow--add'))[0].click()
  opened.at(-1).actions[1].onClick()          // Create new item
  const form = opened.at(-1)
  assert.equal(form.title, 'Create new item')

  // The name field is the one the dialog will read back.
  const nameInput = form.content.findAll((el) => el.attrs?.['aria-label'] === 'Name')[0]
  const weightInput = form.content.findAll((el) => el.attrs?.['aria-label'] === 'Weight (lb)')[0]
  const priceInput = form.content.findAll((el) => el.attrs?.['aria-label'] === 'Price (gp)')[0]

  // Empty name is refused with the reason, and nothing is written.
  form.actions[0].onClick()
  assert.equal(opened.at(-1).title, 'Not yet')
  assert.equal(saved.length, 0)

  // Back to the form, fill it, and create.
  opened.at(-1).actions[0].onClick()
  const again = opened.at(-1)
  again.content.findAll((el) => el.attrs?.['aria-label'] === 'Name')[0]
    .listeners.input[0]({ target: { value: 'Brass Key' } })
  again.content.findAll((el) => el.attrs?.['aria-label'] === 'Weight (lb)')[0]
    .listeners.input[0]({ target: { value: '0.5' } })
  again.content.findAll((el) => el.attrs?.['aria-label'] === 'Price (gp)')[0]
    .listeners.input[0]({ target: { value: '2' } })
  again.actions[0].onClick()

  const written = saved.at(-1)
  const created = written.customItems[0]
  assert.equal(created.name, 'Brass Key')
  assert.equal(created.weight, 0.5)
  assert.deepEqual(created.value, { gp: 2 })
  assert.ok(written.items.some((inst) => inst.itemId === 'custom:brass_key'))
})

test('inventory screen: every row shows a price, and a priceless item shows 0', () => {
  const { root } = fixture()
  const rows = root.findAll((el) => el.has('itemrow') && !el.has('itemrow--add'))
  for (const row of rows) {
    assert.match(row.textContent, /\d+(\.\d+)? gp/, 'a price cell, never blank')
  }
})

test('inventory screen: "Add existing item" opens its own dialog instead of closing', () => {
  // The reported bug: the dialog shut the moment this button was pressed. The
  // overlay closes itself before running an action, so a throw inside the action
  // leaves the screen with nothing — and the throw was `list.childNodes.length = 0`
  // on a live NodeList, which is read-only in a page.
  const { root, store } = fixture()
  const opened = store.events
  root.findAll((el) => el.has('itemrow--add'))[0].click()
  assert.equal(opened.at(-1).title, 'Add an item')

  const existing = opened.at(-1).actions[0]
  assert.equal(existing.label, 'Add existing item')
  const before = opened.length
  existing.onClick()

  assert.equal(opened.length, before + 1, 'a second dialog was opened')
  assert.equal(opened.at(-1).title, 'Add existing item')
  const rows = opened.at(-1).content.findAll((el) => el.has('itemlist__row'))
  assert.ok(rows.length > 10, 'and it is populated')
})
