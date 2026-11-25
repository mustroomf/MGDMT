import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

/**
 * The right pane must answer "what am I choosing?" for every kind of option the
 * pickers offer. Spells were the hole: they carry `entries`, not `description`,
 * so the generic fallback said "No description in the pack" — or, in the
 * creator, nothing at all because no handler was wired.
 */

class El {
  constructor() {
    this.childNodes = []
    this.style = { setProperty: () => {}, getPropertyValue: () => '' }
    this.dataset = {}
    this.attrs = {}
    this.className = ''
    this.listeners = {}
  }
  append(...kids) { this.childNodes.push(...kids.map((k) => (typeof k === 'string' ? new TextNode(k) : k))) }
  setAttribute(name, value) { this.attrs[name] = value }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  get textContent() {
    return this.childNodes.map((c) => (c instanceof TextNode ? c.data : c.textContent)).join('')
  }
  has(className) { return String(this.className).split(/\s+/).includes(className) }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this)
    for (const child of this.childNodes) if (child.findAll) child.findAll(pred, out)
    return out
  }
}

class TextNode {
  constructor(data) { this.data = data; this.nodeType = 3 }
  get textContent() { return this.data }
}

class Frag {
  constructor() { this.childNodes = [] }
  append(...kids) { this.childNodes.push(...kids.map((k) => (typeof k === 'string' ? new TextNode(k) : k))) }
  get textContent() {
    return this.childNodes.map((c) => (c instanceof TextNode ? c.data : c.textContent)).join('')
  }
}

globalThis.Node = El
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (data) => new TextNode(data),
  createDocumentFragment: () => new Frag(),
}

const { loadContent } = await import('../dev/load.js')
const { blankCharacter, fillChoices } = await import('../app/create.js')
const { derive } = await import('../engine/derive.js')
const { optionCard, optionIcon } = await import('../app/options.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const hero = fillChoices(blankCharacter(content, {
  name: 'Vesh',
  classes: [{ classId: 'srd-5.2.1:sorcerer', level: 3 }],
  abilities: { str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 16 },
}), content)
const sheet = derive(hero, content)

/** body rows are sometimes plain strings, sometimes DOM nodes */
const text = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.textContent)).join(' ')
const lineText = (row) => (typeof row.node === 'string' ? row.node : row.node.textContent)

const card = (entity, extra = {}) => optionCard({
  node: { id: 'n', kind: 'grant', label: 'Spells' },
  state: { id: entity.$id, available: true },
  entity,
  sheet,
  ...extra,
})

test('a spell option shows the stat block, not a fallback sentence', () => {
  const result = card(content.get('srd-5.2.1:fireball'))
  const stat = result.statline.map((row) => `${row.label} ${lineText(row)}`).join(' | ')
  assert.match(stat, /Casting Time/)
  assert.match(stat, /Components/)
  assert.match(stat, /Range/)
  assert.match(stat, /Duration/)
  assert.ok(result.body.length > 0, 'the printed body comes through')
  assert.ok(!text(result.body).includes('No description in the pack'), 'a spell is never "no description"')
})

test('a spell option names the character’s own numbers', () => {
  const result = card(content.get('srd-5.2.1:charm_person'))
  assert.ok(result.chips.some((chip) => /^DC \d+$/.test(chip)), `got ${result.chips.join(',')}`)
})

test('a spell option says whether it is already chosen', () => {
  const result = card(content.get('srd-5.2.1:charm_person'), { chosen: true })
  assert.ok(result.chips.includes('chosen'))
})

test('a non-spell option still uses its own description', () => {
  const result = card(content.get('srd-5.2.1:defense'))
  const body = text(result.body)
  assert.match(body, /wearing armor/i)
  assert.equal(result.title, 'Defense')
})

test('an option with nothing written about it says so, once', () => {
  const result = card({ $id: 'x:unknown', id: 'unknown', kind: 'thing', name: 'Unknown' })
  assert.match(text(result.body), /No description in the pack/)
})

test('spell options carry a glyph again; spells and weapons differ', () => {
  assert.deepEqual(optionIcon(content.get('srd-5.2.1:mage_hand')), { glyph: 'cantrip', tone: 'conjuration' })
  assert.equal(optionIcon(content.get('srd-5.2.1:fireball')).glyph, 'magic')
  assert.deepEqual(optionIcon(content.get('srd-5.2.1:greatsword')), { glyph: 'melee', tone: 'weapon' })
  assert.equal(optionIcon(content.get('srd-5.2.1:defense')), null)
})
