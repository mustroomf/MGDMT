/**
 * Magic: what is known, what is prepared, and what casting costs.
 *
 * Known spells come from the choice graph (a node's picks that resolve to spell
 * entities), so the content stays the authority. Prepared is a *choice the
 * player makes each day*, which is state and lives on the document.
 */

import { allNodes, castingFor, expandAlways, grantedSpellIds, levelFor, picksOf } from './choices.js'
import { LEGACY_PACK } from './migrate.js'
import { maxAtLevel } from './derive.js'

const byLevel = (a, b) => (a.level ?? 0) - (b.level ?? 0)

/**
 * Mystic Arcanum (and anything else in this group) is a spell you *know* at a
 * level your slots never reach: it is always prepared, castable once, and it
 * must not be counted against the pact-magic prepared column — the printed table
 * counts the level 1–5 list, and the arcanum sits beside it.
 */
const ARCANUM_GROUP = 'mystic_arcanum'

function arcanumIds(doc, content) {
  const ids = new Set()
  for (const node of allNodes(doc, content)) {
    if (node.group !== ARCANUM_GROUP) continue
    for (const pick of picksOf(doc, node.id)) ids.add(pick)
  }
  return ids
}

/** Spells the character knows, from picks, in slot order. */
export function knownSpells(doc, content, classId = null) {
  const out = new Map()
  for (const [nodeId, picks] of Object.entries(doc.picks ?? {})) {
    // `classId` asks "what did *this* class's nodes give you" — the question a per-class
    // prepared list depends on. Without it the answer is every spell the character knows.
    if (classId && ownerClassOf(content, nodeId) !== classId) continue
    for (const pick of picks ?? []) {
      const entity = content.optionEntity(pick)
      if (!entity || entity.kind !== 'spell') continue
      out.set(entity.$id, entity)
    }
  }
  return [...out.values()].sort(byLevel)
}

/**
 * Which class declared the node that a pick is filed under.
 *
 * `doc.picks` is keyed by the granting node, and every node records the entity that declared it
 * (`$def`, set by the pack loader). A class node belongs to itself; a subclass node belongs to
 * the class it says `of:`. This is the only attribution that survives two classes sharing a
 * spell list — the reason `classForSpell` exists for the shapes that carry no key at all.
 */
function ownerClassOf(content, nodeId) {
  if (typeof nodeId !== 'string') return null
  const node = content.nodes?.get?.(nodeId)
  if (!node?.$def) return null
  const owner = content.get(node.$def)
  if (!owner) return null
  if (owner.kind === 'class') return owner.$id
  if (owner.kind !== 'subclass') return null
  const of = owner.of
  const klass = content.get(of, owner.$pack) ?? content.get(of)
  return klass?.kind === 'class' ? klass.$id : null
}

/**
 * Everything the character may prepare today, levelled spells only.
 *
 * `casting.prepares` decides, because the SRD has two rules and they are not
 * interchangeable:
 *
 *   rest   Cleric, Druid, Paladin, Ranger, Wizard — after a Long Rest the list
 *          can be re-chosen, from the class list (or from the spellbook).
 *   level  Bard, Sorcerer, Warlock — "whenever you gain a level, you can replace
 *          one spell on your list". Between levels the list is fixed, so the
 *          pool is exactly what was picked.
 *
 * Cantrips never enter a pool: knowing one is enough, and `knownSpells` decides
 * which. An absent `prepares` means the spellbook reading: picks only.
 */
export function spellPool(doc, content) {
  const out = new Map()
  for (const caster of castingClasses(doc, content)) {
    for (const spell of classPreparedPool(doc, content, caster.classId)) out.set(spell.$id, spell)
  }
  return [...out.values()].sort(byLevel)
}

/**
 * Every spell one class could prepare: its whole printed list when it re-chooses
 * on a rest (Cleric, Druid, Paladin, Ranger), and what the character has actually
 * learned otherwise (Bard, Sorcerer, Warlock, and the Wizard's book).
 */
export function classPreparedPool(doc, content, classId) {
  const caster = castingClasses(doc, content).find((entry) => entry.classId === classId)
  if (!caster) return []
  const out = new Map()
  for (const spell of knownSpells(doc, content, caster.classId)) {
    if ((spell.level ?? 0) > 0 && onList(spell, caster)) out.set(spell.$id, spell)
  }
  if (caster.prepares === 'rest') {
    const def = content.get(classId)
    const ids = content.optionsFor({
      id: `${caster.bare}.spellpool`,
      $pack: def?.$pack,
      from: { category: 'spell', class: caster.list ?? caster.bare, level: { min: 1 } },
    })
    for (const id of ids) {
      const spell = content.optionEntity(id)
      if (spell?.kind === 'spell') out.set(spell.$id, spell)
    }
  }
  return [...out.values()].sort(byLevel)
}

