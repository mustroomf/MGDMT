/**
 * Everything the character can actually choose to do in a turn, grouped the
 * way a hotbar groups it: plain actions, class actions, then spells by level.
 *
 * This is a *view*: it reads the sheet and the document and returns rows. It
 * spends nothing and rolls nothing — that belongs to the screen and, later, to
 * the session.
 */

import { knownSpells, pactRemaining, preparedSpells, slotCost, slotsRemaining } from './magic.js'

const levelName = (level) => (level === 0 ? 'Cantrips' : level === 1 ? 'Level 1 spell' : `Level ${level} spell`)

const ATTACK_LABEL = {
  main_hand: 'Main hand attack',
  off_hand: 'Off-hand attack',
  main_hand_ranged: 'Main hand ranged attack',
  off_hand_ranged: 'Off-hand ranged attack',
}

const fmt = (n) => (n >= 0 ? `+${n}` : String(n))

/**
 * The actions every creature has. They live in the pack (`kind: action`) so a
 * 2014 pack can list its own; this array is the fallback for a pack that ships
 * none, so the screen is never empty. Nothing here is rolled or spent.
 */
const FALLBACK_GENERIC = [
  { name: 'Dash', detail: 'Double your speed for this turn.', cost: 'action', icon: 'movement' },
  { name: 'Disengage', detail: 'Your movement does not provoke opportunity attacks.', cost: 'action', icon: 'movement' },
  { name: 'Dodge', detail: 'Attacks against you have disadvantage until your next turn.', cost: 'action' },
  { name: 'Help', detail: 'Give an ally advantage on an ability check or attack.', cost: 'action' },
  { name: 'Hide', detail: 'A Dexterity (Stealth) check to become unseen.', cost: 'action' },
  { name: 'Ready', detail: 'Hold an action until a trigger you name.', cost: 'action' },
  { name: 'Search', detail: 'A Wisdom (Perception) or Intelligence (Investigation) check.', cost: 'action' },
  { name: 'Use an Object', detail: 'Interact with a second object this turn.', cost: 'action' },
  { name: 'Throw', detail: 'Hurl a light weapon or an improvised object.', cost: 'action' },
]

/** The pack's generic actions, or the built-in list if it ships none. */
function genericActions(content) {
  const authored = content?.list?.('action') ?? []
  if (!authored.length) return FALLBACK_GENERIC
  return authored.map((action) => ({
    name: action.name,
    detail: action.detail ?? action.description ?? '',
    cost: action.cost ?? 'action',
    icon: action.icon,
  }))
}

/** `[{dice,type}]` → `1d8 slashing + 2d6 fire`. */
function damageLine(damage) {
  return (damage ?? []).map((part) => `${part.dice} ${part.type ?? ''}`.trim()).join(' + ')
}

function attackRows(sheet) {
  return (sheet.attacks ?? []).map((attack) => ({
    id: `attack:${attack.slot}`,
    kind: 'attack',
    name: ATTACK_LABEL[attack.slot] ?? attack.name,
    // The to-hit keeps its parts on the row so the inspector can explain it
    // without a second computation (and the card can print them inline).
    detail: `${fmt(attack.toHit.total)} · ${damageLine(attack.damage)}`,
    parts: attack.toHit.parts,
    // "not proficient" belongs on the row: it is the reason the number is lower
    // than the player expects, and hunting for it in a tooltip is a bad trade.
    meta: !attack.proficient
      ? 'not proficient'
      : attack.properties?.length ? attack.properties.join(', ') : (attack.ranged ? 'ranged' : 'melee'),
    cost: attack.offHand ? 'bonus' : 'action',
    slot: attack.slot,
  }))
}

/** The picked draconic ancestry, if any: it decides the breath weapon's line. */
function ancestryOf(doc, content) {
  for (const [nodeId, picks] of Object.entries(doc.picks ?? {})) {
    if (!nodeId.includes('ancestry')) continue
    const entity = content.optionEntity(picks[0])
    if (entity?.damageType) return entity
  }
  return null
}

/**
 * A trait the species prints, matched to a resource by name.
 *
 * The resource and the trait are two renderings of one feature: the resource is
 * the counter, the trait is the rule. Matching is by name because that is the only
 * thing both sides carry — `species.yaml` has `resources: [{ name: Breath Weapon }]`
 * and `traits: [{ name: Breath Weapon, text: … }]` — and it means a homebrew
 * "Frost Breath" or a 5.1 dragonborn needs no engine change at all.
 */
function traitFor(resource, speciesDef) {
  const wanted = String(resource.name ?? '').trim().toLowerCase()
  if (!wanted) return null
  return (speciesDef?.traits ?? []).find(
    (trait) => String(trait?.name ?? '').trim().toLowerCase() === wanted,
  ) ?? null
}

/**
 * Resources a species grants, with the rule that governs them.
 *
 * `detail` is the printed rule (the trait's text) and `summary` is the one-line
 * gist — for a breath weapon, the shape, the save and the damage type, all three of
 * which come from the picked ancestry rather than from an id test. That id test
 * (`resource.id === 'breath_weapon'`) was the pattern DESIGN §61 warns about: the
 * next species with a breath-like resource would have had no flavour and no damage
 * type, silently.
 */
