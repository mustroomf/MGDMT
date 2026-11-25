import { h } from '../dom.js'
import { panel, section, chip } from '../components.js'
import { initials } from './leveling.js'

export function renderHome(store) {
  const characters = store.characters

  const cards = store.characterDocs.map((doc) => characterCard(store, doc))

  return [h('div', { class: 'frame__body', style: { gridTemplateColumns: 'minmax(0, 1fr)' } },
    h('main', { class: 'panel--open' },
      h('div', { class: 'panel', style: { display: 'grid', gap: '18px', alignContent: 'start' } },

        h('div', {},
          section('Characters', characters.length),
          h('div', { class: 'chargrid' },
            ...cards,
            h('button', {
              class: 'charcard charcard--new',
              type: 'button',
              'aria-label': 'New character',
              title: 'New character',
              onClick: () => store.go({ name: 'new' }),
            },
              h('span', { class: 'charcard__frame charcard__frame--empty' }, '+')))),

        h('div', {},
          section('Content'),
          h('div', { class: 'chiprow' },
            ...store.content.packs.map((p) => chip(`${p.id} · ${p.ruleset}`, 'key'))),
          h('p', { class: 'hint', style: { marginTop: '8px' } },
            `${store.content.nodes.size} choice nodes · ${[...store.content.kinds.values()].reduce((n, list) => n + list.length, 0)} entities`)),
      )))]
}

/** One tile: portrait, then name and class-with-level, centred. The whole tile is the button. */
function characterCard(store, doc) {
  const line = doc.classes
    .map((e) => `${store.content.get(e.classId)?.name ?? e.classId} ${e.level}`)
    .join(' / ')

  return h('button', {
    class: 'charcard',
    type: 'button',
    title: `${doc.name} — ${line}`,
    onClick: () => store.go({ name: 'character', id: doc.id, tab: 'leveling' }),
  },
    h('span', { class: 'charcard__frame' },
      doc.portrait
        ? h('img', { class: 'charcard__img', src: doc.portrait, alt: '' })
        : h('span', { class: 'charcard__mark' }, initials(doc.name))),
    h('span', { class: 'charcard__name' }, doc.name),
    h('span', { class: 'charcard__meta' }, line || 'No class'))
}
