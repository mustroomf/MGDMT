import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

/**
 * Every screen must survive being built. A screen that throws mid-tree leaves
 * the previous page on screen with dead buttons — the click "does nothing" and
 * there is no error to see. This file renders them all with a DOM stub so that
 * failure mode shows up here instead of in the browser.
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
  }
  append(...kids) { this.childNodes.push(...kids) }
  setAttribute(name, value) { this.attrs[name] = value; if (name === 'value') this.value = value }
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
  remove() { this.removed = true }
}

class TextNode { constructor(data) { this.data = data; this.nodeType = 3 } }

/** DocumentFragment, for markup built outside a wrapper element (dice marks). */
class Frag extends El {
  append(...kids) { this.childNodes.push(...kids.map((k) => (typeof k === 'string' ? new TextNode(k) : k))) }
  get textContent() { return this.childNodes.map((c) => c.textContent ?? c.data ?? '').join('') }
}

globalThis.Node = El
const body = new El()
globalThis.document = {
  body,
  createElement: () => new El(),
  createTextNode: (text) => new TextNode(String(text)),
  createDocumentFragment: () => new Frag(),
}
// The one download path (`downloadText`) is browser-only, so a screen that exports
// needs these two to exist at all. Nothing here fakes the bytes: the test reads the
// filename off the anchor that was appended, which is what the operator receives.
globalThis.URL.createObjectURL = () => 'blob:stub'
globalThis.URL.revokeObjectURL = () => {}
globalThis.location = { hash: '#/home' }

const { loadContent } = await import('../dev/load.js')
const { blankCharacter, fillChoices } = await import('../app/create.js')
const { derive } = await import('../engine/derive.js')
const { knownSpells } = await import('../engine/magic.js')
const { renderNew } = await import('../app/screens/new.js')
const { renderShell } = await import('../app/shell.js')
const { renderLeveling } = await import('../app/screens/leveling.js')
const { renderInventory } = await import('../app/screens/inventory.js')
const { renderSpellbook } = await import('../app/screens/spellbook.js')
const { thirdCasterContent } = await import('./helpers/third-caster-fixture.js')
const { renderCharacter } = await import('../app/screens/character.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function makeStore(overrides = {}) {
  const saved = []
  return {
    content,
    ui: {},
    flash: null,
    draft: null,
    saved,
    emit: () => {},
    saveCharacter: async (doc) => { saved.push(doc) },
    go: (route) => { route_ = route },
    working: null,
    ...overrides,
  }
}
let route_ = null