/**
 * Spells a class or a picked feature grants unconditionally. They sit in the
 * spellbook like anything else but cannot be taken out, so the UI shows
 * "always prepared" instead of an unprepare control.
 */
export function alwaysPreparedSpells(doc, content) {
  const ids = new Set()
  for (const entry of doc.classes ?? []) {
    const def = content.get(entry.classId)
    for (const id of expandAlways(def?.alwaysPrepared, entry.level)) ids.add(id)
  }
  for (const picks of Object.values(doc.picks ?? {})) {
    for (const pick of picks) {
      const entity = content.optionEntity(pick)
      if (!entity?.alwaysPrepared) continue
      // A printed table grants its rows as the class level rises, so a subclass
      // needs the level of the class that owns it, not the character's total.
      for (const id of expandAlways(entity.alwaysPrepared, levelFor(doc, content, entity))) {
        ids.add(id)
      }
    }
  }

  const resolve = (id) => {
    const entity = content.get(id) ?? content.get(`srd-5.2.1:${id}`)
    return entity?.kind === 'spell' ? entity : null
  }

  const out = new Map()
  for (const id of [...ids, ...arcanumIds(doc, content)]) {
    const spell = resolve(id)
    if (spell) out.set(spell.$id, spell)
  }

  // A feat that hands over a *levelled* spell (Magic Initiate) is granting a
  // prepared spell; the same picks at level 0 are cantrips, which are known and
  // never appear on a prepared line.
  for (const node of allNodes(doc, content)) {
    if (node.apply?.to !== 'spell') continue
    for (const pick of picksOf(doc, node.id)) {
      const spell = resolve(pick)
      if (spell && (spell.level ?? 0) > 0) out.set(spell.$id, spell)
    }
  }

  return [...out.values()].sort(byLevel)
}

export { expandAlways }

export const isAlwaysPrepared = (doc, content, spellId) =>
  alwaysPreparedSpells(doc, content).some((spell) => spell.$id === spellId)

/* ── prepared spells, per class ────────────────────────────────────────────
 *
 * SRD 5.2.1, "Multiclassing → Spellcasting": "You determine what spells you can
 * prepare for each class individually, as if you were a single-classed member of
 * that class … Each spell you prepare is associated with one of your classes."
 *
 * So a prepared spell is a pair (class, spell). `doc.prepared` is a map from
 * class id to spell ids; each class carries its own printed cap, and one class
 * can never spend another's.
 */

/** Highest spell level in a printed slot table at `level`, 0 when none. */
function maxSlotOf(table, level) {
  const row = maxAtLevel(table ?? {}, level) ?? {}
  const levels = Object.entries(row).filter(([, count]) => count > 0).map(([lvl]) => Number(lvl))
  return levels.length ? Math.max(...levels) : 0
}

/** Is this spell printed on the class's list? */
const onList = (spell, caster) => (spell?.classes ?? []).includes(caster.list ?? caster.bare)

/**
 * The character's casting classes, in document order, each with its own printed
 * prepared cap and the rule that governs changing its list.
 */
export function castingClasses(doc, content) {
  const out = []
  for (const entry of doc.classes ?? []) {
    const def = content.get(entry.classId)
    // The block may come from the class (Wizard) or from the chosen subclass
    // (Eldritch Knight on a Fighter). `castingFor` owns that rule.
    const casting = castingFor(doc, entry, content)
    if (!casting) continue
    const block = casting.block
    out.push({
      classId: def.$id ?? def.id,
      bare: def.id,
      name: def.name ?? def.id,
      level: entry.level,
      // Whose spell list the picks come from. A third-caster's own class prints
      // no list at all, so the block names one (`from: wizard`).
      list: block.from ?? def.id,
      fromSubclass: casting.fromSubclass,
      progression: block.progression ?? 'full',
      // `rest` — re-choose after a Long Rest; `level` — only when a level is
      // gained; absent — spellbook, also re-chosen after a rest.
      prepares: block.prepares ?? 'book',
      // one total, straight from the table — no ability modifier (SRD 5.2.1)
      cap: Math.max(1, maxAtLevel(block.prepared ?? 0, entry.level)),
      // The highest spell level *this class* could reach at its own level. Not
      // the combined ladder: "This table might give you spell slots of a higher
      // level than the spells you prepare … if you are a level 4 Ranger / level 3
      // Sorcerer … you can't prepare any level 2 Ranger spells."
      maxSpellLevel: maxSlotOf(block.slots, entry.level),
    })
  }
  return out
}

