import { createStore } from './store.js'
import { renderShell } from './shell.js'
import { mount } from './dom.js'
import { createOverlay, createTooltip } from './ui.js'

const root = document.getElementById('app')

mount(root, document.createTextNode('loading…'))

try {
  const store = await createStore()
  store.overlay = createOverlay()
  store.tooltip = createTooltip()
  document.body.append(store.overlay.element, store.tooltip.element)
  globalThis.__store = store // for the console; the app itself never needs it

  store.subscribe((s) => mount(root, renderShell(s)))
  window.addEventListener('hashchange', () => store.syncFromHash())

  await store.refresh()
  store.syncFromHash()
} catch (err) {
  mount(root, (() => {
    const box = document.createElement('pre')
    box.className = 'devjson'
    box.textContent = `Failed to start\n\n${err?.stack ?? err}`
    return box
  })())
  throw err
}
