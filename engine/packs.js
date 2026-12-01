/**
 * Pack loader.
 *
 * Takes an already-read set of files (so it runs unchanged in Node and in the
 * browser) and returns an immutable Content registry.
 *
 * Responsibilities, in order:
 *   1. group files by pack, read + validate manifests
 *   2. order packs by `requires`, then `loadPriority`, then id
 *   3. parse content YAML, namespace ids as `pack:entity`
 *   4. reject non-allowlisted provenance (§9)
 *   5. register entities, later pack wins for a matching namespaced id,
 *      whole-entity replacement only (§6.1)
 *   6. build the global flat choice-node index and reject duplicate node ids
 *      (node ids are NOT namespaced — §6.2 says they are permanent API and
 *      `picks` is keyed by them, so a pack rename must not orphan saves)
 *   7. normalize `requires` sugar into explicit node references
 */

import { parse as parseYaml } from './yaml.js'
import {
  BUILTIN_CATEGORIES, CASTING_PROGRESSIONS, ContentError, ENTITY_FIELDS, ENVELOPE_FIELDS, NODE_KINDS, PRIVATE_SOURCES, RARITIES, SOURCE_ALLOWLIST, RULESETS,
} from './schema.js'

/**
 * Entity ids that were renamed, and what a save holding the old one resolves to.
 *
 * b61: `dev/gen-spells.py` reads a spell's name backwards off the line above its
 * stat block, and `into` was missing from its list of joiners, so `Meld into
 * Stone` was cut down to `Stone` — wrong title, wrong id, shipped since the
 * spells landed. The id is now `meld_into_stone`; a character that prepared
 * `stone` keeps resolving, because the sheet asks `content.get` for it.
 */
const RENAMED = new Map([
  ['stone', 'meld_into_stone'],
  // Two ids carried one printed item until b91: the hand-written `flametongue` on the
  // longsword, and a generated `flame_tongue` from the A–Z chapter with no base weapon. The
  // generated id wins because it is the book's name; the old one still resolves.
  ['flametongue', 'flame_tongue'],
])

/** `pack:entity` -> `pack:new`, or `entity` -> `new`; null when nothing moved. */
function renamed(ref) {
  const at = ref.lastIndexOf(':')
  const head = at === -1 ? '' : ref.slice(0, at + 1)
  const to = RENAMED.get(at === -1 ? ref : ref.slice(at + 1))
  return to ? `${head}${to}` : null
}

/**
 * The spellings a save may hold for `ref` that are not `ref`: the pack namespace
 * moved at b53 (`srd-5.1:` -> `srd-5.2.1:`) and one entity id was wrong until
 * b61. Both are the same bargain — one entity, one name, and the old spellings
 * keep resolving — so they are one list rather than two special cases in `get`.
 */
function olderSpellings(ref) {
  const rebased = ref.startsWith('srd-5.1:') ? `srd-5.2.1:${ref.slice('srd-5.1:'.length)}` : ref
  const out = rebased === ref ? [] : [rebased]
  for (const candidate of [ref, rebased]) {
    const moved = renamed(candidate)
    if (moved && !out.includes(moved)) out.push(moved)
  }
  return out
}

export function buildContent(files) {
  const packFiles = groupByPack(files)
  const manifests = new Map()

  for (const [packId, entries] of packFiles) {
    const manifestFile = entries.find((e) => e.path === 'manifest.json')
    if (!manifestFile) throw new ContentError(`pack '${packId}' has no manifest.json`)
    manifests.set(packId, readManifest(packId, manifestFile.text))
  }

  const order = sortPacks(manifests)
  const registry = new Map()   // 'pack:entity' -> entity
  const warnings = []          // content problems that are not fatal: see ENTITY_FIELDS
  const nodeIndex = new Map()  // 'node.id'      -> node (with $pack, $def)

  for (const packId of order) {
    const entries = packFiles.get(packId)
    for (const entry of entries) {
      if (!entry.path.endsWith('.yaml') && !entry.path.endsWith('.yml')) continue
      const where = `${packId}/${entry.path}`
      let doc
      try {
        doc = parseYaml(entry.text, { source: where })
      } catch (err) {
        throw new ContentError(err.message, where)
      }
      if (doc === null) continue
      const entities = Array.isArray(doc) ? doc : [doc]
      for (const raw of entities) {
        const entity = validateEntity(raw, packId, where)
        for (const unknown of unknownFields(entity)) {
          warnings.push(`${entity.id} (${entity.kind}) declares '${unknown}', which this `
            + `version does not read — spelling? 'x_${unknown}' if it is deliberate (${where})`)
        }
        const key = `${packId}:${entity.id}`
        registry.set(key, entity) // later pack wins, whole-entity replacement
      }
    }
  }

  const packs = order.map((id, index) => ({ ...manifests.get(id), $order: index }))

  // A magic sword is a mundane sword plus a difference, so an entity may be
  // declared as `extends: longsword`. Merge once, here, so nothing downstream
  // ever sees a half-entity — and so a template's `mastery` is inherited rather
  // than restated on every variant.
  resolveInheritance(registry, indexByBareId(registry, manifests, order))

  // Indexed again *after* the merge: the merge replaces every entity with a new
  // object, so an index built before it would answer `get('club')` with the
  // pre-merge stub — every field the club declares, and not one it inherits.
  // Namespaced lookups read the registry directly and were correct all along,
  // which is what hid this.
  const byBareId = indexByBareId(registry, manifests, order)

  for (const entity of registry.values()) {
    if (entity.kind !== 'class' && entity.kind !== 'subclass') continue
    indexNodes(entity, nodeIndex, registry)
  }

  const resolveRef = (ref, fromPack) => {
    if (typeof ref !== 'string' || !ref) return undefined
    if (ref.includes(':')) return registry.get(ref)
    if (fromPack) {
      const local = registry.get(`${fromPack}:${ref}`)
      if (local) return local
    }
    const candidates = byBareId.get(ref)
    if (!candidates || candidates.length === 0) return undefined
    return candidates[candidates.length - 1] // highest pack priority wins
  }

  // Value-level checks need the finished registry *and* a resolver: "does this feat resolve" is a
  // question only a complete set of packs can answer. One pass over every entity, after the merge,
  // so an inherited `feat:` is checked as the entity that ships it.
  for (const entity of registry.values()) {
    problemsInValues(entity, registry, resolveRef).forEach((problem) => warnings.push(problem))
    problemsInFrom(entity).forEach((problem) => warnings.push(problem))
  }

  for (const entity of registry.values()) {
    if (entity.kind !== 'class' && entity.kind !== 'subclass') continue
    normalizeRequires(entity, nodeIndex)
  }

  validateNodeReferences(nodeIndex, registry, resolveRef, byKindMap(registry))

  return makeContent({ registry, nodeIndex, packs, byBareId, resolveRef, warnings })
}