/** Which casting class owns a spell: the first one whose list prints it. */
export function classForSpell(doc, content, spell) {
  const casters = castingClasses(doc, content)
  return (casters.find((caster) => onList(spell, caster)) ?? casters[0])?.classId ?? null
}

/** The printed "Prepared Spells" total: the sum of the per-class caps. */
export function preparedCap(doc, content) {
  return castingClasses(doc, content).reduce((n, caster) => n + caster.cap, 0)
}

/** Every class that picked this spell at one of its own nodes (usually zero or one). */
function classIdsThatPicked(doc, content, spell) {
  // Picks are stored bare (`detect_magic`) while an entity's `$id` is namespaced
  // (`srd-5.2.1:detect_magic`), and a document may carry either spelling. Compare both, the
  // way `alwaysPreparedSpells` already has to.
  const wanted = new Set([spell.$id, spell.id].filter(Boolean))
  const owners = new Set()
  for (const [nodeId, picks] of Object.entries(doc.picks ?? {})) {
    if (!(picks ?? []).some((pick) => wanted.has(pick))) continue
    const owner = ownerClassOf(content, nodeId)
    if (owner) owners.add(owner)
  }
  return [...owners]
}

const spellById = (content, id) => {
  const entity = content.get(id) ?? content.get(`srd-5.2.1:${id}`)
  return entity?.kind === 'spell' ? entity : null
}

/**
 * The list a class falls back to when the player has never chosen one: a
 * spellbook caster reads the first `cap` of its book, everybody else reads
 * everything it knows. Cantrips are not in either: they are known, not prepared.
 */
function defaultPrepared(doc, content, caster, known, arcana) {
  const mine = knownSpells(doc, content, caster.classId)
  const own = mine.filter((spell) => (spell.level ?? 0) > 0
    && !arcana.has(spell.$id) && !arcana.has(spell.id))
  return caster.prepares === 'book' ? own.slice(0, caster.cap) : own
}

/**
 * Whether a flat array was written before the pack rename — the only evidence of
 * age a document carries for this field. `migrateCharacter` deliberately leaves
 * those spellings alone (see `engine/migrate.js`), so the evidence survives.
 */
const isPreRenameSnapshot = (ids) =>
  ids.some((id) => typeof id === 'string' && id.startsWith(`${LEGACY_PACK}:`))

/**
 * `doc.prepared` as a map of class → spell ids, or null when the player has
 * never chosen. A flat array is attributed spell by spell, so an old save opens
 * with its list intact and the classes it actually belongs to.
 */
export function preparedByClass(doc, content) {
  const casters = castingClasses(doc, content)
  const raw = doc.prepared
  if (raw == null) return null
  const map = Object.fromEntries(casters.map((caster) => [caster.classId, []]))
  if (Array.isArray(raw)) {
    for (const id of raw) {
      const spell = spellById(content, id)
      if (!spell) continue
      // A flat array has no key to consult. The picks still do: if exactly one class picked
      // this spell, that is where it belongs; otherwise fall back to list membership.
      const pickOwners = classIdsThatPicked(doc, content, spell)
      const classId = pickOwners.length === 1 ? pickOwners[0] : classForSpell(doc, content, spell)
      if (!classId || !map[classId] || map[classId].includes(spell.$id)) continue
      map[classId].push(spell.$id)
    }
    // Provenance decides, not shape. An array still spelled `srd-5.1:` was
    // written before b53, by a spellbook screen that predates the leveling list
    // — so it is a snapshot, and where the picks supply a list it is a snapshot
    // of a decision the player has since replaced. A real character had sixteen
    // spells in such an array and eighteen different ones in its picks, and the
    // spellbook showed the sixteen.
    //
    // An array spelled `srd-5.2.1:` was written by a build that already had
    // picks, and means what it says: *today's* loadout, often narrower than what
    // the character knows ("the book is what you know, the loadout is what you
    // prepared"). That one is honoured.
    if (isPreRenameSnapshot(raw)) {
      const arcana = arcanumIds(doc, content)
      const known = knownSpells(doc, content)
      const picksSupply = casters.some((caster) =>
        defaultPrepared(doc, content, caster, known, arcana).length > 0)
      if (picksSupply) return null
    }
    return map
  }
  for (const [classId, ids] of Object.entries(raw)) {
    if (!map[classId]) continue
    map[classId] = (Array.isArray(ids) ? ids : []).filter((id) => spellById(content, id))
  }
  return map
}

