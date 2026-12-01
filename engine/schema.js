/**
 * Schema constants and character validation.
 *
 * The proposal's §4 declares the document shape. Four things had to be added
 * because §4 as written cannot store what §7 and §8 require — each is flagged
 * below and in docs/DATA-MODEL.md.
 */

import { customItem } from './custom-items.js'

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha']

/**
 * The thirteen damage types (SRD 5.2.1, "Damage Types"). No rules of their own —
 * they exist so Resistance, Immunity and Vulnerability have something to name.
 * `all` is not a type: it is what some content says when it means every one.
 */
/**
 * How rare a magic item is, in the SRD's own five words (plus the crafting table's
 * "varies", which a few printed items use). Closed on purpose: rarity decides what a
 * table may buy and what the sheet prints, so `mythic` is a load error rather than a
 * label nobody can sort.
 */
export const RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies']

export const DAMAGE_TYPES = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
  'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
]

/** A defence may name a type or `all`. */
export const isDamageType = (value) => value === 'all' || DAMAGE_TYPES.includes(value)

export const SKILLS = [
  'acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history',
  'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception',
  'performance', 'persuasion', 'religion', 'sleight_of_hand', 'stealth', 'survival',
]

/**
 * Alignment (SRD 5.2.1, "Step 4: Alignment"). Nine options, nothing derived from
 * them: this is a word on the sheet, so the only job here is to keep the
 * vocabulary closed and to let the field be absent for a character who has not
 * decided.
 */
export const ALIGNMENTS = [
  'Lawful Good', 'Neutral Good', 'Chaotic Good',
  'Lawful Neutral', 'Neutral', 'Chaotic Neutral',
  'Lawful Evil', 'Neutral Evil', 'Chaotic Evil',
]

/**
 * How a casting block contributes to the multiclass caster level.
 *
 * `full`   every level counts (Bard, Cleric, Druid, Sorcerer, Wizard)
 * `half`   "half your levels (rounded **up**)" — Paladin, Ranger
 * `third`  "one third of your levels (rounded **down**)" — Eldritch Knight and
 *          other subclass casters, and deliberately not symmetric with `half`
 * `pact`   its own pool, outside the sum entirely — Warlock
 */
export const CASTING_PROGRESSIONS = ['full', 'half', 'third', 'pact']

export const RULESETS = ['5.1', '5.2.1', '5.5']

export const NODE_KINDS = ['feature', 'subclass', 'either', 'choice', 'grant']

/** Provenance allowlist (§9). Anything outside this set is rejected at load. */
/**
 * What a `source` may claim, and the licences it may carry with it.
 *
 * The list exists so the repository's own content cannot launder its provenance:
 * "srd-5.1" always means CC-BY-4.0, and "original" means a licence we are allowed to
 * redistribute.
 *
 * `private` is the exception, and it exists for one case: a pack a person owns and
 * plays on their own machine — a licensed subclass out of a book they bought. It may
 * carry **any** licence string (or none we know), because it is never distributed;
 * `desktop/stage.mjs` refuses to stage a pack that contains one, and `PACKS_EXTRA`
 * keeps such a pack outside the repository in the first place (`dev/packs-dir.mjs`).
 */
export const SOURCE_ALLOWLIST = {
  'srd-5.2.1': ['CC-BY-4.0'],
  // entities imported from the 5.1 SRD keep saying so: the pack they sit in does
  // not launder their provenance
  'srd-5.1': ['CC-BY-4.0'],
  'original': ['CC0-1.0', 'MIT', 'CC-BY-4.0'],
  'fixture': ['CC0-1.0'],
}

/** Sources that are never distributable, whatever the licence string says. */
export const PRIVATE_SOURCES = new Set(['private'])