// ------------------------------------------------------------------ manifests

function groupByPack(files) {
  const out = new Map()
  for (const file of files) {
    const parts = file.path.split('/')
    if (parts.length < 2) throw new ContentError(`file '${file.path}' is not inside a pack directory`)
    const packId = parts[0]
    if (!out.has(packId)) out.set(packId, [])
    out.get(packId).push({ path: parts.slice(1).join('/'), text: file.text })
  }
  return out
}

function readManifest(packId, text) {
  let m
  try {
    m = JSON.parse(text)
  } catch (err) {
    throw new ContentError(`pack '${packId}' manifest.json is not valid JSON: ${err.message}`)
  }
  for (const key of ['id', 'name', 'version', 'ruleset', 'license', 'requires', 'loadPriority']) {
    if (m[key] === undefined) throw new ContentError(`pack '${packId}' manifest is missing '${key}'`)
  }
  if (m.id !== packId) {
    throw new ContentError(`pack '${packId}' manifest declares id '${m.id}'; the directory name is the id`)
  }
  if (!RULESETS.includes(m.ruleset)) {
    throw new ContentError(`pack '${packId}' ruleset must be one of ${RULESETS.join(', ')}; got '${m.ruleset}'`)
  }
  if (!Array.isArray(m.requires)) throw new ContentError(`pack '${packId}' requires must be an array`)
  return m
}

function sortPacks(manifests) {
  const ids = [...manifests.keys()]
  const resolved = []
  const state = new Map() // id -> 'visiting' | 'done'

  const visit = (id, trail) => {
    if (state.get(id) === 'done') return
    if (state.get(id) === 'visiting') {
      throw new ContentError(`pack cycle: ${[...trail, id].join(' -> ')}`)
    }
    const m = manifests.get(id)
    if (!m) throw new ContentError(`pack '${trail[trail.length - 1] ?? '?'}' requires missing pack '${id}'`)
    state.set(id, 'visiting')
    for (const dep of m.requires) visit(dep, [...trail, id])
    state.set(id, 'done')
    resolved.push(id)
  }

  // Deterministic: alphabetical entry, then dependency order, then priority.
  for (const id of ids.slice().sort()) visit(id, [])

  const rank = new Map(resolved.map((id, i) => [id, i]))
  return ids.slice().sort((a, b) => {
    const ma = manifests.get(a)
    const mb = manifests.get(b)
    if (ma.loadPriority !== mb.loadPriority) return ma.loadPriority - mb.loadPriority
    return rank.get(a) - rank.get(b) || a.localeCompare(b)
  })
}

// -------------------------------------------------------------------- entities

