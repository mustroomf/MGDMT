/**
 * The choice-graph runner. This is the whole level-up engine.
 *
 * Four invariants the proposal states in prose and this file enforces in code:
 *
 * 1. Node ids are NOT namespaced by pack. `picks` is keyed by them, so the
 *    survival rule is "one global flat namespace, duplicates are a load error".
 * 2. `feature` nodes are never pending — they have nothing to decide. (§6.2
 *    calls them "nothing to decide", but its sample `pendingNodes` compares
 *    every node against `count ?? 1`, which would list every feature forever.)
 * 3. `either` options are branch points, not entities. Each option's nested
 *    node gets the derived key `<nodeId>/<optionId>`, which is exactly how the
 *    save stays flat.
 * 4. Subclass levels are walked through the subclass definition, at the
 *    character's level *in that class* — not through a per-class special case.
 */

import { CharacterError, ContentError } from './schema.js'
import { validateCharacter } from './schema.js'

export function subNodeId(parentId, optionId) {
  return `${parentId}/${optionId}`
}

export function picksOf(character, nodeId) {
  return (character.picks && character.picks[nodeId]) || []
}

/** How many picks a node needs before it stops being pending. */
export function requiredCount(node) {
  if (node.kind === 'feature') return 0
  return node.count ?? 1
}

export function isPending(character, node) {
  return picksOf(character, node.id).length < requiredCount(node)
}

/**
 * Every choice node currently applicable to this character, in level order.
 * Includes synthesized `either` children for options already chosen.
 */
export function allNodes(character, content) {
  // A character's pack decides what it is offered, so the view is applied here too:
  // every screen calls this with (doc, store.content), and a pack may extend a
  // class's option lists without owning the class.
  content = content.scoped?.(character.pack) ?? content
  const out = []
  const seen = new Set()

  /**
   * One node, plus the branch an `either` has already opened. The branches are
   * the real questions — "Ability Scores: +2/+1" is the option, "which two
   * abilities" is the node under it — so both species/background questions and
   * class levels go through here.
   */
  const pushNode = (node, extra = {}) => {
    // A node authored inline (an `either` option's child) has no id of its own;
    // the id arrives in `extra`. Everything below must use the effective one, or
    // the questions a pick opens would be filed under `undefined`.
    const nodeId = extra.id ?? node.id
    addNode(out, seen, { ...node, ...extra })

    // A child node inherits where its parent lives — which class, which level,
    // which pack — or the screens cannot place it in the accordion.
    const lineage = {}
    for (const key of ['$pack', '$def', '$level', '$from']) {
      const value = extra[key] ?? node[key]
      if (value !== undefined) lineage[key] = value
    }

    /**
     * A taken entity may ask its own questions. `Skilled` picks three skills, an
     * Epic Boon picks an ability — and both are the *same* mechanism a species
     * uses for a dragonborn's ancestry, keyed under the pick that opened them so
     * clearing the pick clears the answers. No feat-specific branch anywhere.
     */
    for (const pick of picksOf(character, nodeId)) {
      const entity = content.optionEntity(pick, node.$pack)
      const authored = entity?.nodes ?? (entity?.node ? [entity.node] : [])
      for (const child of authored) {
        if (child?.id === undefined) continue
        if (!requirementMet(character, child)) continue
        pushNode(child, {
          ...extra,
          ...lineage,
          // The entity's own wording wins: "Three skills or tools of your
          // choice", not the "Feat" label of the node that opened it.
          label: child.label ?? extra.label ?? null,
          $from: entity.$id,
          $pack: child.$pack ?? node.$pack,
          id: `${nodeId}/${pick}/${child.id}`,
        })
      }
    }

    if (node.kind !== 'either') return
    // The effective id again: an entity's `either` is filed under its full path,
    // and looking the pick up by the bare authored id would find nothing.
    const chosen = picksOf(character, nodeId)
    for (const option of node.options ?? []) {
      if (!chosen.includes(option.id)) continue
      const children = option.nodes ?? (option.node ? [option.node] : [])
      for (const [index, child] of children.entries()) {
        // Through pushNode, not addNode: a child can itself be an `either`, and
        // its picks can open entity questions (a feat chosen under an ASI node
        // asks its own question). Going straight to addNode drops both.
        pushNode(child, {
          ...extra,
          ...lineage,
          // one child keeps the plain `<parent>/<option>` key so existing saves
          // still read; a list keys each child by its own name
          // `nodeId`, not `node.id`: an inline child of an entity's node (a
          // feat's `either`) carries a bare id, and its branches belong under
          // the full path the pick opened them at.
          id: children.length === 1
            ? subNodeId(nodeId, option.id)
            : `${subNodeId(nodeId, option.id)}/${child.id ?? index}`,
          label: child.label ?? option.label ?? null,
          // A child authored inline in YAML carries no pack of its own, and the
          // pick resolver needs one to find the entity it just chose.
          $pack: child.$pack ?? node.$pack,
          $parent: nodeId,
          $option: option.id,
        })
      }
    }
  }

  const pushLevels = (def, uptoLevel) => {
    if (!def.$levelMap) return
    for (let level = 1; level <= uptoLevel; level++) {
      for (const node of def.$levelMap.get(level) ?? []) {
        if (!requirementMet(character, node)) continue
        pushNode(node)
      }
    }
  }

  // A species may ask something at level 1 — a dragonborn's ancestry, say. The
  // node lives on the species entity, so the graph stays one mechanism.
  for (const ref of [character.species, character.background]) {
    if (!ref) continue
    const def = content.get(ref)
    // species list many nodes, a background usually asks one thing
    const authored = def?.nodes ?? (def?.node ? [def.node] : [])
    for (const node of authored) {
      if (!requirementMet(character, node)) continue
      pushNode(node, { $level: 1, $from: def.$id })
    }
  }

  for (const entry of character.classes) {
    const def = content.get(entry.classId)
    if (!def) throw new ContentError(`unknown class '${entry.classId}'`)
    pushLevels(def, entry.level)

    const subclassDef = selectedSubclass(character, def, content)
    if (subclassDef) pushLevels(subclassDef, entry.level)
  }

  return out.sort((a, b) => a.$level - b.$level)
}