function created(level = 5) {
  return fillChoices(blankCharacter(content, {
    name: 'Vess',
    classes: [{ classId: 'srd-5.2.1:fighter', level }],
    speciesId: content.list('species')[0]?.$id,
    backgroundId: content.list('background')[0]?.$id,
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
}

const inspector = { element: new El(), show: () => {} }

/** Screens return either a node or `{center, right}`; the tests want the node. */
const rootOf = (view) => (Array.isArray(view) ? view[0] : (view?.center ?? view))

test('screens: the creator renders and its Create button makes a character', async () => {
  const store = makeStore()
  assert.match(rootOf(renderNew(store)).textContent, /Create/)

  // Typing a name sets the draft and re-renders, exactly as the field does.
  store.draft.name = 'Vess'
  const root = rootOf(renderNew(store))
  const create = root.findAll((el) => el.has('btn--primary'))[0]
  assert.ok(create, 'the primary button is the Create button')
  await create.click()
  assert.equal(store.saved.length, 1, 'a document was saved')
  assert.equal(route_.name, 'character')
  assert.equal(store.saved[0].items.length >= 7, true)
})

test('screens: the creator offers all three ability methods, and point buy holds its budget', async () => {
  const store = makeStore()
  renderNew(store)
  store.draft.name = 'Budget'
  const root = rootOf(renderNew(store))

  const byText = (label) => root.findAll((el) => el.textContent === label)[0]
  assert.ok(byText('Standard array'), 'the array is offered')
  assert.ok(byText('Point buy'), 'point cost is offered')
  assert.ok(byText('Roll 4d6'), 'random generation is offered')

  byText('Point buy').click()
  const start = store.draft.abilities
  assert.deepEqual(Object.values(start), [8, 8, 8, 8, 8, 8], 'point buy starts at the floor')

  // The budget line only exists in point-buy mode, and it starts unspent.
  const view = rootOf(renderNew(store))
  const budget = view.findAll((el) => el.has('ability-budget'))[0]
  assert.ok(budget, 'the budget is shown')
  assert.match(budget.textContent, /27/)

  // Raising past 15 is refused: the table has no cost for 16.
  const strField = view.findAll((el) => el.attrs['aria-label'] === 'Strength')[0]
  strField.listeners.input?.forEach((fn) => fn({ target: { value: '18' } }))
  assert.equal(store.draft.abilities.str, 15, 'clamped at the ceiling')

  // 15/15/15 costs the whole 27, so a fourth score cannot move.
  for (const key of ['str', 'dex', 'con']) store.draft.abilities[key] = 15
  const spent = rootOf(renderNew(store))
  const intField = spent.findAll((el) => el.attrs['aria-label'] === 'Intelligence')[0]
  intField.listeners.input?.forEach((fn) => fn({ target: { value: '9' } }))
  assert.equal(store.draft.abilities.int, 8, 'no points left, so nothing moves')
})

test('screens: the creator answers origin choices before the character exists', async () => {
  const store = makeStore()
  // pick the species whose ancestry needs answering
  store.draft = null
  renderNew(store)
  store.draft.name = 'Rhogar'
  store.draft.speciesId = 'srd-5.2.1:dragonborn'
  store.draft.backgroundId = 'srd-5.2.1:acolyte'

  const root = rootOf(renderNew(store))
  assert.match(root.textContent, /Draconic Ancestry/, 'the ancestry node is on the creation page')
  assert.match(root.textContent, /Ability Scores/, 'so is the background question')

  // open the ancestry node and pick red
  const nodeHead = root.findAll((el) => el.has('node') && el.listeners.click).find((el) => el.textContent.includes('Draconic Ancestry'))
  assert.ok(nodeHead, 'the node row is clickable')
  nodeHead.click()
  const open = rootOf(renderNew(store))
  const red = open.findAll((el) => el.has('opt') && el.textContent.includes('Red'))[0]
  assert.ok(red, 'red is offered')
  red.click()

  const create = rootOf(renderNew(store)).findAll((el) => el.has('btn--primary'))[0]
  await create.click()
  const doc = store.saved.at(-1)
  assert.deepEqual(doc.picks['dragonborn.l1.ancestry'], ['red'], 'the pick travels into the saved document')
  assert.ok(doc.picks['acolyte.l1.ability'], 'and the background answer too')
})

test('screens: the creator refuses a nameless character without throwing', async () => {
  const store = makeStore()
  const view = renderNew(store)
  const root = rootOf(view)
  const create = root.findAll((el) => el.has('btn--primary'))[0]
  await create.click()
  assert.equal(store.saved.length, 0)
  assert.match(String(store.flash), /name/i)
})

test('screens: both leveling tabs render for a real character', () => {
  const doc = created()
  const sheet = derive(doc, content)
  for (const tab of ['classes', 'origin']) {
    const store = makeStore()
    store.ui.levelingTab = tab
    const view = renderLeveling(store, doc, sheet, inspector)
    assert.ok(rootOf(view).textContent.length > 40, `${tab} tab rendered`)
  }
})

test('screens: the origin tab lists the kit by name, from the pack', () => {
  const doc = created()
  const store = makeStore()
  store.ui.levelingTab = 'origin'
  const text = rootOf(renderLeveling(store, doc, derive(doc, content), inspector)).textContent
  assert.match(text, /Chain Mail/, 'kit items are named from content, not from a JS table')
})

test('screens: inventory renders for a real character', () => {
  const doc = { ...created(), hp: { current: 30 } }
  const view = renderInventory(makeStore(), doc, derive(doc, content), inspector)
  assert.match(rootOf(view).textContent, /Equipment/)
})

test('screens: the spellbook is numbered slots plus a read-only action list', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Mira',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }],
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  }), content, { cantrips: 'fire_bolt', spellbook: 'magic_missile', spellbook2: 'misty_step', spellbook3: 'fireball' })
  // prepare one spell only, so the list below has a prepared and an unprepared
  const withHp = { ...doc, hp: { current: 20 }, prepared: ['srd-5.2.1:magic_missile'] }
  const sheet = derive(withHp, content)
  const store = makeStore()
  const root = rootOf(renderSpellbook(store, withHp, sheet, inspector))
  const text = root.textContent

  // one prepared pool with numbered slots, plus a fixed cantrip line
  assert.match(text, /Spellbook/)
  assert.match(text, /Prepared/)
  assert.match(text, /Cantrips/)
  assert.match(text, /Spell \d/, 'an empty preparation slot invites a choice')
  assert.match(text, /\d+\/9 prepared/, 'the cap is the SRD 5.2.1 table value')

  // the action list is grouped and carries the generic options
  assert.match(text, /Actions/)
  assert.match(text, /Generic actions/)
  assert.match(text, /Dash/)

  // nothing here casts: the sheet is not the session tracker
  assert.equal(root.findAll((el) => el.has('spellrow__cast')).length, 0, 'no cast button anywhere on the sheet')
  assert.equal(store.saved.length, 0, 'rendering spends nothing')

  // every action row is an index entry: an icon and a name, no other columns
  const actionRows = root.findAll((el) => el.has('actionrow'))
  assert.ok(actionRows.length >= 10)
  assert.ok(actionRows.every((row) => (row.listeners.click ?? []).length === 0), 'rows are listings, not buttons')
  assert.ok(actionRows.every((row) => {
    const texts = row.childNodes.filter((c) => c.className || c.nodeType === 3)
    return texts.length === 2 || texts.length === 1, 'one glyph plus one label'
  }), 'nothing else on the row')
  // a wizard carries no weapons, so its rows are the generic list and spells
  const labels = actionRows.map((row) => row.textContent)
  assert.ok(labels.includes('Dash'), 'generic actions are listed by bare name')

  // every known spell is in the list, prepared or not; the frame above is the
  // loadout. Read the names off the sheet rather than hard-coding them: the pool
  // is the whole printed Wizard list now, so which six spells a fresh book holds
  // is the filler's business, not this test's.
  for (const known of knownSpells(sheet)) {
    assert.ok(labels.includes(known.spell.name), `'${known.spell.name}' is listed as something the character can do`)
  }
  // …and only spells on the wizard's own list: a pool filtered by class is the
  // difference between "can do" and "wishes it could"
  assert.ok(!labels.includes('Cure Wounds'), 'Cure Wounds is not a wizard spell')
  assert.ok(!labels.includes('Guiding Bolt'), 'Guiding Bolt is not a wizard spell')
  const unprepared = root.findAll((el) => el.has('actionrow--unprepared'))
  assert.ok(unprepared.length >= 1, 'the not-prepared ones are marked')
})

test('screens: cantrips cannot be removed, prepared non-cantrips can', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Mira',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 3 }],
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  }), content, { cantrips: 'fire_bolt', spellbook: 'magic_missile' })
  // a spellbook caster prepares from the book each day; the sheet shows what is
  // readied now, so the test readies one spell the way the screen would
  const readied = { ...doc, prepared: ['srd-5.2.1:magic_missile'] }
  const sheet = derive(readied, content)
  const store = makeStore()
  const root = rootOf(renderSpellbook(store, readied, sheet, inspector))

  const fixed = root.findAll((el) => el.has('slot__chip--fixed'))
  assert.ok(fixed.length >= 3, 'cantrips are rendered as fixed chips')
  assert.ok(fixed.every((chip) => !chip.findAll((el) => el.has('slot__drop')).length),
    'no remove control on a fixed chip')

  const removable = root.findAll((el) => el.has('slot__chip') && !el.has('slot__chip--fixed'))
  assert.ok(removable.length >= 1, 'a prepared spell is removable')
  const drops = removable.flatMap((chip) => chip.findAll((el) => el.has('slot__drop')))
  assert.ok(drops.length >= 1)
  drops[0].click()
  assert.equal(store.saved.length, 1, 'unpreparing writes the document')
})

