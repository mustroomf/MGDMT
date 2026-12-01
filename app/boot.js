import { createStore } from './store.js'
import { renderShell } from './shell.js'
import { mount } from './dom.js'
import { createHoverCard, createOverlay, createTooltip } from './ui.js'
import { installReloadKey } from './shell-keys.js'
import { renderFailure } from './failure.js'
import { startUpdateLoop } from './update.js'

// First, before anything can fail: the desktop window has no browser chrome, so
// reloading after a pack edit or a git pull is the app's job.
installReloadKey()

const root = document.getElementById('app')

mount(root, document.createTextNode('loading…'))

try {
  const store = await createStore()
  store.overlay = createOverlay()
  store.tooltip = createTooltip()
  // The card follows the cursor, for lists taller than the window.
  store.hoverCard = createHoverCard()
  document.body.append(store.overlay.element, store.tooltip.element, store.hoverCard.element)
  globalThis.__store = store // for the console; the app itself never needs it

  store.subscribe((s) => mount(root, renderShell(s)))
  window.addEventListener('hashchange', () => store.syncFromHash())

  await store.refresh()
  store.syncFromHash()

  // After the sheet is on screen, never before it: a slow update server must not
  // delay a session. One check now, then a slow repeat while the window stays
  // open — a launch-only check misses sessions that run for hours.
  void startUpdateLoop()
} catch (err) {
  // The message a pack parser produces already names the file and the line, so
  // it is the whole report. The stack goes to the console for whoever wants it.
  console.error(err)
  renderFailure(root, err)
}
