/**
 * Reload, from inside the window.
 *
 * The desktop shell has no browser chrome, so F5 is the only recovery the
 * recipient has after editing a pack file or pulling a new build — and it is the
 * first thing anyone tries. Browsers do this themselves; the shell does not, so
 * the app asks for the three spellings people actually press.
 *
 * `win` is a parameter so this can be installed on something other than the
 * global page (and so a test can hand it a fake), not because the app needs it.
 */

const RELOADS = new Set(['F5'])

/**
 * Bind the reload keys. Returns the uninstall, which removes every listener this
 * call added — the shell may rebuild the page without reloading it.
 */
export function installReloadKey(win = globalThis) {
  const onKeyDown = (event) => {
    // Something already handled this key (a field, an overlay, a shortcut):
    // reloading out from under it would throw away whatever it was doing.
    if (event?.defaultPrevented) return

    const key = event?.key
    const modified = Boolean(event?.ctrlKey || event?.metaKey)
    const reload = RELOADS.has(key) || (modified && (key === 'r' || key === 'R'))
    if (!reload) return

    event.preventDefault?.()
    win.reload()
  }

  win.addEventListener('keydown', onKeyDown)
  return () => win.removeEventListener('keydown', onKeyDown)
}