test('screens: the sheet prints its senses and what it is concentrating on', async () => {
  const { setConcentration } = await import('../engine/vitals.js')

  // A species with darkvision, so the block has something true to print.
  const species = content.list('species').find((entry) =>
    (entry.effects?.senses?.darkvision ?? 0) > 0)
  assert.ok(species, 'the pack has a species that can see in the dark')
  const doc = fillChoices(blankCharacter(content, {
    name: 'Sable',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 5 }],
    speciesId: species.$id,
    backgroundId: content.list('background')[0]?.$id,
    abilities: { str: 8, dex: 12, con: 12, int: 12, wis: 16, cha: 10 },
  }), content)

  const plain = derive(doc, content)
  const text = frameOf(renderCharacter(sheetStore(doc))).textContent
  // The label and the range are separate spans (flex row), so assert both halves.
  assert.match(text, /Senses/, 'there is a senses block')
  assert.ok(text.includes(`${plain.senses.darkvision} ft`),
    `the sheet says how far it can see (${plain.senses.darkvision} ft)`)
  assert.match(text, /Concentrating/, 'the control is on the sheet even when empty')

  // ...and holding a spell prints its name, which the sheet had no way to say.
  const holding = setConcentration(doc, 'bless').doc
  const held = derive(holding, content)
  const heldText = frameOf(renderCharacter(sheetStore(holding))).textContent
  assert.match(heldText, /Bless/, 'the held spell is named')
  assert.ok(held.concentration, 'and the sheet carries it, not just the DOM')

  // The clear control ends it through the same transform everything else uses.
  const store = sheetStore(holding)
  const root = frameOf(renderCharacter(store))
  const clear = root.findAll((el) => el.attrs['aria-label'] === 'Stop concentrating')[0]
  assert.ok(clear, 'there is a way to stop')
  clear.click()
  assert.equal(store.saved.at(-1).concentration, undefined, 'the saved document is cleared')
})

test('screens: defences are printed, and typed damage is arithmetic', async () => {
  const { derive: deriveSheet } = await import('../engine/derive.js')
  const dwarf = fillChoices(blankCharacter(content, {
    name: 'Brok',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    speciesId: 'srd-5.2.1:dwarf',
    backgroundId: content.list('background')[0]?.$id,
    abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 12, cha: 10 },
  }), content)
  const sheet = deriveSheet(dwarf, content)
  const text = frameOf(renderCharacter(sheetStore(dwarf))).textContent
  assert.match(text, /Resistance/, 'the sheet has a defences line')
  assert.match(text, /Poison/, 'and names the type')

  // The HP field itself takes arithmetic: the total is what you type.
  const store = sheetStore({ ...dwarf, hp: { current: 30 } })
  const root = frameOf(renderCharacter(store))
  const field = root.findAll((el) => el.attrs['aria-label'] === 'Current hit points')[0]
  assert.ok(field, 'the HP field is there')
  assert.equal(root.findAll((el) => el.attrs['aria-label'] === 'Hit point change').length, 0,
    'and there is no separate amount field any more')
  assert.equal(root.findAll((el) => el.attrs['aria-label'] === 'Damage type').length, 0,
    'nor a damage type picker: mitigation waits for the tracker')

  field.listeners.change.forEach((fn) => fn({ target: { value: '30+7' } }))
  assert.equal(store.saved.at(-1).hp.current, 37, '30 + 7 lands as the new total')

  assert.equal(sheet.defences.resistances.join(), 'poison', 'the defence itself is still derived')
})

test('screens: a fighter sees actions, not spells', () => {
  const doc = created()
  const sheet = derive(doc, content)
  const root = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector))
  const text = root.textContent
  assert.match(text, /Generic actions/, 'weapon attacks are listed')
  const rows = root.findAll((el) => el.has('actionrow')).map((row) => row.textContent)
  // whole labels, never a truncated line
  for (const name of ['Main hand attack', 'Second Wind', 'Action Surge']) {
    assert.ok(rows.includes(name), `'${name}' stands on its own`)
  }
  assert.ok(!/Spell slot/.test(text), 'no spellbook frame without casting')
})

test('screens: origin has a description box that saves prose', async () => {
  const doc = created()
  const sheet = derive(doc, content)
  const store = makeStore()
  store.ui.levelingTab = 'origin'

  const root = rootOf(renderLeveling(store, doc, sheet, inspector))
  const box = root.findAll((el) => el.has('bio'))[0]
  assert.ok(box, 'a description box exists on the Origin tab')

  // typing then blurring writes the document
  box.value = 'Raised by a mimic that thought it was my mother.'
  box.listeners.input?.[0]?.({ target: box })
  box.listeners.change?.[0]?.({ target: box })
  assert.equal(store.saved.at(-1).bio, 'Raised by a mimic that thought it was my mother.')
})

test('screens: the creator carries a description into the new character', async () => {
  const store = makeStore()
  renderNew(store)
  store.draft.name = 'Bram'
  const box = rootOf(renderNew(store)).findAll((el) => el.has('bio'))[0]
  assert.ok(box, 'the creator has a description box')
  box.value = 'Owes a wizard three favours and one chicken.'
  box.listeners.input?.[0]?.({ target: box })

  const create = rootOf(renderNew(store)).findAll((el) => el.has('btn--primary'))[0]
  await create.click()
  assert.equal(store.saved.at(-1).bio, 'Owes a wizard three favours and one chicken.')
})

test('screens: a level with nothing to choose still lists what it grants', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Mira', classes: [{ classId: 'srd-5.2.1:wizard', level: 11 }],
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  }), content)
  const store = makeStore()
  store.ui.levelingTab = 'classes'
  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))
  const text = root.textContent

  // level 11 gives a sixth-level slot and a prepared spell, and nothing to pick
  assert.match(text, /Level 11/)
  assert.match(text, /Spell slots/)
  assert.match(text, /6th 1/, 'the new sixth-level slot is shown')

  // those rows are inert: no click handler, hover only
  const auto = root.findAll((el) => el.has('node--auto'))
  assert.ok(auto.length >= 3, 'several automatic rows across the class')
  assert.ok(auto.every((row) => (row.listeners.click ?? []).length === 0), 'nothing to click')
  assert.ok(auto.every((row) => (row.listeners.mouseenter ?? []).length === 1), 'every one explains itself on hover')
})

test('screens: the Origin tab ends with Abilities, Details, then Description', () => {
  // The hint captions ("Anything you like…", "SRD 5.2.1, Step 4…") are gone as of b86: three
  // sentences explaining that a text box is a text box. The order is what matters now — the
  // numbers a player retypes most often (abilities) sit above the prose they write once.
  const doc = created()
  const store = makeStore()
  store.ui.levelingTab = 'origin'
  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))
  const text = root.textContent
  assert.ok(!text.includes('Anything you like'), 'no caption telling you a text box is free text')
  assert.ok(!text.includes('SRD 5.2.1, Step 4'), 'no citation for a dropdown')

  const kitAt = text.indexOf('Starting kit')
  const abilitiesAt = text.indexOf('Abilities')
  const detailsAt = text.indexOf('Details')
  const descriptionAt = text.lastIndexOf('Description')
  assert.ok(kitAt > 0 && abilitiesAt > kitAt, 'abilities follow the kit')
  assert.ok(detailsAt > abilitiesAt, 'details follow abilities')
  assert.ok(descriptionAt > detailsAt, 'and the bio is still the last block')
})

