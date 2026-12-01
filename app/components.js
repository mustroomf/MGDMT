/**
 * The design system as functions. Eleven components, composed by screens —
 * a twelfth is a design smell (§1.1).
 */

import { h } from './dom.js'

export const panel = (...children) => h('div', { class: 'panel' }, ...children)

export const section = (label, count, ...rest) =>
  h('div', { class: 'section' },
    h('span', { class: 'section__label' }, label),
    h('span', { class: 'section__rule' }),
    count == null ? null : h('span', { class: 'section__count' }, String(count)),
    ...rest)

export const chip = (text, variant) =>
  h('span', { class: `chip${variant ? ` chip--${variant}` : ''}` }, text)

export function row({ glyph = '·', name, meta, note, selected, disabled, onClick }) {
  return h('button', {
    class: `row${disabled ? ' row--off' : ''}`,
    'aria-selected': selected ? 'true' : null,
    type: 'button',
    onClick,
  },
    h('span', { class: 'row__glyph' }, glyph),
    h('span', { class: 'row__name' }, name),
    note
      ? h('span', { class: 'chip chip--off' }, note)
      : h('span', { class: 'row__meta' }, meta ?? ''),
  )
}

/** HP as a bar: the fill is the number, the frame is the maximum. */
export function hpBar(current, maximum, className = 'card__hp') {
  const pct = maximum > 0 ? Math.max(0, Math.min(100, (current / maximum) * 100)) : 0
  return h('span', { class: className },
    h('span', { class: 'hp-fill', style: { width: `${pct}%` } }),
    h('span', { class: 'hp-text' }, String(current), h('i', {}, `/${maximum}`)))
}

export function portrait({ mark, hp, max, ac, key }) {
  return h('div', { class: 'portrait-wrap', key },
    h('div', { class: 'portrait portrait--panel' },
      h('span', { class: 'portrait__mark' }, mark),
      hp == null ? null : hpBar(hp, max, 'portrait__hp')),
    ac == null ? null : h('span', { class: 'portrait__ac' },
      h('b', {}, String(ac)), h('span', {}, 'AC')))
}

export function abilityList(sheet) {
  const LABEL = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }
  return h('div', { class: 'chargen' },
    ...Object.entries(sheet.abilities).map(([key, v]) =>
      h('div', { class: 'ability' },
        h('span', { class: 'ability__key' }, LABEL[key] ?? key),
        h('span', { class: 'ability__score' }, String(v.score)),
        h('b', { class: 'ability__mod' }, fmt(v.mod)))))
}

/** Everything the character carries that is not a number: traits and conditions. */
export function traitBox(entries, { title = 'Traits', concentration } = {}) {
  const items = entries.map((entry) =>
    h('div', { class: 'status__row' },
      h('span', { class: `status__icon${entry.icon ? '' : ' status__icon--empty'}` }, entry.icon ?? ''),
      h('span', { class: 'status__name', title: entry.name }, entry.name)))

  return h('div', {},
    section(title, entries.length + (concentration ? 1 : 0)),
    h('div', { class: 'status' },
      concentration
        ? h('div', { class: 'status__conc' },
            h('span', { class: 'status__conc-label' }, 'Concentrating'),
            h('span', { class: 'status__conc-name' }, concentration.name,
              h('span', { class: 'status__note' }, concentration.note ?? '')))
        : null,
      h('div', { class: 'status__grid' }, ...items)))
}

export const fmt = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`)

export const emptyState = (text) => h('p', { class: 'detail__prose' }, text)

export function tabs(items, current, onPick) {
  return h('nav', { class: 'tabs' },
    ...items.map((item) =>
      h('button', {
        class: 'tab',
        type: 'button',
        'aria-selected': item.id === current ? 'true' : null,
        onClick: () => onPick(item.id),
      }, item.label)))
}

/** A single-colour glyph: the PNG is the mask, CSS supplies the colour. */
export const icon = ({ glyph, tone = 'neutral' }) =>
  h('span', {
    class: `icon icon--${tone}`,
    style: { '--icon-url': `url("assets/icons/${glyph}.png")` },
    'aria-hidden': 'true',
  })
