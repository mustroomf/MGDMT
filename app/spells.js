/**
 * The spell stat block, as printed.
 *
 * The right pane is what a DM reads across the table, so it follows the book's
 * own order — header line, Casting Time, Range, Components, Duration, body —
 * and drops the one thing the book prints that this tool already knows better:
 * the class list in parentheses.
 *
 * Two house rules:
 *
 *   1. Every dice expression is marked. `3d6` is the thing that gets rolled, so
 *      it is the thing the eye should land on; nothing else in the prose is.
 *   2. Nothing here is clickable. This is a page of a book, not a control.
 */

import { h } from './dom.js'

/**
 * Dice expressions, not any number. `15-foot` and `+5 to AC` stay plain text:
 * one is a distance the book spells out, the other is a flat bonus. What is
 * marked is exactly what somebody picks up dice for.
 */
const DICE = /\b\d{0,2}d\d{1,3}(?:\s*[+-]\s*\d+)?\b/gi

/** Prose with the dice marked up. Returns a fragment, so it nests in any <p>. */
export function withDice(text) {
  const fragment = document.createDocumentFragment()
  const source = String(text ?? '')
  let at = 0
  for (const match of source.matchAll(DICE)) {
    if (match.index > at) fragment.append(source.slice(at, match.index))
    fragment.append(h('mark', { class: 'dice' }, match[0]))
    at = match.index + match[0].length
  }
  if (at < source.length) fragment.append(source.slice(at))
  return fragment
}

const SCHOOL = {
  abjuration: 'Abjuration', conjuration: 'Conjuration', divination: 'Divination',
  enchantment: 'Enchantment', evocation: 'Evocation', illusion: 'Illusion',
  necromancy: 'Necromancy', transmutation: 'Transmutation',
}

/** `Level 1 Evocation` — or `Evocation Cantrip`, which is how a level-0 prints. */
export function spellHeader(spell) {
  const school = SCHOOL[String(spell.school ?? '').toLowerCase()] ?? (spell.school ? String(spell.school) : 'Spell')
  return (spell.level ?? 0) === 0 ? `${school} Cantrip` : `Level ${spell.level} ${school}`
}

/**
 * `V, S, M (a straight piece of iron)`.
 *
 * Components are the reason this rewrite exists — a DM has to know whether a
 * spell can be cast with hands full or in silence — so they are not slurred
 * into the prose: the letters are their own ink and the material is spelled out.
 */
export function componentsNode(spell) {
  const parts = spell.components ?? {}
  const letters = []
  if (parts.v) letters.push('V')
  if (parts.s) letters.push('S')
  if (parts.m) letters.push('M')
  if (!letters.length) return h('span', { class: 'comps comps--none' }, '—')

  const nodes = []
  letters.forEach((letter, index) => {
    if (index) nodes.push(h('span', { class: 'comps__sep' }, ', '))
    nodes.push(h('span', { class: `comps__k comps__k--${letter.toLowerCase()}` }, letter))
  })
  // `m` is either true or the material itself, which is the half that matters.
  if (parts.m && parts.m !== true) nodes.push(h('span', { class: 'comps__mat' }, ` (${parts.m})`))
  return h('span', { class: 'comps' }, ...nodes)
}

/**
 * How long it lasts, in the two units a table actually uses together.
 *
 * The pack stores a number and a unit — never a sentence — so nothing has to be
 * parsed back. Six seconds is a turn, which makes the conversions exact:
 * 1 minute is 10 turns, 10 minutes is 100 turns. Rounds are already the same
 * 6-second unit as a turn, so a round says nothing twice.
 */
const SECONDS = { turn: 6, round: 6, minute: 60, hour: 3600, day: 86400 }

const plural = (amount, unit) => `${amount} ${unit}${amount === 1 ? '' : 's'}`

export function durationText(spell) {
  // a pack may still hand over a sentence; print it as it comes
  if (typeof spell.duration === 'string') return spell.duration
  if (spell.durationText) return spell.durationText

  const duration = spell.duration ?? { unit: 'instant' }
  const unit = duration.unit ?? 'instant'
  if (unit === 'instant') return 'Instantaneous'
  if (unit === 'until-dispelled') return 'Until dispelled'

  const amount = Number(duration.amount ?? 1)
  const lead = spell.concentration ? 'Concentration, up to ' : duration.upTo ? 'Up to ' : ''
  const base = `${lead}${plural(amount, unit)}`
  const seconds = SECONDS[unit]

  if (unit === 'minute') return `${base} (${plural((amount * seconds) / 6, 'turn')})`
  if (unit === 'turn' && amount >= 10 && amount % 10 === 0) {
    return `${base} (${plural((amount * 6) / 60, 'minute')})`
  }
  return base
}

/** The printed block: four labelled lines, then the body, then the upgrade. */
function statline(spell) {
  const rows = [
    ['Casting Time', spell.castingTime ?? defaultCastingTime(spell)],
    ['Range', spell.range ? String(spell.range) : '—'],
    ['Components', componentsNode(spell)],
    ['Duration', durationText(spell)],
  ]
  return rows.map(([label, value]) => ({ label, node: value }))
}

function defaultCastingTime(spell) {
  return { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' }[spell.activation] ?? 'Action'
}

/**
 * Paragraphs as the book sets them. `entries` is the printed body: a plain
 * string is a paragraph, `{label, text}` runs the label in bold at the start of
 * one ("Using a Higher-Level Spell Slot."). `description` is the fallback for
 * spells that have not been ported to the printed text yet.
 */
function bodyNodes(spell) {
  const entries = Array.isArray(spell.entries) && spell.entries.length
    ? spell.entries
    : [{ label: null, text: spell.description ?? '' }]

  return entries.map((entry) => {
    const item = typeof entry === 'string' ? { label: null, text: entry } : entry
    return h('p', { class: `detail__prose${item.label ? ' detail__prose--lead' : ''}` },
      item.label ? h('b', { class: 'spell__lead' }, `${String(item.label).replace(/\.$/, '')}. `) : null,
      withDice(item.text ?? ''))
  })
}

/**
 * One inspector entry for one spell.
 *
 * `sheet` is only there for the numbers the book cannot know — save DC, attack
 * bonus — and they ride in the chip strip above the block, never inside it.
 */
export function spellCard(sheet, spell, { chips = [] } = {}) {
  const casting = sheet?.spellcasting
  // The header line already says the level, so the strip carries only what the
  // book cannot know: this character's numbers.
  const own = []
  if (casting && spell.save?.ability) own.push(`DC ${casting.saveDC}`)
  if (casting && spell.damage && !spell.save) own.push(`attack ${casting.attackBonus >= 0 ? '+' : ''}${casting.attackBonus}`)
  if (spell.concentration) own.push('concentration')

  return {
    kicker: spellHeader(spell),
    icon: null,
    title: spell.name,
    chips: [...own, ...chips].filter(Boolean),
    statline: statline(spell),
    body: bodyNodes(spell),
  }
}
