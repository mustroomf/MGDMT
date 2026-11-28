/**
 * The carry rule, at the boundary where it lives.
 *
 * `withMaxGain` is a pure function and is tested as one; but a pure function nobody calls changes
 * nothing. `store.saveCharacter` is the single place that holds both the stored document and the
 * incoming one, so the rule is applied there — and this test drives that method, not the function,
 * with the smallest platform that behaves like the real one.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { loadContent } from '../dev/load.js'
import { createStore } from '../app/store.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive } from '../engine/derive.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function fakePlatform(seed = {}) {
  const store = new Map(Object.entries(seed).map(([id, doc]) => [id, JSON.stringify(doc)]))
  return {
    store,
    // `createStore` refuses a platform that cannot persist, which is the right guard for a
    // browser and a lie in a test — so the fake says it is available.
    available: true,
    async list(kind) { return [] },
    async load(kind, id) {
      const raw = store.get(`${kind}/${id}`)
      return raw ? JSON.parse(raw) : null
    },
    async save(kind, doc) {
      store.set(`${kind}/${doc.id}`, JSON.stringify(doc))
      return doc
    },
  }
}

function fighter(level = 4) {
  return fillChoices(blankCharacter(content, {
    name: 'Riser',
    classes: [{ classId: 'srd-5.2.1:fighter', level }],
    abilities: { str: 14, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
  }), content)
}

test('save: levelling up through the store raises current HP by the maximum', async () => {
  const atFour = fighter(4)
  const maxFour = derive(atFour, content).hpMax
  const hurt = { ...atFour, hp: { current: maxFour - 12 } }
  // Seeded under the character's own id — the store loads the previous document by that id, and
  // a fake keyed by a different one would silently make the rule look broken.
  const platform = fakePlatform({ [`character/${hurt.id}`]: hurt })
  const store = await createStore({ platform, content })

  const atFive = { ...hurt, level: 5, classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }] }
  const saved = await store.saveCharacter(atFive)

  const maxFive = derive(saved, content).hpMax
  assert.ok(maxFive > maxFour, 'the level raised the maximum')
  assert.equal(saved.hp.current, maxFive - 12, 'and the damage taken is still 12')

  // Saved, not just returned: the next load sees the same number.
  const reloaded = await platform.load('character', hurt.id)
  assert.equal(reloaded.hp.current, maxFive - 12)
})

test('save: a character at 0 HP is not revived by levelling', async () => {
  const atFour = fighter(4)
  const down = { ...atFour, hp: { current: 0 } }
  const platform = fakePlatform({ [`character/${down.id}`]: down })
  const store = await createStore({ platform, content })

  const saved = await store.saveCharacter({
    ...down, level: 5, classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
  })
  assert.equal(saved.hp.current, 0)
})

test('save: a new character has nothing to carry, and is stored as given', async () => {
  const platform = fakePlatform()
  const store = await createStore({ platform, content })
  const fresh = fighter(3)
  const saved = await store.saveCharacter(fresh)
  assert.equal(saved.hp.current, derive(fresh, content).hpMax, 'still full at creation')
})