/** The same map, with every class's default filled in, ready to be edited. */
function materialise(doc, content) {
  const existing = preparedByClass(doc, content)
  if (existing) return existing
  const arcana = arcanumIds(doc, content)
  const known = knownSpells(doc, content)
  return Object.fromEntries(castingClasses(doc, content).map((caster) => [
    caster.classId,
    defaultPrepared(doc, content, caster, known, arcana).map((spell) => spell.$id),
  ]))
}

/** Known spells the player has prepared today, from any of its classes. */
export function preparedSpells(doc, content) {
  const known = knownSpells(doc, content)
  const always = alwaysPreparedSpells(doc, content)
  const grantedIds = new Set(always.map((spell) => spell.$id))
  const alwaysIds = grantedIds
  const arcana = arcanumIds(doc, content)
  const map = preparedByClass(doc, content)
  const out = new Map()
  const add = (spell) => { if (spell && !out.has(spell.$id)) out.set(spell.$id, spell) }

  // Cantrips are never prepared or unprepared — knowing one is enough, so they
  // are readied whatever any list says.
  for (const spell of known) if ((spell.level ?? 0) === 0) add(spell)
  // A feat can hand over a levelled spell outright (Magic Initiate): it is
  // always prepared and belongs to no class's cap.
  for (const spell of known) if (grantedIds.has(spell.$id)) add(spell)

  for (const caster of castingClasses(doc, content)) {
    const ids = map?.[caster.classId]
    const list = ids == null
      ? defaultPrepared(doc, content, caster, known, arcana)
      : ids.map((id) => spellById(content, id)).filter(Boolean)
    for (const spell of list) {
      // an always-prepared spell has its own line; counting it here would put it
      // in a numbered slot the printed cap does not have room for
      if (arcana.has(spell.$id) || arcana.has(spell.id)) continue
      if (alwaysIds.has(spell.$id)) continue
      add(spell)
    }
  }
  for (const spell of always) add(spell)
  return [...out.values()].sort(byLevel)
}

/**
 * What this character can be concentrating on right now.
 *
 * Prepared, not "known": a spell you cannot cast today cannot be the thing you
 * are holding, and offering it in the picker would let the sheet claim a state
 * the rules cannot produce. Cantrips are included — several of them concentrate.
 */
export function concentrationSpells(doc, content) {
  return preparedSpells(doc, content).filter((spell) => spell.concentration === true)
}

/**
 * The prepared list, split per class: what each class counts against its cap,
 * what spills over it, and the always-prepared spells that sit beside all of it.
 */
export function preparedLevelled(doc, content) {
  const arcana = arcanumIds(doc, content)
  const known = knownSpells(doc, content)
  const map = preparedByClass(doc, content)
  const byClass = castingClasses(doc, content).map((caster) => {
    const ids = map?.[caster.classId]
    const list = ids == null
      ? defaultPrepared(doc, content, caster, known, arcana).map((spell) => spell.$id)
      : ids
    // A spell the player *chose* keeps its slot even when a subclass also
    // grants it (a sorcerer can pick Chromatic Orb at 2 and be given it at 3).
    // Hiding it here left a hole in the numbered row — "4 of 6" with two blanks —
    // which reads as "my spells are missing". The duplicate is dealt with on the
    // other side: `beyond` stops repeating anything already in this list.
    const spells = list
      .map((id) => spellById(content, id))
      .filter((spell) => spell && (spell.level ?? 0) > 0
        && !arcana.has(spell.$id) && !arcana.has(spell.id))
    return {
      classId: caster.classId,
      name: caster.name,
      cap: caster.cap,
      prepares: caster.prepares,
      spells,
      over: spells.slice(caster.cap),
    }
  })
  // Granted spells that nobody chose get a line of their own; the ones already
  // on a numbered list must not appear twice (b53's bug, from the other side).
  const listed = new Set(byClass.flatMap((entry) => entry.spells.map((spell) => spell.$id)))
  return {
    all: preparedSpells(doc, content).filter((spell) => (spell.level ?? 0) > 0),
    againstCap: byClass.flatMap((entry) => entry.spells.slice(0, entry.cap)),
    over: byClass.flatMap((entry) => entry.over),
    beyond: alwaysPreparedSpells(doc, content).filter((spell) => !listed.has(spell.$id)),
    byClass,
    cap: byClass.reduce((n, entry) => n + entry.cap, 0),
  }
}

