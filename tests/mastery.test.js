/**
 * Weapon mastery, and the weapon table it sits on.
 *
 * The SRD prints one mastery property per weapon and eight properties in total;
 * a class feature only decides which weapons you have unlocked. So the weapon
 * carries the property, the class carries the pick, and the sheet reads the two
 * together — nothing is stored twice.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'
import { optionStates, picksOf } from '../engine/choices.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const PACK = 'srd-5.2.1'

function make(classId, level, over = {}) {
  return fillChoices(blankCharacter(content, {
    name: 'Test',
    classes: [{ classId: `${PACK}:${classId}`, level }],
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
    ...over,
  }), content)
}

// The mundane table only: a magic weapon prints its own rule text, and one that
// names a specific parent (`extends: dagger`) inherits that parent's mastery rather
// than the mastery column of the weapon table.
const weapons = () => content.list('item').filter((item) => item.type === 'weapon' && item.rarity === undefined)

// ------------------------------------------------------------------ the table

test('mastery: the eight printed properties exist, and nothing else does', () => {
  const names = content.list('mastery').map((m) => m.name).sort()
  assert.deepEqual(names, ['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex'])
  for (const mastery of content.list('mastery')) {
    assert.ok(mastery.summary, `${mastery.id} has a one-line summary for the sheet`)
    assert.ok(mastery.description.length > 40, `${mastery.id} keeps the printed rule`)
  }
})

test('mastery: every printed weapon is in the pack and prints a mastery property', () => {
  const printed = {
    simple_melee: { club: 'slow', dagger: 'nick', greatclub: 'push', handaxe: 'vex', javelin: 'slow', light_hammer: 'nick', mace: 'sap', quarterstaff: 'topple', sickle: 'nick', spear: 'sap' },
    simple_ranged: { dart: 'vex', light_crossbow: 'slow', shortbow: 'vex', sling: 'slow' },
    martial_melee: { battleaxe: 'topple', flail: 'sap', glaive: 'graze', greataxe: 'cleave', greatsword: 'graze', halberd: 'cleave', lance: 'topple', longsword: 'sap', maul: 'topple', morningstar: 'sap', pike: 'push', rapier: 'vex', scimitar: 'nick', shortsword: 'vex', trident: 'topple', warhammer: 'push', war_pick: 'sap', whip: 'slow' },
    martial_ranged: { blowgun: 'vex', hand_crossbow: 'vex', heavy_crossbow: 'push', longbow: 'slow', musket: 'slow', pistol: 'vex' },
  }

  for (const [weaponClass, table] of Object.entries(printed)) {
    for (const [id, mastery] of Object.entries(table)) {
      const item = content.get(`${PACK}:${id}`)
      assert.ok(item, `${id} is missing from items.yaml`)
      assert.equal(item.weaponClass, weaponClass, `${id} is a ${weaponClass}`)
      assert.equal(item.mastery, mastery, `${id} prints ${mastery}`)
      assert.equal(content.get(`${PACK}:${mastery}`).kind, 'mastery', `${id}'s mastery resolves`)
    }
  }

  for (const weapon of weapons()) {
    assert.ok(weapon.mastery, `${weapon.id} prints a mastery property`)
    assert.ok(weapon.weaponClass, `${weapon.id} belongs to one of the four buckets`)
  }
})

test('mastery: a templated weapon inherits the mundane one it is built on', () => {
  const sword = content.get(`${PACK}:longsword`)
  const flame = content.get(`${PACK}:flame_tongue`)
  assert.equal(flame.$base, sword.$id, 'the loader recorded what it extended')
  assert.deepEqual(flame.properties, sword.properties, 'properties are inherited')
  assert.equal(flame.mastery, sword.mastery, 'a +0 template still prints Sap')
  assert.equal(flame.versatile.dice, sword.versatile.dice, 'the versatile die comes with it')
  assert.deepEqual(flame.damage, [
    { dice: '1d8', type: 'slashing' },
    { dice: '2d6', type: 'fire' },
  ], 'the child replaces damage wholesale rather than merging a list')
  assert.equal(flame.name, 'Flame Tongue', 'and keeps its own name')
})

// ------------------------------------------------------------------ the pick

test('mastery: a fighter unlocks 3 weapons, then 4, 5 and 6 as the table says', () => {
  const cases = [[1, 3], [4, 4], [10, 5], [16, 6]]
  for (const [level, count] of cases) {
    const sheet = derive(make('fighter', level), content)
    assert.equal(sheet.masteries.length, count, `a level ${level} fighter has ${count} mastered weapons`)
    assert.equal(new Set(sheet.masteries.map((m) => m.weaponId)).size, count, 'no duplicates')
  }
})

test('mastery: a barbarian unlocks 2, then 3 and 4, and only melee weapons', () => {
  assert.equal(derive(make('barbarian', 1), content).masteries.length, 2)
  assert.equal(derive(make('barbarian', 4), content).masteries.length, 3)
  assert.equal(derive(make('barbarian', 10), content).masteries.length, 4)

  const masteries = derive(make('barbarian', 10), content).masteries
  for (const entry of masteries) {
    assert.match(entry.weaponClass, /_melee$/, `a barbarian cannot master ${entry.name}`)
  }
})

test('mastery: a class without the feature masters nothing', () => {
  assert.deepEqual(derive(make('wizard', 5), content).masteries, [])
})

test('mastery: each pick is a real weapon and carries its property text', () => {
  const sheet = derive(make('fighter', 1), content)
  assert.equal(sheet.masteries.length, 3)
  for (const entry of sheet.masteries) {
    const weapon = content.get(`${PACK}:${entry.weaponId}`)
    assert.ok(weapon, `${entry.weaponId} resolves to an item`)
    assert.equal(entry.mastery, weapon.mastery)
    assert.ok(entry.property.length > 20, 'the rule travels with the pick')
  }
})

test('mastery: a wielded weapon the character has mastered names its property', () => {
  const doc = make('fighter', 4)
  const node = doc.picks && Object.keys(doc.picks).find((key) => key.startsWith('fighter.l'))
  assert.ok(node, 'the fighter has mastery picks stored')

  const sheet = derive(doc, content)
  const chosen = sheet.masteries[0].weaponId
  const withSword = {
    ...doc,
    items: [...doc.items, { uid: 'i_master', itemId: `${PACK}:${chosen}`, qty: 1 }],
    equipped: { ...doc.equipped, main_hand: 'i_master', off_hand: null },
  }
  const armed = derive(withSword, content)
  assert.equal(armed.attacks[0].mastery?.id, content.get(`${PACK}:${chosen}`).mastery)
})

test('mastery: the pick excludes what is already mastered at an earlier level', () => {
  const doc = make('fighter', 4)
  const first = content.nodes.get('fighter.l1.mastery')
  const later = content.nodes.get('fighter.l4.mastery')
  assert.ok(first && later, 'both mastery nodes are indexed')

  const before = picksOf(doc, first.id) ?? []
  assert.equal(before.length, 3, 'level 1 made its three picks')

  const states = optionStates(doc, later, content)
  const available = states.filter((s) => s.available).map((s) => s.id)
  for (const taken of before) {
    assert.equal(available.includes(taken), false, `${taken} cannot be mastered twice`)
  }
  assert.ok(available.length > 0, 'and there is still something left to choose')
})

/**
 * The mundane line.
 *
 * Every magic weapon is `type: weapon` as well, so `from: { category: item, type: weapon }`
 * matched Vorpal Swords and Luck Blades and put them on the Weapon Mastery list — a picker that
 * offers a legendary item at level 1. `from.weaponClass` does not save it: ten magic weapons
 * carry a `weaponClass` because they are built on a base weapon with `extends:`, so the
 * Barbarian's melee filter was contaminated too.
 *
 * `rarity: none` is the answer, and the absence *is* the fact: a base weapon declares no rarity,
 * a magic one always does. The first test is the tripwire — any future item picker that forgets
 * the filter fails here — and the second pins the filter itself in both directions.
 */
