/**
 * Pure derivation. `derive(character, content) -> Sheet`.
 *
 * Nothing here is persisted (§3.4). The mutation pipeline is flat and ordered:
 *   base -> species -> background -> class -> feat -> equipment   (§10.7)
 *
 * Relative state is why this works: the Character holds no volatile values, so
 * leveling mid-session cannot desync a sheet (§4).
 */

import { itemFor } from './custom-items.js'
import {
  ABILITIES, BUILTIN_CATEGORIES, SKILLS, SLOTS, MULTI_SLOTS,
  CharacterError, isDamageType, normalizeEquipped, validateCharacter,
} from './schema.js'
import { allNodes, castingFor, picksOf, selectedSubclass } from './choices.js'

const SKILL_ABILITY = {
  acrobatics: 'dex', animal_handling: 'wis', arcana: 'int', athletics: 'str',
  deception: 'cha', history: 'int', insight: 'wis', intimidation: 'cha',
  investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleight_of_hand: 'dex',
  stealth: 'dex', survival: 'wis',
}

export const mod = (score) => Math.floor((score - 10) / 2)
export const profBonus = (level) => 2 + Math.floor((level - 1) / 4)

/**
 * The roll registry's vocabulary. A scope is a *kind of roll*, not a place on the
 * screen: `attack` is the d20, `damage` is the dice, `save:str` is one specific
 * save. Adding a scope is an engine decision — the alternative is three spellings
 * of `attack` in content written months apart.
 */
/**
 * `dc` used to be in this list. Nothing ever read it — `totalOf(sheet, 'dc')` was
 * never called — so an item declaring "+1 spell save DC" loaded clean and did
 * nothing at all. A scope that is silently ignored is worse than one that is
 * refused, so it is gone: content that names it now gets the loud warning below.
 */
export const MODIFIER_SCOPES = [
  'attack', 'damage', 'initiative', 'ac', 'heal',
  // `dc` was removed in b72 because nothing read it: a +1 to spell save DC loaded clean and
  // did nothing, which is worse than a warning. It is back because `deriveCasting` reads it now —
  // a Rod of the Pact Keeper has to move the number on the sheet, not just be a sentence.
  'dc',
  ...ABILITIES.map((a) => `save:${a}`),
  ...SKILLS.map((s) => `check:${s}`),
]

/**
 * What a modifier can *do*: move the number, name a die, or mark the roll.
 *
 * `disadvantage` was missing for four builds. The registry could say "you have
 * advantage here" and had no way to say the opposite, so rules that impose it —
 * untrained armour, heavy armour's Stealth penalty — could only be prose. A mark is
 * not a number either way: both kinds are printed in the roll's explanation and the
 * total never moves.
 */
const MODIFIER_KINDS = ['flat', 'dice', 'advantage', 'disadvantage']

const ABILITY_LABELS = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
}

/** The keys an entity's `effects` block may use. Anything else is a typo. */
const EFFECT_KEYS = new Set([
  'abilityBonus', 'abilityCap', 'ac', 'speed', 'hpPerLevel', 'skills', 'senses', 'modifiers',
  'proficiencies', 'resistances', 'immunities', 'vulnerabilities', 'speeds', 'speedWhen',
  'carrySizeUp',
])

/** Everything the pipeline accumulates, in one shape so stages stay uniform. */
function emptyEffects() {
  return {
    abilityBonus: {},
    abilityCap: {},
    // where each bonus came from, so a number can be explained later. Additive:
    // the parts always sum to abilityBonus, and nothing is written back to the doc.
    abilityParts: {},
    ac: 0,
    speed: 0,
    hpPerLevel: 0,
    darkvision: 0,        // a grant: highest wins
    darkvisionBonus: 0,   // an increase: adds up
    truesight: 0,         // a grant: highest wins, like darkvision
    // Weapon/armour/tool/language training. Two shapes say the same thing:
    //   class or subclass  `proficiencies: { weapons: [...] }`  (def, not effects)
    //   species/feat/node  `effects: { proficiencies: { ... } }`
    proficiencies: { weapons: new Set(), armour: new Set(), tools: new Set(), languages: new Set() },
    // Proficiencies the rules owe the player but the app cannot choose for them.
    proficiencyNotes: [],
    // Movement modes other than walking. A number is a grant (highest wins);
    // the string `walk` means "equal to the walking speed", which is only known
    // once every bonus is in, so it is resolved at the end.
    speeds: { fly: 0, swim: 0, climb: 0, walk: 0 },
    // Speed that only counts under a condition. Two conditions exist in the
    // SRD and they are both about armour, so they are spelled as words rather
    // than as an expression language.
    speedWhen: [],
    // "you count as one size larger when determining your carrying capacity"
    // (Goliath, Powerful Build). A count, not a multiplier, because the table is
    // read a row at a time.
    carrySizeUp: 0,
    skills: new Set(),
    // Damage defences. Sets, because the SRD is explicit that two instances of
    // the same resistance are one instance ("No Stacking"), so a species and a
    // feat granting fire resistance must not become two halvings.
    resistances: new Set(),
    immunities: new Set(),
    vulnerabilities: new Set(),
    // Expertise is a *doubling of a proficiency that already exists*, never a
    // proficiency on its own, so it lives apart from `skills`.
    expertise: new Set(),
    // A save proficiency granted by a feat (Resilient), which the starting class
    // is not the only source of after all.
    saveProfs: new Set(),
    // AC is summed as a number *and* kept as parts, because "19" without
    // "chain mail 16 / shield 2 / Defense 1" is a number nobody can check.
    acParts: [],
    // Anything content declares outright, already in registry shape.
    modifiers: [],
  }
}

/**
 * The three ways damage can meet a character, keyed by the effects key that
 * grants it. One table so `absorb` has one loop and the sheet has one shape.
 */
const DEFENCE_KEYS = [
  ['resistances', (into) => into.resistances],
  ['immunities', (into) => into.immunities],
  ['vulnerabilities', (into) => into.vulnerabilities],
]

const PROFICIENCY_KINDS = ['weapons', 'armour', 'tools', 'languages']

/**
 * Training, from either route. A class declares its proficiencies at the top of
 * its file (`proficiencies:`), a species or feat hands them over as an effect
 * (`effects: { proficiencies: }`) — both land in the same three buckets through
 * this one function, because two merge rules is how they drift apart.
 */
function addProficiencies(into, source, warnings, where) {
  if (!source || typeof source !== 'object') return
  for (const [kind, values] of Object.entries(source)) {
    if (!PROFICIENCY_KINDS.includes(kind)) {
      warnings.push(`${where} declares a proficiency kind '${kind}' this version does not understand`)
      continue
    }
    for (const value of Array.isArray(values) ? values : [values]) into[kind].add(String(value))
  }
}

/** `<kind>:<id>` where an id exists, so a number can be traced back to an entity. */
const sourceOf = (def, fallback) => {
  if (!def || typeof def !== 'object') return fallback
  const id = def.$id ?? def.id
  const kind = def.kind ?? 'rule'
  return id ? `${kind}:${id}` : fallback
}

