/**
 * Item prose.
 *
 * A weapon's card opens with what the thing *is* — "a sharpened sword of decent
 * quality" — and then states what its properties actually do, because a DM
 * reading a card at the table needs the consequence, not the keyword. Two
 * different kinds of text, and the split matters:
 *
 *   description   flavour, authored in the pack, inherited through `extends` so
 *                 a family of weapons speaks with one voice
 *   properties    the SRD's rule text, generated from the `properties` array so
 *                 it can never drift from the data
 *
 * The numbers (damage dice, to hit) stay generated too; they are not this file.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { weaponProperties } from '../engine/equipment.js'
import { derive } from '../engine/derive.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
// The mundane weapons: the ones the Weapon table prints. A *magic* weapon is
// catalogued with the book's own entry (b79), which states its rule and its dice —
// "1d10 Poison damage" is the item, not drift — so the two prose rules below (one
// family voice, no numbers in the text) are about the twelve rows of that table.
const weapons = content.list('item').filter((item) => item.type === 'weapon' && item.rarity === undefined)
const get = (id) => content.get(`srd-5.2.1:${id}`)

test('prose: every printed weapon carries a description', () => {
  const missing = weapons.filter((item) => !(item.description ?? '').trim())
  assert.deepEqual(missing.map((item) => item.id), [], 'no weapon opens an empty card')
  for (const item of weapons) {
    assert.ok(item.description.trim().length >= 40, `${item.id} says something worth reading`)
    assert.doesNotMatch(item.description, /\d+d\d+/, `${item.id} keeps dice out of the prose`)
  }
})

test('prose: a family inherits one description through extends', () => {
  assert.equal(get('greatsword').$base, 'srd-5.2.1:prose_sword')
  assert.equal(get('greatsword').description, get('longsword').description,
    'both swords read the same, because one wrote it')
  assert.equal(get('greataxe').description, get('handaxe').description, 'and so do the axes')
  assert.notEqual(get('longsword').description, get('greataxe').description,
    'a sword and an axe are not the same object')
})

test('prose: every weapon descends from one prose family, and may override it', () => {
  for (const item of weapons) {
    assert.ok(item.$base, `${item.id} descends from a template`)
  }
  assert.equal(get('flametongue').$base, 'srd-5.2.1:longsword')
  assert.notEqual(get('flametongue').description, get('longsword').description,
    'the flaming sword earns its own sentence')
  assert.equal(get('lance').$base, 'srd-5.2.1:prose_polearm')
  assert.notEqual(get('lance').description, get('spear').description, 'the lance argues with the polearm')
  assert.notEqual(get('rapier').description, get('longsword').description, 'a rapier is not a sword you cut with')
  assert.notEqual(get('rapier').description, get('scimitar').description, 'nor is it a sabre')
})

test('prose: description templates stay out of the shop', () => {
  const ids = new Set(content.list('item').map((item) => item.id))
  for (const id of ['prose_sword', 'prose_axe', 'prose_bow']) {
    assert.equal(ids.has(id), false, `${id} is a template, not gear`)
    assert.ok(content.get(`srd-5.2.1:${id}`), 'but it still resolves, so `extends` works')
  }
})

test('prose: properties are explained from the data, one entry each', () => {
  const sword = weaponProperties(get('longsword'))
  assert.deepEqual(sword.map((entry) => entry.id), ['versatile'])
  assert.match(sword[0].text, /one hand or two/i)
  assert.match(sword[0].text, /1d10/, 'the two-handed dice come from the data, not the prose')

  const bow = weaponProperties(get('longbow'))
  assert.deepEqual(bow.map((entry) => entry.id), ['ammunition', 'heavy', 'two-handed', 'range'])
  assert.match(bow.find((e) => e.id === 'range').text, /150\/600/)
  assert.match(bow.find((e) => e.id === 'heavy').text, /Dexterity/i)

  const dagger = weaponProperties(get('dagger'))
  assert.deepEqual(dagger.map((e) => e.id), ['finesse', 'light', 'thrown', 'range'])
  assert.match(dagger.find((e) => e.id === 'finesse').text, /Strength or Dexterity/i)

  assert.deepEqual(weaponProperties(get('mace')), [], 'a plain mace has nothing to explain')
})

test('prose: an unknown property is a load-time gap, not silence', () => {
  // `ranged` is a category, not a property, so it is the only token allowed to
  // have no entry. Anything else appearing in the data must be explained.
  const seen = new Set()
  for (const item of weapons) for (const key of item.properties ?? []) seen.add(key)
  const explained = new Set(weaponProperties({
    properties: [...seen], range: { normal: 1, long: 2 }, versatile: { dice: '1d2' },
  }).map((entry) => entry.id))
  const unexplained = [...seen].filter((key) => key !== 'ranged' && !explained.has(key) && key !== 'range')
  assert.deepEqual(unexplained, [], 'every property the content uses has rule text')
})

/**
 * `rarity` and `charges`, the two fields a 2024 magic item needs and the pack had no
 * home for (`room/LOG.md`, 22:05 note from the finder: both words appear zero times in
 * `engine/schema.js`). Rarity is a closed vocabulary — five words and "varies" — so a
 * misspelling is a load error rather than a label nobody can read. Charges are a count
 * plus how they come back; spending them is the tracker's job, not this build's.
 */
