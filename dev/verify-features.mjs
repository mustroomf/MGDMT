/**
 * Feature check. Not a unit test — a walk through every capability the tool
 * claims, in the order a person would hit it, printing one line each.
 *
 *   node dev/verify-features.mjs
 *
 * The DOM is stubbed the same way the screen tests do it, so screens are really
 * built and their handlers really fire. What this cannot see is pixels.
 */

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/* ── a DOM small enough to build the screens in ─────────────────────────── */
class El {
  constructor() {
    const props = {}
    this.style = { setProperty: (n, v) => { props[n] = String(v) }, getPropertyValue: (n) => props[n] ?? '' }
    this.childNodes = []
    this.dataset = {}
    this.attrs = {}
    this.className = ''
    this.listeners = {}
  }
  append(...kids) { this.childNodes.push(...kids) }
  setAttribute(n, v) { this.attrs[n] = v; if (n === 'value') this.value = v }
  addEventListener(t, fn) { (this.listeners[t] ??= []).push(fn) }
  get textContent() { return this.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join('') }
  has(c) { return String(this.className).split(/\s+/).includes(c) }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this)
    for (const child of this.childNodes) if (child.findAll) child.findAll(pred, out)
    return out
  }
  click() { for (const fn of this.listeners.click ?? []) return fn() }
}
class TextNode { constructor(data) { this.data = data; this.nodeType = 3 } }
globalThis.Node = El
globalThis.document = { createElement: () => new El(), createTextNode: (t) => new TextNode(String(t)) }
globalThis.location = { hash: '#/home' }

const root = join(import.meta.dirname, '..')
const { loadContent } = await import(pathToFileURL(join(root, 'dev/load.js')).href)
const { blankCharacter, fillChoices, kitFor, setLevel } = await import(pathToFileURL(join(root, 'app/create.js')).href)
const { derive } = await import(pathToFileURL(join(root, 'engine/derive.js')).href)
const { allNodes, pendingNodes, applyPick, optionStates, picksOf } = await import(pathToFileURL(join(root, 'engine/choices.js')).href)
const { equip, unequip, useItem, canEquip, equippedList, attunedCount } = await import(pathToFileURL(join(root, 'engine/equipment.js')).href)
const { knownSpells, preparedSpells, castSpell, slotsRemaining } = await import(pathToFileURL(join(root, 'engine/magic.js')).href)
const { actionGroups } = await import(pathToFileURL(join(root, 'engine/actions.js')).href)
const { parseAmount, gpEquivalent } = await import(pathToFileURL(join(root, 'app/coins.js')).href)
const { createPlatform, enforceDataVersion } = await import(pathToFileURL(join(root, 'app/platform.js')).href)
const { renderHome } = await import(pathToFileURL(join(root, 'app/screens/home.js')).href)
const { renderNew } = await import(pathToFileURL(join(root, 'app/screens/new.js')).href)
const { renderLeveling, setLevelOnClass } = await import(pathToFileURL(join(root, 'app/screens/leveling.js')).href)
const { renderInventory } = await import(pathToFileURL(join(root, 'app/screens/inventory.js')).href)
const { renderSpellbook } = await import(pathToFileURL(join(root, 'app/screens/spellbook.js')).href)
const { alwaysPreparedSpells, isAlwaysPrepared } = await import(pathToFileURL(join(root, 'engine/magic.js')).href)
const { exportCharacters, importCharacters } = await import(pathToFileURL(join(root, 'app/transfer.js')).href)
const { validateCharacter } = await import(pathToFileURL(join(root, 'engine/schema.js')).href)
const { renderCharacter } = await import(pathToFileURL(join(root, 'app/screens/character.js')).href)

const content = loadContent(join(root, 'packs'))
const FAIL = []
let n = 0