/**
 * Add one spell to one class's list. Refuses when that class is full, when the
 * spell is not printed on its list, and when it is a cantrip.
 */
export function prepareSpell(doc, content, classId, spellId) {
  const caster = castingClasses(doc, content).find((entry) => entry.classId === classId)
  if (!caster) return { error: 'that is not one of your casting classes' }
  const spell = spellById(content, spellId)
  if (!spell) return { error: 'that is not a spell' }
  if ((spell.level ?? 0) === 0) return { error: 'cantrips are known, not prepared' }
  if (!onList(spell, caster)) return { error: `${spell.name} is not on the ${caster.name} list` }
  if ((spell.level ?? 0) > caster.maxSpellLevel) {
    return {
      error: `${caster.name} ${caster.level} reaches only level ${caster.maxSpellLevel} spells, `
        + `so ${spell.name} cannot be prepared from that class`,
    }
  }
  const map = materialise(doc, content)
  const bucket = map[classId] ?? []
  if (bucket.includes(spell.$id)) return { doc }
  if (bucket.length >= caster.cap) {
    return { error: `${caster.name} is capped at ${caster.cap} prepared spells — take one out first` }
  }
  return { doc: { ...doc, prepared: { ...map, [classId]: [...bucket, spell.$id] } } }
}

/** Take one spell off one class's list. */
export function unprepareSpell(doc, content, classId, spellId) {
  const map = materialise(doc, content)
  const bucket = (map[classId] ?? []).filter((id) => id !== spellId)
  return { ...doc, prepared: { ...map, [classId]: bucket } }
}

export function isPrepared(doc, content, spellId) {
  if (isAlwaysPrepared(doc, content, spellId)) return true
  const spell = spellById(content, spellId)
  if (!spell) return false
  // a cantrip costs no slot and is never prepared — knowing it is enough
  if ((spell.level ?? 0) === 0) return true
  return preparedSpells(doc, content).some((entry) => entry.$id === spell.$id)
}

/**
 * The highest slot level the character has, or 0 for a non-caster.
 *
 * Pact Magic counts: a Warlock 5 holds nothing but two level-3 pact slots, and
 * the whole point of those is that they cast level-3 spells (SRD 5.2.1,
 * Multiclassing → Spellcasting: "you can use the spell slots you gain from Pact
 * Magic to cast spells you have prepared from classes with the Spellcasting
 * feature" — and the reverse).
 */
export function maxSlotLevel(sheet) {
  const levels = Object.entries(sheet.spellcasting?.slots ?? {})
    .filter(([, max]) => max > 0)
    .map(([level]) => Number(level))
  const pact = sheet.spellcasting?.pact
  if (pact && pact.count > 0) levels.push(pact.level)
  return levels.length ? Math.max(...levels) : 0
}

/**
 * Whether a spell can be prepared today. Cantrips are known, never prepared, so
 * they never qualify. Anything at or below the highest slot level does — a
 * level-1 spell cast with a level-3 slot is ordinary upcasting, and a Warlock
 * whose Pact Magic is all one level depends on that.
 */
export function canPrepare(spell, sheet) {
  if ((spell?.level ?? 0) === 0) return false
  const max = maxSlotLevel(sheet)
  return max > 0 && spell.level <= max
}

/** Cantrips cost nothing; every other spell costs one slot of its own level. */
export const slotCost = (spell) => (spell.level === 0 ? 0 : spell.level)

/** { "1": 2, "2": 1 } spent so far. State: it resets on a rest. */
export function slotsSpent(doc) {
  return doc.slotsSpent ?? {}
}

/** Pools left, per spell level, as pairs so the screen can print them in order. */
export function slotsRemaining(sheet, doc) {
  const pools = sheet.spellcasting?.slots ?? {}
  const spent = slotsSpent(doc)
  return Object.keys(pools)
    .map(Number)
    .sort((a, b) => a - b)
    .map((level) => ({ level, max: pools[level] ?? 0, left: Math.max(0, (pools[level] ?? 0) - (spent[level] ?? 0)) }))
}