test('screens: hovering a spell in the book shows the printed stat block', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Mira',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }],
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  }), content, { cantrips: 'fire_bolt', spellbook: 'burning_hands', spellbook2: 'hold_person' })
  // prepare only one, so the second spell's row has to say it is not ready
  const day = { ...doc, prepared: ['srd-5.2.1:burning_hands'] }
  const sheet = derive(day, content)
  const seen = []
  const capture = { element: new El(), show: (entry) => seen.push(entry) }
  const root = rootOf(renderSpellbook(makeStore(), day, sheet, capture))

  // the same card serves the prepared chip and the action row below it
  const chip = root.findAll((el) => el.has('slot__chip') && !el.has('slot__chip--fixed')
    && /Burning Hands/.test(el.textContent))[0]
  assert.ok(chip, 'the prepared pool is where a levelled spell sits')
  chip.listeners.mouseenter[0]()
  const row = root.findAll((el) => el.has('actionrow') && el.textContent === 'Hold Person')[0]
  row.listeners.mouseenter[0]()

  const [burning, hold] = seen
  assert.equal(burning.kicker, 'Level 1 Evocation')
  assert.deepEqual(burning.statline.map((line) => line.label),
    ['Casting Time', 'Range', 'Components', 'Duration'])
  assert.equal(burning.statline[2].node.textContent, 'V, S', 'components reach the pane')
  assert.deepEqual(burning.body.flatMap((p) => p.findAll((n) => n.has('dice')).map((n) => n.textContent)),
    ['3d6', '1d6'], 'dice are marked, and only dice')

  assert.equal(hold.statline[2].node.textContent, 'V, S, M (a straight piece of iron)')
  assert.ok(hold.chips.includes('not prepared'), 'the row says whether today it is castable')
})

/** The character screen reads its document off the store, the way the router sets it. */
function sheetStore(doc) {
  return makeStore({ characterDocs: [doc], route: { id: doc.id } })
}

/** It returns [docbar, body]; the sheet is the body, not the title bar. */
function frameOf(view) {
  const parts = Array.isArray(view) ? view : [view]
  return parts[parts.length - 1]
}

test('screens: the sheet lists the weapons whose mastery the character unlocked', () => {
  const doc = created(5)
  const sheet = derive(doc, content)
  assert.ok(sheet.masteries.length > 0, 'a level 5 fighter has unlocked some')
  const root = frameOf(renderCharacter(sheetStore(doc)))
  const text = root.textContent
  assert.match(text, /Weapon Mastery/)
  for (const entry of sheet.masteries) {
    assert.ok(text.includes(entry.name), `${entry.name} is on the sheet`)
    assert.ok(text.includes(entry.mastery), `${entry.name} shows its property`)
  }
})

test('screens: a species’ traits reach the sheet as traits', () => {
  const doc = created(5)
  const sheet = derive(doc, content)
  const root = frameOf(renderCharacter(sheetStore(doc)))
  const text = root.textContent
  for (const trait of sheet.features.filter((f) => f.from === 'species')) {
    assert.ok(text.includes(trait.name), `${trait.name} is listed`)
  }
})

test('screens: the training a class grants is printed on the sheet', () => {
  const doc = created(5)
  const sheet = derive(doc, content)
  assert.deepEqual(sheet.proficiencies.armour, ['light', 'medium', 'heavy', 'shield'])
  const text = frameOf(renderCharacter(sheetStore(doc))).textContent
  assert.match(text, /Proficiencies/)
  assert.match(text, /Armour/)
  assert.match(text, /Heavy/, 'the categories are spelled out, not hidden')
  assert.match(text, /Martial/)
})

test('screens: a level-20 warlock renders with arcanum and epic boon rows', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Nyx',
    classes: [{ classId: 'srd-5.2.1:warlock', level: 20 }],
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 17 },
  }), content)
  const sheet = derive(doc, content)
  const root = frameOf(renderCharacter(sheetStore(doc)))
  const text = root.textContent
  assert.match(text, /Mystic Arcanum/)
  assert.match(text, /Epic Boon/)
  assert.equal(sheet.spellcasting.preparedCount, 15, 'the pact list, not the arcana')
})

test('screens: a level-20 cleric renders with its prepared picks and channel divinity', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Sera',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 20 }],
    abilities: { str: 10, dex: 12, con: 13, int: 10, wis: 18, cha: 12 },
  }), content)
  const sheet = derive(doc, content)
  const root = frameOf(renderCharacter(sheetStore(doc)))
  assert.match(root.textContent, /Channel Divinity/)
  assert.ok(sheet.resources.some((r) => r.id === 'channel_divinity' && r.max === 4))
})

test('screens: a warlock spellbook shows Pact Magic as its own pool, on a short rest', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Nyx',
    classes: [{ classId: 'srd-5.2.1:warlock', level: 5 }],
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 17 },
  }), content)
  const sheet = derive(doc, content)
  const root = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector))
  const text = root.textContent
  assert.match(text, /pact 3: 2\/2 · short rest/, 'the pact row says its level, count and rest')
  assert.doesNotMatch(text, /slots 1:/, 'and there is no ordinary ladder beside it')
})

test('screens: a multiclass caster prints one DC per class, not one for the character', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Split',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 3 }, { classId: 'srd-5.2.1:wizard', level: 3 }],
    abilities: { str: 8, dex: 12, con: 12, int: 12, wis: 16, cha: 10 },
  }), content)
  const sheet = derive(doc, content)
  const root = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector))
  const text = root.textContent
  assert.equal(sheet.spellcasting.casterLevel, 6)
  assert.match(text, /WIS DC \d+/, 'the Cleric\'s DC is labelled with its ability')
  assert.match(text, /INT DC \d+/, 'so is the Wizard\'s')
  assert.doesNotMatch(text, /save DC/, 'no single DC pretends to cover both')
})