/**
 * Which fields each kind actually reads.
 *
 * Not a validator — an **allowlist for a warning**. Unknown keys are preserved on purpose
 * (a pack may carry fields a later version will read), so the loader cannot tell a typo
 * from a deliberate extension by refusing. It can tell you: `ration: rare` loads, the item
 * silently has no rarity, and this table is how the loader notices the key nobody reads.
 * `x-` / `x_` marks an extension as deliberate and stays quiet.
 *
 * Enumerated from `packs/srd-5.2.1` plus what `docs/content/IMPORTING.md` documents, so a kind that
 * grows a field grows it here in the same commit. A test asserts the shipped pack is clean.
 */
// `extends` is read for every kind (`resolveInheritance` is kind-agnostic), so it belongs
// to the envelope rather than to each kind's list.
export const ENVELOPE_FIELDS = ['id', 'kind', 'source', 'license', 'name', 'extends',
  'description', 'edition', 'deprecated', 'effects']

export const ENTITY_FIELDS = {
  action: [
      'cost', 'detail', 'icon', 'id', 'kind', 'license', 'name', 'source',
  ],
  ancestry: [
      'breath', 'damageType', 'effects', 'id', 'kind', 'license', 'name', 'source',
  ],
  background: [
      'description', 'effects', 'equipment', 'feat', 'gold', 'id', 'kind', 'license', 'name', 'nodes',
      'source', 'tool',
  ],
  class: [
      'alwaysPrepared', 'attackCount', 'casting', 'hitDie', 'id', 'kind', 'levels', 'license',
      'multiclassProficiencies', 'name', 'primaryAbility', 'primaryAny', 'proficiencies',
      'resources', 'saves', 'source', 'speedBonus', 'speedBonusWhen', 'unarmoredDefense',
  ],
  feat: [
      'category', 'deprecated', 'description', 'edition', 'effects', 'id', 'kind', 'license',
      'name', 'nodes', 'origin', 'prerequisite', 'proseOnly', 'proseOnlyReason', 'repeatable',
      'requires', 'source', 'uses',
  ],
  feature: [
      'actions', 'activation', 'deprecated', 'description', 'edition', 'effects', 'id', 'kind', 'license',
      'name', 'source', 'uses',
  ],
  invocation: [
      'description', 'id', 'kind', 'license', 'name', 'repeatable', 'requires', 'source',
  ],
  item: [
      'armorBase', 'armorCategory', 'attunement', 'attunementBy', 'charges', 'damage',
      'description', 'dexCap', 'effects', 'extends', 'id', 'kind', 'license', 'mastery', 'name',
      'note', 'price', 'properties', 'range', 'rarity', 'recipe', 'shieldBonus', 'slot',
      'source', 'type', 'use', 'value', 'versatile', 'weaponClass', 'weight',
  ],
  land: [
      'alwaysPrepared', 'id', 'kind', 'license', 'name', 'of', 'source',
  ],
  lineage: [
      'alwaysPrepared', 'description', 'effects', 'id', 'kind', 'license', 'name', 'source',
  ],
  list: [
      'description', 'id', 'items', 'kind', 'license', 'name', 'open', 'source',
  ],
  maneuver: [
      'activation', 'deprecated', 'description', 'edition', 'id', 'kind', 'license', 'name',
      'source',
  ],
  mastery: [
      'description', 'id', 'kind', 'license', 'name', 'source', 'summary',
  ],
  metamagic: [
      'cost', 'description', 'id', 'kind', 'license', 'name', 'source',
  ],
  prose: [
      'description', 'id', 'kind', 'license', 'name', 'source',
  ],
  rules: [
      'counts', 'id', 'kind', 'license', 'name', 'slots', 'source', 'table',
  ],
  species: [
      'darkvision', 'deprecated', 'description', 'edition', 'effects', 'id', 'kind', 'license',
      'name', 'nodes', 'resources', 'size', 'sizeChoice', 'source', 'speed', 'traits',
  ],
  spell: [
      'activation', 'area', 'castingTime', 'classes', 'components', 'concentration', 'damage',
      'duration', 'entries', 'heal', 'id', 'kind', 'level', 'license', 'name', 'range',
      'ritual', 'save', 'school', 'source', 'upcast',
  ],
  style: [
      'description', 'effects', 'id', 'kind', 'license', 'name', 'source',
  ],
  subclass: [
      'alwaysPrepared', 'casting', 'deprecated', 'description', 'edition', 'id', 'kind',
      'levels', 'license', 'name', 'of', 'proficiencies', 'source', 'unarmoredDefense',
  ],
}