/**
 * Pact Magic is a pool of its own: one slot level, all slots the same size, and
 * it comes back on a Short Rest. It is never merged into `slots` — a Warlock 3
 * / Sorcerer 2 has three level-1 slots *and* two level-2 pact slots, and adding
 * them into one ladder would hand out numbers no table prints.
 */
export function pactRemaining(sheet, doc) {
  const pact = sheet.spellcasting?.pact
  if (!pact || !(pact.count > 0)) return null
  const spent = doc.pactSpent ?? 0
  return { level: pact.level, max: pact.count, left: Math.max(0, pact.count - spent) }
}

/**
 * Which pool pays for a spell. Pact Magic can pay for any prepared spell and a
 * Spellcasting slot can pay for any Warlock spell, so the only real choice is
 * which one the player wants to burn — Pact first is the helpful default,
 * because it is the cheaper resource to get back.
 */
export function choosePool(sheet, doc, level, prefer) {
  const pact = pactRemaining(sheet, doc)
  const slots = slotsRemaining(sheet, doc)
  const slot = slots.find((p) => p.level === level && p.left > 0)
  const pactOk = pact && pact.level >= level && pact.left > 0
  if (prefer === 'pact') return pactOk ? 'pact' : slot ? 'slot' : null
  if (prefer === 'slot') return slot ? 'slot' : pactOk ? 'pact' : null
  return slot ? 'slot' : pactOk ? 'pact' : null
}

/** `2d6` → a number. Injected in tests. */
export function rollDice(spec, random = Math.random) {
  const match = /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/.exec(String(spec ?? '').trim())
  if (!match) return 0
  const [, count, sides, sign, flat] = match
  let total = 0
  for (let i = 0; i < Number(count); i++) total += 1 + Math.floor(random() * Number(sides))
  if (sign) total += (sign === '-' ? -1 : 1) * Number(flat ?? 0)
  return total
}

/**
 * Cast a spell: spend the slot, roll what it does, log one undoable entry.
 *
 * Damage is recorded with its type but not applied to anyone — there are no
 * creatures to apply it to yet, and guessing a target would be worse than
 * saying so. Healing applies to the caster, which is the one target we have.
 */
export function castSpell(doc, spellId, content, sheet, { roll = rollDice, pool = null } = {}) {
  const spell = content.get(spellId)
  if (!spell || spell.kind !== 'spell') return { error: 'that is not a spell' }
  if (!isPrepared(doc, content, spell.$id)) return { error: `${spell.name} is not prepared today` }

  const cost = slotCost(spell)
  // Which pool pays. Cantrips pay nothing; everything else asks the two pools.
  const paid = cost > 0 ? choosePool(sheet, doc, cost, pool) : null
  if (cost > 0 && !paid) return { error: `no level ${cost} slots left` }

  const notes = []
  let current = doc.hp?.current ?? sheet.hpMax
  const before = current

  if (spell.damage?.dice) {
    const amount = roll(spell.damage.dice)
    notes.push(`${amount} ${spell.damage.type ?? ''} damage`.trim())
  }
  if (spell.heal?.dice) {
    const bonus = spell.heal.addModifier ? (sheet.spellcasting?.mod ?? 0) : 0
    const amount = roll(spell.heal.dice) + bonus
    current = Math.min(sheet.hpMax, before + amount)
    notes.push(`healed ${current - before}`)
  }

  const slots = { ...slotsSpent(doc) }
  if (paid === 'slot') slots[cost] = (slots[cost] ?? 0) + 1
  const pactSpent = (doc.pactSpent ?? 0) + (paid === 'pact' ? 1 : 0)

  const target = spell.range ? ` · ${spell.range}` : ''
  return {
    doc: {
      ...doc,
      hp: { current },
      slotsSpent: slots,
      ...(pactSpent ? { pactSpent } : {}),
      log: [...(doc.log ?? []), {
        at: new Date().toISOString(),
        kind: 'cast',
        text: `cast ${spell.name}${notes.length ? ` — ${notes.join(', ')}` : ''}` +
          `${target}${paid === 'pact' ? ' · pact' : ''}`,
        revert: { hp: before, spellId: spell.$id, slot: paid === 'slot' ? cost : null, pact: paid === 'pact' ? 1 : 0 },
      }],
    },
  }
}
