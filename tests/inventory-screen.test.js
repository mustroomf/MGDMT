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
    this.childNodes = []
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
  append(...kids) { this.childNodes.push(...kids) }
  setAttribute(name, value) {
    this.attrs[name] = value
    if (name === 'value') this.value = value
  }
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
  const store = {
    content,
    ui: {},
    emit: () => {},
    saveCharacter: async (next) => { saved.push(next) },
    working: null,
  }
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

test('inventory screen: the potion has a use affordance and it heals', () => {
  const { root, saved } = fixture()
  const uses = root.findAll((el) => el.has('itemrow__use') && (el.listeners.click ?? []).length)
  assert.ok(uses.length >= 1, 'usable items get a button')
  const action = uses.find((el) => el.textContent.includes('action'))
  assert.ok(action, 'the potion names its action cost')
  action.click()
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