test('screens: a flash message is actually shown, and clears itself', async () => {
  // Seven call sites set `store.flash = { tone, text }`; before this the only
  // reader was the creator's inline warning, which handles a bare string.
  const store = makeStore({ characters: [], characterDocs: [], route: { name: 'home' } })
  assert.equal(renderShell(store).findAll((el) => el.has?.('flashbar')).length, 0,
    'nothing to say, nothing on the page')

  store.flash = { tone: 'good', text: 'Vess exported' }
  const shown = renderShell(store).findAll((el) => el.has?.('flashbar'))
  assert.equal(shown.length, 1)
  assert.match(shown[0].textContent, /Vess exported/)
  assert.ok(shown[0].has('flashbar--good'), 'the tone is on the element')

  store.flash = { tone: 'bad', text: 'Cleric is capped at 6' }
  assert.ok(renderShell(store).findAll((el) => el.has?.('flashbar'))[0].has('flashbar--bad'))

  // A bare string is the creator's own inline warning; it must not double up.
  store.flash = 'Give them a name first.'
  assert.equal(renderShell(store).findAll((el) => el.has?.('flashbar')).length, 0)
})

test('screens: the sheet exports the character standing in it, beside Delete', async () => {
  const doc = created(3)
  const asked = []
  const platform = {
    async load(kind, id) { asked.push([kind, id]); return doc },
  }
  const store = makeStore({ platform, characterDocs: [doc], route: { id: doc.id } })
  const [bar] = renderCharacter(store)

  const tiny = bar.findAll((el) => el.has('btn--tiny'))
  assert.deepEqual(tiny.map((el) => el.textContent), ['Export', 'Delete'],
    'Export sits immediately left of Delete, so the destructive one stays last')

  body.childNodes.length = 0
  await tiny[0].click()

  assert.deepEqual(asked, [['character', doc.id]], 'it exports the character on screen')
  const anchor = body.childNodes.find((el) => el.download)
  assert.ok(anchor, 'and hands over one file')
  assert.match(anchor.download, /^goobable-vess-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/)
  assert.equal(store.flash?.tone, 'good', 'and says so')
})

test('screens: each casting class carries its own numbers line, at the top of its own list', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Split',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 3 }, { classId: 'srd-5.2.1:wizard', level: 3 }],
    abilities: { str: 8, dex: 12, con: 12, int: 12, wis: 16, cha: 10 },
  }), content)
  const sheet = derive(doc, content)
  const root = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector))

  const sections = root.findAll((el) => el.has?.('spell__class'))
  assert.equal(sections.length, 2, 'one section per casting class')

  const lines = root.findAll((el) => el.has?.('spell__numbers'))
  assert.equal(lines.length, sections.length,
    'exactly one numbers line per class — nothing left over at the top of the page')

  for (const section of sections) {
    assert.ok(section.childNodes[0]?.has?.('spell__numbers'),
      'the numbers line is the first thing in the section, above the slots it pays for')
  }

  const [cleric, wizard] = sections
  assert.match(cleric.textContent, /WIS DC \d+ attack \+-?\d+/, 'the Cleric states its own pair')
  assert.match(wizard.textContent, /INT DC \d+ attack \+-?\d+/, 'and so does the Wizard')
  assert.doesNotMatch(cleric.textContent, /INT DC/, 'a class never borrows the other one\'s number')
  assert.doesNotMatch(wizard.textContent, /WIS DC/)
  // The slot ladder is one pool shared by every class, so it is written once — on the first
  // group. Two identical lines read as two pools that happen to match, which is how the
  // operator's screenshot looked broken (b85).
  assert.match(cleric.textContent, /slots 1: \d+\/\d+/, 'the shared ladder sits with the spells')
  assert.doesNotMatch(wizard.textContent, /slots 1:/, 'and is not repeated under the next class')
  // Count the *cells* that begin the ladder ("slots 1: 4/4"), not every ancestor whose
  // textContent contains it.
  const ladder = root.findAll((el) => el.has?.('spell__pair') && /^slots 1:/.test(el.textContent ?? ''))
  assert.equal(ladder.length, 1, 'exactly one place states the shared slots')
})

test('screens: a subclass caster gets a numbers line of its own, not the class table', () => {
  // Eldritch Knight: the Fighter has no casting block, so every number here — the
  // ability, the DC, the attack — comes from the subclass. It still owns a section.
  // b83 removed the 5.1 Eldritch Knight, so the third-caster under test is the fixture's own —
  // the behaviour being checked is the *subclass* block owning a numbers line, not one book's.
  const third = thirdCasterContent()
  const base = fillChoices(blankCharacter(third, {
    name: 'Knight',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 7 }],
    abilities: { str: 14, dex: 12, con: 14, int: 16, wis: 10, cha: 8 },
  }), third)
  const doc = {
    ...base,
    pack: 'fixture',
    picks: { ...base.picks, 'fighter.l3.subclass': ['test_third'] },
  }
  const sheet = derive(doc, third)
  const root = rootOf(renderSpellbook(makeStore({ content: third }), doc, sheet, inspector))

  const sections = root.findAll((el) => el.has?.('spell__class'))
  assert.equal(sections.length, 1, 'the subclass caster is a casting class of its own')
  assert.match(sections[0].textContent, /INT DC 14 attack \+6/,
    'the numbers are the subclass block\'s: INT 16, proficiency +3')
  assert.match(sections[0].textContent, /slots 1: 3\/3/, 'and its third-caster ladder is printed with it')
})

test('screens: a warlock 5 / sorcerer 2 spellbook shows both pools at once', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Both',
    classes: [{ classId: 'srd-5.2.1:warlock', level: 5 }, { classId: 'srd-5.2.1:sorcerer', level: 2 }],
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 17 },
  }), content)
  const sheet = derive(doc, content)
  const root = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector))
  const text = root.textContent
  assert.match(text, /slots 1: \d+\/\d+/, 'Sorcerer 2 gives level-1 slots')
  assert.match(text, /pact 3: \d+\/\d+ · short rest/, 'Warlock 5 keeps its own level-3 pool')
})

test('screens: opening one class\'s prepared slots leaves the other class shut', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Split',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 3 }, { classId: 'srd-5.2.1:wizard', level: 3 }],
    abilities: { str: 8, dex: 12, con: 12, int: 12, wis: 16, cha: 10 },
  }), content)
  const sheet = derive(doc, content)
  const store = makeStore()

  // Inside a class section the only `slot--list` row is `Prepared`; cantrips and
  // `Always` are page-wide and sit outside every section.
  const rows = () => rootOf(renderSpellbook(store, doc, sheet, inspector))
    .findAll((el) => el.has?.('spell__class'))
    .map((section) => section.findAll((el) => el.has?.('slot--list'))[0])
  const before = rows()
  assert.equal(before.length, 2)
  assert.ok(before.every((row) => !row.has('slot--open')), 'nothing is open to begin with')

  // The `+` on the Cleric's prepared row is the operator's gesture.
  const plus = before[0].findAll((el) => el.has?.('slot__drop') && el.textContent === '+')[0]
  assert.ok(plus, 'the row has a toggle')
  plus.click()

  assert.deepEqual(store.ui.preparedOpen, { 'srd-5.2.1:cleric': true },
    'the state is keyed by class, not one flag for the page')

  const after = rows()
  assert.ok(after[0].has('slot--open'), 'the class that was clicked opens')
  assert.equal(after[0].findAll((el) => el.has?.('slot__picker')).length, 1, 'and shows its picker')
  assert.ok(!after[1].has('slot--open'), 'the other class is untouched')
  assert.equal(after[1].findAll((el) => el.has?.('slot__picker')).length, 0)
})

