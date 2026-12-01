/** App state and navigation. No framework: a store plus a render callback. */

import { createPlatform, enforceDataVersion } from './platform.js'
import { loadContent } from './content-loader.js'
import { blankCharacter, fillChoices } from './create.js'
import { withMaxGain } from '../engine/vitals.js'

/**
 * The store, optionally built over a supplied platform and content.
 *
 * The injection is for tests: `saveCharacter` is the one place that knows both documents, so the
 * rule that a rising maximum carries the remainder (engine/vitals.js `withMaxGain`) lives there —
 * and a rule that lives at the persistence boundary has to be tested *at* that boundary, not only
 * as a pure function.
 */
export async function createStore({ platform: givenPlatform, content: givenContent } = {}) {
  const retired = enforceDataVersion()
  const [content, platform] = await Promise.all([
    givenContent ?? loadContent(),
    Promise.resolve(givenPlatform ?? createPlatform()),
  ])

  const store = {
    content,
    platform,
    retired,
    characters: [],
    sessions: [],
    characterDocs: [],
    // `hpAmount` is the typed change, not a number: it starts empty so the field
    // shows its placeholder instead of pretending every character takes 1 damage.
    // `preparedOpen` is keyed by casting class: the picker edits one list, so one
    // flag for the page opened classes the player never touched.
    ui: { sheetTab: 'skills', sheetKey: null, buildNode: null, hpAmount: '', preparedOpen: {} },
    draft: null,
    flash: null,
    working: null,
    overlay: null,
    tooltip: null,
    hoverCard: null,
    route: { name: 'home' },
    listeners: new Set(),

    subscribe(fn) {
      this.listeners.add(fn)
      return () => this.listeners.delete(fn)
    },

    emit() {
      for (const fn of this.listeners) fn(this)
    },

    /** Drop every stored document and start over, keeping the data version. */
    async resetLibrary() {
      for (const kind of ['character', 'session']) {
        for (const id of await this.platform.list(kind)) await this.platform.remove(kind, id)
      }
      this.working = null
      this.draft = null
      await this.refresh()
    },

    async refresh() {
      this.characters = await this.platform.list('character')
      this.sessions = await this.platform.list('session')
      // documents are ~2 KB of picks; loading them all keeps the home screen honest
      this.characterDocs = []
      for (const meta of this.characters) {
        const doc = await this.platform.load('character', meta.id)
        if (doc) this.characterDocs.push(doc)
      }
      this.emit()
    },

    async character(id) {
      return this.platform.load('character', id)
    },

    async saveCharacter(input) {
      // One place that keeps the report flag true, so no mutation has to.
      // It is also the one place that knows the *previous* document, which is what makes a
      // rising maximum carry the remainder with it (engine/vitals.js `withMaxGain`): a level,
      // an ASI that raises CON, a feat, a species change — every path obeys the rule once.
      let previous = null
      try {
        previous = await this.platform.load('character', input.id)
      } catch {
        // A brand-new character has nothing to compare against; nothing to carry either.
      }
      const carried = previous ? withMaxGain(previous, input, this.content) : input
      const doc = {
        ...carried,
        config: { ...(carried.config ?? {}), multiclassing: (carried.classes ?? []).length > 1 },
      }
      await this.platform.save('character', doc)
      await this.refresh()
      return doc
    },

    async create(spec) {
      const doc = fillChoices(blankCharacter(this.content, spec), this.content)
      await this.saveCharacter(doc)
      return doc
    },

    go(route) {
      this.route = route
      location.hash = toHash(route)
      this.emit()
    },

    /** Route from the current hash, so reloading keeps you where you were. */
    syncFromHash() {
      this.route = parseHash(location.hash)
      this.emit()
    },
  }

  if (!platform.available) throw new Error('this browser has no localStorage; storage is unavailable')
  return store
}

export function toHash(route) {
  if (route.name === 'character') return `#/c/${route.id}/${route.tab ?? 'leveling'}`
  if (route.name === 'new') return '#/new'
  if (route.name === 'library') return '#/library'
  if (route.name === 'sessions') return '#/sessions'
  if (route.name === 'dev') return '#/dev'
  return '#/home'
}

export function parseHash(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean)
  if (parts[0] === 'c' && parts[1]) return { name: 'character', id: parts[1], tab: parts[2] ?? 'leveling' }
  if (parts[0] === 'new') return { name: 'new' }
  if (parts[0] === 'library') return { name: 'library' }
  if (parts[0] === 'sessions') return { name: 'sessions' }
  if (parts[0] === 'dev') return { name: 'dev' }
  return { name: 'home' }
}
