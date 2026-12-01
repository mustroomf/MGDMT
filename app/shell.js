import { h } from './dom.js'
import { BUILD } from './build.js'
import { chip } from './components.js'
import { renderHome } from './screens/home.js'
import { renderNew } from './screens/new.js'
import { renderCharacter } from './screens/character.js'
import { renderLibrary } from './screens/library.js'
import { renderSessions } from './screens/sessions.js'
import { renderDev } from './screens/dev.js'

const NAV = [
  { id: 'home', label: 'Characters' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'library', label: 'Library' },
]

export function renderShell(store) {
  const route = store.route
  const active = route.name === 'character' ? 'home' : route.name

  const screen = {
    home: renderHome,
    new: renderNew,
    character: renderCharacter,
    library: renderLibrary,
    sessions: renderSessions,
    dev: renderDev,
  }[route.name]?.(store) ?? renderHome(store)

  return h('div', { class: 'frame' },
    h('header', { class: 'nav' },
      h('div', { class: 'nav__title' }, 'Goobable ', h('b', {}, 'Dungeon')),
      h('nav', { class: 'tabs' },
        ...NAV.map((item) =>
          h('button', {
            class: 'tab',
            type: 'button',
            'aria-selected': item.id === active ? 'true' : null,
            onClick: () => store.go({ name: item.id }),
          }, item.label))),
      h('div', { class: 'nav__right' },
        h('a', { class: 'chip chip--key', href: '#/dev', title: `build ${BUILD}` }, 'dev'))),
    h('div', {
      class: 'screen',
      style: screen.length > 1 ? { gridTemplateRows: 'auto minmax(0, 1fr)' } : null,
    }, ...screen),
    flashBar(store))
}

/**
 * One line for things the app has to *say*: "2 character(s) exported", "Cleric is
 * capped at 6 — unprepare one first", "Import failed: …".
 *
 * Seven places were already setting `store.flash = { tone, text }` and nothing was
 * reading it, so every one of those messages was silent — the export button would
 * have been the eighth. It floats over the frame instead of taking a grid row, so
 * nothing shifts when a message appears, and it dismisses itself.
 *
 * Only the `{ tone, text }` shape is rendered here. A bare string is the creator's
 * inline warning and its own frame already shows it.
 */
function flashBar(store) {
  const flash = store.flash
  if (!flash || typeof flash !== 'object') return null
  if (store.flashShown !== flash) {
    store.flashShown = flash
    const timer = setTimeout(() => {
      if (store.flash === flash) {
        store.flash = null
        store.emit()
      }
    }, 4000)
    // In Node the toast must not hold the process open; in a browser this is a number.
    timer?.unref?.()
  }
  return h('div', { class: `flashbar flashbar--${flash.tone ?? 'good'}` }, flash.text)
}