/** Built-in option categories that are not pack entities. */
export const BUILTIN_CATEGORIES = {
  ability: ABILITIES,
  skill: SKILLS,
  // A choice whose options are damage types is a real thing the SRD asks for
  // ("choose one of those types: Acid, Cold, Fire, Lightning, or Poison") and
  // it needs no entities: the vocabulary is already closed.
  damage: DAMAGE_TYPES,
}

export class ContentError extends Error {
  constructor(message, where) {
    super(where ? `${message} (at ${where})` : message)
    this.name = 'ContentError'
    this.where = where
  }
}

export class CharacterError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CharacterError'
  }
}

/**
 * Validate a Character document.
 *
 * `level` is kept as a stored field for readability but is redundant with
 * `classes`. Redundancy is a desync risk, so it is asserted here rather than
 * trusted: §4 says "choices are stored, everything else is derived", and a
 * stored total that disagrees with its parts is a corrupt save, not a choice.
 */
/** Every slot a character can wear something in, in display order. */
export const SLOTS = [
  'main_hand', 'off_hand', 'main_hand_ranged', 'off_hand_ranged',
  'illumination', 'amulet', 'ring1', 'ring2', 'head', 'back', 'torso', 'legs',
  'misc',
]

/** Slots that hold more than one item. */
export const MULTI_SLOTS = new Set(['misc'])

export const COIN_KINDS = ['cp', 'sp', 'ep', 'gp', 'pp']

export function defaultEquipped() {
  const out = {}
  for (const slot of SLOTS) out[slot] = MULTI_SLOTS.has(slot) ? [] : null
  return out
}

/** Fill in anything a save from an earlier shape left out. */
export function normalizeEquipped(equipped = {}) {
  const out = defaultEquipped()
  for (const [slot, value] of Object.entries(equipped ?? {})) {
    if (!SLOTS.includes(slot)) continue
    out[slot] = MULTI_SLOTS.has(slot)
      ? (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [])
      : (typeof value === 'string' ? value : null)
  }
  return out
}

/** The prose fields on the sheet. Nothing derives from them; they are on the document, not a pack. */
export const DETAIL_FIELDS = ['gender', 'age', 'height', 'weight', 'eyes', 'hair', 'skin', 'deity']

