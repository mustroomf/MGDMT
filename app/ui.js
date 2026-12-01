/**
 * Inspector and overlay.
 *
 * The right-hand panel is a pure read-only display driven by hover. It must
 * not re-render the screen on every mouse move — that would rebuild the node
 * list under the cursor — so it owns its own DOM and screens push entries in.
 */

import { h, clear } from './dom.js'

export function createInspector(mountPoint, home) {
  const host = mountPoint
  const defaultEntry = home ?? {
    kicker: 'Inspector',
    title: 'Hover anything',
    body: ['Trait, class, node or option — the description shows here. Nothing on this side is clickable.'],
  }

  function show(entry) {
    clear(host)
    host.append(render(entry ?? defaultEntry))
  }

  const render = inspectorCard

  show(defaultEntry)
  return { host, show, element: host, reset: () => show(defaultEntry) }
}

/** In-page notice. Not window.alert: it sits over the layout and waits. */
export function createOverlay() {
  const layer = h('div', { class: 'overlay', hidden: true })

  function close() {
    layer.hidden = true
    clear(layer)
  }

  function open({ title, body, content = null, actions = [] }) {
    clear(layer)
    layer.append(
      h('div', { class: 'overlay__scrim', onClick: close }),
      h('div', { class: 'overlay__card', role: 'dialog', 'aria-modal': 'true' },
        h('span', { class: 'overlay__kicker' }, title ?? 'Hold on'),
        body ? h('p', { class: 'overlay__body' }, body) : null,
        // A dialog that needs an input is still a dialog: the form goes between the
        // sentence and the buttons, and the buttons read the fields through their
        // own closures.
        content,
        h('div', { class: 'btnrow' },
          ...actions.map((a) =>
            h('button', {
              class: `btn${a.primary ? ' btn--primary' : ''}`,
              type: 'button',
              onClick: () => {
                close()
                a.onClick?.()
              },
            }, a.label)),
          h('button', { class: 'btn btn--quiet', type: 'button', onClick: close }, 'Close'))),
    )
    layer.hidden = false
  }

  return { element: layer, open, close }
}

/**
 * Cursor-anchored tooltip. Used for traits, where the answer should appear
 * where you are looking rather than in a distant panel.
 */
export function createTooltip() {
  const el = document.createElement('div')
  el.className = 'tipcard'
  el.hidden = true

  const place = (target) => {
    const r = target.getBoundingClientRect()
    el.style.left = `${Math.min(r.left, window.innerWidth - 300)}px`
    el.style.top = `${r.bottom + 6}px`
  }

  // A row list, for a number that has to be explained rather than described:
  // "Base 15 / Soldier +2 / 17". Values stay right-aligned so the arithmetic
  // reads down the column.
  const rows = (items) => {
    const dl = document.createElement('dl')
    dl.className = 'tipcard__rows'
    for (const row of items) {
      const line = document.createElement('div')
      line.append(
        Object.assign(document.createElement('dt'), { textContent: row.label }),
        Object.assign(document.createElement('dd'), { textContent: row.value }),
      )
      if (row.emphasis) line.className = 'tipcard__row--total'
      dl.append(line)
    }
    return dl
  }

  return {
    element: el,
    show(target, title, body) {
      el.replaceChildren(
        Object.assign(document.createElement('b'), { textContent: title }),
        Array.isArray(body)
          ? rows(body)
          : Object.assign(document.createElement('p'), { textContent: body }),
      )
      el.hidden = false
      place(target)
    },
    hide() {
      el.hidden = true
    },
  }
}

/**
 * One inspector card. Exported because the hover popover shows *the same card* the
 * right-hand panel does — the panel is where the answer lives, and a long list
 * scrolls it out of sight.
 */
