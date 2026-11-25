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
    }, ...screen))
}