function addNode(out, seen, node) {
  if (seen.has(node.id)) return
  seen.add(node.id)
  out.push(node)
}

/**
 * The unresolved nodes. This list *is* the level-up UI (§6.2).
 *
 * A node with no options at all is not a question: an empty pool (a spell list
 * this pack does not cover yet) would otherwise sit yellow forever with nothing
 * to click. It stays in `allNodes` for the Build tab to explain, and out of the
 * "you still have to answer this" list.
 */
export function pendingNodes(character, content) {
  return allNodes(character, content)
    .filter((node) => isPending(character, node))
    .filter((node) => optionStates(character, node, content).length > 0)
}

function requirementMet(character, node) {
  const req = node.requires
  if (!req) return true
  // Three shapes: a pick elsewhere in the graph (`{ node, has }`), a printed
  // level prerequisite (`{ level: 5 }`, the Warlock's invocations), and an
  // ability minimum ("Strength or Dexterity 13+" on Grappler).
  if (typeof req.level === 'number') return (character.level ?? 1) >= req.level
  if (req.anyAbility) return abilityMeets(character, req.anyAbility)
  return picksOf(character, req.node).includes(req.has)
}

/**
 * `{ of: [str, dex], min: 13 }` — "Strength or Dexterity 13+".
 *
 * Read off the *base* score plus what a species or background hands over, never
 * off the ASI the character is taking at the same level: a feat cannot qualify
 * itself with the increase that pays for it, which is the one ordering the
 * printed rules are explicit about.
 */
export function abilityScoreFloor(character, content) {
  const scores = { ...(character.abilities ?? {}) }
  for (const ref of [character.species, character.background]) {
    const def = ref ? content.get(ref) : null
    for (const [ability, amount] of Object.entries(def?.effects?.abilityBonus ?? {})) {
      scores[ability] = (scores[ability] ?? 10) + Number(amount)
    }
  }
  return scores
}

function abilityMeets(character, clause) {
  const of = Array.isArray(clause.of) ? clause.of : [clause.of]
  const min = Number(clause.min ?? 13)
  return of.some((ability) => (character.abilities?.[ability] ?? 0) >= min)
}