export function inspectorCard(entry) {
  return h('div', { class: 'detail' },
    entry.kicker ? h('span', { class: 'detail__kicker' }, entry.kicker) : null,
    h('div', { class: 'detail__head' },
      entry.icon ? h('span', { class: 'detail__icon' }, entry.icon) : null,
      h('h2', { class: 'detail__title' }, entry.title ?? '')),
    entry.chips?.length
      ? h('div', { class: 'chiprow' }, ...entry.chips.map((text) => h('span', { class: 'chip chip--key' }, text)))
      : null,
    // A printed stat block is a list of labelled lines, not a boxed table:
    // label left in faint mono, value right in ink, no frame between them.
    entry.statline?.length
      ? h('dl', { class: 'sblock' },
          ...entry.statline.map((line) =>
            h('div', { class: `sblock__row${line.wide ? ' sblock__row--wide' : ''}` },
              h('dt', {}, line.label),
              h('dd', {}, line.node ?? String(line.value ?? '')))))
      : null,
    // `body` entries are prose: a string becomes a paragraph, a node is taken
    // as the paragraph itself so it can carry inline marks (dice, emphasis).
    ...(entry.body ?? []).filter(Boolean).map((p) =>
      p instanceof Node && p.tagName === 'P' ? p : h('p', { class: 'detail__prose' }, p)),
    entry.stats?.length
      ? h('dl', { class: 'detail__stats' },
          ...entry.stats.map((s) =>
            h('div', { class: `detail__stat${s.wide ? ' detail__stat--wide' : ''}` },
              h('dt', {}, s.label), h('dd', {}, String(s.value)))))
      : null,
  )
}

/**
 * The card, where the cursor is.
 *
 * The inspector lives in a fixed panel, which is fine until the list it describes
 * is taller than the screen: you hover row 40, the answer appears next to row 1,
 * and reading it means scrolling away from what you were looking at. So a dwell of
 * 200 ms shows *the same card* floating beside the row.
 *
 * Why a delay rather than instantly: a cursor crossing a list would otherwise fire
 * a card per row, which reads as flicker. 200 ms is long enough that passing
 * through is silent and short enough that stopping feels immediate.
 */
export function createHoverCard({ delay = 200 } = {}) {
  const el = h('div', { class: 'hovercard' })
  el.hidden = true
  let timer = null

  /**
   * Anchor the card to the row, and keep it on screen.
   *
   * The first version clamped the *top* to a fixed guess at the card's height,
   * which meant a row near the bottom of the window got a card drawn over it — the
   * one place a hover card must never be, because it covers the thing you are
   * reading. Now the card is measured after it is in the layout: below the row if
   * it fits, above it if it does not, and the height capped so a long description
   * scrolls inside the card instead of running off the screen.
   */
  const place = (target) => {
    const rect = target?.getBoundingClientRect?.()
    if (!rect || typeof window === 'undefined') return
    const gap = 10
    const width = Math.min(340, window.innerWidth - gap * 2)

    const below = window.innerHeight - rect.bottom - gap
    const above = rect.top - gap
    // Flip above when below is too tight and above is roomier; otherwise below.
    const openUp = below < 220 && above > below
    const maxHeight = Math.max(140, Math.min(openUp ? above : below, window.innerHeight * 0.7))
    el.style.maxHeight = `${maxHeight}px`
    el.style.width = `${width}px`

    const left = rect.right + gap + width <= window.innerWidth
      ? rect.right + gap
      : Math.max(gap, Math.min(rect.left - width - gap, window.innerWidth - width - gap))
    el.style.left = `${left}px`
    el.style.top = openUp ? `${Math.max(gap, rect.top - gap - maxHeight)}px` : `${rect.bottom + gap}px`
  }

  const hide = () => {
    if (timer) clearTimeout(timer)
    timer = null
    el.hidden = true
    clear(el)
  }

  return {
    element: el,
    /**
     * `target` is the row; `build` is called only when the delay has elapsed, so a
     * screen never pays for forty cards it will not show.
     */
    show(target, build) {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        const entry = typeof build === 'function' ? build() : build
        if (!entry) return
        clear(el)
        el.append(inspectorCard(entry))
        el.hidden = false
        place(target)
      }, delay)
      if (typeof timer?.unref === 'function') timer.unref()
    },
    hide,
  }
}