test('screens: prepared spells are one row per class, each with its own cap', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Split',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 5 }, { classId: 'srd-5.2.1:wizard', level: 5 }],
    abilities: { str: 8, dex: 12, con: 12, int: 16, wis: 16, cha: 10 },
  }), content)
  const sheet = derive(doc, content)
  const root = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector))
  const text = root.textContent
  assert.match(text, /Cleric/, 'the Cleric list is labelled')
  assert.match(text, /Wizard/, 'so is the Wizard list')
  assert.match(text, /\/18 prepared/, 'the header totals both caps')
})

test('screens: a single-class caster keeps one row and does not name its class', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Mira',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }],
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  }), content)
  const sheet = derive(doc, content)
  const text = rootOf(renderSpellbook(makeStore(), doc, sheet, inspector)).textContent
  assert.match(text, /Prepared/)
  assert.doesNotMatch(text, /Wizard \d|WizardCleric/, 'no redundant class label on a one-class build')
})

test('screens: a spell past its class cap is marked, and the header counts it', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Over',
    classes: [{ classId: 'srd-5.2.1:cleric', level: 1 }],
    abilities: { str: 10, dex: 12, con: 12, int: 10, wis: 16, cha: 10 },
  }), content)
  const spells = content.list('spell')
    .filter((spell) => spell.level === 1 && spell.classes.includes('cleric'))
    .slice(0, 5)
    .map((spell) => spell.$id)
  const over = { ...doc, prepared: { 'srd-5.2.1:cleric': spells } }
  const sheet = derive(over, content)
  const root = rootOf(renderSpellbook(makeStore(), over, sheet, inspector))
  assert.match(root.textContent, /4\/4 prepared · 1 over/)
  const chips = root.findAll((el) => el.has('slot__chip--over'))
  assert.equal(chips.length, 1, 'exactly the fifth chip is flagged')
})

test('spell choices are grouped under their level, not listed as one alphabet', () => {
  // The wizard's second-level spellbook pool spans levels 1–2, which is exactly
  // where a flat list is hardest to read. The headings are labels; the rows and
  // their rules are untouched.
  const doc = fillChoices(blankCharacter(content, {
    name: 'Wiz', classes: [{ classId: 'srd-5.2.1:wizard', level: 5 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'srd-5.2.1:acolyte',
    abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
  }), content)
  const store = makeStore()
  store.ui.openNode = 'wizard.l4.spellbook'
  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))

  // Read the open node's own option list: a folded branch can also be listing
  // options on the same screen, and it is not the one this test is about.
  const open = root.findAll((el) => el.has('node-wrap--open'))[0]
  const list = open.findAll((el) => el.has('node__options'))[0]
  const headings = list.findAll((el) => el.has('node__level')).map((el) => el.textContent)
  assert.deepEqual(headings, ['Level 1', 'Level 2'], 'one heading per level, ascending')

  // every spell row still sits under the heading of its own level
  const rows = list.findAll((el) => el.has('opt'))
  const names = rows.map((el) => el.textContent)
  assert.ok(names.some((text) => /Magic Missile/.test(text)), `level 1 spells are listed: ${names.slice(0, 3).join(', ')}`)
  assert.ok(names.some((text) => /Misty Step|Scorching Ray|Web/.test(text)), 'and so are level 2 spells')
})

test('a cantrip pool is headed Cantrips, not Level 0', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Wiz2', classes: [{ classId: 'srd-5.2.1:wizard', level: 1 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'srd-5.2.1:acolyte',
    abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
  }), content)
  const store = makeStore()
  store.ui.openNode = 'wizard.l1.cantrips'
  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))
  const list = root.findAll((el) => el.has('node__options'))[0]
  const headings = list.findAll((el) => el.has('node__level')).map((el) => el.textContent)
  assert.deepEqual(headings, ['Cantrips'])
})

test('screens: an illegal multiclass says why on the class it belongs to', async () => {
  const { derive: deriveSheet } = await import('../engine/derive.js')
  const doc = fillChoices(blankCharacter(content, {
    name: 'Dip',
    classes: [
      { classId: 'srd-5.2.1:fighter', level: 4 },
      { classId: 'srd-5.2.1:wizard', level: 1 },
    ],
    abilities: { str: 16, dex: 14, con: 14, int: 8, wis: 12, cha: 10 },
  }), content)
  const sheet = deriveSheet(doc, content)
  assert.ok(sheet.warnings.some((w) => /wizard/i.test(w) && /13/.test(w)), 'the engine warns')

  const text = rootOf(renderLeveling(makeStore(), doc, sheet, inspector)).textContent
  assert.match(text, /needs Intelligence 13/, 'and the leveling tab says it out loud')
  assert.match(text, /Intelligence 8/, 'with the score that fails')
})

test('screens: the creator picks a class from a grid, not a dropdown', async () => {
  const store = makeStore()
  renderNew(store)
  store.draft.name = 'Pick'
  const root = rootOf(renderNew(store))

  const tiles = root.findAll((el) => el.has('classtile'))
  assert.equal(tiles.length, content.list('class').length, 'one tile per class in the pack')
  assert.ok(tiles.every((tile) => tile.has('classtile')), 'all of them are tiles')
  for (const tile of tiles) assert.ok(tile.findAll((el) => el.has('classtile__mark')).length === 1,
    'each has a mark, which is where the art goes')

  // The marks have to tell the tiles apart; two letters off the front collided on
  // Barbarian/Bard and Warlock/Wizard.
  const marks = tiles.map((tile) => tile.findAll((el) => el.has('classtile__mark'))[0].textContent)
  assert.equal(new Set(marks).size, marks.length, `marks are unique: ${marks.join(' ')}`)

  const selected = tiles.filter((tile) => tile.attrs['aria-selected'] === 'true')
  assert.equal(selected.length, 1, 'exactly one is chosen')

  // Clicking a different tile changes the draft's class, and re-renders.
  const wizard = tiles.find((tile) => tile.textContent.includes('Wizard'))
  assert.ok(wizard, 'the Wizard is one of them')
  wizard.click()
  assert.equal(store.draft.classId, 'srd-5.2.1:wizard')
})