/**
 * `[a, b]` grants both at any level. `{ 3: [...], 5: [...] }` is a printed table
 * (the Fiend's patron spells, the Life Domain's list): everything at or below the
 * level is in force. Lives here because two callers need it — the magic layer,
 * to say what is prepared, and the choice layer, to stop offering a spell the
 * character was already given.
 */
export function expandAlways(spec, level = 1) {
  if (!spec) return []
  if (Array.isArray(spec)) return spec.map(String)
  const out = []
  for (const [at, ids] of Object.entries(spec)) {
    if ((level ?? 1) < Number(at)) continue
    for (const id of Array.isArray(ids) ? ids : [ids]) out.push(String(id))
  }
  return out
}

/** How many levels the character has in the class an entity belongs to. */
export function levelFor(character, content, entity) {
  const own = entity?.of ?? entity?.class
  if (!own) return character.level ?? 1
  const bare = String(own).split(':').pop()
  const entry = (character.classes ?? []).find((slot) => String(slot.classId).split(':').pop() === bare)
  return entry?.level ?? character.level ?? 1
}

/**
 * Spell ids this character already has without preparing them: a class table, a
 * subclass table, or a feat's `apply: { to: spell }` pick. Mystic Arcanum is
 * deliberately absent — those spells are chosen through a node of their own.
 */
export function grantedSpellIds(character, content) {
  // Content writes bare ids (`alwaysPrepared: [bless]`); entities are namespaced.
  // Both spellings go in the set so a caller may compare either.
  const ids = new Set()
  const add = (id) => {
    ids.add(String(id))
    const entity = content.get(String(id))
    if (entity) ids.add(entity.$id)
  }
  for (const entry of character.classes ?? []) {
    const def = content.get(entry.classId)
    for (const id of expandAlways(def?.alwaysPrepared, entry.level)) add(id)
  }
  for (const picks of Object.values(character.picks ?? {})) {
    for (const pick of picks) {
      const entity = content.optionEntity(pick)
      if (!entity?.alwaysPrepared) continue
      for (const id of expandAlways(entity.alwaysPrepared, levelFor(character, content, entity))) add(id)
    }
  }
  return ids
}

/**
 * The casting block that applies to one class entry.
 *
 * A class states its own (`casting:` at the top of the class file); a subclass may
 * state one too, which is how Eldritch Knight and every other third-caster works.
 * The rule between them is the one the operator set on 2026-11-26: a subclass may
 * **add** casting to a class that has none, and may **not** replace a class's own
 * block — a Wizard is a Wizard whatever archetype it picks.
 *
 * Returns `{ block, fromSubclass }`, or null when nothing casts.
 */
/** The class level whose node chose the subclass, or Infinity when there is none. */
function subclassLevel(character, classDef) {
  for (const [level, nodes] of classDef.$levelMap) {
    for (const node of nodes) {
      if (node.kind !== 'subclass') continue
      if (!picksOf(character, node.id).length) continue
      return Number(level)
    }
  }
  return Infinity
}

export function castingFor(character, entry, content) {
  const def = content.get(entry.classId)
  if (!def) return null
  const own = def.casting ?? null
  // `selectedSubclass` needs the level map, which a bare class entity does not
  // carry until the loader has indexed it; the caller passes a resolved def.
  const subclass = def.$levelMap ? selectedSubclass(character, def, content) : null
  // ...and only once the class has reached the level whose node grants it. A
  // pick that exists on a document but sits above the character's level is not a
  // feature yet — the same rule `allNodes` applies to every other node.
  const reachable = subclass && subclassLevel(character, def) <= entry.level
  const sub = reachable ? subclass.casting ?? null : null
  if (own) return { block: own, fromSubclass: false }
  if (sub) return { block: sub, fromSubclass: true }
  return null
}

export function selectedSubclass(character, classDef, content) {
  for (const nodes of classDef.$levelMap.values()) {
    for (const node of nodes) {
      if (node.kind !== 'subclass') continue
      const pick = picksOf(character, node.id)[0]
      if (!pick) return null
      const subclass = content.get(pick, classDef.$pack)
      if (!subclass) {
        throw new ContentError(
          `character ${character.id} picked subclass '${pick}' for node '${node.id}', which no pack defines`,
        )
      }
      return subclass
    }
  }
  return null
}

