/**
 * Building and levelling a character — the real creator, Step 1b.
 *
 * Everything here goes through the engine: the graph supplies the nodes, the
 * character supplies the answers. Nothing is written that the runner did not
 * hand out, so a character made here is the same shape as one imported.
 */

import { allNodes, availableOptions, applyPick, pendingNodes, picksOf, prunePicks, requiredCount } from '../engine/choices.js'
import { ABILITIES, MULTI_SLOTS, defaultEquipped } from '../engine/schema.js'
import { derive } from '../engine/derive.js'

/** Deterministic answers used to fill choices the player has not touched yet. */
export const DEFAULTS = {
  subclass: 'battlemaster',
  fighting_style: 'defense',
  asi: 'plus_two',
  plus_two: 'str',
  plus_one: 'str',
  feat: 'great_weapon_master',
  maneuvers: 'trip_attack',
  skills: 'acrobatics',
}

const pickKey = (node) => node.id.split(/[./]/).filter(Boolean).pop()

/**
 * Starting kit: item references plus what is already worn. Every name, weight,
 * damage die and armour value lives in the pack, never here — this table only
 * says which items and which slots.
 */
const KITS = {
  fighter: {
    carry: [
      { itemId: 'srd-5.2.1:chain_mail', qty: 1 },
      { itemId: 'srd-5.2.1:shield', qty: 1 },
      { itemId: 'srd-5.2.1:greatsword', qty: 1 },
      { itemId: 'srd-5.2.1:handaxe', qty: 2 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:chain_mail', off_hand: 'srd-5.2.1:shield', main_hand: 'srd-5.2.1:greatsword' },
    coins: { gp: 15 },
  },
  rogue: {
    carry: [
      { itemId: 'srd-5.2.1:leather_armor', qty: 1 },
      { itemId: 'srd-5.2.1:dagger', qty: 2 },
      { itemId: 'srd-5.2.1:shortsword', qty: 1 },
      { itemId: 'srd-5.2.1:shortbow', qty: 1 },
      { itemId: 'srd-5.2.1:arrows', qty: 20 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:leather_armor', main_hand: 'srd-5.2.1:shortsword', off_hand: 'srd-5.2.1:dagger' },
    coins: { gp: 8 },
  },
  cleric: {
    carry: [
      { itemId: 'srd-5.2.1:chain_shirt', qty: 1 },
      { itemId: 'srd-5.2.1:shield', qty: 1 },
      { itemId: 'srd-5.2.1:mace', qty: 1 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 2 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:chain_shirt', off_hand: 'srd-5.2.1:shield', main_hand: 'srd-5.2.1:mace' },
    coins: { gp: 7 },
  },
  wizard: {
    carry: [
      { itemId: 'srd-5.2.1:dagger', qty: 2 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { main_hand: 'srd-5.2.1:dagger' },
    coins: { gp: 5 },
  },
  barbarian: {
    carry: [
      { itemId: 'srd-5.2.1:greataxe', qty: 1 },
      { itemId: 'srd-5.2.1:handaxe', qty: 4 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { main_hand: 'srd-5.2.1:greataxe' },
    coins: { gp: 15 },
  },
  bard: {
    carry: [
      { itemId: 'srd-5.2.1:leather_armor', qty: 1 },
      { itemId: 'srd-5.2.1:dagger', qty: 2 },
      { itemId: 'srd-5.2.1:lute', qty: 1 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:leather_armor', main_hand: 'srd-5.2.1:dagger' },
    coins: { gp: 19 },
  },
  druid: {
    carry: [
      { itemId: 'srd-5.2.1:leather_armor', qty: 1 },
      { itemId: 'srd-5.2.1:shield', qty: 1 },
      { itemId: 'srd-5.2.1:sickle', qty: 1 },
      { itemId: 'srd-5.2.1:quarterstaff', qty: 1 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:leather_armor', off_hand: 'srd-5.2.1:shield', main_hand: 'srd-5.2.1:sickle' },
    coins: { gp: 9 },
  },
  monk: {
    carry: [
      { itemId: 'srd-5.2.1:spear', qty: 1 },
      { itemId: 'srd-5.2.1:dagger', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
    ],
    worn: { main_hand: 'srd-5.2.1:spear' },
    coins: { gp: 11 },
  },
  paladin: {
    carry: [
      { itemId: 'srd-5.2.1:chain_mail', qty: 1 },
      { itemId: 'srd-5.2.1:shield', qty: 1 },
      { itemId: 'srd-5.2.1:longsword', qty: 1 },
      { itemId: 'srd-5.2.1:holy_water', qty: 1 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:chain_mail', off_hand: 'srd-5.2.1:shield', main_hand: 'srd-5.2.1:longsword' },
    coins: { gp: 9 },
  },
  ranger: {
    carry: [
      { itemId: 'srd-5.2.1:studded_leather', qty: 1 },
      { itemId: 'srd-5.2.1:shortsword', qty: 1 },
      { itemId: 'srd-5.2.1:shortbow', qty: 1 },
      { itemId: 'srd-5.2.1:arrows', qty: 20 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:studded_leather', main_hand: 'srd-5.2.1:shortsword', main_hand_ranged: 'srd-5.2.1:shortbow' },
    coins: { gp: 7 },
  },
  sorcerer: {
    carry: [
      { itemId: 'srd-5.2.1:spear', qty: 1 },
      { itemId: 'srd-5.2.1:dagger', qty: 2 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { main_hand: 'srd-5.2.1:spear' },
    coins: { gp: 28 },
  },
  warlock: {
    carry: [
      { itemId: 'srd-5.2.1:leather_armor', qty: 1 },
      { itemId: 'srd-5.2.1:sickle', qty: 1 },
      { itemId: 'srd-5.2.1:dagger', qty: 2 },
      { itemId: 'srd-5.2.1:potion_of_healing', qty: 1 },
      { itemId: 'srd-5.2.1:torch', qty: 5 },
      { itemId: 'srd-5.2.1:backpack', qty: 1 },
    ],
    worn: { torso: 'srd-5.2.1:leather_armor', main_hand: 'srd-5.2.1:sickle' },
    coins: { gp: 15 },
  },
  _default: { carry: [], worn: {}, coins: {} },
}

/**
 * A class's starting kit, plus whatever the character's background adds.
 *
 * The class table below is a *transcription* of the SRD's "Starting Equipment" column — it has to
 * live somewhere and a pack cannot express "chain mail, a shield, a greatsword, two handaxes…" in
 * the shape the creator needs. A background is different: the 2024 PHB prints "Choose A or B: (A)
 * two torches, a backpack … or (B) 50 GP", and that is content, so a pack writes it as
 * `equipment: [{ item, qty }]` and `gold: n` and this function merges it on top.
 *
 * Adding rather than replacing is deliberate: a background that hands you a backpack should not
 * silently take away the one your class gave you, and the inventory screen already stacks rows by
 * item id.
 */
export function kitFor(content, classId, backgroundId = null) {
  const bare = String(classId).split(':').pop()
  const base = KITS[bare] ?? KITS._default
  const background = backgroundId ? content.get(backgroundId) : null
  if (!background) return base

  const carried = Array.isArray(background.equipment) ? background.equipment : []
  const extra = carried
    .map((entry) => {
      if (typeof entry === 'string') return { itemId: entry, qty: 1 }
      const itemId = entry.item ?? entry.id ?? entry.itemId
      return itemId ? { itemId, qty: entry.qty ?? 1 } : null
    })
    .filter(Boolean)
  const gold = Number(background.gold)

  if (extra.length === 0 && !Number.isFinite(gold)) return base
  return {
    ...base,
    carry: [...base.carry, ...extra],
    coins: Number.isFinite(gold) && gold > 0
      ? { ...base.coins, gp: (base.coins?.gp ?? 0) + gold }
      : base.coins,
  }
}

/** Mint the per-character instance ids a kit needs. */
function mintKit(kit) {
  const uids = new Map()
  const items = kit.carry.map((entry) => {
    const uid = `i_${(++counter).toString(36)}${Date.now().toString(36).slice(-4)}`
    uids.set(entry.itemId, uid)
    return { uid, itemId: entry.itemId, qty: entry.qty }
  })
  const equipped = defaultEquipped()
  for (const [slot, itemId] of Object.entries(kit.worn ?? {})) {
    const uid = uids.get(itemId)
    if (!uid) continue
    if (MULTI_SLOTS.has(slot)) equipped[slot] = [uid]
    else equipped[slot] = uid
  }
  return { items, equipped, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...kit.coins } }
}

/**
 * The flat column of "Starting Equipment at Higher Levels" (SRD 5.2.1):
 * 2–4 nothing, 5–10 500 GP, 11–16 5,000 GP, 17–20 20,000 GP.
 *
 * Pure and exported so a test can read the rows instead of trusting them.
 */
export function higherLevelGold(level) {
  if (level >= 17) return 20000
  if (level >= 11) return 5000
  if (level >= 5) return 500
  return 0
}

export function blankCharacter(content, spec) {
  const [first] = spec.classes
  const kit = kitFor(content, first.classId, spec.backgroundId ?? null)
  const { items, equipped, coins } = mintKit(kit)
  const totalLevel = spec.classes.reduce((n, entry) => n + entry.level, 0)

  // SRD 5.2.1, "Starting Equipment at Higher Levels": a character who begins
  // above 1st level has their class kit *and* a purse. The table's "Magic Items"
  // column is deliberately not read — this pack has two magic items, and
  // handing out a Very Rare at 17th level is a catalogue problem, not a builder
  // one. The d10 in "1d10 × 25 GP" is left to the table for the same reason a
  // rolled hit point total is: it is one number, entered once, and rolling it
  // here would make character creation non-repeatable.
  const startingGold = higherLevelGold(totalLevel)

  // Which pack this character belongs to. `content.pack` is set when the caller
  // already scoped the content (the creator does); otherwise the first installed
  // pack is the only sane guess. Everything the character inherits resolves inside
  // this pack and the packs it requires — never a sibling's lookalike entity.
  const pack = spec.packId ?? content.pack ?? content.packs[0]?.id ?? null
  const inPack = content.packs.find((entry) => entry.id === pack)

  const doc = {
    id: newId(spec.name),
    name: spec.name,
    pack,
    ruleset: inPack?.ruleset ?? content.packs[0]?.ruleset ?? '5.2.1',
    level: totalLevel,
    classes: spec.classes.map((entry) => ({ classId: entry.classId, level: entry.level })),
    species: spec.speciesId ?? null,
    background: spec.backgroundId ?? null,
    abilities: { ...spec.abilities },
    // a creator draft may arrive with origin choices already made
    picks: { ...(spec.picks ?? {}) },
    // freeform lore: whatever the player types, no structure, no validation
    bio: spec.bio ?? '',
    items,
    equipped,
    coins: { ...coins, gp: (coins.gp ?? 0) + startingGold },
    alignment: spec.alignment ?? null,
    log: [],
    conditions: [],
    config: { feats: true, multiclassing: spec.classes.length > 1, hpMode: 'average' },
  }

  // Current HP starts full. It is state, not a derived value: `derive` only
  // reports hpMax, and the session tracker will own this field later.
  doc.hp = { current: derive(doc, content).hpMax }
  return doc
}

/**
 * Answer every node the graph is currently asking about, newest level last.
 * Returns a new document; the input is untouched.
 */
export function fillChoices(character, content, defaults = DEFAULTS) {
  const total = character.classes.reduce((n, entry) => n + entry.level, 0)
  let doc = structuredClone(character)

  // What the caller already decided, kept to one side. The walk below starts every class at
  // level 1 and `applyPick` prunes picks whose node does not exist *yet*, so a level-3 subclass
  // was deleted at level 2 and refilled with the default at level 3 — a player who chose a pack's
  // subclass during creation silently got the SRD's instead. Restored at the end, and only where
  // the option is still legal.
  const wanted = structuredClone(character.picks ?? {})

  // Walk the build one level at a time. With one class that is levels 1..total
  // on it. With several, every class starts at level 1 and then rises in turn —
  // raising the *budget* alone would silently rewrite the first class's level,
  // which is how a Sorcerer 3 / Wizard 1 used to come back as a Sorcerer 4.
  const plan = []
  if (doc.classes.length === 1) {
    for (let level = 1; level <= total; level++) plan.push([0, level])
  } else {
    for (let index = 0; index < doc.classes.length; index++) {
      for (let level = 2; level <= doc.classes[index].level; level++) plan.push([index, level])
    }
    doc = {
      ...doc,
      classes: doc.classes.map((entry) => ({ ...entry, level: 1 })),
      level: doc.classes.length,
    }
  }

  for (const [index, level] of plan) {
    doc = withLevels(doc, level, index)

    // A node the pack cannot satisfy — asking for four spells when only three
    // exist — must not stop the nodes after it from being answered. It is set
    // aside and the loop moves on.
    const stuck = new Set()
    for (let guard = 0; guard < 400; guard++) {
      const pending = pendingNodes(doc, content).filter((node) => !stuck.has(node.id))
      if (pending.length === 0) break
      const node = pending[0]

      const options = availableOptions(doc, node, content)
      if (options.length === 0) { stuck.add(node.id); continue }

      // An ability score increase moves the numbers the player is looking at, so
      // filling it in silently would change their scores after they set them —
      // *unless* there is no decision to make. "+1 / +1 / +1" over the three
      // abilities a background names has exactly one answer: all three. Asking
      // for it is three boxes that can only be ticked one way.
      // ... unless the group it belongs to has exactly one answer: see `abilityGroupIsForced`.
      if (node.apply?.to === 'ability' && options.length > requiredCount(node)
        && !abilityGroupIsForced(doc, node, content)) {
        stuck.add(node.id)
        continue
      }

      // A forced ability group must use each option once, and these branch nodes do not share a
      // pick vocabulary — so without this each of the three would default to the same ability and
      // "+1 / +1 / +1" would land as +3 Strength.
      const pool = node.apply?.to === 'ability'
        ? options.filter((option) => !siblingAbilityPicks(doc, node, content).has(option))
        : options
      const usable = pool.length ? pool : options

      const want = defaults[node.id] ?? defaults[pickKey(node)]
      const ordered = usable.includes(want) ? [want, ...usable.filter((o) => o !== want)] : usable
      const before = (doc.picks[node.id] ?? []).length
      doc = applyPick(doc, node.id, ordered.slice(0, node.count ?? 1), content)
      if ((doc.picks[node.id] ?? []).length === before) stuck.add(node.id)
    }
  }

  // Put the caller's own answers back: a pick whose node exists at the finished level and whose
  // option is still offered. Everything else stays pruned, which is the rule `prunePicks` owns.
  for (const [nodeId, ids] of Object.entries(wanted)) {
    const node = allNodes(doc, content).find((entry) => entry.id === nodeId)
    if (!node) continue
    const options = availableOptions(doc, node, content)
    const keep = (ids ?? []).filter((id) => options.includes(id))
    if (keep.length === 0) continue
    doc = applyPick(doc, nodeId, keep, content)
  }

  return { ...doc, level: total }
}

/** Abilities already taken by another node drawing from the same authored pool. */
function siblingAbilityPicks(doc, node, content) {
  const key = JSON.stringify(node.from ?? null)
  const taken = new Set()
  for (const candidate of allNodes(doc, content)) {
    if (candidate.id === node.id) continue
    if (candidate.apply?.to !== 'ability') continue
    if (JSON.stringify(candidate.from ?? null) !== key) continue
    for (const pick of picksOf(doc, candidate.id)) taken.add(pick)
  }
  return taken
}

/**
 * Is this ability choice part of a group with exactly one answer?
 *
 * "+1 / +1 / +1" over the three abilities a background names is written either as one node asking
 * for three (the SRD's shape) or as three nodes asking for one each (the 2024 PHB's). Both mean "all
 * three, one each", so neither should be three boxes a player ticks to reach a single outcome.
 *
 * A sibling is another pending ability node drawing from the same options. When their demands add up
 * to exactly the pool size, every option gets used once and the order is arbitrary — filled. When
 * they do not ("+2 / +1" is two picks from three abilities) there are three answers, and it stays a
 * question.
 */
function abilityGroupIsForced(doc, node, content) {
  const key = JSON.stringify(node.from ?? null)
  // The authored pool, not what is still available: uniqueness is enforced per node here (each
  // branch node has its own key), so a sibling's pick does not shrink this node's option list —
  // which means the pool size has to come from the pack.
  const poolTotal = content.optionsFor(node).length
  if (poolTotal === 0) return false

  let demand = 0
  let taken = 0
  for (const candidate of allNodes(doc, content)) {
    if (candidate.apply?.to !== 'ability') continue
    if (JSON.stringify(candidate.from ?? null) !== key) continue
    const picked = picksOf(doc, candidate.id).length
    taken += picked
    if (picked >= requiredCount(candidate)) continue
    demand += requiredCount(candidate)
  }
  // Every option used exactly once, by nodes that are all still waiting: one answer, so fill it.
  return demand > 0 && demand + taken === poolTotal
}

/** Set one class to `level`, keeping the budget equal to what has been placed. */
function withLevels(doc, level, index = 0) {
  const classes = doc.classes.map((entry, i) => (i === index ? { ...entry, level } : entry))
  return { ...doc, classes, level: classes.reduce((n, e) => n + e.level, 0) }
}

/**
 * Level up or down. Raising leaves the new nodes unanswered on purpose — they
 * show up in Build as outstanding, which is what "you have choices to make"
 * looks like. Lowering drops the answers that can no longer exist.
 */
export function setLevel(character, content, level) {
  const target = Math.max(1, Math.min(20, Math.round(level)))
  const doc = withLevels(structuredClone(character), target)
  const { picks } = prunePicks(doc, content)
  return { ...doc, picks }
}

/** Fill only what is newly outstanding, so a level-up is one click. */
export function fillPending(character, content) {
  let doc = structuredClone(character)
  for (let guard = 0; guard < 200; guard++) {
    const pending = pendingNodes(doc, content)
    if (pending.length === 0) break
    const node = pending[0]
    const options = availableOptions(doc, node, content)
    if (options.length === 0) break
    const want = DEFAULTS[node.id] ?? DEFAULTS[pickKey(node)]
    const ordered = options.includes(want) ? [want, ...options.filter((o) => o !== want)] : options
    doc = applyPick(doc, node.id, ordered.slice(0, node.count ?? 1), content)
  }
  return doc
}

export const STANDARD_ARRAY = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }

export function evenSpread() {
  return Object.fromEntries(ABILITIES.map((key) => [key, 10]))
}

let counter = 0
function newId(name) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'character'
  counter += 1
  return `${slug}-${Date.now().toString(36)}${counter}`
}