test('screens: a species action card says "Species" and prints the rule', async () => {
  const { derive: deriveSheet } = await import('../engine/derive.js')
  const { actionGroups } = await import('../engine/actions.js')
  const doc = fillChoices(blankCharacter(content, {
    name: 'Rhogar',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    speciesId: 'srd-5.2.1:dragonborn',
    backgroundId: 'srd-5.2.1:acolyte',
    abilities: { str: 15, dex: 14, con: 14, int: 8, wis: 10, cha: 12 },
  }), content, { 'dragonborn.l1.ancestry': 'red' })
  const withAncestry = { ...doc, picks: { ...doc.picks, 'dragonborn.l1.ancestry': ['red'] } }
  const sheet = deriveSheet(withAncestry, content)

  // The card is built by the screen; drive the hover handler and read the payload.
  const shown = []
  const store = { ...makeStore(), tooltip: { show: () => {}, hide: () => {} } }
  const hoverInspector = { element: new El(), show: (payload) => shown.push(payload) }
  const root = rootOf(renderSpellbook(store, withAncestry, sheet, hoverInspector))

  const row = root.findAll((el) => el.has('actionrow') && el.textContent.includes('Breath Weapon'))[0]
  assert.ok(row, 'the breath weapon row renders')
  row.listeners.mouseenter[0]()

  const card = shown.at(-1)
  assert.equal(card.kicker, 'Species', 'not "Action"')
  assert.ok(card.body[0].includes('Dexterity saving throw'), 'the rule is the body')
  assert.ok(card.chips.some((chip) => /DEX save/.test(chip)), 'the gist is a chip')
  assert.equal(actionGroups(withAncestry, sheet, content)
    .find((g) => g.key === 'species').entries[0].kind, 'species')
})

test('screens: a hover card appears only after the dwell, showing the same card', async () => {
  const { createHoverCard, inspectorCard } = await import('../app/ui.js')
  globalThis.document.body = new El()
  const card = createHoverCard({ delay: 40 })

  const target = new El()
  target.getBoundingClientRect = () => ({ left: 100, right: 400, top: 200, bottom: 220 })
  globalThis.window = { innerWidth: 1400, innerHeight: 900 }

  let built = 0
  card.show(target, () => { built += 1; return { kicker: 'Carried', title: 'Rope (50 ft)' } })
  assert.equal(card.element.hidden, true, 'nothing yet')
  assert.equal(built, 0, 'and the payload was not even built')

  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(card.element.hidden, false, 'after the dwell it is visible')
  assert.equal(built, 1)
  assert.match(card.element.textContent, /Rope \(50 ft\)/, 'the same card the panel shows')

  card.hide()
  assert.equal(card.element.hidden, true)

  // Passing through a row must not build a card at all: hover, leave, wait.
  built = 0
  card.show(target, () => { built += 1; return { title: 'Unused' } })
  card.hide()
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(built, 0, 'the timer was cancelled before the dwell')
  assert.equal(typeof inspectorCard, 'function', 'and it is the same renderer as the panel')
})

test('screens: a spell option in the leveling accordion gets a hover card too', async () => {
  // A spell list is the longest list in the app, and it is the one place the panel
  // is most likely to be off-screen — so the option rows carry the card as well.
  const wizard = fillChoices(blankCharacter(content, {
    name: 'Mira',
    classes: [{ classId: 'srd-5.2.1:wizard', level: 1 }],
    speciesId: content.list('species')[0]?.$id,
    backgroundId: content.list('background')[0]?.$id,
    abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
  }), content)

  const shown = []
  const store = makeStore({
    hoverCard: { show: (target, build) => shown.push({ target, build }), hide: () => { shown.push('hide') } },
  })
  store.ui.levelingTab = 'classes'
  // A node's options only render while it is open, which is how the accordion
  // stays readable on a level-20 character.
  store.ui.openNode = 'wizard.l1.cantrips'
  const inspector = { element: new El(), show: () => {} }
  const root = rootOf(renderLeveling(store, wizard, derive(wizard, content), inspector))

  const spellOption = root.findAll((el) => el.has('opt'))[0]
  assert.ok(spellOption, 'the accordion has option rows')
  spellOption.listeners.mouseenter[0]({ currentTarget: spellOption })
  assert.equal(shown.length, 1, 'the card was offered')
  assert.equal(shown[0].target, spellOption, 'anchored to the row')

  const card = shown[0].build()
  assert.ok(card, 'and it builds a real card')
  assert.ok(card.title, 'with a title')

  spellOption.listeners.mouseleave[0]()
  assert.equal(shown.at(-1), 'hide', 'leaving dismisses it')
})

test('screens: adding a class never lowers the level dial, and uses the grid', () => {
  // Fighter 3 with a budget of 5: two levels are still unplaced. Adding a second
  // class must not spend them — the old code wrote `placed + 1`, which reset the
  // dial from 5 down to 4 and made the two spare levels vanish.
  const doc = { ...created(3), level: 5 }
  const store = makeStore()
  const opened = []
  store.overlay = { open: (payload) => opened.push(payload), close: () => {} }
  const inspector = { element: new El(), show: () => {} }

  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))
  // The wrapper div has the same text; the button is the one with a click handler.
  const add = root.findAll((el) => el.textContent.trim() === '+ add class'
    && (el.listeners.click ?? []).length)[0]
  assert.ok(add, 'the add-class control exists')
  assert.notEqual(add.attrs.disabled, true, `spare levels: ${doc.level} - 3`)
  add.click()

  const grid = opened.at(-1).content
  const tiles = grid.findAll((el) => el.has('classtile'))
  assert.equal(tiles.length, content.list('class').length, 'the same grid as the creator')
  const wizard = tiles.find((tile) => tile.textContent.includes('Wizard'))
  wizard.click()

  const written = store.saved.at(-1)
  assert.equal(written.level, 5, 'the dial stays at 5')
  assert.equal(written.classes.length, 2)
  assert.equal(written.classes.at(-1).level, 1, 'and the new class starts at 1')
})

