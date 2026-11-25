import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

/**
 * The right-pane spell block is the one page of this tool a DM reads aloud, so
 * it is checked against the book rather than against itself: the printed header
 * line, the four labelled lines with components spelled out, and every dice
 * expression marked. The class list the book prints is deliberately absent.
 *
 * Same DOM stub as the screen tests — enough to build trees and read text.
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

class Fragment extends El {}

globalThis.Node = El
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (text) => new TextNode(String(text)),
  createDocumentFragment: () => new Fragment(),
}

const { loadContent } = await import('../dev/load.js')
const { spellCard, spellHeader, componentsNode, withDice } = await import('../app/spells.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const spell = (id) => content.get(`srd-5.2.1:${id}`)
const sheet = { spellcasting: { saveDC: 15, attackBonus: 7, mod: 4 } }

const text = (node) => (typeof node === 'string' ? node : node.textContent)
const marked = (node) => node.findAll((n) => n.has('dice')).map(text)

test('spells: the header line is the book’s, not a database dump', () => {
  assert.equal(spellHeader(spell('burning_hands')), 'Level 1 Evocation')
  assert.equal(spellHeader(spell('hold_person')), 'Level 2 Enchantment')
  assert.equal(spellHeader(spell('fire_bolt')), 'Evocation Cantrip', 'level 0 prints as a cantrip')
})

test('spells: components name the letters and then the material', () => {
  assert.equal(text(componentsNode(spell('burning_hands'))), 'V, S')
  assert.equal(
    text(componentsNode(spell('hold_person'))),
    'V, S, M (a straight piece of iron)',
    'the material is the half a DM actually needs',
  )
})

test('spells: every dice expression is marked and nothing else is', () => {
  const fragment = withDice('taking 3d6 Fire damage, or 1d6 more at slot 2; a 15-foot Cone; +5 AC')
  assert.deepEqual(marked(fragment), ['3d6', '1d6'])
  const plain = text(fragment)
  assert.match(plain, /15-foot Cone/, 'a distance is not a roll')
  assert.match(plain, /\+5 AC/, 'a flat bonus is not a roll')
})

test('spells: the block is header, four labelled lines, body, upgrade', () => {
  const card = spellCard(sheet, spell('hold_person'))

  assert.equal(card.kicker, 'Level 2 Enchantment')
  assert.equal(card.title, 'Hold Person')
  assert.deepEqual(card.statline.map((line) => line.label),
    ['Casting Time', 'Range', 'Components', 'Duration'])
  assert.equal(text(card.statline[3].node), 'Concentration, up to 1 minute (10 turns)')

  const body = card.body.map(text).join(' ')
  assert.match(body, /Wisdom saving throw/)
  assert.match(body, /Using a Higher-Level Spell Slot\./, 'the upgrade paragraph keeps its run-in label')
  assert.deepEqual(card.body.flatMap(marked), [], 'hold person rolls no dice')
})

test('spells: the class list the book prints is left out', () => {
  const body = spellCard(sheet, spell('hold_person')).body.map(text).join(' ')
  for (const word of ['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock', 'Wizard']) {
    assert.ok(!body.includes(word), `${word} should not appear in the block`)
  }
})

test('spells: a cantrip prints its own upgrade heading', () => {
  const card = spellCard(sheet, spell('fire_bolt'))
  const body = card.body.map(text)
  assert.ok(body.some((line) => line.startsWith('Cantrip Upgrade.')))
  assert.deepEqual(card.body.flatMap(marked), ['1d10', '1d10', '2d10', '3d10', '4d10'])
})

test('spells: cure wounds heals 2d8 in this SRD, not 1d8', () => {
  assert.equal(spell('cure_wounds').heal.dice, '2d8')
  assert.deepEqual(spellCard(sheet, spell('cure_wounds')).body.flatMap(marked), ['2d8', '2d8'])
})

test('spells: an unported spell still renders instead of throwing', () => {
  const card = spellCard(sheet, spell('fireball'))
  assert.equal(card.kicker, 'Level 3 Evocation')
  assert.match(card.body.map(text).join(' '), /bright streak/)
  assert.ok(card.statline.length === 4)
})

test('spells: duration is a number and a unit, and both readings are shown', async () => {
  const { durationText } = await import('../app/spells.js')
  assert.equal(durationText(spell('fireball')), 'Instantaneous')
  assert.equal(durationText(spell('shield_spell')), '1 round')
  assert.equal(durationText(spell('mage_hand')), '1 minute (10 turns)')
  assert.equal(durationText(spell('detect_magic')), 'Concentration, up to 10 minutes (100 turns)')
  assert.equal(durationText(spell('spirit_guardians')), 'Concentration, up to 10 minutes (100 turns)')
  assert.equal(durationText(spell('mage_armor')), '8 hours', 'hours are not turns')
  assert.equal(durationText(spell('prestidigitation')), 'Up to 1 hour')

  // the pack may store either unit; the card shows the other one
  assert.equal(durationText({ duration: { amount: 10, unit: 'turn' } }), '10 turns (1 minute)')
  assert.equal(durationText({ duration: { amount: 1, unit: 'turn' } }), '1 turn')
  assert.equal(durationText({ duration: { amount: 2, unit: 'hour' } }), '2 hours')
})

test('spells: a pool filtered by class only offers that class’s list', () => {
  const wizard = spell('fireball').classes
  assert.ok(wizard.includes('wizard'))
  assert.ok(!spell('cure_wounds').classes.includes('wizard'))
  assert.ok(spell('cure_wounds').classes.includes('cleric'))
  assert.deepEqual(spell('guidance').classes, ['cleric', 'druid'])
})
