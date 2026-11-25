import { h } from '../dom.js'
import { panel, section, chip } from '../components.js'
import { initials } from './leveling.js'
import { BUILD } from '../build.js'
import { exportCharacters, importCharacters, transferFilename } from '../transfer.js'
import { downloadText } from '../platform.js'
import { validateCharacter } from '../../engine/schema.js'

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
          section('Library', characters.length ? `${characters.length}` : null),
          h('div', { class: 'chiprow' },
            h('button', {
              class: 'btn',
              type: 'button',
              title: 'Download every character as one JSON file',
              disabled: characters.length === 0,
              onClick: () => downloadLibrary(store),
            }, 'Export all'),
            importControl(store)),
          h('p', { class: 'hint', style: { marginTop: '8px' } },
            'Characters live in this browser, under this address. Export moves them to another one.')),

        h('div', {},
          section('Content'),
          h('div', { class: 'chiprow' },
            ...store.content.packs.map((p) => chip(`${p.id} · ${p.ruleset}`, 'key'))),
          h('p', { class: 'hint', style: { marginTop: '8px' } },
            `${store.content.nodes.size} choice nodes · ${[...store.content.kinds.values()].reduce((n, list) => n + list.length, 0)} entities`),
          h('p', { class: 'hint hint--stamp' }, `build ${BUILD}`)),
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

/**
 * One file with every character in it. A `download` attribute on an anchor is the
 * only way a static page can hand over bytes, and it works offline.
 */
async function downloadLibrary(store) {
  const payload = await exportCharacters(store.platform)
  // One download path for the whole app: it keeps the anchor in the document and
  // the blob URL alive past the click, which is what makes the transfer survive
  // in a WebView. A second copy of this code here is how the race came back.
  downloadText(transferFilename(Date.now()), JSON.stringify(payload, null, 2))
  store.flash = { tone: 'good', text: `${payload.characters.length} character(s) exported` }
  store.emit()
}

/** Import reads the file, validates each character against the schema, and reports. */
function importControl(store) {
  const input = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    style: { display: 'none' },
    onChange: async (event) => {
      const file = event.target.files?.[0]
      if (!file) return
      const text = await file.text()
      const content = store.content
      const result = await importCharacters(store.platform, text, {
        validate: (doc) => validateCharacter(doc, content, { spare: true }),
      })
      event.target.value = ''
      store.flash = result.error
        ? { tone: 'bad', text: `Import failed: ${result.error}` }
        : {
            tone: result.skipped.length ? 'bad' : 'good',
            text: `${result.added.length} imported`
              + (result.skipped.length ? `, ${result.skipped.length} skipped` : ''),
          }
      await store.refresh()
    },
  })
  return h('span', {},
    h('button', {
      class: 'btn',
      type: 'button',
      title: 'Read a character export back into this browser',
      onClick: () => input.click(),
    }, 'Import'),
    input)
}