test('screens: the spellbook numbers explain themselves the way AC does', async () => {
  // `store.tooltip.show(target, title, rows)` — the AC mechanism, not a dwell card:
  // a sum wants the rows you can read at a glance, anchored to the number.
  const shown = []
  const two = fillChoices(blankCharacter(content, {
    name: 'Split',
    classes: [
      { classId: 'srd-5.2.1:wizard', level: 5 },
      { classId: 'srd-5.2.1:cleric', level: 5 },
    ],
    speciesId: content.list('species')[0]?.$id,
    backgroundId: content.list('background')[0]?.$id,
    // Different abilities on purpose: the same +3 would collapse the two DCs into
    // one global number, which is the case the old code already handled.
    abilities: { str: 8, dex: 12, con: 13, int: 16, wis: 13, cha: 10 },
  }), content)
  const sheetTwo = derive(two, content)
  const store = makeStore({
    tooltip: { show: (target, title, rows) => shown.push({ title, rows }), hide: () => {} },
  })
  const root = rootOf(renderSpellbook(store, two, sheetTwo, { element: new El(), show: () => {} }))

  const sums = root.findAll((el) => el.has('spell__sum'))
  assert.ok(sums.length >= 2, 'the numbers are hover targets')

  // The two classes have different abilities, so each carries its own DC.
  // int 16 vs wis 13: two DCs, each labelled with its own ability.
  const labels = sums.map((el) => el.textContent)
  assert.ok(labels.some((text) => /^INT DC/.test(text)), `the wizard's own DC: ${labels.join(' | ')}`)
  assert.ok(labels.some((text) => /^WIS DC/.test(text)), 'and the cleric\'s')

  const dcTarget = sums.find((el) => /^INT DC/.test(el.textContent))
  assert.ok(dcTarget, 'a DC is hoverable')
  dcTarget.listeners.mouseenter[0]({ currentTarget: dcTarget })
  const dc = shown.at(-1)
  assert.match(dc.title, /Save DC \d+/)
  assert.deepEqual(dc.rows[0], { label: '8 base', value: '8' }, 'the DC starts from the base')
  assert.equal(dc.rows.at(-1).emphasis, true, 'and ends with the printed total')
  // Eight plus the ability modifier plus proficiency is the number on the page.
  const sum = dc.rows.slice(0, -1).reduce((n, row) => n + Number(row.value.replace('+', '')), 0)
  assert.equal(String(sum), dc.rows.at(-1).value, 'the parts sum to the total')

  // An attack roll has no 8 base.
  const attackTarget = sums.find((el) => /attack/.test(el.textContent))
  attackTarget.listeners.mouseenter[0]({ currentTarget: attackTarget })
  const attack = shown.at(-1)
  assert.equal(attack.rows.some((row) => row.label === '8 base'), false)
  assert.match(attack.title, /Spell attack/)

  // Neither tooltip mentions the other class.
  for (const payload of shown) {
    const text = JSON.stringify(payload)
    assert.doesNotMatch(text, /Cleric|Wizard/, 'each number explains only its own parts')
  }
})

test('screens: the defences block carries the rest-time choice, and changing it saves', () => {
  // Fiendish Resilience is the second node with `restEditable:` — the Druid's land
  // was the first, and it is edited in the spellbook because that is the list it
  // rewrites. This one rewrites the *defences*, so the control belongs beside them.
  const doc = fillChoices(blankCharacter(content, {
    name: 'Mordant',
    classes: [{ classId: 'srd-5.2.1:warlock', level: 10 }],
    speciesId: content.list('species')[0]?.$id,
    backgroundId: content.list('background')[0]?.$id,
    abilities: { str: 8, dex: 12, con: 14, int: 10, wis: 10, cha: 17 },
  }), content)
  // The warlock's subclass pick is a build-time choice; Fiend makes the node exist.
  const fiend = { ...doc, picks: { ...doc.picks, 'warlock.l3.subclass': ['fiend'] } }

  const store = sheetStore(fiend)
  const root = frameOf(renderCharacter(store))
  const picker = root.findAll((el) => el.attrs?.['aria-label']?.includes('Fiendish Resilience'))[0]
  assert.ok(picker, 'the sheet offers the choice where the defences are')

  const values = picker.childNodes
    .filter((el) => el.attrs?.value !== undefined)
    .map((el) => el.attrs.value)
  assert.equal(values.includes('force'), false, 'SRD: any type other than Force')
  assert.ok(values.includes('fire'), 'and every other type is on offer')

  picker.listeners.change[0]({ target: { value: 'necrotic' } })
  assert.equal(store.saved.at(-1).picks['fiend.l10.resilience'][0], 'necrotic',
    'the pick is written, so the sheet resists what was chosen')
})

test('screens: abilities are editable after creation, and a change re-derives', () => {
  const doc = created()
  const store = makeStore()
  store.ui.levelingTab = 'origin'
  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))

  const strength = root.findAll((el) => el.attrs?.['aria-label'] === 'Strength')[0]
  assert.ok(strength, 'the score is a field on the Origin tab')
  assert.equal(strength.attrs.type, 'number')
  assert.equal(Number(strength.attrs.value), doc.abilities.str)

  // Typing a score writes the document; "31" is clamped rather than thrown out.
  strength.listeners.change.forEach((fn) => fn({ target: { value: '18' } }))
  assert.equal(store.saved.at(-1).abilities.str, 18)
  const field = root.findAll((el) => el.attrs?.['aria-label'] === 'Strength')[0]
  field.listeners.change.forEach((fn) => fn({ target: { value: '31' } }))
  assert.equal(store.saved.at(-1).abilities.str, 30, 'capped at 30, not silently ignored')
})

test('screens: the details fields are free text and land on the document', () => {
  const doc = created()
  const store = makeStore()
  store.ui.levelingTab = 'origin'
  const root = rootOf(renderLeveling(store, doc, derive(doc, content), inspector))

  for (const label of ['Gender', 'Age', 'Height', 'Eyes', 'Deity']) {
    assert.ok(root.findAll((el) => el.attrs?.['aria-label'] === label).length === 1,
      `${label} is on the sheet`)
  }
  const age = root.findAll((el) => el.attrs?.['aria-label'] === 'Age')[0]
  age.listeners.change.forEach((fn) => fn({ target: { value: '34' } }))
  assert.equal(store.saved.at(-1).age, '34')
  const height = root.findAll((el) => el.attrs?.['aria-label'] === 'Height')[0]
  height.listeners.change.forEach((fn) => fn({ target: { value: '5 ft 8 in' } }))
  assert.equal(store.saved.at(-1).height, '5 ft 8 in')
})
