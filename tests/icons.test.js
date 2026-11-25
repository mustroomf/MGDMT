import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { loadContent } from '../dev/load.js'
import { spellIcon, itemIcon, iconPath, actionIcon } from '../app/icons.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const spell = (id) => content.get(`srd-5.2.1:${id}`)

test('icons: every glyph in the placeholder set has a file', () => {
  for (const glyph of ['buff', 'cantrip', 'debuff', 'interact', 'item', 'magic', 'melee', 'movement', 'ranged']) {
    assert.ok(existsSync(join(import.meta.dirname, '..', iconPath(glyph))), `${glyph}.png is in assets/icons`)
  }
})

test('icons: cantrips get their own glyph, levelled spells get magic', () => {
  assert.equal(spellIcon(spell('fire_bolt')).glyph, 'cantrip')
  assert.equal(spellIcon(spell('magic_missile')).glyph, 'magic')
})

test('icons: a heal wears the plus, a save-or-suffer wears the debuff', () => {
  assert.equal(spellIcon(spell('cure_wounds')).glyph, 'buff')
  assert.equal(spellIcon(spell('hold_person')).glyph, 'debuff')
  assert.equal(spellIcon(spell('fireball')).glyph, 'magic', 'damage stays plain magic')
})

test('icons: the tone is the school for magic, so two spells differ in colour', () => {
  assert.equal(spellIcon(spell('fireball')).tone, 'evocation')
  assert.equal(spellIcon(spell('shield_spell')).tone, 'abjuration')
  assert.equal(spellIcon(spell('minor_illusion')).tone, 'illusion', 'a cantrip is coloured by its school')
  assert.equal(spellIcon(spell('fire_bolt')).tone, 'evocation')
  const tones = new Set(content.list('spell').map((s) => spellIcon(s).tone))
  assert.ok(tones.size >= 4, `placeholder set still distinguishes ${tones.size} tones`)
})

test('icons: weapons wear the hand they are swung with', () => {
  assert.equal(itemIcon(content.get('srd-5.2.1:greatsword')).glyph, 'melee')
  assert.equal(itemIcon(content.get('srd-5.2.1:longbow')).glyph, 'ranged')
  assert.equal(itemIcon(content.get('srd-5.2.1:dagger')).glyph, 'melee', 'a dagger is thrown, not shot')
  assert.equal(itemIcon(content.get('srd-5.2.1:potion_of_healing')).glyph, 'buff')
  assert.equal(itemIcon(content.get('srd-5.2.1:rope')).glyph, 'item', 'gear wears the flask')
})

test('icons: the mask url actually reaches the element', async () => {
  // The bug this guards: `Object.assign(el.style, {'--icon-url': …})` looks right
  // and produces nothing. Custom properties only exist through setProperty.
  class El {
    constructor() {
      const props = {}
      // the real DOM puts setProperty on the style declaration, not the element
      this.style = {
        setProperty: (name, value) => { props[name] = String(value) },
        getPropertyValue: (name) => props[name] ?? '',
      }
      this.attrs = {}
      this.childNodes = []
    }
    setAttribute(name, value) { this.attrs[name] = value }
    addEventListener() {}
    append(...kids) { this.childNodes.push(...kids) }
    get textContent() { return '' }
  }
  globalThis.Node = El
  globalThis.document = { createElement: () => new El(), createTextNode: () => ({ nodeType: 3, data: '' }) }
  const { icon } = await import('../app/components.js')
  const el = icon({ glyph: 'magic', tone: 'evocation' })
  assert.equal(el.style.getPropertyValue('--icon-url'), 'url("assets/icons/magic.png")')
  assert.match(el.className, /icon--evocation/)
})

test('icons: a generic action that is not an attack wears the hand', () => {
  assert.equal(actionIcon({ kind: 'generic', name: 'Dash' }).glyph, 'interact')
  assert.equal(actionIcon({ kind: 'generic', name: 'Use an Object' }).glyph, 'interact')
  assert.equal(actionIcon({ kind: 'attack', slot: 'main_hand' }).glyph, 'melee')
  assert.equal(actionIcon({ kind: 'attack', slot: 'off_hand_ranged' }).glyph, 'ranged')
  assert.equal(actionIcon({ kind: 'resource' }).glyph, 'buff')
  assert.equal(actionIcon({ kind: 'maneuver' }).glyph, 'debuff')
  assert.equal(actionIcon({ kind: 'spell', spell: content.get('srd-5.2.1:fire_bolt') }).glyph, 'cantrip')
})

test('icons: movement actions wear the boot, everything else the hand', () => {
  assert.ok(existsSync(join(import.meta.dirname, '..', iconPath('movement'))), 'movement.png is in assets/icons')

  const dash = { id: 'generic:Dash', kind: 'generic', name: 'Dash', icon: 'movement' }
  assert.deepEqual(actionIcon(dash), { glyph: 'movement', tone: 'interact' })
  assert.equal(actionIcon({ kind: 'generic', name: 'Hide' }).glyph, 'interact',
    'an action that names no glyph falls back to the hand')
  assert.deepEqual(actionIcon({ kind: 'generic', name: 'Step', icon: 'movement', iconTone: 'interact' }).glyph, 'movement')
})

test('icons: gear wears the flask, weapons wear the hand, consumables the plus', () => {
  const weapon = itemIcon(content.get('srd-5.2.1:longsword'))
  assert.deepEqual(weapon, { glyph: 'melee', tone: 'weapon' })

  const bow = itemIcon(content.get('srd-5.2.1:longbow'))
  assert.equal(bow.glyph, 'ranged')

  const armour = itemIcon(content.get('srd-5.2.1:chain_mail'))
  assert.deepEqual(armour, { glyph: 'item', tone: 'item' }, 'armour is not a weapon')

  const rope = itemIcon(content.get('srd-5.2.1:rope'))
  assert.equal(rope.glyph, 'item')

  const potion = itemIcon(content.get('srd-5.2.1:potion_of_healing'))
  assert.equal(potion.glyph, 'buff', 'a potion says what it does, not what it is')

  assert.equal(itemIcon(null), null, 'no definition, no glyph')
})