function absorb(into, source, warnings, where, meta) {
  if (!source || typeof source !== 'object') return
  // `meta` is `{ label, sourceId }` or, for older call sites, just the label.
  const label = typeof meta === 'string' ? meta : meta?.label ?? where
  const sourceId = typeof meta === 'object' && meta?.sourceId ? meta.sourceId : `rule:${where}`

  for (const key of Object.keys(source)) {
    if (!EFFECT_KEYS.has(key)) {
      warnings.push(`${where} declares an effect key '${key}' this version does not understand`)
    }
  }

  for (const [ability, amount] of Object.entries(source.abilityBonus ?? {})) {
    if (!ABILITIES.includes(ability)) {
      warnings.push(`${where} grants a bonus to unknown ability '${ability}'`)
      continue
    }
    into.abilityBonus[ability] = (into.abilityBonus[ability] ?? 0) + Number(amount)
    into.abilityParts[ability] ??= []
    into.abilityParts[ability].push({ label, value: Number(amount), source: sourceId })
  }
  if (typeof source.ac === 'number') {
    into.ac += source.ac
    into.acParts.push({ label, value: source.ac, source: sourceId })
  }
  if (typeof source.speed === 'number') into.speed += source.speed
  if (typeof source.hpPerLevel === 'number') into.hpPerLevel += source.hpPerLevel
  for (const skill of source.skills ?? []) into.skills.add(skill)
  addProficiencies(into.proficiencies, source.proficiencies, warnings, where)

  // Damage defences. `all` is legal and means every type; anything else has to
  // be one of the thirteen, and a typo is a warning rather than a resistance
  // nobody can point at.
  for (const [key, bucket] of DEFENCE_KEYS) {
    for (const type of source[key] ?? []) {
      const name = String(type).toLowerCase()
      if (!isDamageType(name)) {
        warnings.push(`${where} declares ${key} '${type}', which is not a damage type`)
        continue
      }
      bucket(into).add(name)
    }
  }

  // The channel feats will use: a bonus that is not an ability score, a die that
  // is rolled rather than added, or a marker saying "advantage applies here".
  for (const entry of source.modifiers ?? []) {
    if (!entry || typeof entry !== 'object') {
      warnings.push(`${where} has a modifier that is not an object`)
      continue
    }
    if (!MODIFIER_SCOPES.includes(entry.scope)) {
      warnings.push(`${where} declares modifier scope '${entry.scope}' outside the vocabulary`)
      continue
    }
    if (!MODIFIER_KINDS.includes(entry.kind)) {
      warnings.push(`${where} declares modifier kind '${entry.kind}' outside flat/dice/advantage/disadvantage`)
      continue
    }
    const out = {
      scope: entry.scope,
      kind: entry.kind,
      label: entry.label ?? label,
      source: sourceId,
    }
    if (entry.for) out.for = entry.for
    if (entry.condition) out.condition = entry.condition
    if (entry.kind === 'flat') {
      if (typeof entry.value !== 'number') {
        warnings.push(`${where} has a flat '${entry.scope}' modifier with no numeric value`)
        continue
      }
      out.value = entry.value
    } else if (entry.kind === 'dice') {
      if (typeof entry.dice !== 'string') {
        warnings.push(`${where} has a dice '${entry.scope}' modifier with no dice`)
        continue
      }
      out.dice = entry.dice
    }
    into.modifiers.push(out)
  }

  if (typeof source.carrySizeUp === 'number') into.carrySizeUp += source.carrySizeUp

  // Conditional movement: "your speed increases by 10 feet while you aren't
  // wearing Heavy armor". Kept as a list so several can stack and each can be
  // explained on its own.
  if (source.speedWhen && typeof source.speedWhen === 'object') {
    const { amount, unless } = source.speedWhen
    if (typeof amount !== 'number') {
      warnings.push(`${where} declares speedWhen without a numeric amount`)
    } else if (!['heavy_armour', 'armoured'].includes(unless)) {
      warnings.push(`${where} declares speedWhen unless '${unless}', which is not a known condition`)
    } else {
      into.speedWhen.push({ amount, unless, label, source: sourceId })
    }
  }

  // Movement modes. Same rule as senses: a grant replaces, it does not add.
  const speeds = source.speeds
  if (speeds && typeof speeds === 'object') {
    for (const mode of ['fly', 'swim', 'climb']) {
      const value = speeds[mode]
      if (value === 'walk') into.speeds[mode] = 'walk'
      else if (typeof value === 'number') {
        into.speeds[mode] = Math.max(into.speeds[mode] === 'walk' ? 0 : into.speeds[mode], value)
      } else if (value != null) {
        warnings.push(`${where} declares a '${mode}' speed that is neither feet nor 'walk'`)
      }
    }
  }

  // Two grants of the same sense do not accumulate — 120 feet replaces 60, it
  // does not become 180. What stacks is an effect that says "increases by X
  // feet" (e.g. Superior Darkvision), because that is an addition, not a grant.
  const senses = source.senses
  if (senses && typeof senses === 'object') {
    if (typeof senses.darkvision === 'number') {
      into.darkvision = Math.max(into.darkvision, senses.darkvision)
    }
    if (typeof senses.darkvisionBonus === 'number') {
      into.darkvisionBonus += senses.darkvisionBonus
    }
    if (typeof senses.truesight === 'number') {
      into.truesight = Math.max(into.truesight, senses.truesight)
    }
  }
}