function validateEntity(raw, packId, where) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ContentError('content file must contain a YAML mapping', where)
  }
  if (typeof raw.id !== 'string' || !raw.id) throw new ContentError('entity is missing a string id', where)
  if (raw.id.includes(':')) {
    throw new ContentError(`entity id '${raw.id}' must not be namespaced; the loader adds the pack prefix`, where)
  }
  if (typeof raw.kind !== 'string' || !raw.kind) throw new ContentError(`entity '${raw.id}' is missing kind`, where)

  // `private` is a person's own shelf, not a distribution claim: any licence string
  // (or none) is allowed, and nothing that carries it is ever staged. It skips the
  // **licence lookup and nothing else** — an earlier version returned here, which also
  // skipped `$id`, so every private entity landed in the registry as `pack:undefined`
  // and the second one in a file replaced the first.
  const isPrivate = PRIVATE_SOURCES.has(raw.source)

  // Two fields a 2024 magic item needs and the pack had no home for. Both are refused
  // at load rather than carried as unreadable labels: rarity is a closed vocabulary, and
  // a charge count is a positive whole number (how it comes back is prose, because
  // "1d3 at dawn" and "1 at dawn" are the same field with different arithmetic).
  // `actions:` is how a feature puts its named options on the hotbar, and it is validated here
  // because a malformed entry renders as a row with no name — a content bug with no visible cause.
  if (raw.actions !== undefined) {
    if (!Array.isArray(raw.actions)) {
      throw new ContentError(`entity '${raw.id}' declares actions, which must be a list`, where)
    }
    raw.actions.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new ContentError(`entity '${raw.id}' action ${index + 1} must be a mapping`, where)
      }
      if (typeof entry.name !== 'string' || !entry.name.trim()) {
        throw new ContentError(`entity '${raw.id}' action ${index + 1} needs a non-empty name`, where)
      }
    })
  }

  if (raw.rarity !== undefined) {
    const rarity = String(raw.rarity).toLowerCase()
    if (!RARITIES.includes(rarity)) {
      throw new ContentError(
        `entity '${raw.id}' declares rarity '${raw.rarity}'; expected ${RARITIES.join(', ')}`, where)
    }
  }
  if (raw.charges !== undefined) {
    const max = Number(raw.charges?.max)
    if (!Number.isInteger(max) || max < 1) {
      throw new ContentError(
        `entity '${raw.id}' charges.max must be a positive whole number; got '${raw.charges?.max}'`, where)
    }
    if (raw.charges.regain !== undefined && typeof raw.charges.regain !== 'string') {
      throw new ContentError(`entity '${raw.id}' charges.regain must be prose`, where)
    }
  }

  const allowedLicenses = isPrivate ? null : SOURCE_ALLOWLIST[raw.source]
  if (!isPrivate && !allowedLicenses) {
    throw new ContentError(
      `provenance rejected: entity '${raw.id}' declares source '${raw.source}'; ` +
        `allowlist is ${Object.keys(SOURCE_ALLOWLIST).join(', ')}`,
      where,
    )
  }
  if (!isPrivate && !allowedLicenses.includes(raw.license)) {
    throw new ContentError(
      `provenance rejected: entity '${raw.id}' declares license '${raw.license}' ` +
        `but source '${raw.source}' only allows ${allowedLicenses.join(', ')}`,
      where,
    )
  }

  // A `casting` block is read by the spell pipeline, and every unknown value in it
  // used to be read as `full` — so a typo bought full-caster slots instead of an
  // error. It is refused here, at load, where a pack author is still watching.
  if (raw.casting !== undefined) {
    if (!raw.casting || typeof raw.casting !== 'object' || Array.isArray(raw.casting)) {
      throw new ContentError(`casting on '${raw.id}' must be a mapping`, where)
    }
    const progression = raw.casting.progression ?? 'full'
    if (!CASTING_PROGRESSIONS.includes(progression)) {
      throw new ContentError(
        `casting.progression on '${raw.id}' must be one of ${CASTING_PROGRESSIONS.join(', ')}; ` +
          `got '${progression}'`,
        where,
      )
    }
  }

  // Unknown fields are preserved (§3.10): spread the raw object, add bookkeeping.
  return { ...raw, $pack: packId, $id: `${packId}:${raw.id}`, $where: where }
}

/**
 * Keys an entity carries that its kind does not declare.
 *
 * `$`-prefixed keys are the loader's bookkeeping, and `x-`/`x_` is a pack saying "this is
 * an extension, not a typo". Everything else is a warning: the value is kept either way,
 * because a field a future version reads must not be deleted by today's version.
 */
function unknownFields(entity) {
  const known = new Set([...(ENTITY_FIELDS[entity.kind] ?? []), ...ENVELOPE_FIELDS])
  return Object.keys(entity).filter((key) =>
    !key.startsWith('$') && !key.startsWith('x-') && !key.startsWith('x_') && !known.has(key))
}

/**
 * Values that are *references*, checked against what the pack actually contains.
 *
 * A field spelled correctly can still hold a word that means nothing. Two of them were in the
 * operator's own first pack: `feat: feat_tough` (the SRD's feat id is `toughness`, and b83 removed
 * it with the 5.1 relics) and `proficiencies.tools: ["Carpenter's Tools"]` (tool ids are
 * `carpenters_tools`). Both loaded clean and did nothing — which is the worst possible outcome for
 * someone with no engine knowledge, because the silence looks like a rules bug.
 *
 * These are warnings, not refusals, for the same reason as the field check: a pack that names
 * something a later version will know must still load. The check runs after the whole registry
 * exists, so it can answer "does this resolve" rather than guess.
 */