/**
 * Commit picks for one node. Returns a new character; the input is not mutated.
 * All counts, options, and prerequisites are validated here rather than at the
 * UI layer, so every caller gets the same rules (§10.5, choice validation).
 */
export function applyPick(character, nodeId, optionIds, content) {
  content = content.scoped?.(character.pack) ?? content
  if (!Array.isArray(optionIds)) {
    throw new CharacterError(`picks for '${nodeId}' must be an array`)
  }

  const node = allNodes(character, content).find((n) => n.id === nodeId)
  if (!node) {
    throw new CharacterError(`unknown choice node '${nodeId}' for this character at this level`)
  }
  if (node.kind === 'feature') {
    throw new CharacterError(`node '${nodeId}' is a feature; it grants automatically and takes no picks`)
  }

  const limit = requiredCount(node)
  if (optionIds.length > limit) {
    throw new CharacterError(`node '${nodeId}' allows at most ${limit} pick(s); got ${optionIds.length}`)
  }

  const allowed = optionIdsAllowed(node, content)
  const seen = new Set()
  for (const optionId of optionIds) {
    if (typeof optionId !== 'string') {
      throw new CharacterError(`picks for '${nodeId}' must be strings`)
    }
    if (seen.has(optionId)) {
      throw new CharacterError(`node '${nodeId}' cannot pick '${optionId}' twice; use a bigger count or a weighted node`)
    }
    seen.add(optionId)
    if (!allowed.includes(optionId)) {
      throw new CharacterError(
        `node '${nodeId}' does not offer option '${optionId}'; available: ${allowed.join(', ')}`,
      )
    }
  }

  for (const state of optionStates(character, node, content)) {
    if (!optionIds.includes(state.id) || state.available) continue
    throw new CharacterError(
      `'${state.id}' has already been chosen and cannot be chosen again ` +
        `(taken at node '${state.takenBy}')`,
    )
  }

  const next = {
    ...character,
    picks: { ...(character.picks ?? {}), [nodeId]: [...optionIds] },
  }
  return prunePicks(next, content)
}

/**
 * Drop picks whose nodes no longer apply. Without this, clearing a subclass or
 * switching an `either` branch leaves live picks keyed by nodes that the runner
 * will never visit again — invisible in the UI, still in the save, and exactly
 * the orphaning §6.2 warns about.
 */
export function prunePicks(character, content) {
  const live = new Set(allNodes(character, content).map((node) => node.id))
  const picks = {}
  let changed = false
  for (const [nodeId, options] of Object.entries(character.picks ?? {})) {
    if (live.has(nodeId)) picks[nodeId] = options
    else changed = true
  }
  return changed ? { ...character, picks } : character
}

function optionIdsAllowed(node, content) {
  if (node.kind === 'either') return node.options.map((o) => o.id)
  return content.optionsFor(node)
}

/**
 * Which vocabulary a node draws from. Two nodes with the same `from` share one
 * pool of options, so "already taken" is decided per vocabulary rather than per
 * node — that is the 5.1 rule for Fighting Styles ("You can't take a Fighting
 * Style option more than once, even if you later get to choose again") and for
 * feats ("You can take each feat only once, unless the feat's description says
 * otherwise").
 */
export function vocabularyOf(node) {
  const from = node.from
  if (typeof from === 'string') return from
  if (from && typeof from === 'object' && typeof from.category === 'string') return from.category
  return node.id
}

/**
 * Explicit `group:` overrides the vocabulary, for pools that must not overlap.
 *
 * Nodes that carry `apply` are increments, not selections of a unique thing: an
 * Ability Score Improvement at 4 and another at 8 may both raise Strength (5.1
 * caps the score, it does not forbid the repeat). So each such node is its own
 * pool. Repeats *within* one node stay blocked — "+1 to two abilities" must be
 * two different abilities.
 */
