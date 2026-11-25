/**
 * Placeholder iconography.
 *
 * One glyph per family for now, told apart by colour — the operator is drawing
 * individual icons later, so this file is the one place that has to change when
 * they arrive. The images are single-colour masks, so the tone comes from CSS
 * and the same PNG can serve every colour.
 */

/**
 * Which glyph a spell wears, and in which tone.
 *
 * The glyph is the family — cantrip, spell, heal, affliction. The tone is the
 * school whenever the family glyph repeats a lot (cantrips and spells), and the
 * family colour where the glyph itself is the meaning (a green plus, a violet
 * affliction). That way eight spells sharing two glyphs still differ at a glance.
 */
export function spellIcon(spell) {
  if (!spell) return { glyph: 'magic', tone: 'neutral' }
  const school = spell.school ?? 'neutral'
  if (spell.level === 0) return { glyph: 'cantrip', tone: school }
  if (spell.heal) return { glyph: 'buff', tone: 'buff' }
  // A spell that asks for a save and deals nothing is doing something to you:
  // hold person, a curse, a bane. Damage spells stay plain magic.
  if (spell.save && !spell.damage) return { glyph: 'debuff', tone: 'debuff' }
  return { glyph: 'magic', tone: school }
}

/** Weapon rows wear the hand they are swung with. */
export function itemIcon(def) {
  if (!def) return null
  if (Array.isArray(def.damage)) {
    const ranged = (def.properties ?? []).includes('ranged') || def.slot?.includes?.('ranged')
    return { glyph: ranged ? 'ranged' : 'melee', tone: 'weapon' }
  }
  if (def.use) return { glyph: 'buff', tone: 'consumable' }
  // Everything else a person carries — armour, rope, a torch, a tool — is the
  // item family. Weapons keep the hand they are swung with, consumables keep the
  // plus that says what they do.
  return { glyph: 'item', tone: 'item' }
  return null
}

/**
 * One action row's glyph. Attacks wear the hand that swings them; anything
 * generic that is not an attack is an interaction (the hand); class resources
 * and maneuvers keep their own families.
 */
export function actionIcon(entry) {
  // A row can name its own glyph when the family default would lie: Dash and
  // Disengage are not interactions, they are movement.
  if (entry?.icon) return { glyph: entry.icon, tone: entry.iconTone ?? 'interact' }
  if (entry?.kind === 'spell') return spellIcon(entry.spell)
  if (entry?.kind === 'attack') {
    return { glyph: entry.slot?.endsWith('ranged') ? 'ranged' : 'melee', tone: 'weapon' }
  }
  if (entry?.kind === 'species') {
    return { glyph: 'debuff', tone: damageTone(entry.damageType) ?? 'debuff' }
  }
  if (entry?.kind === 'maneuver') return { glyph: 'debuff', tone: 'debuff' }
  if (entry?.kind === 'resource') return { glyph: 'buff', tone: 'buff' }
  return { glyph: 'interact', tone: 'interact' }
}

/**
 * Damage types use their own colours (docs/COLOURS.md §4). The glyph stays the
 * family; the tone is the element, so two breaths look different at a glance.
 */
export const DAMAGE_TONES = {
  fire: 'fire', lightning: 'lightning', cold: 'cold', radiant: 'radiant',
  necrotic: 'necrotic', poison: 'poison', acid: 'acid', thunder: 'thunder',
  psychic: 'psychic', force: 'force',
}

export const damageTone = (type) => DAMAGE_TONES[type] ?? null

export const iconPath = (glyph) => `assets/icons/${glyph}.png`
