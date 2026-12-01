/**
 * Changing a character's ruleset pack.
 *
 * A character belongs to one pack (b72). That is what makes copying a file safe: two packs cannot
 * reach into each other, so a pack's own subclass cannot be silently served by the SRD's. The cost
 * is that a character built under one pack cannot simply be pointed at another — everything it
 * picked was picked from the pack it names.
 *
 * So this is a *removal*, and it says so. There is no migration here on purpose: a 2024 Fighter and
 * an SRD Fighter are different class tables, and inventing a mapping between them would be writing
 * rules the book does not print. What survives is what the target pack can also answer for; what
 * does not is dropped, and the node that asked the question is left open again rather than
 * half-filled.
 *
 * Two rules this file exists to keep:
 *
 *   1. **the preview is the operation.** `swapPack` both counts and computes, so the number in the
 *      confirmation sentence cannot disagree with what the confirm does;
 *   2. **nothing is written until the caller commits.** The document that goes in is not touched.
 */

import { allNodes, prunePicks } from './choices.js'
import { derive } from './derive.js'

/** The packs a character of this ruleset may be pointed at, in load order. */
export function packsFor(character, content) {
  const current = content.packs.find((pack) => pack.id === character.pack) ?? content.packs[0]
  const ruleset = current?.ruleset ?? null
  return content.packs.filter((pack) => pack.ruleset === ruleset)
}

/**
 * Would this swap be legal at all?
 *
 * The ruleset has to match: a 5.1 pack rewrites the class tables themselves, so that is a
 * conversion, not a dropdown. And every pack the target requires has to be installed, or the
 * target cannot answer for its own content.
 */
export function swapRefusal(character, content, targetPack) {
  const target = content.packs.find((pack) => pack.id === targetPack)
  if (!target) return `there is no pack called '${targetPack}'`

  const current = content.packs.find((pack) => pack.id === character.pack) ?? content.packs[0]
  if (current && target.ruleset !== current.ruleset) {
    return `${target.name} is a ${target.ruleset} pack and this character is ${current.ruleset} — `
      + 'that is a conversion, not a change of ruleset'
  }

  const missing = (target.requires ?? []).filter(
    (id) => !content.packs.some((pack) => pack.id === id),
  )
  if (missing.length) return `${target.name} needs ${missing.join(', ')}, which is not installed`
  return null
}

const spellIdsOf = (prepared) => {
  if (Array.isArray(prepared)) return prepared
  if (prepared && typeof prepared === 'object') return Object.values(prepared).flat()
  return []
}

/** Drop the spell ids the target cannot resolve, keeping the shape the document used. */
function pruneSpells(character, view) {
  let dropped = 0
  const keep = (id) => {
    if (view.get(id)) return true
    dropped += 1
    return false
  }

  const prepared = character.prepared
  let nextPrepared = prepared
  if (Array.isArray(prepared)) {
    nextPrepared = prepared.filter(keep)
  } else if (prepared && typeof prepared === 'object') {
    nextPrepared = {}
    for (const [classId, ids] of Object.entries(prepared)) {
      if (!Array.isArray(ids)) continue
      nextPrepared[classId] = ids.filter(keep)
    }
  }
  return { prepared: nextPrepared, dropped }
}

/** Inventory rows: a pack item the target cannot resolve goes; a `custom:` row is the document's. */
function pruneItems(character, view) {
  const items = Array.isArray(character.items) ? character.items : []
  const kept = []
  const dropped = new Set()
  for (const row of items) {
    const itemId = String(row?.itemId ?? '')
    // A custom item lives on the document (`custom:<slug>`), so no pack can fail to answer for it.
    if (!itemId || itemId.startsWith('custom:')) {
      kept.push(row)
      continue
    }
    if (view.get(itemId)) {
      kept.push(row)
      continue
    }
    if (row?.uid) dropped.add(row.uid)
  }

  const equipped = { ...(character.equipped ?? {}) }
  for (const [slot, uid] of Object.entries(equipped)) {
    if (dropped.has(uid)) delete equipped[slot]
  }

  return {
    items: kept,
    equipped,
    dropped: items.length - kept.length,
  }
}

/**
 * The swap, counted and computed in one pass.
 *
 * Returns `{ error }` when it should not happen, otherwise `{ character, removed, total }` where
 * `character` is the document *after* the swap and `removed` says what went. The caller decides
 * whether to write it — and the sentence it shows the player is built from these numbers.
 */
export function swapPack(character, content, targetPack) {
  const refusal = swapRefusal(character, content, targetPack)
  if (refusal) return { error: refusal }
  if (character.pack === targetPack) return { character, removed: emptyCount(), total: 0 }

  const from = { ...character, pack: targetPack }
  const view = typeof content.scoped === 'function' ? content.scoped(targetPack) : content

  // 1. Nodes the target no longer grants. `prunePicks` is the same pass a load runs, so a dropped
  //    choice is re-opened by the runner rather than left half-filled — there is nothing to keep.
  const beforePicks = Object.keys(from.picks ?? {}).length
  let next = prunePicks(from, content)
  const nodesGone = beforePicks - Object.keys(next.picks ?? {}).length

  // 2. Values that named an entity the target cannot answer for.
  //
  //    Only three shapes qualify: a `from` list of entities, a `from: { category }` naming an
  //    entity kind, and nothing else. A *built-in* vocabulary (`ability`, `skill`) holds words the
  //    engine owns, not entity ids — `view.get('con')` is undefined and dropping it would delete
  //    every ability score the character has. An `either` branch's picks are option ids, so they
  //    are left alone too.
  const BUILT_IN = new Set(['ability', 'skill'])
  const nodes = allNodes(next, content)
  const valuesGone = new Map()
  const picks = {}
  for (const [nodeId, values] of Object.entries(next.picks ?? {})) {
    const node = nodes.find((candidate) => candidate.id === nodeId)
    if (!node?.from || !Array.isArray(values) || BUILT_IN.has(node.from.category)) {
      picks[nodeId] = values
      continue
    }
    const kept = values.filter((value) => {
      if (view.get(value)) return true
      valuesGone.set(node, (valuesGone.get(node) ?? 0) + 1)
      return false
    })
    if (kept.length) picks[nodeId] = kept
  }
  next = { ...next, picks }

  // 3. Spells and items the target cannot name.
  const spells = pruneSpells(next, view)
  const items = pruneItems(next, view)
  next = { ...next, prepared: spells.prepared, items: items.items, equipped: items.equipped }

  // 4. Current hit points follow the new maximum down, and never up: levelling up raises the
  //    maximum (b84), but a swap is not a heal and pools are not returns.
  const sheet = derive(next, content)
  const current = Number(next.hp?.current)
  if (Number.isFinite(current) && current > sheet.hpMax) {
    next = { ...next, hp: { ...(next.hp ?? {}), current: sheet.hpMax } }
  }

  // A dropped subclass is worth saying out loud in the sentence: it is the largest single thing a
  // swap can take, and leaving the character on "choose a subclass" is a state the leveling tab
  // already knows how to ask about.
  const subclassGone = (doc) => Object.keys(doc.picks ?? {}).some((nodeId) => /\.subclass$/.test(nodeId))

  const removed = {
    picks: nodesGone + [...valuesGone.values()].reduce((a, b) => a + b, 0),
    spells: spells.dropped,
    items: items.dropped,
    subclass: subclassGone(character) && !subclassGone(next) ? 1 : 0,
  }
  const total = removed.picks + removed.spells + removed.items

  return { character: next, removed, total }
}

function emptyCount() {
  return { picks: 0, spells: 0, items: 0, subclass: 0 }
}
