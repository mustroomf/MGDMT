/**
 * F5 has to work in the shell.
 *
 * In a browser the reload key is the browser's job. In the desktop window there
 * is no browser chrome, so a `git pull` or a pack edit would need a close and
 * reopen — and "press F5" is the first thing anyone tries after editing a YAML
 * file. Ctrl+R and Cmd+R come along because those are the same reflex.
 *
 * The listener is installed on the window object rather than read from
 * `globalThis` inside the module, so this test can hand it a fake one.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { installReloadKey } from '../app/shell-keys.js'

function fakeWindow() {
  const listeners = {}
  let reloads = 0
  return {
    addEventListener: (type, fn) => { (listeners[type] ??= new Set()).add(fn) },
    removeEventListener: (type, fn) => { listeners[type]?.delete(fn) },
    reload: () => { reloads++ },
    fire: (type, event) => { for (const fn of listeners[type] ?? []) fn(event) },
    get reloads() { return reloads },
    get bound() { return Object.values(listeners).reduce((n, s) => n + s.size, 0) },
  }
}

test('shell-keys: F5 reloads the page', () => {
  const win = fakeWindow()
  installReloadKey(win)
  win.fire('keydown', { key: 'F5', ctrlKey: false, metaKey: false, preventDefault() {} })
  assert.equal(win.reloads, 1)
})

test('shell-keys: Ctrl+R and Cmd+R reload; R alone does not', () => {
  const win = fakeWindow()
  installReloadKey(win)
  win.fire('keydown', { key: 'r', ctrlKey: true, preventDefault() {} })
  win.fire('keydown', { key: 'r', metaKey: true, preventDefault() {} })
  win.fire('keydown', { key: 'r', preventDefault() {} })
  assert.equal(win.reloads, 2)
})

test('shell-keys: the returned uninstall removes every listener', () => {
  const win = fakeWindow()
  const off = installReloadKey(win)
  assert.ok(win.bound > 0)
  off()
  assert.equal(win.bound, 0)
})
