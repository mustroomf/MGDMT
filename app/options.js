/**
 * What an option looks like in the right pane, and which glyph it wears in the
 * list.
 *
 * Two screens offer the same options — the creator and the Build tab — and both
 * used to answer this question themselves. That is how a spell ended up with
 * "No description in the pack" on one screen and with nothing at all on the
 * other: spells carry `entries`, not `description`. The rule lives here once.
 */

import { ABILITY_NAMES } from './labels.js'
import { spellIcon, itemIcon } from './icons.js'
import { spellCard } from './spells.js'

const fmt = (n) => (n > 0 ? `+${n}` : String(n))

/** A short sentence for an option whose whole point is a number or two. */
export function effectSentence(effects) {
  if (!effects) return null
  const parts = []
  if (effects.ac) parts.push(`${fmt(effects.ac)} AC`)
  if (effects.speed) parts.push(`${fmt(effects.speed)} ft speed`)
  if (effects.hpPerLevel) parts.push(`${fmt(effects.hpPerLevel)} HP per level`)
  if (effects.senses?.darkvision) parts.push(`darkvision ${effects.senses.darkvision} ft`)
  return parts.length ? parts.join(' · ') : null
}

/** The body text for a non-spell option: its own words, or its numbers. */
export function describeEntity(store, id, node) {
  const entity = store.content.optionEntity(id, node?.$pack) ?? store.content.get(id)
  if (entity?.description) return entity.description.trim()
  const sentence = effectSentence(entity?.effects ?? entity?.effect)
  if (sentence) return sentence
  const ability = ABILITY_NAMES[id]
  if (ability) return `${ability} — the ability score itself.`
  return 'No description in the pack.'
}

/**
 * The inspector payload for one option.
 *
 * A spell gets the full printed block — the same `spellCard` the spellbook uses,
 * dice marked and components spelled out — because a caster choosing spells is
 * reading exactly what the DM will read later. Everything else gets the generic
 * card the Build tab already had.
 */
export function optionCard({ node, state, entity, sheet, chosen = false, blocked = false, store = null }) {
  const chips = [chosen ? 'chosen' : blocked ? (state?.reason === 'level' ? `level ${state.needs}+` : 'taken') : null]
    .filter(Boolean)

  if (entity?.kind === 'spell') {
    return spellCard(sheet, entity, { chips })
  }

  const sentence = effectSentence(entity?.effects ?? entity?.effect)
  const body = entity?.description
    ? [entity.description.trim()]
    : [sentence ?? (ABILITY_NAMES[state?.id] ? `${ABILITY_NAMES[state.id]} — the ability score itself.` : 'No description in the pack.')]

  return {
    kicker: chosen ? 'Chosen' : blocked ? 'Unavailable' : 'Option',
    title: entity?.name ?? state?.id ?? 'Option',
    chips: [...chips, ...(entity?.license ? [entity.license] : [])],
    body,
  }
}

/**
 * The glyph an option wears next to its name. Spells and gear have a family of
 * their own; anything else keeps the plain choice circle on its own, so an icon
 * always means "this is a thing from the pack".
 */
export function optionIcon(entity) {
  if (!entity) return null
  if (entity.kind === 'spell') return spellIcon(entity)
  if (entity.kind === 'item') return itemIcon(entity)
  return null
}
