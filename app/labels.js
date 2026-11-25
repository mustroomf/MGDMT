/**
 * Turning engine ids into words.
 *
 * Pack entities carry their own names, so those win. What is left is the
 * engine's own vocabulary — ability keys and the structural branch ids an
 * `either` node introduces — which no pack can name for us.
 */

export const ABILITY_NAMES = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
}

export const STRUCTURAL = {}

const SMALL = new Set(['of', 'the', 'and', 'in', 'on', 'to', 'a', 'an'])

export function titleCase(id) {
  const words = String(id).split(/[._]/).filter(Boolean)
  return words
    .map((word, i) =>
      i > 0 && SMALL.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/** Last segment of a dotted/slashed id, title-cased. */
export function pretty(id) {
  return titleCase(String(id).split(/[./]/).filter(Boolean).pop())
}

/** A node's own label if the pack gave one; otherwise its id, readably. */
export function nodeLabel(node) {
  return node?.label || pretty(node?.id)
}

/** An option id as words: entity name, ability, structural branch, or the id. */
export function optionLabel(content, id, pack, node = null) {
  // A branch option can carry its own wording in the pack; that beats the fallbacks.
  const declared = node?.options?.find((o) => o.id === id)?.label
  if (declared) return declared
  return content.optionEntity(id, pack)?.name
    ?? content.get(id)?.name
    ?? ABILITY_NAMES[id]
    ?? STRUCTURAL[id]
    ?? titleCase(id)
}