/**
 * "Magic" has to be defined without asking the field the filter uses, or the check proves nothing.
 *
 * The first version of this test asked `item.rarity` and then filtered on `rarity`, so it reported
 * a clean 39 while Flametongue was sitting in the list: a magic weapon that declares no rarity is
 * indistinguishable from the longsword it is built on. The invariant below is the real one — a
 * weapon that extends *another weapon* is that weapon plus a difference, which is what a magic
 * weapon is; a mundane weapon extends a `prose_*` template instead.
 */
const look = (id) => content.get(`srd-5.2.1:${id}`) ?? content.get(id)

function builtOnAWeapon(item) {
  if (!item?.extends) return false
  const base = look(item.extends)
  return Boolean(base && base.kind === 'item' && base.type === 'weapon')
}

const isMagicWeapon = (item) => Boolean(item && (item.rarity || builtOnAWeapon(item)))

test('mastery: no class picker offers a magic weapon to master', () => {
  const offenders = []
  for (const klass of content.list('class')) {
    for (const level of klass.levels ?? []) {
      for (const node of level.nodes ?? []) {
        if (node.from?.category !== 'item') continue
        for (const id of content.optionsFor(node)) {
          const item = look(id)
          if (!item) offenders.push(`${node.id} offers ${id}, which resolves to nothing`)
          else if (isMagicWeapon(item)) offenders.push(`${node.id} offers ${id}`)
        }
      }
    }
  }
  assert.deepEqual(offenders, [], 'a weapon picker is handing out magic items')
})