export function validateCharacter(c, content, opts = {}) {
  if (!c || typeof c !== 'object') throw new CharacterError('character must be an object')
  if (!c.id) throw new CharacterError('character.id is required')
  if (!c.name) throw new CharacterError('character.name is required')
  if (c.alignment != null && !ALIGNMENTS.includes(c.alignment)) {
    throw new CharacterError(
      `character.alignment must be one of ${ALIGNMENTS.join(', ')}; got '${c.alignment}'`)
  }
  if (c.bio != null && typeof c.bio !== 'string') {
    throw new CharacterError('character.bio must be a string when present')
  }
  // The sheet's prose fields: gender, age, height, weight, eyes, hair, skin, deity. Nothing derives
  // from any of them, so the only rule is that they are text and stay small — a document is loaded
  // and saved whole on every change, and a field that can hold a novel is a field that can make one
  // slow.
  for (const key of DETAIL_FIELDS) {
    if (c[key] == null) continue
    if (typeof c[key] !== 'string') {
      throw new CharacterError(`character.${key} must be a string when present`)
    }
    if (c[key].length > 120) {
      throw new CharacterError(`character.${key} is capped at 120 characters`)
    }
  }
  if (typeof c.bio === 'string' && c.bio.length > 8000) {
    throw new CharacterError('character.bio is capped at 8000 characters')
  }
  // Which pack the character belongs to. Optional, because documents written before
  // b72 predate the field — but when it is there, it must be a pack that is
  // installed, or every lookup inside `derive` would come up empty and report
  // something unhelpful instead.
  if (c.pack != null) {
    if (typeof c.pack !== 'string' || !c.pack) {
      throw new CharacterError('character.pack must be a pack id when present')
    }
    if (content && !content.packs.some((pack) => pack.id === c.pack)) {
      throw new CharacterError(`character.pack '${c.pack}' is not an installed pack`)
    }
  }
  if (!RULESETS.includes(c.ruleset)) {
    throw new CharacterError(`character.ruleset must be one of ${RULESETS.join(', ')}; got '${c.ruleset}'`)
  }

  if (!Array.isArray(c.classes) || c.classes.length === 0) {
    throw new CharacterError('character.classes must be a non-empty array')
  }

  const seen = new Set()
  for (const entry of c.classes) {
    if (!entry || typeof entry.classId !== 'string') {
      throw new CharacterError('every class entry needs a classId')
    }
    if (seen.has(entry.classId)) throw new CharacterError(`class '${entry.classId}' listed twice`)
    seen.add(entry.classId)
    if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > 20) {
      throw new CharacterError(`class '${entry.classId}' level must be an integer 1..20`)
    }
    if (content && !content.get(entry.classId)) {
      throw new CharacterError(`unknown class '${entry.classId}'`)
    }
  }

  const total = c.classes.reduce((n, e) => n + e.level, 0)

  // `level` is the budget, `total` is what has been placed in classes. With
  // `spare: true` the budget may sit above the total — that is the editing
  // state you get from lowering a class to move the level elsewhere. It must
  // derive and render; it just is not a finished character.
  if (opts.spare) {
    if (!Number.isInteger(c.level) || c.level < total || c.level > 20) {
      throw new CharacterError(
        `character.level ${c.level} must be between placed levels ${total} and 20`)
    }
  } else if (c.level !== total) {
    throw new CharacterError(`character.level ${c.level} does not match class levels total ${total}`)
  }
  if (total < 1 || total > 20) {
    throw new CharacterError(`total level must be 1..20; got ${total}`)
  }

  // `config.multiclassing` is a *report*, not a permission: a character with two
  // classes is multiclassing by definition. Keeping it as a gate meant every
  // add-class mutation had to remember to flip it, and one forgot, so the second
  // class always failed validation. Derived here, written by `saveCharacter`.

  if (!c.abilities || typeof c.abilities !== 'object') {
    throw new CharacterError('character.abilities is required (base scores, before modifiers)')
  }
  for (const key of Object.keys(c.abilities)) {
    if (!ABILITIES.includes(key)) throw new CharacterError(`unknown ability '${key}'`)
    const v = c.abilities[key]
    if (!Number.isInteger(v) || v < 1 || v > 30) {
      throw new CharacterError(`ability '${key}' must be an integer 1..30; got ${v}`)
    }
  }
  for (const key of ABILITIES) {
    if (typeof c.abilities[key] !== 'number') {
      throw new CharacterError(`ability '${key}' is missing from character.abilities`)
    }
  }

  if (c.picks !== undefined && (typeof c.picks !== 'object' || c.picks === null)) {
    throw new CharacterError('character.picks must be an object')
  }
  for (const [nodeId, opts] of Object.entries(c.picks ?? {})) {
    if (!Array.isArray(opts) || opts.some((o) => typeof o !== 'string')) {
      throw new CharacterError(`picks['${nodeId}'] must be an array of strings`)
    }
  }

  if (c.items !== undefined && !Array.isArray(c.items)) {
    throw new CharacterError('character.items must be an array')
  }
  const uids = new Set()
  for (const item of c.items ?? []) {
    if (!item || typeof item !== 'object') throw new CharacterError('every item must be an object')
    if (typeof item.uid !== 'string' || !item.uid) throw new CharacterError('every item needs a uid')
    if (typeof item.itemId !== 'string' || !item.itemId) {
      throw new CharacterError(`item '${item.uid}' needs an itemId`)
    }
    if (uids.has(item.uid)) throw new CharacterError(`duplicate item uid '${item.uid}'`)
    uids.add(item.uid)
    if (!Number.isInteger(item.qty) || item.qty < 1) {
      throw new CharacterError(`item '${item.uid}' qty must be an integer >= 1`)
    }
    // A custom item is the document's own: it has no pack entity, so the content
    // check has to look at `customItems` too or every invented item is "unknown".
    if (content && !content.get(item.itemId) && !customItem(c, item.itemId)) {
      throw new CharacterError(`unknown item '${item.itemId}'`)
    }
  }

  // Items the table invented. The shape is the pack's, minus provenance: a
  // document owns what it wrote down, and a license is a property of shipped data.
  if (c.customItems !== undefined && !Array.isArray(c.customItems)) {
    throw new CharacterError('character.customItems must be an array')
  }
  const customIds = new Set()
  for (const item of c.customItems ?? []) {
    if (!item || typeof item !== 'object') throw new CharacterError('every custom item must be an object')
    if (typeof item.id !== 'string' || !item.id) throw new CharacterError('every custom item needs an id')
    if (item.id.includes(':')) {
      throw new CharacterError(`custom item id '${item.id}' must not be namespaced; the document adds the prefix`)
    }
    if (customIds.has(item.id)) throw new CharacterError(`duplicate custom item '${item.id}'`)
    customIds.add(item.id)
    if (typeof item.name !== 'string' || !item.name.trim()) {
      throw new CharacterError(`custom item '${item.id}' needs a name`)
    }
    if (item.weight !== undefined && (typeof item.weight !== 'number' || item.weight < 0)) {
      throw new CharacterError(`custom item '${item.id}' weight must be a number >= 0`)
    }
    if (item.value !== undefined && (typeof item.value !== 'object' || item.value === null)) {
      throw new CharacterError(`custom item '${item.id}' value must be a coin object like { gp: 2 }`)
    }
  }

  if (c.equipped !== undefined && (typeof c.equipped !== 'object' || c.equipped === null)) {
    throw new CharacterError('character.equipped must be an object')
  }
  for (const [slot, value] of Object.entries(c.equipped ?? {})) {
    if (!SLOTS.includes(slot)) throw new CharacterError(`unknown equipment slot '${slot}'`)
    const values = MULTI_SLOTS.has(slot) ? value : [value]
    if (MULTI_SLOTS.has(slot) && !Array.isArray(value)) {
      throw new CharacterError(`equipped.${slot} must be an array`)
    }
    if (!MULTI_SLOTS.has(slot) && value !== null && typeof value !== 'string') {
      throw new CharacterError(`equipped.${slot} must be an item uid or null`)
    }
    for (const uid of values) {
      if (uid === null) continue
      if (!uids.has(uid)) throw new CharacterError(`equipped.${slot} refers to '${uid}', which is not carried`)
    }
  }
  if (new Set(c.equipped?.misc ?? []).size !== (c.equipped?.misc ?? []).length) {
    throw new CharacterError('equipped.misc lists an item twice')
  }

  if (c.coins !== undefined) {
    if (typeof c.coins !== 'object' || c.coins === null) throw new CharacterError('character.coins must be an object')
    for (const [kind, amount] of Object.entries(c.coins)) {
      if (!COIN_KINDS.includes(kind)) throw new CharacterError(`unknown coin '${kind}'`)
      if (!Number.isInteger(amount) || amount < 0) {
        throw new CharacterError(`coins.${kind} must be an integer >= 0`)
      }
    }
  }

  if (c.hp !== undefined) {
    if (typeof c.hp !== 'object' || c.hp === null) throw new CharacterError('character.hp must be an object')
    if (!Number.isInteger(c.hp.current) || c.hp.current < 0 || c.hp.current > 9999) {
      throw new CharacterError('character.hp.current must be an integer 0..9999')
    }
    // The SRD lets a table take the fixed number or roll; this is the door for
    // "I rolled it, here is the total". Optional, so the derived number is the
    // default and nothing is stored twice by accident.
    if (c.hp.max !== undefined) {
      if (!Number.isInteger(c.hp.max) || c.hp.max < 1 || c.hp.max > 9999) {
        throw new CharacterError('character.hp.max must be an integer 1..9999')
      }
    }
    // Temporary hit points are a separate pool: they are spent before the real
    // total and they do not stack, so they cannot live in `hp.current`.
    if (c.hp.temp !== undefined) {
      if (!Number.isInteger(c.hp.temp) || c.hp.temp < 0 || c.hp.temp > 9999) {
        throw new CharacterError('character.hp.temp must be an integer 0..9999')
      }
    }
  }
  // Concentration is one spell id. The id is *not* checked against the pack:
  // a pack that drops a spell would otherwise make every character holding it
  // unloadable. `derive` resolves the name and warns when it cannot, which is a
  // sheet that still plays.
  if (c.concentration !== undefined && c.concentration !== null) {
    if (typeof c.concentration !== 'string' || !c.concentration) {
      throw new CharacterError('character.concentration must be a spell id or null')
    }
  }
  if (c.log !== undefined && !Array.isArray(c.log)) throw new CharacterError('character.log must be an array')

  // What has been spent out of the derived maxima. Same discipline as
  // `slotsSpent`: a counter, never a total, so a level-up or a new item cannot
  // leave a stale remainder behind.
  if (c.resourcesSpent !== undefined) {
    if (typeof c.resourcesSpent !== 'object' || c.resourcesSpent === null) {
      throw new CharacterError('character.resourcesSpent must be an object')
    }
    for (const [id, used] of Object.entries(c.resourcesSpent)) {
      if (!Number.isInteger(used) || used < 0) {
        throw new CharacterError(`resourcesSpent.${id} must be an integer >= 0`)
      }
    }
  }
  if (c.hitDiceSpent !== undefined) {
    if (typeof c.hitDiceSpent !== 'object' || c.hitDiceSpent === null) {
      throw new CharacterError('character.hitDiceSpent must be an object')
    }
    // Keyed like `sheet.hitDice` — the class's bare id — but the namespaced
    // form is accepted here because both spellings appear elsewhere in the app.
    const dice = new Map()
    for (const entry of c.classes ?? []) {
      dice.set(entry.classId, entry.level)
      dice.set(String(entry.classId).replace(/^[^:]+:/, ''), entry.level)
    }
    for (const [classId, used] of Object.entries(c.hitDiceSpent)) {
      if (!Number.isInteger(used) || used < 0) {
        throw new CharacterError(`hitDiceSpent.${classId} must be an integer >= 0`)
      }
      if (!dice.has(classId)) {
        throw new CharacterError(`hitDiceSpent names '${classId}', which is not one of its classes`)
      }
      const cap = dice.get(classId)
      if (used > cap) {
        throw new CharacterError(
          `hitDiceSpent.${classId} is ${used}, more than the ${cap} dice that class gives`)
      }
    }
  }

  // Prepared spells are per class (SRD 5.2.1, Multiclassing → Spellcasting):
  // `{ classId: [spellId] }`. A flat array is the pre-5.1 shape and still loads —
  // `preparedByClass` attributes each spell to the class that prints it.
  if (c.prepared !== undefined) {
    if (Array.isArray(c.prepared)) {
      for (const id of c.prepared) {
        if (typeof id !== 'string') throw new CharacterError('every prepared spell needs an id')
      }
      if (new Set(c.prepared).size !== c.prepared.length) {
        throw new CharacterError('character.prepared lists a spell twice')
      }
    } else if (c.prepared && typeof c.prepared === 'object') {
      const classIds = new Set((c.classes ?? []).map((entry) => entry.classId))
      for (const [classId, ids] of Object.entries(c.prepared)) {
        if (!classIds.has(classId)) {
          throw new CharacterError(`character.prepared names '${classId}', which is not one of its classes`)
        }
        if (!Array.isArray(ids)) {
          throw new CharacterError(`character.prepared.${classId} must be an array`)
        }
        for (const id of ids) {
          if (typeof id !== 'string') {
            throw new CharacterError(`character.prepared.${classId} must hold spell ids`)
          }
        }
        if (new Set(ids).size !== ids.length) {
          throw new CharacterError(`character.prepared.${classId} lists a spell twice`)
        }
      }
    } else {
      throw new CharacterError('character.prepared must be an array or a class map')
    }
  }
  if (c.slotsSpent !== undefined) {
    if (typeof c.slotsSpent !== 'object' || c.slotsSpent === null) {
      throw new CharacterError('character.slotsSpent must be an object')
    }
    for (const [level, count] of Object.entries(c.slotsSpent)) {
      if (!/^[0-9]+$/.test(level)) throw new CharacterError(`slotsSpent key '${level}' is not a spell level`)
      if (!Number.isInteger(count) || count < 0) {
        throw new CharacterError(`slotsSpent.${level} must be an integer >= 0`)
      }
    }
  }
  // Custom pools: the action-economy extension point. A pool is one spendable
  // counter with the same `max` expressions a class resource uses, so a table
  // can add a house-rule track without the engine learning about it.
  if (c.pools !== undefined) {
    if (!Array.isArray(c.pools)) throw new CharacterError('character.pools must be an array')
    const seen = new Set()
    for (const entry of c.pools) {
      if (!entry || typeof entry.id !== 'string' || !entry.id) {
        throw new CharacterError('every pool needs an id')
      }
      if (seen.has(entry.id)) throw new CharacterError(`pool '${entry.id}' listed twice`)
      seen.add(entry.id)
      if (entry.name !== undefined && typeof entry.name !== 'string') {
        throw new CharacterError(`pool '${entry.id}' name must be a string`)
      }
      const max = entry.max
      const shapeOk = typeof max === 'number'
        || (max && typeof max === 'object' && ['flat', 'mod', 'perLevel'].some((key) => key in max))
      if (!shapeOk) throw new CharacterError(`pool '${entry.id}' max must be a number or an expression`)
      if (entry.reset !== undefined && !['short_rest', 'long_rest'].includes(entry.reset)) {
        throw new CharacterError(`pool '${entry.id}' reset must be short_rest or long_rest`)
      }
      const unit = entry.unit ?? 'use'
      if (!['use', 'slot'].includes(unit)) {
        throw new CharacterError(`pool '${entry.id}' unit must be use or slot`)
      }
      if (unit === 'slot' && !(Number.isInteger(entry.level) && entry.level >= 1 && entry.level <= 9)) {
        throw new CharacterError(`pool '${entry.id}' is a slot pool, so it needs a level 1..9`)
      }
    }
  }
  // Pact Magic is spent from its own counter: a Warlock's two level-3 slots are
  // not "level 3 slots" in the Spellcasting ladder, and adding them to
  // `slotsSpent` would let a Sorcerer's pool pay for them and vice versa.
  if (c.pactSpent !== undefined) {
    if (!Number.isInteger(c.pactSpent) || c.pactSpent < 0) {
      throw new CharacterError('character.pactSpent must be an integer >= 0')
    }
  }
  if (c.conditions !== undefined) {
    if (!Array.isArray(c.conditions)) throw new CharacterError('character.conditions must be an array')
    for (const entry of c.conditions) {
      if (!entry || typeof entry.id !== 'string') throw new CharacterError('every condition needs an id')
    }
  }

  return c
}

/** Normalize a loaded save: JSON turns numeric overlay keys into strings. */
export function normalizeOverlay(overlay = {}) {
  const slotsSpent = {}
  for (const [k, v] of Object.entries(overlay.slotsSpent ?? {})) {
    slotsSpent[Number(k)] = Number(v)
  }
  return {
    damageTaken: Number(overlay.damageTaken ?? 0),
    slotsSpent,
    resources: { ...(overlay.resources ?? {}) },
    conditions: Array.isArray(overlay.conditions) ? overlay.conditions.map((x) => ({ ...x })) : [],
  }
}