export function derive(character, content) {
  // A character inherits only from its own pack (operator, 2026-11-27). Applied
  // before validation, so every lookup below — classes, species, picks, items,
  // rules — and the validation that guards them go through one view. Without it a
  // bare id resolves by `loadPriority`: a homebrew Warden silently becomes the
  // SRD's Warden when both are installed.
  content = content.scoped?.(character.pack) ?? content

  // Spare levels render; they just do not count until they are placed.
  validateCharacter(character, content, { spare: true })

  // Everything below counts *placed* levels, not the budget: an unplaced level
  // buys nothing until it lands in a class. `character.level` stays the budget
  // so the UI can show the difference.
  const placed = Math.min(20, Math.max(1, character.classes.reduce((n, k) => n + k.level, 0)))

  const warnings = []
  const base = {}
  for (const a of ABILITIES) base[a] = character.abilities[a]

  const effects = emptyEffects()

  // --- stage 1: species ----------------------------------------------------
  const species = character.species ? content.get(character.species) : null
  if (character.species && !species) warnings.push(`species '${character.species}' is not installed`)
  absorb(effects, species?.effects, warnings, `species '${character.species}'`,
    { label: species?.name ?? character.species, sourceId: sourceOf(species, `species:${character.species}`) })

  // --- stage 2: background -------------------------------------------------
  const background = character.background ? content.get(character.background) : null
  if (character.background && !background) {
    warnings.push(`background '${character.background}' is not installed`)
  }
  absorb(effects, background?.effects, warnings, `background '${character.background}'`,
    { label: background?.name ?? character.background, sourceId: sourceOf(background, `background:${character.background}`) })

  // --- stage 3/4: class nodes, their picks, and what the picks point at -----
  const nodes = allNodes(character, content)
  // Entities reached through a pick, so a feat's `uses` can become a real pool
  // later (`Lucky` is three points, and a point you cannot spend is a lie).
  const taken = []
  for (const node of nodes) {
    const picks = picksOf(character, node.id)
    absorb(effects, node.effects, warnings, `node '${node.id}'`,
      { label: node.label ?? node.id, sourceId: `feature:${node.id}` })
    // A `feature` node points at an entity, and until now only the node's own
    // `effects` were read — so a feature could be *printed* but never *grant*
    // anything. Feats already work this way (`entity.effects`), and a feature is
    // the same idea with a timetable, so it reads the same field.
    if (node.kind === 'feature' && node.ref) {
      const feature = content.get(node.ref, node.$pack)
      if (!feature) {
        warnings.push(`node '${node.id}' points at '${node.ref}', which is not in any pack`)
      } else {
        absorb(effects, feature.effects, warnings, `'${feature.name ?? node.ref}'`,
          { label: feature.name ?? node.ref, sourceId: sourceOf(feature, `feature:${node.ref}`) })
      }
    }

    if (node.apply && picks.length) {
      if (node.apply.to === 'ability') {
        // `amounts: [2, 1]` is the background spread — the first pick gets the
        // first number. A plain `amount` applies to every pick.
        const amounts = Array.isArray(node.apply.amounts) ? node.apply.amounts : null
        picks.forEach((pick, index) => {
          const amount = amounts ? Number(amounts[index] ?? 0) : (node.apply.amount ?? 1)
          if (!ABILITIES.includes(pick)) {
            warnings.push(`node '${node.id}' applied a bonus to unknown ability '${pick}'`)
            return
          }
          if (!amount) return
          effects.abilityBonus[pick] = (effects.abilityBonus[pick] ?? 0) + amount
          // Name the source the way the player sees it: "Soldier · +2 / +1",
          // "Ability Score Improvement". A number with no owner explains nothing.
          const owner = node.$from ? content.get(node.$from)?.name : null
          const label = owner ? `${owner} · ${node.label ?? 'increase'}` : (node.label ?? 'Ability increase')
          effects.abilityParts[pick] ??= []
          effects.abilityParts[pick].push({
            label,
            value: amount,
            source: node.$from ? sourceOf(content.get(node.$from), `feature:${node.id}`) : `feature:${node.id}`,
          })
          // §10.3 display, don't enforce — but a cap is a hard bound on the
          // derived number, not an adjudication the DM applies.
          if (typeof node.apply.max === 'number') {
            effects.abilityCap[pick] = Math.min(effects.abilityCap[pick] ?? Infinity, node.apply.max)
          }
        })
      } else if (node.apply.to === 'resistance') {
        // A picked damage type becomes a resistance, through the same bucket a
        // species fills — one merge rule, so "chosen" and "inherited" cannot
        // disagree about stacking.
        for (const pick of picks) {
          const type = String(pick).toLowerCase()
          if (!isDamageType(type)) {
            warnings.push(`node '${node.id}' grants resistance to '${pick}', which is not a damage type`)
            continue
          }
          effects.resistances.add(type)
        }
      } else if (node.apply.to === 'expertise') {
        // Expertise doubles a proficiency that is already there. If the skill is
        // not proficient, nothing happens — a double of nothing is nothing.
        for (const pick of picks) effects.expertise.add(pick)
      } else if (node.apply.to === 'save') {
        for (const pick of picks) {
          if (!ABILITIES.includes(pick)) {
            warnings.push(`node '${node.id}' granted a save proficiency for unknown ability '${pick}'`)
            continue
          }
          effects.saveProfs.add(pick)
        }
      } else {
        warnings.push(`node '${node.id}' has an apply target '${node.apply.to}' this version does not understand`)
      }
      continue
    }

    // An `either` parent's picks are option ids, not entity ids.
    if (node.kind === 'either') continue

    // Built-in categories (ability, skill) are literal ids, never entities.
    const from = node.from
    if (from && typeof from === 'object' && BUILTIN_CATEGORIES[from.category]) {
      if (from.category === 'skill') for (const pick of picks) effects.skills.add(pick)
      continue
    }

    const entityBacked = from && typeof from === 'object' && typeof from.category === 'string'
    for (const pick of picks) {
      const entity = content.optionEntity(pick, node.$pack)
      if (!entity) {
        if (entityBacked) {
          warnings.push(`pick '${pick}' on node '${node.id}' does not resolve to any content entity`)
        }
        continue
      }
      taken.push(entity)
      absorb(effects, entity.effects, warnings, `'${pick}'`,
        { label: entity.name ?? pick, sourceId: sourceOf(entity, `pick:${pick}`) })
      for (const skill of entity.skills ?? []) effects.skills.add(skill)
    }
  }

  // --- stage 5: equipment --------------------------------------------------
  // Items are read here, after features, so a ring's +1 AC lands in the same
  // bucket as a fighting style's. Everything stacks; the DM adjudicates (§5).
  const carried = new Map((character.items ?? []).map((inst) => [inst.uid, inst]))
  const worn = []
  for (const [slot, value] of Object.entries(normalizeEquipped(character.equipped))) {
    for (const uid of MULTI_SLOTS.has(slot) ? value : [value]) {
      if (!uid) continue
      const inst = carried.get(uid)
      if (!inst) {
        warnings.push(`equipped ${slot} refers to '${uid}', which is not carried`)
        continue
      }
      const def = itemFor(character, content, inst.itemId)
      if (!def) {
        warnings.push(`carried item '${inst.itemId}' is not installed`)
        continue
      }
      worn.push({ slot, uid, inst, def })
      absorb(effects, def.effects, warnings, `'${def.name ?? def.$id}'`,
        { label: def.name ?? def.$id, sourceId: sourceOf(def, `item:${inst.itemId}`) })
      // a condition attached to a worn item is part of what it does
      for (const effect of def.effect ?? []) {
        if (effect.kind === 'ac' && typeof effect.value === 'number') effects.ac += effect.value
      }
    }
  }

  // Attunement: three is the rule (SRD 5.2.1, "No More Than Three Items") and a fourth
  // is a warning rather than a refusal — the operator's ruling, 2026-11-28. The count is
  // derived from what is worn, so unequipping one clears the warning with it.
  const attuned = worn.filter((entry) => entry.def.attunement === true)
  if (attuned.length > 3) {
    warnings.push(`four items are attuned — the rules allow three (${attuned
      .map((entry) => entry.def.name ?? entry.def.$id).join(', ')})`)
  }

  const scores = {}
  const mods = {}
  const abilityParts = {}
  for (const a of ABILITIES) {
    const raw = base[a] + (effects.abilityBonus[a] ?? 0)
    scores[a] = Math.min(raw, effects.abilityCap[a] ?? Infinity)
    mods[a] = mod(scores[a])
    abilityParts[a] = {
      base: base[a],
      parts: effects.abilityParts[a] ?? [],
      raw,
      score: scores[a],
      capped: raw > scores[a],
    }
  }

  const prof = profBonus(placed)

  // --- multiclass prerequisites -------------------------------------------
  // SRD 5.2.1, "Multiclassing → Prerequisites": "you must have a score of at
  // least 13 in the primary ability of the new class and your current classes."
  // A Fighter's row reads "Strength or Dexterity", so a class that says
  // `primaryAny` needs one of them; every other multi-ability class (Monk,
  // Paladin, Ranger) needs both.
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    if (!def?.primaryAbility?.length) continue
    const need = def.primaryAbility
    const ok = def.primaryAny
      ? need.some((a) => (scores[a] ?? 0) >= 13)
      : need.every((a) => (scores[a] ?? 0) >= 13)
    if (!ok) {
      const which = need.map((a) => ABILITY_LABELS[a] ?? a).join(def.primaryAny ? ' or ' : ' and ')
      warnings.push(
        `${def.name ?? def.id} needs ${which} 13 to multiclass into or out of it (currently ${
          need.map((a) => `${ABILITY_LABELS[a] ?? a} ${scores[a] ?? 0}`).join(', ')})`)
    }
  }

  // --- saves ---------------------------------------------------------------
  // 5.1: multiciassing grants a reduced proficiency list and never grants
  // saving throw proficiencies. `classes[0]` is the class the character started
  // in, so it is the only source of save proficiencies.
  const saveProfs = new Set()
  const startingClass = character.classes[0]
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    if (!def) throw new CharacterError(`unknown class '${entry.classId}'`)
    if (entry !== startingClass) continue
    for (const s of def.saves ?? []) saveProfs.add(s)
  }
  for (const a of effects.saveProfs) saveProfs.add(a)
  const saves = {}
  for (const a of ABILITIES) {
    // `flatExtra` is not optional here: a content modifier on `save:str` (a Cloak of
    // Protection, a Luck Blade) is a *number*, and `collectModifiers` prints it in the
    // explanation. If the sheet's own total ignored it the row and the number would
    // disagree — the one thing this design cannot survive (see `flatExtra`'s note).
    saves[a] = {
      mod: mods[a] + (saveProfs.has(a) ? prof : 0) + flatExtra(effects, `save:${a}`),
      proficient: saveProfs.has(a),
    }
  }

  // --- skills --------------------------------------------------------------
  const skills = {}
  for (const s of SKILLS) {
    const ability = SKILL_ABILITY[s]
    const proficient = effects.skills.has(s)
    // Expertise is the same proficiency counted twice, so it needs the prof to
    // exist first. `expertise` on the sheet is what the UI shows and what the
    // registry explains.
    const expertise = proficient && effects.expertise.has(s)
    skills[s] = {
      mod: mods[ability] + (proficient ? prof : 0) + (expertise ? prof : 0)
        + flatExtra(effects, `check:${s}`),
      proficient,
      expertise,
      ability,
    }
  }
  for (const s of effects.skills) {
    if (!SKILLS.includes(s)) warnings.push(`unknown skill '${s}' listed as a proficiency`)
  }

  // --- stage 5: equipment -> AC --------------------------------------------
  // Unarmored Defense replaces the base AC instead of adding to it, so the
  // classes that grant it have to be known before the sum is taken.
  const unarmored = []
  const addTrait = (trait) => {
    if (!trait) return
    const ability = typeof trait === 'string' ? trait : trait.ability
    if (!ABILITIES.includes(ability)) return
    unarmored.push({ ability, shield: trait.shield !== false })
  }
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    addTrait(def?.unarmoredDefense)
    // A subclass can carry it too — Draconic Resilience is the Sorcerer's, not
    // the class's, and it must not apply before the subclass is chosen.
    addTrait(selectedSubclass(character, def, content)?.unarmoredDefense)
  }
  // A class states its training once, at the top of its file, so it is read from
  // the definition rather than through `effects` — nothing about it is a bonus
  // that depends on a pick.
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    // The starting class hands over its whole table; a class you add later
    // hands over the short "As a Multiclass Character" list instead (SRD 5.2.1,
    // Multiclassing → Proficiencies). `classes[0]` is the starting class — the
    // same fact that decides which saves are proficient.
    const first = entry === character.classes[0]
    addProficiencies(effects.proficiencies,
      first ? def?.proficiencies : (def?.multiclassProficiencies ?? def?.proficiencies),
      warnings, `class '${def?.id ?? entry.classId}'${first ? '' : ' (multiclass)'}`)
    // "One skill of your choice from the Bard's skill list" is a decision, and a
    // decision needs somewhere to be stored. Nothing stores it yet, so the sheet
    // says it is owed rather than inventing a pick: a note the table can act on
    // is better than a silently granted skill nobody chose.
    const owed = first ? 0 : Number(def?.multiclassProficiencies?.skills ?? 0)
    for (let i = 0; i < owed; i += 1) {
      effects.proficiencyNotes.push(
        `${def.name ?? def.id} (multiclass) grants one skill of your choice — write it in`)
    }
    // A subclass is picked, so its `effects` already arrive through the picks loop
    // in stage 4 (`absorb(entity.effects)`); `proficiencies` and `unarmoredDefense`
    // are read here because they are not effects keys. Absorbing the block again
    // would double every modifier a subclass declares.
    addProficiencies(effects.proficiencies, selectedSubclass(character, def, content)?.proficiencies,
      warnings, `subclass of '${def?.id ?? entry.classId}'`)
  }

  const training = checkArmourTraining(worn, effects.proficiencies.armour, warnings, effects.modifiers)
  const { value: ac, parts: acParts } = computeAc(worn, mods, effects.acParts, unarmored, training)

  // --- hit points ----------------------------------------------------------
  let hpMax = 0
  let firstLevel = true
  const hitDice = {}
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    hitDice[def.id] = (hitDice[def.id] ?? 0) + entry.level
    if (typeof def.hitDie !== 'number') {
      throw new CharacterError(`class '${def.id}' has no numeric hitDie`)
    }
    for (let level = 1; level <= entry.level; level++) {
      const rolled = character.hpRolls?.[def.id]?.[level - 1]
      if (typeof rolled === 'number') hpMax += rolled
      else if (firstLevel) hpMax += def.hitDie
      else hpMax += Math.floor(def.hitDie / 2) + 1
      firstLevel = false
    }
  }
  hpMax += mods.con * placed
  hpMax += effects.hpPerLevel * placed
  if (hpMax < 1) hpMax = 1

  // A typed-in maximum wins over the derived one — that is what rolling your own
  // hit points means. `hpMaxDerived` stays on the sheet so the number can still
  // be explained, and so clearing the override is not a leap of faith.
  const hpMaxDerived = hpMax
  const overridden = Number.isInteger(character.hp?.max)
  if (overridden) hpMax = character.hp.max

  // --- attacks and resources ----------------------------------------------
  let attackCount = 1
  const resources = []
  const seenResources = new Set()

  // Species resources sit alongside class resources; the action list labels them
  // separately but they behave the same.
  const speciesDef = character.species ? content.get(character.species) : null
  for (const res of speciesDef?.resources ?? []) {
    const max = resourceMax(res.max, placed, mods, prof)
    if (max <= 0 || seenResources.has(res.id)) continue
    seenResources.add(res.id)
    resources.push({
      id: res.id,
      name: res.name ?? res.id,
      max,
      reset: res.reset ?? 'long_rest',
      source: speciesDef.id,
      from: 'species',
    })
  }

  // A feat's own pool. `uses` is the same shape a class resource uses, so the
  // three existing pool shapes all work without a feat-specific branch.
  for (const entity of taken) {
    if (!entity.uses) continue
    const max = resourceMax(entity.uses.max, placed, mods, prof)
    if (max <= 0 || seenResources.has(entity.id)) continue
    seenResources.add(entity.id)
    resources.push({
      id: entity.id,
      name: entity.uses.name ?? entity.name ?? entity.id,
      max,
      reset: entity.uses.reset ?? 'long_rest',
      source: entity.id,
      from: 'feat',
    })
  }

  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    for (const [threshold, count] of Object.entries(def.attackCount ?? {})) {
      if (entry.level >= Number(threshold)) attackCount = Math.max(attackCount, count)
    }
    for (const res of def.resources ?? []) {
      if (seenResources.has(res.id)) continue
      const max = resourceMax(res.max, entry.level, mods, prof)
      if (max <= 0) continue
      seenResources.add(res.id)
      resources.push({
        id: res.id,
        name: res.name ?? res.id,
        max,
        reset: res.reset ?? 'long_rest',
        source: def.id,
        from: 'class',
      })
    }
  }

  // --- custom pools: the action-economy extension point -------------------
  // Classes and species declare their pools in their own pack files. This is the
  // third source: the save itself, so a table can add "Adrenaline, 3 uses, short
  // rest" — or one more spell slot — without an engine change. One shape for all
  // of them; `unit: 'slot'` is the only one the engine treats specially.
  for (const pool of character.pools ?? []) {
    if (seenResources.has(pool.id)) continue
    const max = resourceMax(pool.max, character.level ?? placed, mods, prof)
    if (max <= 0) continue
    seenResources.add(pool.id)
    resources.push({
      id: pool.id,
      name: pool.name ?? pool.id,
      max,
      reset: pool.reset ?? 'long_rest',
      unit: pool.unit ?? 'use',
      level: pool.unit === 'slot' ? Number(pool.level) || null : null,
      source: 'custom',
      from: 'custom',
    })
  }

  const spellcasting = deriveCasting(character, content, mods, prof, effects)
  if (spellcasting) foldSlotPools(spellcasting, resources)

  const features = []
  for (const node of nodes) {
    if (node.kind !== 'feature' || !node.ref) continue
    const entity = content.get(node.ref, node.$pack)
    if (!entity) continue
    features.push({
      id: entity.id,
      name: entity.name ?? entity.id,
      level: node.$level,
      nodeId: node.id,
      description: (entity.description ?? '').trim(),
      source: entity.$id,
    })
  }

  // Origin traits are rules the table reads, not numbers: a dwarf's Stonecunning
  // or a tiefling's Otherworldly Presence changes nothing the sheet computes, but
  // it has to be findable without opening the book. They live on the species and
  // background entities as `traits` and land in the same list as class features.
  for (const [ref, from] of [[character.species, 'species'], [character.background, 'background']]) {
    const def = ref ? content.get(ref) : null
    if (!def) continue
    for (const trait of def.traits ?? []) {
      if (!trait?.name) continue
      features.push({
        id: `${def.id}.${trait.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: trait.name,
        level: 0,
        nodeId: null,
        description: (trait.text ?? '').trim(),
        source: def.$id,
        from,
      })
    }
  }

  // Weapon mastery: a class feature says how many kinds of weapon you unlock,
  // and each weapon prints the one property it carries. So the pick is a weapon
  // id, and the rule text comes from the weapon's own mastery entity — a +1
  // longsword still says Sap because it inherits from the longsword.
  const masteries = []
  const mastered = new Map()
  for (const node of nodes) {
    if (node.kind !== 'grant') continue
    const from = node.from
    if (!from || typeof from !== 'object' || from.category !== 'item') continue
    for (const pick of picksOf(character, node.id)) {
      if (mastered.has(pick)) continue
      const def = content.get(pick, node.$pack)
      if (!def || def.type !== 'weapon' || !def.mastery) continue
      const property = content.get(def.mastery, def.$pack)
      const entry = {
        weaponId: def.id,
        name: def.name ?? def.id,
        weaponClass: def.weaponClass ?? null,
        mastery: def.mastery,
        summary: property?.summary ?? '',
        property: (property?.description ?? '').trim(),
        nodeId: node.id,
      }
      mastered.set(pick, entry)
      masteries.push(entry)
    }
  }

  // Some classes move faster at set levels (Monk). It is a class table like
  // attackCount, so it is read per class and never stored — but the Monk's table
  // only applies while unarmoured, which is why it is computed below with the
  // worn equipment in hand rather than here.

  // Speeds. The species prints its own base ("Speed: 25 feet"), so it is the
  // floor rather than a bonus: `effects.speed` and a class's `speedBonus` add to
  // it. It was hardcoded to 30 until a 25-foot species was checked.
  const size = String(speciesDef?.size ?? 'medium').toLowerCase()

  // What is worn decides which of the conditional speed bonuses count. Two
  // facts, both read from the item defs: any armour at all, and Heavy armour.
  const wearingArmour = worn.some((w) => Boolean(w.def.armorCategory))
  const wearingHeavy = worn.some((w) => w.def.armorCategory === 'heavy')
  const wearingShield = worn.some((w) => typeof w.def.shieldBonus === 'number')
  const holds = (unless) => (unless === 'heavy_armour' ? !wearingHeavy : !(wearingArmour || wearingShield))

  const conditionalSpeed = effects.speedWhen
    .filter((entry) => holds(entry.unless))
    .reduce((total, entry) => total + entry.amount, 0)
  // A class table's own bonus can be conditional too: the Monk's only applies
  // while unarmoured, which is what `speedBonusWhen` says.
  const monkSpeed = classSpeedFor(character, content, { wearingArmour, wearingShield })
  const walk = Number(speciesDef?.speed ?? 30) + effects.speed + conditionalSpeed + monkSpeed

  const darkvision = effects.darkvision + effects.darkvisionBonus
  const attacks = deriveAttacks(worn, mods, prof, mastered, effects.proficiencies)
  const weight = (character.items ?? []).reduce((total, inst) => {
    const def = itemFor(character, content, inst.itemId)
    return total + (typeof def?.weight === 'number' ? def.weight * inst.qty : 0)
  }, 0)

  // The roll registry: one list of everything that changes a roll, assembled
  // from the numbers that were just computed so it cannot disagree with them.
  const modifiers = collectModifiers({
    mods, prof, saveProfs, skills, acParts, extra: effects.modifiers, attacks,
  })

  return {
    level: placed,
    levelBudget: character.level,
    profBonus: prof,
    abilities: Object.fromEntries(ABILITIES.map((a) => [a, {
      score: scores[a],
      mod: mods[a],
      ...abilityParts[a],
    }])),
    saves,
    skills,
    // Arrays, in the order the content listed them. Sets above because two
    // classes or a species can name the same training twice.
    proficiencies: {
      ...Object.fromEntries(
        PROFICIENCY_KINDS.map((kind) => [kind, [...effects.proficiencies[kind]]])),
      notes: [...effects.proficiencyNotes],
    },
    // Sorted so the sheet does not reorder itself when content is re-ordered.
    defences: {
      resistances: [...effects.resistances].sort(),
      immunities: [...effects.immunities].sort(),
      vulnerabilities: [...effects.vulnerabilities].sort(),
    },
    ac,
    hpMax,
    hpMaxDerived,
    hpMaxOverridden: overridden,
    hitDice,
    initiative: mods.dex + flatExtra(effects, 'initiative'),
    passivePerception: 10 + skills.perception.mod,
    attackCount,
    attacks,
    equipment: worn.map((w) => ({ slot: w.slot, uid: w.uid, itemId: w.inst.itemId, name: w.def.name ?? w.inst.itemId })),
    weight,
    capacity: scores.str * carryMultiplier(carrySize(size, effects.carrySizeUp)),
    dragCapacity: scores.str * carryMultiplier(carrySize(size, effects.carrySizeUp)) * 2,
    overCapacity: weight > scores.str * carryMultiplier(carrySize(size, effects.carrySizeUp)),
    size,
    speed: walk,
    // The four modes, resolved: a grant of `walk` becomes the walking number,
    // which is only known here because every bonus is already in.
    speeds: {
      walk,
      fly: mode.resolve(effects.speeds.fly, walk),
      swim: mode.resolve(effects.speeds.swim, walk),
      climb: mode.resolve(effects.speeds.climb, walk),
    },
    senses: {
      darkvision: darkvision > 0 ? darkvision : null,
      truesight: effects.truesight > 0 ? effects.truesight : null,
    },
    // What is being concentrated on, resolved to a name so the screen does not
    // need the content to print it. A save that names a spell the pack no longer
    // has is a warning here, not a crash: the character still plays.
    concentration: concentrationOf(character, content, warnings),
    features,
    masteries,
    resources,
    spellcasting,
    modifiers,
    warnings,
  }
}

/**
 * `doc.concentration` -> `{ id, name, level }`, or null.
 *
 * The stored value is the id and nothing else — the name is read from the pack
 * every time, so a rename cannot leave the sheet printing yesterday's spelling.
 */
function concentrationOf(character, content, warnings) {
  const id = character.concentration
  if (!id) return null
  const spell = content.get(id)
  if (!spell || spell.kind !== 'spell') {
    warnings.push(`concentration names '${id}', which is not a spell in this pack`)
    return null
  }
  return { id: spell.$id ?? spell.id, name: spell.name, level: spell.level ?? 0 }
}

/**
 * Carrying capacity, by creature size (SRD 5.2.1, "Carrying Capacity").
 *
 * The table prints Carry and Drag/Lift/Push as one row per size, and the drag
 * figure is exactly double, so only the carry column is transcribed here.
 * Small and Medium share a row, which is why the default is 15 and not 10.
 */
/**
 * A class's own speed table, when its condition holds.
 *
 * `speedBonusWhen: 'unarmoured'` is the Monk's Unarmored Movement: the table is
 * printed against Monk level, but the feature says "while you aren't wearing
 * armor or wielding a Shield". Before this it was added unconditionally, so a
 * Monk in chain mail moved 20 feet faster than a Fighter in the same mail.
 */
function classSpeedFor(character, content, { wearingArmour, wearingShield }) {
  let total = 0
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    if (!def?.speedBonus) continue
    if (def.speedBonusWhen === 'unarmoured' && (wearingArmour || wearingShield)) continue
    total += maxAtLevel(def.speedBonus, entry.level)
  }
  return total
}

const CARRY = { tiny: 7.5, small: 15, medium: 15, large: 30, huge: 60, gargantuan: 120 }
const carryMultiplier = (size) => CARRY[size] ?? 15

/** One size larger for capacity: "you count as one size larger when …" */
const SIZE_ORDER = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']
function carrySize(size, up) {
  const index = SIZE_ORDER.indexOf(size)
  if (index < 0) return size
  return SIZE_ORDER[Math.min(SIZE_ORDER.length - 1, index + (Number(up) || 0))]
}

/** A speed entry is feet, `walk` (meaning "the same"), or nothing. */
const mode = {
  resolve(value, walk) {
    if (value === 'walk') return walk
    return typeof value === 'number' && value > 0 ? value : null
  },
}

/**
 * What content adds to one scope, as a plain number. A flat modifier has to land
 * in the sheet's total as well as in the registry — otherwise the number and its
 * explanation disagree, which is the one thing this design cannot survive.
 */
function flatExtra(effects, scope) {
  return effects.modifiers
    .filter((m) => m.scope === scope && m.kind === 'flat')
    .reduce((total, m) => total + m.value, 0)
}

/**
 * The registry, assembled from parts that already exist. Two rules it must never
 * break: a flat sum per scope equals the number the sheet shows, and `dice` /
 * `advantage` entries change no number at all.
 */
function collectModifiers({ mods, prof, saveProfs, skills, acParts, extra, attacks }) {
  const entries = []

  for (const ability of ABILITIES) {
    entries.push({
      scope: `save:${ability}`, kind: 'flat', label: ABILITY_LABELS[ability],
      value: mods[ability], source: `ability:${ability}`,
    })
    if (saveProfs.has(ability)) {
      entries.push({
        scope: `save:${ability}`, kind: 'flat', label: 'Proficiency',
        value: prof, source: 'proficiency:save',
      })
    }
  }

  for (const skill of SKILLS) {
    const ability = SKILL_ABILITY[skill]
    entries.push({
      scope: `check:${skill}`, kind: 'flat', label: ABILITY_LABELS[ability],
      value: mods[ability], source: `ability:${ability}`,
    })
    if (skills[skill]?.proficient) {
      entries.push({
        scope: `check:${skill}`, kind: 'flat', label: 'Proficiency',
        value: prof, source: 'proficiency:skill',
      })
    }
    if (skills[skill]?.expertise) {
      entries.push({
        scope: `check:${skill}`, kind: 'flat', label: 'Expertise',
        value: prof, source: 'expertise:skill',
      })
    }
  }

  entries.push({
    scope: 'initiative', kind: 'flat', label: 'Dexterity',
    value: mods.dex, source: 'ability:dex',
  })

  for (const part of acParts) entries.push({ scope: 'ac', kind: 'flat', ...part })
  for (const attack of attacks) entries.push(...attack.modifiers)
  entries.push(...extra)
  return entries
}

/**
 * A `unit: 'slot'` pool is homebrewed slot economy, so long-rest ones join the
 * ladder itself — "deep well: two more level-1 slots" should raise the *max* of
 * the pool the magic layer already spends from, not sit beside it as a second
 * counter nobody pays with. Short-rest ones do not join a long-rest ladder; they
 * stay their own counter, because only the rest that refills them may reset them.
 */
function foldSlotPools(spellcasting, resources) {
  for (const res of resources) {
    if (res.from !== 'custom' || res.unit !== 'slot' || !res.level) continue
    if (res.reset !== 'long_rest') continue
    spellcasting.slots[res.level] = (spellcasting.slots[res.level] ?? 0) + res.max
    // ...and it is no longer a separate counter, so the action list must not
    // offer it as one. The ladder is the counter.
    res.merged = true
  }
}

/**
 * One entry per filled weapon slot. Nothing is "active"; all four coexist.
 *
 * The attack roll is `{ total, parts }` rather than a bare number: the parts are
 * the registry entries for that slot, so a card and the sheet cannot disagree
 * about what a +8 is made of.
 */
/**
 * Whether a weapon's category, property or name covers it. Three answers in one
 * function because a rogue's "Simple weapons and Martial weapons that have the
 * Finesse or Light property" is one sentence and should stay one rule:
 *
 *   `simple`          a whole category           (`def.weaponClass`)
 *   `martial:finesse` a category *with that property*
 *   `shortsword`      one weapon, by id
 */
function weaponProficient(def, profs) {
  const list = profs?.weapons
  if (!list || list.size === 0) return false
  const id = def.id ?? def.$id
  // Items say `simple_melee` / `martial_ranged`: a category *and* a mode, because
  // the mode is what the attack maths needs. Training names the category only, so
  // the match is on the prefix.
  const cls = String(def.weaponClass ?? '')
  const [category] = cls.split('_')
  const properties = def.properties ?? []
  if (id && list.has(id)) return true
  if (cls && (list.has(cls) || list.has(category))) return true
  for (const entry of list) {
    const [kind, property] = String(entry).split(':')
    if (!property || kind !== category) continue
    if (properties.includes(property)) return true
  }
  return false
}

function deriveAttacks(worn, mods, prof, mastered = new Map(), profs = null) {
  const out = []
  for (const { slot, def } of worn) {
    if (!Array.isArray(def.damage) || def.damage.length === 0) continue
    const properties = def.properties ?? []
    const ranged = properties.includes('ranged') || slot.endsWith('_ranged')
    const mod = ranged || properties.includes('finesse')
      ? Math.max(mods.str, mods.dex)
      : mods.str
    const offHand = slot === 'off_hand' || slot === 'off_hand_ranged'
    const versatileDice = def.versatile
      && !worn.some((w) => w.slot === 'off_hand' || w.slot === 'off_hand_ranged')
      ? def.versatile.dice
      : null
    const ability = ranged || properties.includes('finesse')
      ? (mods.dex >= mods.str ? 'dex' : 'str')
      : 'str'
    // Was unconditional until b62: every equipped weapon collected the
    // proficiency bonus, so "not proficient" could not be represented and a
    // Wizard with a longsword read as trained with it.
    const proficient = weaponProficient(def, profs)
    const parts = [
      { scope: 'attack', for: slot, kind: 'flat', label: ABILITY_LABELS[ability], value: mod, source: `ability:${ability}` },
      ...(proficient
        ? [{ scope: 'attack', for: slot, kind: 'flat', label: 'Proficiency', value: prof, source: 'proficiency:attack' }]
        : []),
    ]
    // 5.2.1, Light: "you don't add your ability modifier to the damage of that
    // extra attack unless that modifier is negative". The attack roll keeps the
    // modifier either way; only the damage drops it.
    const damageMod = offHand ? Math.min(0, mod) : mod
    const damageParts = [
      { scope: 'damage', for: slot, kind: 'flat', label: ABILITY_LABELS[ability], value: damageMod, source: `ability:${ability}` },
    ]
    out.push({
      slot,
      name: def.name ?? def.$id,
      toHit: { total: parts.reduce((n, p) => n + p.value, 0), parts },
      damage: def.damage.map((entry) => ({ dice: entry.dice, type: entry.type })),
      modifiers: [...parts, ...damageParts],
      versatileDice,
      properties,
      // Only a weapon whose property the character has unlocked names it.
      mastery: mastered.has(def.id)
        ? { id: mastered.get(def.id).mastery, summary: mastered.get(def.id).summary }
        : null,
      ranged,
      offHand,
      proficient,
    })
  }
  return out
}

/**
 * AC is a number *and* the parts that made it. The parts are not decoration: a
 * DM asking "why 19?" gets chain mail 16 / shield 2 / Defense 1, each naming the
 * entity it came from.
 */
/**
 * The Strength and Dexterity D20 tests the registry can name. Strength has one skill
 * and Dexterity three; attacks are excluded on purpose (see the caller's note).
 */
const UNTRAINED_ARMOUR_SCOPES = [
  'check:athletics', 'check:acrobatics', 'check:sleight_of_hand', 'check:stealth',
  'save:str', 'save:dex',
]

function checkArmourTraining(worn, trained, warnings, marks = []) {
  const out = { shieldAllowed: true, untrained: [] }
  for (const { def } of worn) {
    if (typeof def.shieldBonus === 'number') {
      // 5.2.1, Armor Training: "If you use a Shield and lack training with it,
      // you don't gain its AC bonus." Nothing else about a shield changes.
      if (!trained.has('shield')) {
        out.shieldAllowed = false
        warnings.push(`${def.name ?? def.$id} gives no AC without Shield training`)
      }
      continue
    }
    const category = def.armorCategory
    if (!category || trained.has(category)) continue
    out.untrained.push(def)
    // SRD 5.2.1, "Armor Training": "you have Disadvantage on any D20 Test that
    // involves Strength or Dexterity, and you can't cast spells." The six D20 tests
    // the registry can name become marks, so the penalty appears on the roll it
    // touches instead of only in a warning nobody opens. Attacks are not among
    // them: `attack` does not carry which ability it uses, so marking it would also
    // silence a bow or a spell. Those, and the spellcasting half, stay a sentence.
    const label = `${def.name ?? def.$id} (untrained)`
    for (const scope of UNTRAINED_ARMOUR_SCOPES) {
      marks.push({ scope, kind: 'disadvantage', label, source: `armour:${def.id}` })
    }
    warnings.push(`wearing ${def.name ?? def.$id} (${category} armour) without training: `
      + 'Disadvantage on Strength and Dexterity attack rolls, and you cannot cast spells '
      + '(the checks and saves are marked on the sheet)')
  }
  return out
}

function computeAc(worn, mods, acParts, unarmored = [], training = { shieldAllowed: true }) {
  const armour = worn.find((w) => w.slot === 'torso' && typeof w.def.armorBase === 'number')
  // Two different questions, and b62 taught the difference the hard way:
  //   `shield`     — is one worn? A Monk's Unarmored Defense ends either way,
  //                  because it ends on *holding* a shield, training or not.
  //   `shown`      — does its AC count? Only with Shield training.
  const shield = worn.some((w) => typeof w.def.shieldBonus === 'number')
  const shieldApplies = shield && training.shieldAllowed
  let parts
  if (armour) {
    const cap = armour.def.dexCap ?? 99
    const dex = Math.min(mods.dex, cap)
    parts = [{ label: armour.def.name ?? armour.def.$id, value: armour.def.armorBase, source: sourceOf(armour.def, 'item') }]
    if (dex !== 0) {
      parts.push({ label: dex < mods.dex ? 'Dexterity (capped)' : 'Dexterity', value: dex, source: 'ability:dex' })
    }
  } else {
    parts = [{ label: 'Base', value: 10, source: 'rule:unarmored' }]
    if (mods.dex !== 0) parts.push({ label: 'Dexterity', value: mods.dex, source: 'ability:dex' })
    // Barbarian adds Constitution and keeps its shield; Monk adds Wisdom and
    // loses the trait while holding one. Both are "pick the better base", so the
    // winning trait replaces the parts rather than adding to them.
    for (const trait of unarmored) {
      if (!trait.shield && shield) continue
      const bonus = mods[trait.ability] ?? 0
      const total = 10 + mods.dex + bonus
      if (total <= parts.reduce((n, p) => n + p.value, 0)) continue
      parts = [
        { label: 'Base', value: 10, source: 'rule:unarmored' },
        ...(mods.dex !== 0 ? [{ label: 'Dexterity', value: mods.dex, source: 'ability:dex' }] : []),
        { label: `Unarmored Defense (${ABILITY_LABELS[trait.ability]})`, value: bonus, source: `ability:${trait.ability}` },
      ]
    }
  }

  // A shield is whatever is worn in a hand slot and says it is one. Shields and
  // off-hand weapons already cannot coexist (the equip rule enforces that), so
  // summing is safe.
  if (shieldApplies) {
    for (const { def } of worn) {
      if (typeof def.shieldBonus === 'number') {
        parts.push({ label: def.name ?? def.$id, value: def.shieldBonus, source: sourceOf(def, 'item') })
      }
    }
  }
  parts.push(...acParts)
  return { value: parts.reduce((n, p) => n + p.value, 0), parts }
}

/**
 * A pool's size. Three shapes, one call site:
 *   `3`                          a flat number
 *   `{ 1: 2, 6: 4 }`             a table keyed by class level
 *   `{ perLevel: 5 }`            five per level (Lay On Hands)
 *   `{ mod: 'cha', min: 1 }`     the ability modifier, floored (Bardic Inspiration)
 * Expressions are detected by key: a table is all-numeric, an expression is not.
 */
export function resourceMax(spec, level, mods = {}, prof = 0) {
  if (spec && typeof spec === 'object' && Object.keys(spec).some((k) => !Number.isFinite(Number(k)))) {
    // `at: 2` means the pool does not exist yet — Focus Points are a level-2
    // feature but grow one per level thereafter.
    if (typeof spec.at === 'number' && level < spec.at) return 0
    let value = Number(spec.flat ?? 0)
    if (typeof spec.perLevel === 'number') value += spec.perLevel * level
    // `mod` is the ability whose modifier is added; `ability` is the same thing said the way the
    // book says it ("Wisdom modifier (minimum of once)"), and the 2024 pack's features are written
    // that way. Both are accepted so a porter can transcribe the sentence instead of translating it.
    const ability = typeof spec.ability === 'string' ? spec.ability : spec.mod
    if (typeof ability === 'string') value += mods[ability] ?? 0
    // Proficiency Bonus is the 2024 book's favourite pool size: "a number of times equal to
    // your Proficiency Bonus". `proficiency: true` is one lot, `proficiency: 2` is twice,
    // and either adds to `ability`/`flat`/`perLevel` rather than replacing them, so
    // "Wisdom modifier plus your Proficiency Bonus" is one object and no new key.
    if (spec.proficiency) {
      const lots = spec.proficiency === true ? 1 : Number(spec.proficiency)
      if (Number.isFinite(lots)) value += lots * prof
    }
    if (typeof spec.min === 'number') value = Math.max(spec.min, value)
    return Math.max(0, value)
  }
  return maxAtLevel(spec, level)
}

/** `max: 3` or `max: { 9: 1, 13: 2 }` — highest threshold at or below level. */
export function maxAtLevel(spec, level) {
  if (typeof spec === 'number') return spec
  if (!spec || typeof spec !== 'object') return 0
  let best = 0
  let bestThreshold = -Infinity
  for (const [threshold, value] of Object.entries(spec)) {
    const t = Number(threshold)
    if (level >= t && t >= bestThreshold) {
      bestThreshold = t
      best = value
    }
  }
  return best
}

/**
 * Spellcasting, single-classed and multiclassed.
 *
 * SRD 5.2.1, "Multiclassing → Spellcasting", in three parts:
 *
 *   1. Slots. Add all your Bard/Cleric/Druid/Sorcerer/Wizard levels, half your
 *      Paladin/Ranger levels rounded up, and look the total up in the
 *      Multiclass Spellcaster table — but only once you have the Spellcasting
 *      feature from more than one class. With one such class you read that
 *      class's own printed table, which is the same shape and its own numbers.
 *   2. Pact Magic. "If you have the Pact Magic feature … and the Spellcasting
 *      feature" the two pools pay for each other's spells, but they stay two
 *      pools: same-size slots at one level, back on a Short Rest, and Warlock
 *      levels are absent from the sum above. So `slots` and `pact` never merge.
 *   3. Prepared spells. "for each class individually, as if you were a
 *      single-classed member of that class" — hence one entry per class in
 *      `casters`, each with its own ability, DC and cap.
 *
 * `ability`/`saveDC`/`attackBonus`/`prepares` on the sheet follow the caster
 * with the most levels, which is the one a player reads first; the per-class
 * numbers are in `casters` and are what a spell of that class actually uses.
 */
/**
 * What one casting class adds to the multiclass caster level.
 *
 * SRD 5.1, "Multiclassing → Spellcasting": full casters add every level, half
 * casters "half your levels (rounded up)", and the subclasses that cast add "one
 * third of your levels (rounded down)". The two roundings are deliberately
 * different, which is the whole reason this is a function and not a ternary.
 */
function contribution(caster) {
  if (caster.progression === 'pact') return 0
  if (caster.progression === 'half') return Math.ceil(caster.level / 2)
  if (caster.progression === 'third') return Math.floor(caster.level / 3)
  return caster.level
}

function deriveCasting(character, content, mods, prof, effects) {
  const casters = []
  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    const casting = castingFor(character, entry, content)
    if (!casting) continue
    const block = casting.block
    const ability = block.ability
    if (!ABILITIES.includes(ability)) {
      warnings.push(`casting block for '${def?.id ?? entry.classId}' names ability '${ability}', which is not one`)
      continue
    }
    casters.push({
      classId: def.$id ?? def.id,
      name: def.name,
      level: entry.level,
      progression: block.progression ?? 'full',
      casting: block,
      fromSubclass: casting.fromSubclass,
      def,
    })
  }
  if (!casters.length) return null

  const spellcasters = casters.filter((c) => c.progression !== 'pact')
  const pactCaster = casters.find((c) => c.progression === 'pact') ?? null

  // Half casters round up (Ranger 1 counts as 1). Pact Magic is not in the sum.
  // `half` rounds up (Paladin, Ranger), `third` rounds down (Eldritch Knight and
  // any subclass caster) — the SRD writes both, and they are not symmetric.
  // Anything else counts every level. An unknown progression never reaches here:
  // `engine/packs.js` refuses it at load.
  const casterLevel = spellcasters.reduce((n, c) => n + contribution(c), 0)

  const toNumbers = (table) =>
    Object.fromEntries(Object.entries(table ?? {}).map(([level, count]) => [Number(level), count]))

  // One table lookup for the combined pool, one per-class table otherwise.
  let pools = {}
  if (spellcasters.length >= 2) {
    const table = multiclassSlots(content)
    pools = toNumbers(maxAtLevel(table ?? {}, casterLevel))
  } else if (spellcasters.length === 1) {
    const only = spellcasters[0]
    if (only.casting.slots) {
      pools = toNumbers(maxAtLevel(only.casting.slots, only.level))
    } else {
      // A third-caster that writes no table still casts: the rule itself says how
      // much — "one third of your levels (rounded down)" read against the
      // Multiclass Spellcaster table. A table, when written, always wins.
      pools = toNumbers(maxAtLevel(multiclassSlots(content) ?? {}, contribution(only)))
    }
  }
  const slots = pools

  // The pact pool: the Warlock table gives one level and one count per level.
  let pact = null
  if (pactCaster) {
    const own = maxAtLevel(pactCaster.casting.slots ?? {}, pactCaster.level) ?? {}
    const [level, count] = Object.entries(own)
      .map(([l, c]) => [Number(l), c])
      .sort((a, b) => b[0] - a[0])[0] ?? []
    if (count > 0) {
      pact = { level, count, reset: pactCaster.casting.slotReset ?? 'short_rest' }
    }
  }

  // A bonus to spell save DC is a character-wide number: an item that raises it raises every
  // class's DC, because there is one sheet. The attack bonus is a different roll and is not
  // touched by a `dc` modifier.
  const dcBonus = flatExtra(effects, 'dc')

  const header = [...casters].sort((a, b) => b.level - a.level || a.classId.localeCompare(b.classId))[0]
  const ability = header.casting.ability

  const perClass = casters.map((c) => ({
    classId: c.classId,
    name: c.name,
    level: c.level,
    progression: c.progression,
    ability: c.casting.ability,
    mod: mods[c.casting.ability],
    saveDC: 8 + prof + mods[c.casting.ability] + dcBonus,
    attackBonus: prof + mods[c.casting.ability],
    // `rest` — re-choose after a Long Rest; `level` — only when a level is
    // gained; absent — spellbook, also re-chosen after a rest.
    prepares: c.casting.prepares ?? 'book',
    cantripsKnown: maxAtLevel(c.casting.cantripsKnown ?? 0, c.level),
    // one total, straight from the table — no ability modifier (SRD 5.2.1)
    preparedCount: Math.max(1, maxAtLevel(c.casting.prepared ?? 0, c.level)),
  }))

  return {
    ability,
    mod: mods[ability],
    saveDC: 8 + prof + mods[ability] + dcBonus,
    attackBonus: prof + mods[ability],
    source: header.classId,
    // one entry per casting class: prepared caps and DCs are per class, not per
    // character (SRD 5.2.1, Multiclassing → Spellcasting)

    // Pact Magic comes back on a Short Rest; Spellcasting slots wait for a Long
    // Rest. The session layer reads these instead of guessing from the class.
    slotReset: slots && Object.keys(slots).length ? 'long_rest' : pact?.reset ?? 'long_rest',
    pactReset: pact?.reset ?? null,
    prepares: header.casting.prepares ?? 'book',
    casterLevel,
    multiclass: spellcasters.length >= 2,
    slots,
    pact,
    casters: perClass,
    cantripsKnown: perClass.reduce((n, c) => n + c.cantripsKnown, 0),
    // Prepared spells are per class and therefore summed, not read off one table.
    preparedCount: perClass.reduce((n, c) => n + c.preparedCount, 0),
  }
}

/** The printed Multiclass Spellcaster table, if the pack ships one. */
function multiclassSlots(content) {
  const rules = content.list?.('rules') ?? []
  return rules.find((entity) => entity.table === 'multiclass_slots')?.slots ?? null
}