function speciesRows(doc, sheet, content) {
  const ancestry = ancestryOf(doc, content)
  return (sheet.resources ?? [])
    .filter((resource) => resource.from === 'species')
    .map((resource) => {
      const speciesDef = content.get(resource.source) ?? null
      const trait = traitFor(resource, speciesDef)
      // The ancestry is what makes the row concrete: it supplies the shape, the
      // save and the damage type for anything the species hands out that way.
      const summary = ancestry
        ? [ancestry.breath?.shape, ancestry.breath?.save ? `${ancestry.breath.save.toUpperCase()} save` : null,
          ancestry.damageType].filter(Boolean).join(' · ')
        : ''
      return {
        id: `species:${resource.id}`,
        kind: 'species',
        name: resource.name,
        detail: (trait?.text ?? '').trim(),
        summary,
        meta: resource.reset === 'short_rest' ? 'short rest' : 'long rest',
        cost: 'action',
        damageType: ancestry?.damageType ?? null,
        resource,
      }
    })
}

function resourceRows(sheet, doc) {
  // `from === 'species'` has its own group, and a merged slot pool is already the
  // ladder's counter — listing it again would invite a second, unlinked spend.
  return (sheet.resources ?? [])
    .filter((resource) => resource.from !== 'species' && !resource.merged)
    .map((resource) => {
    const spent = doc.resourcesSpent?.[resource.id] ?? 0
    return {
      id: `resource:${resource.id}`,
      kind: 'resource',
      name: resource.name,
      detail: `${Math.max(0, resource.max - spent)}/${resource.max}`,
      meta: resource.reset === 'short_rest' ? 'short rest' : 'long rest',
      cost: 'free',
    }
  })
}

/**
 * A feature's own named options, as rows.
 *
 * Cunning Action's three options and Cunning Strike's six are *one* feature each, not picks: they
 * are printed under a single heading and cost the same action. So the entity carries them, and the
 * rows appear when the feature reaches the sheet — which is what gives them their scope for free.
 * A class feature is on the sheet because the level table granted it, so a Fighter never sees a
 * Rogue's.
 *
 * `kind: action` cannot do this job: it is a global catalogue with no class, level or `requires`,
 * so a row on it shows for every character in the pack.
 */
function featureActionRows(sheet, content) {
  const out = []
  for (const feature of sheet.features ?? []) {
    const entity = content.get?.(feature.source) ?? content.get?.(feature.id)
    const list = entity?.actions
    if (!Array.isArray(list)) continue
    for (const action of list) {
      out.push({
        id: `feature:${feature.nodeId ?? feature.id}:${action.name}`,
        kind: 'action',
        name: action.name,
        detail: action.detail ?? '',
        meta: feature.name,
        cost: action.cost ?? null,
      })
    }
  }
  return out
}

function maneuverRows(doc, sheet, content) {
  const out = []
  for (const picks of Object.values(doc.picks ?? {})) {
    for (const pick of picks) {
      const entity = content.optionEntity(pick)
      if (!entity || entity.kind !== 'maneuver') continue
      out.push({
        id: `maneuver:${entity.id}`,
        kind: 'maneuver',
        name: entity.name ?? entity.id,
        detail: entity.description ? String(entity.description).replace(/\s+/g, ' ').trim() : '',
        meta: 'maneuver',
        cost: 'free',
      })
    }
  }
  return out
}

/**
 * Groups in hotbar order. Empty groups are dropped, so a Fighter sees no spell
 * headings and a fresh Wizard sees no maneuver list.
 */
export function actionGroups(doc, sheet, content) {
  const groups = []

  const generic = [
    ...attackRows(sheet),
    ...genericActions(content).map((entry) => ({
      id: `generic:${entry.name}`,
      kind: 'generic',
      meta: 'generic',
      ...entry,
    })),
  ]
  groups.push({ key: 'generic', label: 'Generic actions', entries: generic })

  const speciesActions = speciesRows(doc, sheet, content)
  if (speciesActions.length) groups.push({ key: 'species', label: 'Species actions', entries: speciesActions })

  const classActions = [
    ...resourceRows(sheet, doc),
    ...maneuverRows(doc, sheet, content),
    ...featureActionRows(sheet, content),
  ]
  if (classActions.length) groups.push({ key: 'class', label: 'Class actions', entries: classActions })

  if (sheet.spellcasting) {
    const pools = slotsRemaining(sheet, doc)
    const pact = pactRemaining(sheet, doc)
    // Every spell the character *knows*, prepared or not: this list is the
    // character's repertoire, not its loadout. The spellbook frame above is the
    // loadout. `prepared` is carried so the row can say which is which.
    const preparedIds = new Set(preparedSpells(doc, content).map((s) => s.$id))
    const spells = knownSpells(doc, content)
    const levels = [...new Set(spells.map((s) => s.level ?? 0))].sort((a, b) => a - b)
    for (const level of levels) {
      const entries = spells.filter((s) => (s.level ?? 0) === level).map((spell) => {
        const cost = slotCost(spell)
        const pool = pools.find((p) => p.level === cost)
        // Pact Magic can pay for any prepared spell, so it is worth showing even
        // when it is not the same level as the spell (SRD 5.2.1, Multiclassing).
        const pactCan = pact && pact.level >= cost
        const prepared = preparedIds.has(spell.$id)
        return {
          id: `spell:${spell.$id}`,
          kind: 'spell',
          name: spell.name,
          detail: spell.damage ? damageLine([spell.damage]) : spell.heal ? `heal ${spell.heal.dice}` : '',
          meta: prepared ? 'prepared' : 'not prepared',
          cost: spell.activation ?? 'action',
          spell,
          prepared,
          slotHint: cost === 0
            ? 'cantrip'
            : pool
              ? `${pool.left}/${pool.max} left`
              : pactCan
                ? `pact ${pact.left}/${pact.max}`
                : `no slot`,
        }
      })
      groups.push({ key: `spell-${level}`, label: levelName(level), entries })
    }
  }

  return groups
}