test('items: rarity is a closed vocabulary and charges are a count with a way back', async () => {
  const { buildContent } = await import('../engine/packs.js')
  const manifest = (extra = {}) => JSON.stringify({
    id: 'imp', name: 'Import', version: '0.1.0', ruleset: '5.2.1',
    license: 'CC-BY-4.0', requires: [], loadPriority: 0, files: ['a.yaml'], ...extra,
  })
  // Every entity writes its own keys: a shared indent-string is how a test stops being
  // about the engine and starts being about YAML.
  const load = (extra) => buildContent([
    { path: 'imp/manifest.json', text: manifest() },
    {
      path: 'imp/a.yaml',
      text: [
        '- id: thing',
        '  kind: item',
        '  source: original',
        '  license: CC0-1.0',
        '  type: wand',
        '  slot: null',
        '  name: Thing',
        ...extra.map((line) => `  ${line}`),
      ].join('\n') + '\n',
    },
  ])

  const wanded = load(['rarity: uncommon', 'attunement: true',
    "charges: { max: 3, regain: '1d3 at dawn' }"])
  const item = wanded.get('thing')
  assert.equal(item.rarity, 'uncommon')
  assert.deepEqual(item.charges, { max: 3, regain: '1d3 at dawn' })

  // An unknown rarity is refused at load: a label nobody can read is worse than a stop.
  assert.throws(() => load(['rarity: mythic']), /rarity/)

  // Charges need a positive whole count; the regain clause is prose and optional.
  assert.throws(() => load(['charges: { max: 0 }']), /charges/)
  assert.equal(load(['charges: { max: 7 }']).get('thing').charges.max, 7)
})

test('items: the card states rarity, attunement and charges in that order', async () => {
  const { describeItem } = await import('../app/screens/inventory.js')
  const rich = {
    id: 'wand_of_things', kind: 'item', name: 'Wand of Things', type: 'wand',
    rarity: 'rare', attunement: true, charges: { max: 7, regain: '1d6 + 1 at dawn' },
    weight: 1,
  }
  const lines = describeItem(rich, null, null)
  assert.equal(lines[0], 'Rare, requires attunement')
  assert.ok(lines.includes('7 charges · 1d6 + 1 at dawn'), lines.join(' | '))

  // No rarity is not an error — most gear has none — and a single charge is not "1 charges".
  assert.equal(describeItem({ kind: 'item', name: 'Rope', type: 'gear' }, null, null)
    .some((l) => /charges/.test(l)), false)
  assert.ok(describeItem({ kind: 'item', name: 'Charm', charges: { max: 1 } }, null, null).includes('1 charge'))
})

/**
 * The catalogue itself (b79): every magic item in the SRD's A–Z chapter, generated from
 * `refs/srd-columns.txt` by `dev/gen-magic-items.py`. Three things are worth pinning:
 * the count so a bad page range is loud, the *shape* every entry must have, and a
 * handful of printed facts read straight off the page — if the parser starts dropping
 * clause text again (it did, once: a `^\d{1,3}` noise filter ate "1 expended charges…"),
 * these fail before a DM notices.
 */
test('catalogue: the SRD A–Z is in the pack, and every entry has rarity and prose', () => {
  const magic = content.list('item').filter((item) => item.rarity)
  assert.equal(magic.length, 264, 'the chapter parses to 264 items, variants split out')

  for (const item of magic) {
    assert.ok((item.description ?? '').trim().length >= 40, `${item.id} says something`)
    assert.ok(['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies']
      .includes(item.rarity), `${item.id} carries a known rarity (${item.rarity})`)
    // A slot is a name, a list of names (a ring fits two fingers), or null.
    const wearable = item.slot === null || typeof item.slot === 'string'
      || (Array.isArray(item.slot) && item.slot.length > 0)
    assert.ok(wearable, `${item.id} says whether it can be worn (got ${JSON.stringify(item.slot)})`)
    assert.match(item.id, /^[a-z0-9_]+$/, `${item.id} is a save-file-safe id`)
  }
})