export function effectiveGroup(node) {
  if (node.group) return node.group
  if (node.apply) {
    // An increment is normally its own pool: the Ability Score Improvement at level 4 and the one
    // at level 8 may both raise Strength. Inside a single question that is wrong — a background's
    // "+1 / +1 / +1" is three increments that must land on three abilities, and "+2 / +1" is two
    // that must not collide. Siblings under one `either` option are therefore one pool, keyed by
    // the option they sit in; an increment at another level keeps its own.
    // Only *score increments* partition a pool. Resilient's two nodes both pick an ability, but
    // the save must be the same ability the score was raised in — they are one answer written
    // twice, not a partition, and blocking the repeat would make the feat unusable.
    if (node.apply.to === 'ability' && node.$parent && node.$option) {
      return `${node.$parent}/${node.$option}#${JSON.stringify(node.from ?? null)}`
    }
    return node.id
  }
  return vocabularyOf(node)
}

/**
 * The option list a picker should render, with greying already decided.
 *
 * Blocked options are returned, not filtered out: a picker that silently hides
 * the feat you already have reads as a bug, and the user has to be told why.
 * `reason: 'taken'` is the only current cause; `takenBy` names the node holding
 * it so the UI can explain ("already taken at level 8").
 */
/**
 * Answers another question has already spent. `from: { exclude: 'plus2' }` on the
 * +1 pick means "not the ability the +2 took" — a filter, not a rule the player
 * has to remember. A bare name is resolved against the branch the node sits in.
 */
function excludedPicks(character, node) {
  const refs = node.from && typeof node.from === 'object' ? node.from.exclude : null
  if (!refs) return new Set()
  const list = Array.isArray(refs) ? refs : [refs]
  const out = new Set()
  for (const ref of list) {
    const siblings = node.$parent && node.$option ? `${node.$parent}/${node.$option}/` : null
    const id = String(ref).includes('/')
      ? String(ref)
      : siblings ? `${siblings}${ref}` : String(ref)
    for (const pick of picksOf(character, id)) out.add(pick)
  }
  return out
}

export function optionStates(character, node, content) {
  content = content.scoped?.(character.pack) ?? content
  const excluded = excludedPicks(character, node)
  const options = optionIdsAllowed(node, content).filter((id) => !excluded.has(id))
  const group = effectiveGroup(node)

  const taken = new Map()
  for (const other of allNodes(character, content)) {
    if (other.id === node.id) continue
    if (effectiveGroup(other) !== group) continue
    for (const pick of picksOf(character, other.id)) {
      if (!taken.has(pick)) taken.set(pick, other.id)
    }
  }

  const granted = grantedSpellIds(character, content)
  return options.map((id) => {
    const entity = content.optionEntity(id, node.$pack)
    // A spell the character was already given costs no preparation; offering it
    // as a choice would spend a slot on nothing.
    if (entity?.kind === 'spell' && granted.has(entity.$id)) {
      return { id, available: false, reason: 'granted', takenBy: null }
    }
    // A printed prerequisite on the option itself — "Level 15+ Warlock" on Witch
    // Sight. The node is offered long before the option is legal, so the gate has
    // to live here and not on the node.
    const needLevel = entity?.requires?.level
    if (typeof needLevel === 'number' && (character.level ?? 1) < needLevel) {
      return { id, available: false, reason: 'level', needs: needLevel, takenBy: null }
    }
    if (entity?.requires?.anyAbility && !abilityMeets(character, entity.requires.anyAbility)) {
      const clause = entity.requires.anyAbility
      return { id, available: false, reason: 'ability', needs: clause, takenBy: null }
    }
    const takenBy = taken.get(id)
    if (!takenBy) return { id, available: true, reason: null, takenBy: null }
    if (entity && entity.repeatable === true) {
      return { id, available: true, reason: null, takenBy: null, repeatable: true }
    }
    return { id, available: false, reason: 'taken', takenBy }
  })
}

export function availableOptions(character, node, content) {
  return optionStates(character, node, content)
    .filter((state) => state.available)
    .map((state) => state.id)
}

/** Validate a character and return the pending list — the one entry point UIs need. */
export function levelUpState(character, content) {
  validateCharacter(character, content)
  return { pending: pendingNodes(character, content) }
}