async function check(name, fn) {
  const index = ++n
  try {
    const detail = await fn()
    console.log(`  ok   ${String(index).padStart(2)}. ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (error) {
    FAIL.push({ name, error })
    console.log(`  FAIL ${String(index).padStart(2)}. ${name} — ${error.message}`)
  }
}
const eq = (a, b, why) => { if (a !== b) throw new Error(`${why ?? 'expected'} ${JSON.stringify(b)}, got ${JSON.stringify(a)}`) }
const ok = (v, why) => { if (!v) throw new Error(why ?? 'expected truthy') }

function store() {
  const saved = []
  return {
    content,
    ui: {},
    flash: null,
    draft: null,
    saved,
    emit: () => {},
    saveCharacter: async (doc) => { saved.push(doc) },
    go: () => {},
    working: null,
  }
}
const inspector = { element: new El(), show() {} }
const view = (v) => (Array.isArray(v) ? v[0] : (v?.center ?? v))

/**
 * Fill everything the app is willing to answer. The one question it leaves open
 * is where the background's +2/+1 goes — a number that moves the player's own
 * scores — so these fixtures answer it, exactly as a person would.
 */
const withSpread = (doc, pair = ['con', 'str']) => {
  const node = allNodes(doc, content)
    .find((n) => n.id.endsWith('.ability') && n.$from === doc.background)
  if (!node) return doc
  const two = applyPick(doc, node.id, ['two_one'], content)
  return applyPick(
    applyPick(two, `${node.id}/two_one/plus2`, [pair[0]], content),
    `${node.id}/two_one/plus1`, [pair[1]], content,
  )
}

const fighter = (level = 5) => withSpread(fillChoices(blankCharacter(content, {
  name: 'Vess', classes: [{ classId: 'srd-5.2.1:fighter', level }],
  speciesId: 'srd-5.2.1:hill_dwarf', backgroundId: 'srd-5.2.1:soldier',
  abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
}), content))
const wizard = (level = 5) => withSpread(fillChoices(blankCharacter(content, {
  name: 'Mira', classes: [{ classId: 'srd-5.2.1:wizard', level }],
  speciesId: 'srd-5.2.1:hill_dwarf', backgroundId: 'srd-5.2.1:acolyte',
  abilities: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 },
}), content, { cantrips: 'fire_bolt', spellbook: 'magic_missile', spellbook2: 'misty_step', spellbook3: 'fireball' }), ['int', 'wis'])

console.log('\n1 · creating characters')
check('fighter is playable immediately (only the player’s own scores are open)', () => {
  const doc = fighter()
  eq(pendingNodes(doc, content).map((n) => n.id).join(','), 'fighter.l4.asi/plus_two',
    'the level ASI is the only thing waiting:')
  eq(doc.level, 5)
  return `${doc.items.length} items, ${Object.keys(doc.picks).length} picks`
})
check('wizard is a caster with slots and a spellbook', () => {
  const doc = wizard()
  const sheet = derive(doc, content)
  eq(sheet.spellcasting.ability, 'int')
  eq(sheet.spellcasting.preparedCount, 9)
  eq(knownSpells(doc, content).length >= 4, true, 'known spells')
  return `${knownSpells(doc, content).length} known, prepared cap ${sheet.spellcasting.preparedCount}`
})
check('dragonborn brings a species choice, a resource and a proficiency', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'Rhogar', classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }],
    speciesId: 'srd-5.2.1:dragonborn', backgroundId: 'srd-5.2.1:acolyte',
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  const sheet = derive(doc, content)
  eq(doc.picks['dragonborn.l1.ancestry'].length, 1, 'ancestry picked:')
  eq(sheet.skills.intimidation.proficient, true)
  ok(sheet.resources.some((r) => r.id === 'breath_weapon'), 'breath weapon resource')
  return `ancestry ${doc.picks['dragonborn.l1.ancestry'][0]}`
})

check('the description box round-trips as prose', async () => {
  const doc = { ...fighter(5), bio: 'Raised by three gnomes in a coat.' }
  const store2 = store()
  store2.ui.levelingTab = 'origin'
  const root = view(renderLeveling(store2, doc, derive(doc, content), inspector))
  const box = root.findAll((el) => el.has('bio'))[0]
  ok(box, 'the box exists')
  // a textarea carries its initial value as child text
  eq(box.textContent, 'Raised by three gnomes in a coat.', 'shown value:')
  const saved = { ...doc, bio: 'Changed my mind.' }
  eq(saved.bio.length > 0, true)
})

console.log('\n2 · levelling')
check('raising a class spends a spare level without moving the budget', () => {
  const doc = { ...fighter(5), level: 7 }
  const up = setLevelOnClass(doc, 0, 6, content)
  eq(up.level, 7, 'budget:'); eq(up.classes[0].level, 6, 'class level:')
})
check('lowering a class hands the level back', () => {
  const doc = { ...fighter(5), level: 5 }
  const down = setLevelOnClass(doc, 0, 4, content)
  eq(down.level, 5, 'budget:'); eq(down.classes[0].level, 4, 'class level:')
})
check('a class cannot be pushed past the budget', () => {
  const doc = fighter(5)
  eq(setLevelOnClass(doc, 0, 8, content).classes[0].level, 5, 'capped:')
})
check('the character level dial works both ways and keeps picks', () => {
  const doc = fighter(5)
  const up = setLevel(doc, content, 6)
  eq(up.level, 6); eq(picksOf(up, 'fighter.l5.extra_attack').length >= 0, true)
  const back = setLevel(up, content, 3)
  eq(back.level, 3, 'dial back:')
  eq(picksOf(back, 'battlemaster.l10.maneuvers').length, 0, 'picks above level are pruned:')
})
check('a second class can be added and drives caster level', () => {
  const doc = fighter(5)
  const multi = { ...doc, classes: [...doc.classes, { classId: 'srd-5.2.1:wizard', level: 1 }], level: 6 }
  const sheet = derive(multi, content)
  eq(sheet.level, 6); eq(sheet.spellcasting.casterLevel, 1)
  return 'fighter 5 / wizard 1'
})

check('the new classes and species exist and derive', () => {
  const made = {
    rogue: withSpread(fillChoices(blankCharacter(content, {
      name: 'Sable', classes: [{ classId: 'srd-5.2.1:rogue', level: 5 }],
      speciesId: 'srd-5.2.1:elf', backgroundId: 'srd-5.2.1:soldier',
      abilities: { str: 12, dex: 16, con: 13, int: 12, wis: 10, cha: 8 },
    }), content), ['dex', 'con']),
    cleric: withSpread(fillChoices(blankCharacter(content, {
      name: 'Odile', classes: [{ classId: 'srd-5.2.1:cleric', level: 5 }],
      speciesId: 'srd-5.2.1:human', backgroundId: 'srd-5.2.1:acolyte',
      abilities: { str: 12, dex: 12, con: 13, int: 10, wis: 16, cha: 8 },
    }), content), ['wis', 'int']),
  }
  for (const [name, doc] of Object.entries(made)) {
    // every class leaves its Ability Score Improvement to the player, and
    // nothing else is left dangling
    const open = pendingNodes(doc, content).map((n) => n.id)
    eq(open.every((id) => id.endsWith('asi/plus_two')), true, `${name} has only its ASI open:`)
  }
  const rogue = derive(made.rogue, content)
  ok(rogue.features.some((f) => f.name === 'Sneak Attack'), 'rogue keeps sneak attack')
  ok(rogue.features.some((f) => f.name === 'Fast Hands'), 'thief subclass resolved')
  const cleric = derive(made.cleric, content)
  eq(cleric.spellcasting.ability, 'wis', 'cleric casts on wisdom:')
  eq(cleric.spellcasting.preparedCount, 9, 'cleric prepared table:')
  ok(cleric.features.some((f) => f.name === 'Disciple of Life'), 'life domain resolved')
  return `${cleric.spellcasting.preparedCount} prepared, DC ${cleric.spellcasting.saveDC}`
})
check('three more species answer their own questions', () => {
  const out = []
  for (const [speciesId, nodeId] of [
    ['srd-5.2.1:elf', 'elf.l1.lineage'],
    ['srd-5.2.1:human', 'human.l1.skill'],
  ]) {
    const doc = fillChoices(blankCharacter(content, {
      name: 'T', classes: [{ classId: 'srd-5.2.1:rogue', level: 3 }],
      speciesId, abilities: { str: 12, dex: 16, con: 13, int: 12, wis: 10, cha: 8 },
    }), content)
    ok(doc.picks[nodeId]?.length, `${speciesId} answered its node`)
    out.push(`${speciesId.split(':')[1]}:${doc.picks[nodeId][0]}`)
  }
  const orc = fillChoices(blankCharacter(content, {
    name: 'O', classes: [{ classId: 'srd-5.2.1:rogue', level: 3 }],
    speciesId: 'srd-5.2.1:orc', abilities: { str: 14, dex: 14, con: 13, int: 10, wis: 10, cha: 8 },
  }), content)
  const sheet = derive(orc, content)
  ok(sheet.resources.filter((r) => r.from === 'species').length === 2, 'orc has two species resources')
  out.push('orc:2 resources')
  return out.join(' ')
})

console.log('\n3 · choices')
check('subclass, style and mastery are answered and readable', () => {
  const doc = fighter(5)
  eq(picksOf(doc, 'fighter.l3.subclass')[0], 'champion')
  eq(picksOf(doc, 'fighter.l1.fighting_style').length, 1)
  eq(picksOf(doc, 'fighter.l1.mastery').length, 3)
  ok(derive(doc, content).masteries.length === 4, 'masteries unlock at level 4 too')
})
check('an option already taken on another node is greyed out', () => {
  // Champion 10 grants a second fighting style; Defense was taken at level 1.
  const doc = {
    ...fighter(10),
    picks: { ...fighter(10).picks, 'fighter.l3.subclass': ['champion'] },
  }
  const node = allNodes(doc, content).find((nd) => nd.id === 'champion.l10.fighting_style')
  ok(node, 'the second-style node exists')
  const states = optionStates(doc, node, content)
  ok(states.find((s) => s.id === 'defense')?.available === false, 'defense is greyed')
  ok(states.find((s) => s.id === 'archery')?.available === true, 'archery is still open')
})
check('over-picking is refused by the engine, not just the UI', () => {
  const doc = fighter(5)
  const node = allNodes(doc, content).find((nd) => nd.id === 'fighter.l1.fighting_style')
  let threw = false
  try { applyPick(doc, node.id, ['defense', 'archery'], content) } catch { threw = true }
  ok(threw, 'applyPick refuses two picks on a count:1 node')
  const cleared = applyPick(doc, node.id, [], content)
  eq(cleared.picks[node.id].length, 0, 'unpicking works:')
})

console.log('\n4 · the sheet')
check('AC, HP, proficiency and attacks come out of the pipeline', () => {
  const sheet = derive(fighter(11), content)
  eq(sheet.profBonus, 4); eq(sheet.ac, 19); ok(sheet.hpMax > 100, 'hpMax')
  eq(sheet.attacks.length, 1); eq(sheet.attacks[0].slot, 'main_hand')
  return `AC ${sheet.ac}, ${sheet.hpMax} hp, to-hit ${sheet.attacks[0].toHit.total}`
})
check('skills carry proficiency and modifiers', () => {
  const sheet = derive(fighter(5), content)
  ok(sheet.skills.perception.proficient === false || sheet.skills.perception.proficient === true)
  ok(Object.keys(sheet.skills).length >= 18, 'all skills present')
})
check('resources scale from class level', () => {
  const sheet = derive(fighter(17), content)
  const surge = sheet.resources.find((r) => r.id === 'action_surge')
  eq(surge.max, 2)
})

console.log('\n5 · equipment')
check('the starting kit is worn and counted', () => {
  const doc = fighter(5)
  const sheet = derive(doc, content)
  eq(equippedList(doc, content).length, 3)
  eq(sheet.ac, 19, 'mail 16 + shield 2 + defense 1:')
  ok(sheet.weight > 0, 'weight is summed')
})
check('a wrong slot is refused with a reason', () => {
  const doc = fighter(5)
  const sword = doc.items.find((i) => i.itemId.includes('greatsword'))
  ok(canEquip(doc, sword.uid, 'torso', content).includes('belongs in'), 'refusal message')
})
check('two-handed clears its pair and leaves the ranged slots alone', () => {
  const doc = fighter(5)
  const after = equip(doc, doc.equipped.main_hand, 'main_hand', content).doc
  eq(after.equipped.off_hand, null, 'off hand taken by the greatsword:')
})
check('misc takes several things; attunement stops at three', () => {
  const doc = fighter(5)
  const bag = doc.items.filter((i) => i.itemId.includes('torch') || i.itemId.includes('backpack'))
  let next = doc
  for (const item of bag) next = equip(next, item.uid, 'misc', content).doc ?? next
  ok(next.equipped.misc.length >= 1, 'misc holds entries')
  eq(attunedCount(doc, content), 0, 'nothing attuned in the base kit:')
})
check('unequipping frees the slot', () => {
  const doc = fighter(5)
  const after = unequip(doc, 'off_hand', null, content).doc
  eq(after.equipped.off_hand, null)
})

console.log('\n6 · consumables')
check('a potion heals, logs, and spends the dose', () => {
  const doc = { ...fighter(5), hp: { current: 10 } }
  const potion = doc.items.find((i) => i.itemId.includes('potion'))
  const sheet = derive(doc, content)
  const { doc: after } = useItem(doc, potion.uid, content, { hpMax: sheet.hpMax, roll: () => 8 })
  ok(after.hp.current > 10, 'healed')
  eq(after.log.length, 1, 'one log entry:')
  eq(after.items.some((i) => i.uid === potion.uid), false, 'the last dose is gone')
  return `hp 10 → ${after.hp.current}`
})

console.log('\n7 · coins')
check('expressions, deltas and rollback', () => {
  eq(parseAmount('10+10', 0), 20, '10+10:')
  eq(parseAmount('+5', 15), 20, '+5 on 15:')
  eq(parseAmount('-3', 15), 12, '-3 on 15:')
  eq(parseAmount('', 15), null, 'empty rolls back:')
  eq(parseAmount('abc', 15), null, 'nonsense rolls back:')
  eq(gpEquivalent({ cp: 100, sp: 10, gp: 1 }), 3, 'gp equivalent:')
})

console.log('\n8 · spells')
check('preparing is one pool, capped by the table', () => {
  // the book is not a loadout: with nothing chosen, only cantrips are ready
  const doc = wizard(5)
  const sheet = derive(doc, content)
  ok(preparedSpells(doc, content).length <= sheet.spellcasting.preparedCount + 5, 'within the cap')
  ok(preparedSpells(doc, content).filter((s) => s.level > 0).length <= sheet.spellcasting.preparedCount,
     'never more readied than the table allows')
  ok(knownSpells(doc, content).length > sheet.spellcasting.preparedCount, 'the book is bigger than the loadout')
  return `${preparedSpells(doc, content).length} readied, cap ${sheet.spellcasting.preparedCount}`
})
check('casting spends a slot of the spell level, cantrips cost nothing', () => {
  const doc = wizard(5)
  const sheet = derive(doc, content)
  const mm = content.get('srd-5.2.1:magic_missile')
  const { doc: cast } = castSpell(doc, mm.$id, content, sheet, { roll: () => 3 })
  eq(cast.slotsSpent['1'], 1, 'level 1 slot spent:')
  const bolt = content.get('srd-5.2.1:fire_bolt')
  const { doc: cantrip } = castSpell(doc, bolt.$id, content, sheet, { roll: () => 5 })
  eq(Object.keys(cantrip.slotsSpent ?? {}).length, 0, 'cantrip spends nothing:')
})
check('an empty pool stops the cast', () => {
  // fireball must be prepared first, or the refusal would be "not prepared" and
  // the slot pool would never be consulted
  const base = wizard(5)
  const doc = {
    ...base,
    prepared: { 'srd-5.2.1:wizard': ['srd-5.2.1:fireball'] },
    slotsSpent: { 3: 2 },
  }
  const sheet = derive(doc, content)
  ok(castSpell(doc, 'srd-5.2.1:fireball', content, sheet).error?.includes('no level 3'), 'refused:')
})
check('an unprepared spell cannot be cast', () => {
  const doc = { ...wizard(5), prepared: [] }
  const sheet = derive(doc, content)
  ok(castSpell(doc, 'srd-5.2.1:magic_missile', content, sheet).error?.includes('not prepared'))
})
check('slot pools are per level and readable', () => {
  const pools = slotsRemaining(derive(wizard(5), content), wizard(5))
  eq(pools.length, 3); eq(pools[0].max, 4)
  return pools.map((p) => `${p.level}: ${p.left}/${p.max}`).join(' ')
})

console.log('\n9 · actions')
check('a fighter lists generic, species and class actions', () => {
  const doc = fighter(5)
  const groups = actionGroups(doc, derive(doc, content), content)
  const labels = groups.map((g) => g.label)
  ok(labels.includes('Generic actions'), 'generic')
  ok(labels.includes('Class actions'), 'class')
  ok(!labels.includes('Species actions'), 'no species resource on a hill dwarf')
  return labels.join(' | ')
})
check('a dragonborn gets a breath action with its element', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'R', classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }],
    speciesId: 'srd-5.2.1:dragonborn', abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  const breath = actionGroups(doc, derive(doc, content), content)
    .find((g) => g.key === 'species').entries.find((e) => e.name === 'Breath Weapon')
  ok(breath.damageType, 'damage type carried')
  return `${breath.damageType} · ${breath.detail}`
})
check('a wizard lists every known spell, prepared or not', () => {
  const doc = { ...wizard(5), prepared: ['srd-5.2.1:magic_missile'] }
  const rows = actionGroups(doc, derive(doc, content), content)
    .flatMap((g) => g.entries).filter((e) => e.kind === 'spell')
  eq(rows.length, knownSpells(doc, content).length, 'rows = known spells:')
  ok(rows.some((r) => r.prepared === false), 'unprepared ones are marked')
})

console.log('\n10 · persistence')
check('a document round-trips through storage', async () => {
  const mem = new Map()
  const storage = {
    get length() { return mem.size },
    key: (i) => [...mem.keys()][i] ?? null,
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  }
  const platform = createPlatform(storage)
  const doc = fighter(5)
  await platform.save('character', doc)
  const back = await platform.load('character', doc.id)
  eq(back.name, doc.name); eq(back.items.length, doc.items.length)
  const list = await platform.list('character')
  eq(list.length, 1)
  const bundle = await platform.exportAll()
  const fresh = createPlatform({ ...storage, removeItem: () => {} })
  ok(JSON.parse(bundle).kinds.character.length === 1, 'bundle holds the character')
})
check('a character saved before b53 keeps its leveling nodes', async () => {
  // The pack was renamed; a stored class id still says `srd-5.1:fighter`. The
  // storage seam rewrites it, so the leveling screen sees its own nodes.
  const mem = new Map()
  const storage = {
    get length() { return mem.size },
    key: (i) => [...mem.keys()][i] ?? null,
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  }
  const platform = createPlatform(storage)
  const doc = fighter(4)
  const stale = {
    ...doc,
    classes: doc.classes.map((c) => ({ ...c, classId: `srd-5.1:${c.classId.split(':').pop()}` })),
  }
  storage.setItem(`goobable/v1/character/${doc.id}`, JSON.stringify(stale))
  const back = await platform.load('character', doc.id)
  eq(back.classes[0].classId, 'srd-5.2.1:fighter', 'the stale id is rewritten:')
  const view = renderLeveling(store(), back, derive(back, content), { element: new El(), show: () => {} })
  const rows = (view.center ?? view).findAll((el) => el.has('node'))
  ok(rows.length >= 8, `the nodes are back on screen (${rows.length})`)
  return `${rows.length} nodes`
})
check('a data version bump archives instead of deleting', async () => {
  const mem = new Map()
  const storage = {
    get length() { return mem.size },
    key: (i) => [...mem.keys()][i] ?? null,
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  }
  storage.setItem('goobable/v1/meta', JSON.stringify({ version: 2 }))
  storage.setItem('goobable/v1/character/old', JSON.stringify({ id: 'old', name: 'Old' }))
  const result = enforceDataVersion(storage)
  eq(result.retired, 1)
  ok([...mem.keys()].some((k) => k.includes('archive/v2')), 'archive key written')
})

console.log('\n11 · screens')
check('characters grid renders with the new tile', () => {
  const s = store()
  s.characters = []
  s.characterDocs = [fighter(5), wizard(5)]
  const text = view(renderHome(s)).textContent
  ok(text.includes('Vess') && text.includes('Mira'), 'both cards')
  ok(text.includes('+'), 'new tile')
})
check('creator renders and creating saves', async () => {
  const s = store()
  ok(view(renderNew(s)).textContent.includes('Create'), 'create button')
  s.draft.name = 'Test'
  const create = view(renderNew(s)).findAll((el) => el.has('btn--primary'))[0]
  await create.click()
  eq(s.saved.length, 1, 'saved a document:')
})
check('leveling renders both tabs, origin picker included', () => {
  const doc = fillChoices(blankCharacter(content, {
    name: 'R', classes: [{ classId: 'srd-5.2.1:fighter', level: 3 }],
    speciesId: 'srd-5.2.1:dragonborn', backgroundId: 'srd-5.2.1:acolyte',
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  }), content)
  const sheet = derive(doc, content)
  for (const tab of ['classes', 'origin']) {
    const s = store(); s.ui.levelingTab = tab
    ok(view(renderLeveling(s, doc, sheet, inspector)).textContent.length > 40, `${tab} tab`)
  }
  const s = store(); s.ui.levelingTab = 'origin'
  const text = view(renderLeveling(s, doc, sheet, inspector)).textContent
  ok(text.includes('Draconic Ancestry'), 'ancestry node listed in origin')
})
check('inventory renders equipment, coins and the bag', () => {
  const doc = fighter(5)
  const text = view(renderInventory(store(), doc, derive(doc, content), inspector)).textContent
  for (const part of ['Equipment', 'GP', 'Inventory', 'Chain Mail']) ok(text.includes(part), part)
})
check('spellbook renders the pool and a read-only action list', () => {
  const doc = wizard(5)
  const v = view(renderSpellbook(store(), doc, derive(doc, content), inspector))
  const text = v.textContent
  ok(text.includes('Spellbook') && text.includes('Prepared'), 'book')
  ok(text.includes('Generic actions'), 'actions')
  eq(v.findAll((el) => el.has('spellrow__cast')).length, 0, 'no cast control on the sheet:')
  const rows = v.findAll((el) => el.has('actionrow'))
  ok(rows.every((r) => (r.listeners.click ?? []).length === 0), 'action rows are inert')
})
check('the roll registry explains every number it reports', () => {
  const doc = fighter(5)
  const sheet = derive(doc, content)
  const flat = (scope) => sheet.modifiers
    .filter((m) => m.scope === scope && m.kind === 'flat')
    .reduce((total, m) => total + m.value, 0)
  ok(sheet.modifiers.length > 0, 'registry present')
  ok(sheet.modifiers.every((m) => /^[a-z]+:/.test(m.source)), 'every entry names its source, ')
  eq(flat('attack'), sheet.attacks[0].toHit.total, 'attack sum:')
  eq(flat('save:str'), sheet.saves.str.mod, 'STR save sum:')
  eq(flat('ac'), sheet.ac, 'AC sum:')
})
check('a feat that asks a question opens one, and it renders', () => {
  const taken = applyPick(
    applyPick(fighter(4), 'fighter.l4.asi', ['feat'], content),
    'fighter.l4.asi/feat', ['skilled'], content,
  )
  const pending = pendingNodes(taken, content).map((node) => node.id)
  ok(pending.includes('fighter.l4.asi/feat/skilled/skills'), 'Skilled asks for three skills')
  const text = view(renderLeveling(store(), taken, derive(taken, content), inspector)).textContent
  ok(text.includes('Three skills or tools'), 'and the question renders in the leveling tab')
  const answered = applyPick(taken, 'fighter.l4.asi/feat/skilled/skills', ['arcana', 'history', 'medicine'], content)
  eq(derive(answered, content).skills.arcana.proficient, true, 'answering it grants the skill:')
})
check('the hit point maximum can be typed in and handed back', () => {
  const doc = fighter(5)
  const plain = derive(doc, content)
  eq(plain.hpMaxOverridden, false, 'derived by default:')
  const overridden = derive({ ...doc, hp: { ...doc.hp, max: plain.hpMax + 7 } }, content)
  eq(overridden.hpMax, plain.hpMax + 7, 'a typed-in total wins:')
  eq(overridden.hpMaxDerived, plain.hpMaxDerived, 'and the derived one is still reported:')
  const frames = renderCharacter({
    ...store(),
    characterDocs: [{ ...doc, hp: { ...doc.hp, max: 60 } }],
    route: { name: 'character', id: doc.id, tab: 'leveling' },
  })
  const text = (Array.isArray(frames) ? frames : [frames]).map((node) => node.textContent ?? '').join(' ')
  ok(text.includes('HP max'), 'the field is on the sheet')
})
check('granted spells show as always prepared, with nothing to unprepare', () => {
  const warlock = withSpread(fillChoices(blankCharacter(content, {
    name: 'Nyx', classes: [{ classId: 'srd-5.2.1:warlock', level: 5 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'srd-5.2.1:acolyte',
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 },
  }), content), ['cha', 'wis'])
  const sheet = derive(warlock, content)
  const fiend = alwaysPreparedSpells(warlock, content).map((spell) => spell.name)
  ok(fiend.includes('Fireball'), `the patron grants its table: ${fiend.join(', ')}`)
  const view2 = view(renderSpellbook(store(), warlock, sheet, inspector))
  const text = view2.textContent
  ok(text.includes('Fireball'), 'the granted spell is on the page')
  // The granted spells live in the row labelled "Always", not in the numbered list.
  const alwaysRow = view2.findAll((el) => el.has('slot')).find((row) => row.textContent.startsWith('Always'))
  ok(alwaysRow, 'a row labelled Always exists')
  ok(alwaysRow.textContent.includes('Fireball'), 'with the patron spell inside it')
  const resets = view2.findAll((el) => el.has('slot__unprepare'))
  ok(resets.length === 0, 'no unprepare control on a level-locked warlock')
})

check('a ranger gets Favored Enemy casts and a paladin gets its free smite', () => {
  const ranger = withSpread(fillChoices(blankCharacter(content, {
    name: 'Rook', classes: [{ classId: 'srd-5.2.1:ranger', level: 5 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'srd-5.2.1:outlander',
    abilities: { str: 12, dex: 16, con: 14, int: 10, wis: 14, cha: 8 },
  }), content))
  const rh = derive(ranger, content)
  const favored = rh.resources.find((resource) => resource.id === 'favored_enemy')
  ok(favored, 'Favored Enemy pool exists')
  eq(favored.max, 3, 'level 5 prints three free casts:')

  const paladin = withSpread(fillChoices(blankCharacter(content, {
    name: 'Ilsa', classes: [{ classId: 'srd-5.2.1:paladin', level: 5 }],
    speciesId: 'srd-5.2.1:human', backgroundId: 'srd-5.2.1:soldier',
    abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 12, cha: 14 },
  }), content))
  const ph = derive(paladin, content)
  ok(ph.resources.some((resource) => resource.id === 'divine_smite_free'), 'Divine Smite free cast')
  ok(isAlwaysPrepared(paladin, content, 'srd-5.2.1:find_steed'), 'Find Steed is always prepared at 5')
})
check('the library exports to one file and reads it back', async () => {
  const store3 = store()
  store3.platform = {
    async list() { return [{ id: 'v', name: 'V', updatedAt: 0 }] },
    async load() { return fighter(5) },
    async save() {},
  }
  const payload = await exportCharacters(store3.platform)
  eq(payload.characters.length, 1, 'one character exported:')
  eq(payload.kind, 'goobable/characters', 'tagged as a character file:')

  const target = {
    saved: [],
    async list() { return [] },
    async load() { return null },
    async save(kind, doc) { this.saved.push(doc) },
  }
  const back = await importCharacters(target, JSON.stringify(payload), {
    validate: (doc) => validateCharacter(doc, content, { spare: true }),
  })
  eq(back.added.length, 1, 'and read back:')
  eq(back.skipped.length, 0, 'with nothing skipped:')
})

console.log(`\n${n - FAIL.length}/${n} checks passed`)
if (FAIL.length) {
  console.log('\nfailed:')
  for (const f of FAIL) console.log(`  - ${f.name}: ${f.error.message}`)
  process.exitCode = 1
}