test('mastery: a weapon built on another weapon prints its rarity', () => {
  // The mundane line is `rarity: none`, so a magic weapon that forgets to declare one is
  // offered to every Weapon Mastery picker. This is the assertion that would have caught
  // Flametongue before a porter found it twice.
  const offenders = content
    .list('item', { includeDeprecated: true })
    .filter((item) => item.type === 'weapon' && builtOnAWeapon(item) && !item.rarity)
    .map((item) => `${item.id} extends ${item.extends} but declares no rarity`)
  assert.deepEqual(offenders, [])
})

test('mastery: `rarity: none` means "declares no rarity", and the same key asks the other way', () => {
  const look = (id) => content.get(`srd-5.2.1:${id}`) ?? content.get(id)

  const mundane = content.optionsFor({ id: 'probe', from: { category: 'item', type: 'weapon', rarity: 'none' } })
  assert.ok(mundane.length > 0, 'the mundane weapons are still there')
  for (const id of mundane) {
    assert.equal(look(id)?.rarity, undefined, `${id} was filtered as mundane and is not`)
  }

  const magic = content.optionsFor({
    id: 'probe',
    from: { category: 'item', type: 'weapon', rarity: ['rare', 'very rare', 'legendary'] },
  })
  assert.ok(magic.length > 0, 'and a list of rarities asks for magic items')
  for (const id of magic) {
    assert.ok(look(id)?.rarity, `${id} was asked for by rarity and has none`)
  }
  assert.deepEqual(
    mundane.filter((id) => magic.includes(id)),
    [],
    'the two halves do not overlap',
  )
})

/**
 * One printed thing, one id.
 *
 * `Flametongue` (hand-written, on a longsword) and `flame_tongue` (generated from the A–Z chapter)
 * were two entities for one printed item, and they disagreed: the generated one had the rarity and
 * no base weapon, the hand-written one had the base weapon and no rarity. Neither half worked, the
 * generator's skip list could not see it because it matches on id, and a porter found the symptom
 * twice before anyone found the pair.
 *
 * Duplicate *ids across packs* are the overlay mechanism and stay legal (§10.1). A duplicate
 * *name inside one pack* is not a rule, it is one thing split in two — so names are compared with
 * the punctuation and spacing removed, which is the check that would have caught this.
 */
test('catalogue: no two items answer to the same printed name', () => {
  const normal = (name) => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const byName = new Map()
  for (const item of content.list('item', { includeDeprecated: true })) {
    const key = normal(item.name)
    if (!key) continue
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push(item.id)
  }
  const split = [...byName.entries()].filter(([, ids]) => ids.length > 1)
  assert.deepEqual(split, [], 'one printed item, one id')
})