test('catalogue: the printed facts survive the parse', () => {
  const amulet = get('amulet_of_health')
  assert.equal(amulet.rarity, 'rare')
  assert.equal(amulet.attunement, true)

  // A wand's charges and the clause that brings them back are one printed sentence apart.
  const wand = get('wand_of_wonder')
  assert.deepEqual(wand.charges, { max: 7, regain: '1d6 + 1 expended charges' })
  assert.match(wand.description, /Regaining Charges\. The wand regains 1d6 \+ 1 expended charges daily at dawn/)

  // A magic armour that names one mundane armour inherits it rather than restating it.
  const plate = get('armor_of_invulnerability')
  assert.equal(plate.rarity, 'legendary')
  assert.equal(plate.$base, 'srd-5.2.1:plate_armor', 'extends the mundane plate')

  // The +N families are three items each, and a weapon's bonus is a modifier the
  // registry actually reads (attack and damage), not an AC number.
  const sword = get('weapon_1')
  assert.equal(sword.name, 'Weapon, +1')
  assert.deepEqual(sword.effects.modifiers.map((m) => [m.scope, m.kind, m.value]),
    [['attack', 'flat', 1], ['damage', 'flat', 1]])

  // Spellcaster attunement is recorded, not flattened into "requires attunement".
  const bolts = get('wand_of_lightning_bolts')
  assert.equal(bolts.attunement, true)
  assert.equal(bolts.attunementBy, 'spellcaster')
})

// ------------------------------------------- the deliberate structured pass (b80)

/**
 * The catalogue is prose-only on purpose: an imported item's `effects` are a guess. This
 * is the *deliberate* pass — the printed entries whose whole rule is a flat number the
 * registry reads, hand-written in `items.yaml` so the generator leaves them alone.
 *
 * Every number here was read out of `refs/srd-columns.txt` first. Two candidates lost
 * their place that way: the Ring of Warmth is not "Resistance to Cold", it *reduces Cold
 * damage by 2d8* (a damage-step rule, so `T1`), and Armor of Resistance has no fixed type.
 */
test('catalogue: the items whose whole rule is a number now carry it', () => {
  const doc = (items, equipped) => ({
    id: 'x', name: 'X', level: 5, ruleset: '5.2.1',
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    species: null, background: null,
    abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 },
    picks: {}, items, equipped,
    config: { feats: false, multiclassing: false, hpMode: 'average' },
  })
  const base = doc([], {})
  const withItem = (id, slot) => doc([{ uid: 'u1', itemId: `srd-5.2.1:${id}`, qty: 1 }], { [slot]: 'u1' })

  // Cloak of Protection: "a +1 bonus to Armor Class and saving throws while you wear it"
  const cloak = derive(withItem('cloak_of_protection', 'back'), content)
  assert.equal(cloak.ac, derive(base, content).ac + 1)
  assert.equal(cloak.saves.str.mod, derive(base, content).saves.str.mod + 1)

  // Robe of Stars: "+1 bonus to saving throws" and nothing else numeric
  const robe = derive(withItem('robe_of_stars', 'back'), content)
  assert.equal(robe.ac, derive(base, content).ac, 'a robe is not armour')
  assert.equal(robe.saves.dex.mod, derive(base, content).saves.dex.mod + 1)

  // Brooch of Shielding: "you have Resistance to Force damage"
  // `misc` is a multi-slot: it holds a list of uids, not one.
  const brooch = derive(doc([{ uid: 'u1', itemId: 'srd-5.2.1:brooch_of_shielding', qty: 1 }],
    { misc: ['u1'] }), content)
  assert.ok(brooch.defences.resistances.includes('force'))

  // Dwarven Plate: plate, and "you gain a +2 bonus to Armor Class"
  const plate = derive(withItem('dwarven_plate', 'torso'), content)
  const mundane = derive(withItem('plate_armor', 'torso'), content)
  assert.equal(plate.ac, mundane.ac + 2)

  // Luck Blade: "+1 to attack rolls and damage rolls … and a +1 bonus to saving throws"
  const blade = derive(withItem('luck_blade', 'main_hand'), content)
  assert.equal(blade.saves.cha.mod, derive(base, content).saves.cha.mod + 1)
  const attack = blade.modifiers.filter((m) => m.scope === 'attack' && m.kind === 'flat')
  assert.ok(attack.some((m) => /luck blade/i.test(m.label ?? '')), attack.map((m) => m.label).join(', '))
})