function problemsInValues(entity, registry, resolveRef) {
  const out = []
  // The loader's resolver answers with an entity for a namespaced id and with a *list* of
  // candidates for a bare one (highest pack priority last) — `resolve('x')` on an unknown name
  // gives `undefined`, on a known one an array. Normalise once so every check below reads the same
  // shape.
  const pick = (ref, kind = null) => {
    const found = resolveRef(ref, entity.$pack)
    // Two shapes from one resolver: a namespaced or same-pack id answers with an entity, a bare id
    // with the list of every candidate. And a kind, when asked for, is strict — `shield` is a spell
    // *and* an item, `draconic` is a subclass whose namespaced id shadows nothing, and a caller that
    // asked for a spell must not be handed the armour because it happened to sort last.
    const candidates = (Array.isArray(found) ? found : [found]).filter(Boolean)
    if (!kind) return candidates[candidates.length - 1]
    return candidates.filter((entry) => entry.kind === kind).pop()
  }
  const looksLikeDisplayName = (value) =>
    typeof value === 'string' && /[A-Z' ]/.test(value) && !value.includes('/')

  // `background.feat` names a feat the background grants.
  if (entity.kind === 'background' && typeof entity.feat === 'string') {
    if (!pick(entity.feat, 'feat')) {
      out.push(`${entity.id} (background) grants feat '${entity.feat}', which no pack defines`)
    }
  }

  // `alwaysPrepared` names spells by id, at level thresholds. A typo here is the quietest failure
  // in a pack: the subclass loads, the row is simply never printed, and the porter has nothing to
  // look at. Oath of Glory shipped `yolandes_regal_presence` this way.
  for (const [threshold, ids] of Object.entries(entity.alwaysPrepared ?? {})) {
    for (const id of Array.isArray(ids) ? ids : [ids]) {
      const spell = pick(id, 'spell')
      if (!spell || spell.kind !== 'spell') {
        out.push(`${entity.id} (${entity.kind}) always prepares '${id}' at level ${threshold}, `
          + 'which is not a spell any pack defines')
      }
    }
  }

  // `kind: list` is a named group of ids — a subclass's expanded spell list, a cantrip bundle.
  // An item that resolves to nothing makes the list shorter without saying so.
  if (entity.kind === 'list') {
    const items = entity.items ?? []
    // A list of *vocabulary* — the Acolyte's languages, a set of damage types — has no entities
    // behind it and is not a mistake, and `shield` names a spell *and* an item. So the question
    // asked is not "does this resolve" but "is this a spell list at all": if any item is a spell,
    // this is one, and an item that is not a spell shortens it silently.
    const asSpells = items.map((id) => pick(id, 'spell'))
    if (asSpells.some(Boolean)) {
      items.forEach((id, index) => {
        if (!asSpells[index]) {
          out.push(`${entity.id} (list) contains '${id}', which is not a spell any pack defines`)
        }
      })
    }
  }

  // Proficiency entries are ids. A display name here adds training nobody can match, and the
  // sheet prints it verbatim — which is how "Carpenter's Tools" reads as a valid proficiency.
  for (const kind of Object.keys(entity.effects?.proficiencies ?? {})) {
    for (const value of entity.effects.proficiencies[kind] ?? []) {
      if (!looksLikeDisplayName(value)) continue
      out.push(`${entity.id} (${entity.kind}) lists '${value}' as a ${kind} proficiency — `
        + 'proficiencies are ids (lowercase, underscored), so this matches nothing')
    }
  }
  return out
}

/** Bare-id lookup, ordered by pack priority so the last pack wins (§6.1). */
function indexByBareId(registry, manifests, order) {
  const map = new Map()
  for (const packId of order) {
    for (const entity of registry.values()) {
      if (entity.$pack !== packId) continue
      if (!map.has(entity.id)) map.set(entity.id, [])
      map.get(entity.id).push(entity)
    }
  }
  return map
}

/**
 * Resolve `extends:` templates.
 *
 * The base may live in the same pack or in any earlier one, and chains are
 * allowed (a `+2 sword` on top of a `+1 sword`). Deep merge, one level at a
 * time: mappings merge, lists and scalars are replaced by the child, because a
 * weapon's `damage` or `properties` is a whole statement, not a patch.
 */
function resolveInheritance(registry, byBareId) {
  const merged = new Map()
  const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

  const deepMerge = (base, over) => {
    const out = { ...base }
    for (const [key, value] of Object.entries(over)) {
      out[key] = isPlain(value) && isPlain(base[key]) ? deepMerge(base[key], value) : value
    }
    return out
  }

  const parentOf = (entity) => {
    const base = entity.extends
    if (typeof base !== 'string' || !base) return undefined
    if (base.includes(':')) return registry.get(base)
    const local = registry.get(`${entity.$pack}:${base}`)
    if (local) return local
    const candidates = byBareId.get(base)
    return candidates?.[candidates.length - 1]
  }

  const resolve = (entity, trail) => {
    if (merged.has(entity.$id)) return merged.get(entity.$id)
    const parent = parentOf(entity)
    if (!parent) {
      if (entity.extends) {
        throw new ContentError(`entity '${entity.id}' extends unknown template '${entity.extends}'`, entity.$where)
      }
      merged.set(entity.$id, entity)
      return entity
    }
    if (trail.includes(entity.$id)) {
      throw new ContentError(`'extends' cycle: ${[...trail, entity.$id].join(' -> ')}`, entity.$where)
    }
    const base = resolve(parent, [...trail, entity.$id])
    const out = {
      ...deepMerge(base, entity),
      $pack: entity.$pack,
      $id: entity.$id,
      $where: entity.$where,
      $base: base.$id,
    }
    merged.set(entity.$id, out)
    return out
  }

  for (const entity of [...registry.values()]) resolve(entity, [])
  for (const [key, entity] of merged) registry.set(key, entity)
}

/**
 * Index choice nodes into one global flat namespace.
 *
 * A node id is the save-file key, so it must be globally unique and must not
 * carry a pack prefix. Two surviving definitions of the same node id mean two
 * packs disagree about what `picks['x']` means — that is a load error.
 */
function indexNodes(entity, nodeIndex, registry) {
  const levels = entity.levels ?? []
  if (!Array.isArray(levels)) {
    throw new ContentError(`entity '${entity.$id}' levels must be an array`, entity.$where)
  }

  const byLevel = new Map()
  for (const entry of levels) {
    if (!entry || typeof entry.level !== 'number') {
      throw new ContentError(`entity '${entity.$id}' has a level entry without a numeric level`, entity.$where)
    }
    const nodes = entry.nodes ?? []
    if (!Array.isArray(nodes)) {
      throw new ContentError(`entity '${entity.$id}' level ${entry.level} nodes must be an array`, entity.$where)
    }
    byLevel.set(entry.level, nodes.map((n) => annotateNode(n, entity, entry.level, nodeIndex)))
  }
  entity.$levelMap = byLevel
}

function annotateNode(node, entity, level, nodeIndex) {
  if (!node || typeof node.id !== 'string' || !node.id) {
    throw new ContentError(`entity '${entity.$id}' level ${level} has a node without an id`, entity.$where)
  }
  if (!NODE_KINDS.includes(node.kind)) {
    throw new ContentError(
      `node '${node.id}' has unknown kind '${node.kind}'; expected ${NODE_KINDS.join(', ')}`,
      entity.$where,
    )
  }

  const annotated = { ...node, $pack: entity.$pack, $def: entity.$id, $level: level }

  if (node.kind === 'either') {
    if (!Array.isArray(node.options) || node.options.length < 2) {
      throw new ContentError(`either node '${node.id}' needs at least two options`, entity.$where)
    }
    const seen = new Set()
    annotated.options = node.options.map((opt) => {
      if (!opt || typeof opt.id !== 'string' || !opt.id) {
        throw new ContentError(`either node '${node.id}' has an option without an id`, entity.$where)
      }
      if (opt.id.includes('/')) {
        throw new ContentError(`either option id '${opt.id}' must not contain '/'; it is a save-file key segment`)
      }
      if (seen.has(opt.id)) throw new ContentError(`either node '${node.id}' repeats option '${opt.id}'`)
      seen.add(opt.id)
      if (!opt.node || typeof opt.node.kind !== 'string') {
        throw new ContentError(`either option '${node.id}/${opt.id}' must carry a nested node`, entity.$where)
      }
      if (!NODE_KINDS.includes(opt.node.kind)) {
        throw new ContentError(`either option '${node.id}/${opt.id}' has unknown kind '${opt.node.kind}'`)
      }
      if (opt.node.kind === 'either') {
        throw new ContentError(
          `either option '${node.id}/${opt.id}' nests another 'either'; ` +
            `use one level of either and put the branch inside a choice`,
        )
      }
      if (opt.label != null && typeof opt.label !== 'string') {
        throw new ContentError(`either option '${node.id}/${opt.id}' has a non-string label`, entity.$where)
      }
      return {
        id: opt.id,
        label: opt.label ?? null,
        node: { ...opt.node, label: opt.node.label ?? opt.label ?? null, $pack: entity.$pack, $def: entity.$id, $level: level },
      }
    })
  }

  if (nodeIndex.has(node.id)) {
    const other = nodeIndex.get(node.id)
    throw new ContentError(
      `duplicate choice node id '${node.id}' defined in '${other.$def}' and '${entity.$id}'; ` +
        'node ids are the save-file keys and must be globally unique. ' +
        'If this pack carries an older edition of the same class, the year goes on the class ' +
        "id and on every node id ('fighter2014', 'fighter2014.l1.skills') — see " +
        'REF-PACK-FORMAT §6.1',
      entity.$where,
    )
  }
  nodeIndex.set(node.id, annotated)
  return annotated
}

/**
 * `requires: { subclass: battlemaster }` is sugar. Resolve it to an explicit
 * `{ node, has }` pair so runtime evaluation has exactly one code path.
 */
function normalizeRequires(entity, nodeIndex) {
  for (const [level, nodes] of entity.$levelMap) {
    for (const node of nodes) {
      if (!node.requires) continue
      if (typeof node.requires.node === 'string' && typeof node.requires.has === 'string') continue
      if (typeof node.requires.level === 'number') continue
      if (node.requires.anyAbility) continue

      const keys = Object.keys(node.requires)
      if (keys.length !== 1) {
        throw new ContentError(
          `node '${node.id}' has an unrecognized requires clause; use '{ node: <id>, has: <option> }' ` +
            `or the shorthand '{ subclass: <option> }'`,
          entity.$where,
        )
      }
      const [key, value] = [keys[0], node.requires[keys[0]]]
      const target = [...entity.$levelMap.values()].flat().find((n) => n.kind === key)
      if (!target) {
        throw new ContentError(
          `node '${node.id}' requires a '${key}' but '${entity.$id}' declares no '${key}' node`,
          entity.$where,
        )
      }
      node.requires = { node: target.id, has: value }
      void level
    }
  }
  void nodeIndex
}

// --------------------------------------------------------------------- content

function byKindMap(registry) {
  const map = new Map()
  for (const entity of registry.values()) {
    if (!map.has(entity.kind)) map.set(entity.kind, [])
    map.get(entity.kind).push(entity)
  }
  return map
}

/**
 * Every authoring pointer must resolve at load time — there is no agent in the
 * loop to debug content later (§10.6).
 */
function validateNodeReferences(nodeIndex, registry, resolveRef, kinds) {
  for (const node of nodeIndex.values()) {
    if (typeof node.ref === 'string') {
      if (!resolveRef(node.ref, node.$pack)) {
        throw new ContentError(
          `node '${node.id}' references ref '${node.ref}' which no pack defines`,
          node.$def,
        )
      }
    }

    if (node.from === undefined) continue
    if (typeof node.from === 'string') {
      const list = resolveRef(node.from, node.$pack)
      if (!list) {
        throw new ContentError(
          `node '${node.id}' takes its options from list '${node.from}', which no pack defines`,
          node.$def,
        )
      }
      if (!Array.isArray(list.items)) {
        throw new ContentError(`list '${list.$id}' has no items array`, list.$where)
      }
      // List items may be entity refs or plain literal option ids (a vocabulary
      // the author invented). Only categories are required to be entity-backed.
      continue
    }

    if (typeof node.from === 'object' && typeof node.from.category === 'string') {
      const category = node.from.category
      if (BUILTIN_CATEGORIES[category]) continue
      const entities = kinds.get(category) ?? []
      if (entities.length === 0) {
        throw new ContentError(
          `node '${node.id}' takes options from category '${category}', which has no entities`,
          node.$def,
        )
      }
      continue
    }

    throw new ContentError(`node '${node.id}' has a malformed 'from' clause`, node.$def)
  }
}

/**
 * Optional narrowing on a `from` clause, so a level-1 slot only offers level-1
 * spells. `level` is the only filter today; `max`/`min`/`exact` cover every
 * list the content needs.
 */
/**
 * Whether an entity should be offered. `deprecated` marks content that is kept
 * only so existing saves keep resolving — a 5.1 subclass that the printed rules
 * no longer contain, or a species name the current book replaced.
 */
const isVisible = (entity) => entity.deprecated !== true

/**
 * Every key `matchesFilter` reads, and nothing else.
 *
 * A key that is not here is *ignored* — `from: { category: weapon, rarity: none }` written
 * against a version that has no `rarity` filter offers every weapon in the pack and says
 * nothing, which reads exactly like a filter that worked. So the loader names it instead: a
 * silent no-op is the one failure a pack author cannot debug from the outside.
 */
const FROM_KEYS = new Set([
  'category', 'of', 'exclude',           // handled by categoryFrom / §6.3, not matchesFilter
  'class', 'type', 'weaponClass', 'featCategory', 'level', 'rarity',
])

/** Every node an entity declares, including the ones nested under `either` options. */
function eachNode(entity, visit) {
  const queue = [...(entity.nodes ?? [])]
  for (const level of entity.levels ?? []) {
    if (Array.isArray(level?.nodes)) queue.push(...level.nodes)
  }
  while (queue.length) {
    const node = queue.shift()
    if (!node || typeof node !== 'object') continue
    visit(node)
    if (Array.isArray(node.nodes)) queue.push(...node.nodes)
    for (const option of node.options ?? []) {
      if (Array.isArray(option?.nodes)) queue.push(...option.nodes)
    }
  }
}

function problemsInFrom(entity) {
  const out = []
  eachNode(entity, (node) => {
    const from = node.from
    if (!from || typeof from !== 'object' || Array.isArray(from)) return
    for (const key of Object.keys(from)) {
      if (FROM_KEYS.has(key)) continue
      out.push(`node '${node.id}' filters on '${key}', which no filter reads — the picker ignores it `
        + `and offers every entity in the category (${entity.$where})`)
    }
  })
  return out
}

function matchesFilter(entity, from) {
  // `class: wizard` keeps a pool to one class's list. A spell belongs to several
  // (Magic Missile is Sorcerer and Wizard), so the entity carries `classes` and
  // the filter asks whether the one being built is among them.
  if (from.class) {
    const owners = entity.classes ?? []
    if (!owners.includes(from.class)) return false
  }

  // A weapon table is filtered by what the weapon *is*, not by name: a
  // Barbarian's Weapon Mastery is "Simple or Martial Melee weapons", so the
  // pick has to ask the same question the book does.
  if (from.type) {
    const want = Array.isArray(from.type) ? from.type : [from.type]
    if (!want.includes(entity.type)) return false
  }
  if (from.weaponClass) {
    const want = Array.isArray(from.weaponClass) ? from.weaponClass : [from.weaponClass]
    if (!want.includes(entity.weaponClass)) return false
  }

  // `rarity` is the mundane/magic line, and `none` is how a picker says "not a magic
  // item": a mundane weapon declares no rarity at all. Nothing else could carry a
  // Weapon Mastery table, because every magic weapon is `type: weapon` too — so the
  // absence has to be nameable. `rarity: rare` asks the same key the other way.
  if (from.rarity) {
    const want = Array.isArray(from.rarity) ? from.rarity : [from.rarity]
    if (!want.includes(entity.rarity ?? 'none')) return false
  }

  // A feat pool is usually one printed category: the Ability Score Improvement
  // branch must not hand out a Fighting Style feat (those need the Fighting
  // Style feature) or an Epic Boon (those need level 19+).
  if (from.featCategory) {
    const want = Array.isArray(from.featCategory) ? from.featCategory : [from.featCategory]
    if (!want.includes(entity.category)) return false
  }

  const filter = from.level
  if (filter == null) return true
  const level = entity.level
  if (typeof level !== 'number') return false
  if (typeof filter === 'number') return level === filter
  if (typeof filter.exact === 'number' && level !== filter.exact) return false
  if (typeof filter.max === 'number' && level > filter.max) return false
  if (typeof filter.min === 'number' && level < filter.min) return false
  return true
}

function makeContent({ registry, nodeIndex, packs, byBareId, resolveRef, warnings = [] }) {
  const byKind = byKindMap(registry)

  /**
   * A subclass is offered on its class **because it says so**.
   *
   * `subclass_thief.yaml` has carried `of: rogue` since it landed and no code read
   * it: the only way in was the class's own `list_rogue_subclasses`, a file in the
   * pack that owns the class. So a third-party archetype loaded, validated, and was
   * offered to nobody — a content job turned into an edit in somebody else's pack
   * (`room/IMPORT-EASE.md`, D2).
   *
   * The curated list still comes first and still decides what a chosen character
   * saw; everything that declares this class follows it, in id order. `keep` is the
   * caller's visibility rule, because a scoped view may only offer its own pack's
   * subclasses and a union must never resurrect a `deprecated` one.
   */
  const withDeclared = (node, items, keep = isVisible) => {
    if (node.kind !== 'subclass') return items
    const owner = String(node.$def ?? '')          // the owning class, from annotateNode
    if (!owner) return items
    const bare = owner.includes(':') ? owner.slice(owner.indexOf(':') + 1) : owner
    const declared = (byKind.get('subclass') ?? [])
      .filter(keep)
      .filter((entity) => {
        const of = String(entity.of ?? '')
        return of === bare || of === owner
      })
      .map((entity) => entity.id)
    if (!declared.length) return items
    const seen = new Set(items)
    return [...items, ...declared.filter((id) => !seen.has(id))]
  }

  /**
   * A vocabulary list grows when a pack adds a member of it.
   *
   * `fighter.l1.fighting_style` draws from `fighting_styles`, a curated list of four ids in the SRD
   * pack. A ported style therefore loaded, validated, and was **offered to nobody** — the porter's
   * ten 2024 styles were in exactly that state. The list still decides the order and the old
   * members; anything else of the same kind follows it, because a list of styles that cannot take a
   * fifth style is a copy of one book, not a vocabulary.
   *
   * The kind is read from the list itself (its items are styles, so the list is a style list), which
   * keeps this from inventing a rule for lists that are not entity lists at all — the Acolyte's
   * languages resolve to no entities and are left exactly as written.
   */
  const withVocabulary = (listEntity, items, keep = isVisible) => {
    // Opt-in, per list. A list is usually a *subset* of a kind — `epic_boons` names eleven feats,
    // not every feat — so growing it by kind would be wrong. A list that means "every style there
    // is" says so with `open: true`, and only then may another pack add to it.
    if (listEntity.open !== true) return items
    const sample = items
      .map((id) => { const found = resolveRef(String(id), listEntity.$pack); return Array.isArray(found) ? found[found.length - 1] : found })
      .find(Boolean)
    const kind = sample?.kind
    if (!kind) return items
    const declared = (byKind.get(kind) ?? [])
      .filter(keep)
      .map((entity) => entity.id)
      .filter((id) => !items.includes(id))
    return declared.length ? [...items, ...declared] : items
  }

  const content = {
    packs,
    // Not fatal, and not hidden: a key nobody reads is a typo until proven otherwise, and
    // the Library tab prints these so a porter sees them without opening a terminal.
    warnings,
    kinds: byKind,
    nodes: nodeIndex,

    get(ref, fromPack) {
      const found = resolveRef(ref, fromPack)
      if (found || typeof ref !== 'string' || !ref) return found
      // A save made before b53 names the pack `srd-5.1`; a save made before b61
      // may name one spell by the id the generator mis-read. Ask for every older
      // spelling before admitting the entity is gone.
      for (const older of olderSpellings(ref)) {
        const hit = resolveRef(older, fromPack)
        if (hit) return hit
      }
      return undefined
    },

    /**
     * Every entity of a kind, in pack order.
     *
     * `deprecated` entities are older content kept so a save can still resolve
     * a pick that points at them; they are not offered for new choices. Ask for
     * them explicitly when you are auditing, never when you are building a
     * picker.
     */
    list(kind, { includeDeprecated = false } = {}) {
      const all = byKind.get(kind) ?? []
      return includeDeprecated ? [...all] : all.filter(isVisible)
    },

    /**
     * Option ids for a node's `from` clause.
     *
     * Category options use the bare entity id so saves stay readable and pack
     * overrides keep working; list options use the authored list item verbatim.
     */
    optionsFor(node) {
      const from = node.from
      if (!from) return []
      if (typeof from === 'string') {
        const listEntity = resolveRef(from, node.$pack)
        if (!listEntity) {
          throw new ContentError(`node '${node.id}' references unknown list '${from}'`, node.$def)
        }
        if (!Array.isArray(listEntity.items)) {
          throw new ContentError(`list '${listEntity.$id}' has no items array`, listEntity.$where)
        }
        const items = listEntity.items.map(String)
        return withDeclared(node, listEntity.kind === 'list' ? withVocabulary(listEntity, items) : items)
      }
      if (typeof from === 'object' && typeof from.category === 'string') {
        const builtin = BUILTIN_CATEGORIES[from.category]
        if (builtin) {
          // `of: [str, dex, con]` narrows a built-in list to the abilities a
          // background names — the choice is real, but only among its three.
          return from.of ? builtin.filter((id) => from.of.includes(id)) : [...builtin]
        }
        const entities = (byKind.get(from.category) ?? [])
          .filter(isVisible)
          .filter((entity) => matchesFilter(entity, from))
        const seen = new Set()
        const out = []
        for (const entity of entities) {
          if (seen.has(entity.id)) {
            const at = out.indexOf(entity.id)
            out[at] = entity.id // last pack wins, same slot
            continue
          }
          seen.add(entity.id)
          out.push(entity.id)
        }
        return out
      }
      throw new ContentError(`node '${node.id}' has a malformed 'from' clause`, node.$def)
    },

    /** Resolve an option id to its entity, when the authoring made it one. */
    optionEntity(optionId, fromPack) {
      return resolveRef(optionId, fromPack)
    },

    /**
     * The same content, seen from inside **one pack** — for a character that belongs
     * to it.
     *
     * The operator's rule (2026-11-27): a character inherits only what is inside its
     * own pack. Without this, two installed packs with the same bare id resolve to
     * whichever sorts higher by `loadPriority`, so a homebrew Wizard could silently
     * become the SRD's Wizard. The scope is the pack *and the packs it requires* —
     * a dependency is part of what a pack is, and a book that builds on the SRD
     * would otherwise see none of it — with the pack's own entity winning every
     * bare-id lookup.
     *
     * What it does not do: rewrite ids. Picks keep the spelling they were saved
     * with, so a document stays readable and a pack rename stays a shim, not a
     * migration.
     */
    scoped(packId) {
      if (!packId) return content
      const closure = dependencyClosure(packId, packs)
      const allowed = new Set(closure)
      const inScope = (entity) => Boolean(entity) && allowed.has(entity.$pack ?? entity.$packId ?? '')
      const pickFirst = (ref) => {
        if (typeof ref !== 'string' || !ref) return undefined
        // Namespaced refs name a pack outright; respect it, but only inside the
        // closure, so `srd-5.2.1:wizard` cannot reach into a pack this one does
        // not depend on.
        if (ref.includes(':')) {
          const found = registry.get(ref)
          return inScope(found) ? found : undefined
        }
        for (const id of closure) {
          const local = registry.get(`${id}:${ref}`)
          if (local) return local
        }
        return undefined
      }

      const view = {
        ...content,
        pack: packId,
        packsInScope: closure,
        get(ref, fromPack) {
          const found = pickFirst(ref)
          if (found) return found
          // Same legacy spellings the full view answers, but still inside the pack.
          for (const older of olderSpellings(ref)) {
            const hit = pickFirst(older)
            if (hit) return hit
          }
          // A node's own `$pack` hint is still allowed when it is inside the scope:
          // that is how a list in this pack names its items.
          if (fromPack && allowed.has(fromPack)) return pickFirst(`${fromPack}:${ref}`)
          return undefined
        },
        list(kind, { includeDeprecated = false } = {}) {
          const all = (byKind.get(kind) ?? []).filter((entity) => allowed.has(entity.$pack ?? ''))
          return includeDeprecated ? all : all.filter(isVisible)
        },
        optionEntity(optionId, fromPack) {
          if (fromPack && allowed.has(fromPack)) {
            const local = registry.get(`${fromPack}:${optionId}`)
            if (local) return local
          }
          return view.get(optionId)
        },
        /**
         * Which options a node offers, asked from inside the character's pack.
         *
         * This is what lets a pack **extend** a class's choices without touching the
         * pack that owns the class: declare a list with the same bare id
         * (`wizard_subclasses`) whose `extends:` names the SRD list and whose `items`
         * add one, and a character built under that pack is offered the union. The
         * node lives in the SRD pack, so its own pack is asked second, as the base.
         */
        optionsFor(node) {
          const from = node.from
          if (typeof from === 'string') {
            const listEntity = view.get(from) ?? resolveRef(from, node.$pack)
            if (!listEntity) {
              throw new ContentError(`node '${node.id}' references unknown list '${from}'`, node.$def)
            }
            if (!Array.isArray(listEntity.items)) {
              throw new ContentError(`list '${listEntity.$id}' has no items array`, listEntity.$where)
            }
            // Same union as the unscoped view, restricted to what this pack (and what
            // it requires) actually contains: a sibling pack's archetype is not ours.
            return withDeclared(node, listEntity.items.map(String),
              (entity) => isVisible(entity) && inScope(entity))
          }
          return content.optionsFor(node)
        },
        scoped: (other) => (other === packId ? view : content.scoped(other)),
      }
      return view
    },
  }

  return content
}

/**
 * A pack and everything it requires, transitively, own pack first. Depth-first so
 * the order reads like the manifest does; a cycle is already refused at load, so
 * the `seen` set is belt and braces.
 */
function dependencyClosure(packId, packs) {
  const byId = new Map(packs.map((pack) => [pack.id, pack]))
  const out = []
  const seen = new Set()
  const walk = (id) => {
    if (seen.has(id)) return
    seen.add(id)
    out.push(id)
    for (const dep of byId.get(id)?.requires ?? []) walk(dep)
  }
  walk(packId)
  return out
}

export { ContentError }
