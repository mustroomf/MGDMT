/**
 * Inventory: one page, top down.
 *
 *   EQUIPMENT (wide, every slot incl. empty)  │  COINS (narrow, vertical)
 *   ───────────────────────────────────────────┴──────────────────────────
 *   INVENTORY (everything carried)
 *
 * The screen decides *what* to show; every rule about what may be worn lives
 * in `engine/equipment.js` and is asked, never re-implemented here.
 */

import { h } from '../dom.js'
import { inlineSum, totalOf } from '../../engine/modifiers.js'
import { section, fmt } from '../components.js'
import { SLOTS, MULTI_SLOTS, normalizeEquipped } from '../../engine/schema.js'
import { canEquip, equip, equippedList, unequip, useItem, weaponProperties } from '../../engine/equipment.js'
import { COINS, gpEquivalent, normalizeCoins, parseAmount } from '../coins.js'
import { commit } from './leveling.js'
import { itemIcon } from '../icons.js'
import { icon } from '../components.js'

const SLOT_LABEL = {
  main_hand: 'main hand',
  off_hand: 'off hand',
  main_hand_ranged: 'main ranged',
  off_hand_ranged: 'off ranged',
  illumination: 'illumination',
  amulet: 'amulet',
  ring1: 'ring 1',
  ring2: 'ring 2',
  head: 'head',
  back: 'back',
  torso: 'torso',
  legs: 'legs',
  misc: 'misc',
}

const COIN_LABEL = { cp: 'cp', sp: 'sp', ep: 'ep', gp: 'gp', pp: 'pp' }
const COIN_NAME = { cp: 'copper', sp: 'silver', ep: 'electrum', gp: 'gold', pp: 'platinum' }

const nameOf = (content, inst) => content.get(inst.itemId)?.name ?? inst.itemId.split(':').pop()
const weightOf = (content, inst) => {
  const per = content.get(inst.itemId)?.weight
  return typeof per === 'number' ? per * inst.qty : 0
}
const fmtWeight = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

export function renderInventory(store, doc, sheet, inspector) {
  const content = store.content
  const equipped = normalizeEquipped(doc.equipped)
  const carried = doc.items ?? []
  const openSlot = store.ui.invSlot ?? null

  const center = h('main', { class: 'panel--open' },
    h('div', { class: 'panel inv' },

      equipmentPanel(store, doc, sheet, inspector, equipped, openSlot),
      coinsPanel(store, doc, inspector),

      h('div', {},
        section('Inventory', carried.length),
        // Carrying capacity is a rule with a number, and until now the only
        // weight anywhere was per item. The row is the sum against the limit.
        h('p', { class: `inv__weight${sheet.overCapacity ? ' inv__weight--over' : ''}` },
          `${fmtWeight(sheet.weight)} lb carried · ${fmtWeight(sheet.capacity)} lb limit`,
          sheet.overCapacity
            ? ' — over the limit: Speed 5 ft while dragging, lifting or pushing'
            : ''),
        carried.length
          ? h('div', { class: 'inv__list' }, ...carried.map((inst) => itemRow(store, doc, sheet, inspector, inst)))
          : h('p', { class: 'detail__prose' }, 'Nothing carried.')),
    ),
  )

  return { center, right: inspector.element }
}

/* ── equipment ──────────────────────────────────────────────────────────── */

function equipmentPanel(store, doc, sheet, inspector, equipped, openSlot) {
  const content = store.content
  const byUid = new Map((doc.items ?? []).map((inst) => [inst.uid, inst]))
  const attuned = equippedList(doc, content).filter((w) => w.def.attunement === true).length

  const rows = SLOTS.map((slot) => {
    if (MULTI_SLOTS.has(slot)) {
      const entries = (equipped[slot] ?? []).map((uid) => byUid.get(uid)).filter(Boolean)
      return h('div', { class: 'slot slot--multi' },
        h('span', { class: 'slot__name' }, SLOT_LABEL[slot]),
        h('span', { class: 'slot__value' },
          entries.length
            ? entries.map((inst) => h('span', { class: 'slot__chip' },
                nameOf(content, inst),
                h('button', {
                  class: 'slot__drop',
                  type: 'button',
                  title: 'Take off',
                  onClick: () => {
                    const result = unequip(doc, slot, inst.uid, content)
                    if (result.doc) commit(store, result.doc)
                  },
                }, '×')))
            : h('span', { class: 'slot__empty' }, '—')),
        pickerToggle(store, slot, openSlot),
        openSlot === slot ? picker(store, doc, sheet, slot) : null)
    }

    const inst = equipped[slot] ? byUid.get(equipped[slot]) : null
    return h('div', { class: 'slot' + (openSlot === slot ? ' slot--open' : '') },
      h('span', { class: 'slot__name' }, SLOT_LABEL[slot]),
      h('button', {
        class: 'slot__value slot__value--btn',
        type: 'button',
        onMouseEnter: () => {
          const def = inst ? content.get(inst.itemId) : null
          inspector.show({
            kicker: 'Slot',
            title: SLOT_LABEL[slot],
            body: def
              ? describeItem(def, doc, sheet, content)
              : ['Empty. Click to see what can go here.'],
          })
        },
        onClick: () => {
          store.ui.invSlot = openSlot === slot ? null : slot
          store.emit()
        },
      }, inst ? nameOf(content, inst) : '—'),
      inst
        ? h('button', {
            class: 'slot__drop',
            type: 'button',
            title: 'Take off',
            onClick: () => {
              const result = unequip(doc, slot, inst.uid, content)
              if (result.doc) commit(store, result.doc)
            },
          }, '×')
        : h('span', { class: 'slot__drop slot__drop--none' }),
      openSlot === slot ? picker(store, doc, sheet, slot) : null)
  })

  return h('section', { class: 'inv__equipment' },
    h('div', { class: 'section' },
      h('span', { class: 'section__label' }, 'Equipment'),
      h('span', { class: 'section__rule' }),
      h('span', { class: 'section__count' }, `${attuned}/3 attuned`)),
    ...rows)
}

function pickerToggle(store, slot, openSlot) {
  return h('button', {
    class: 'slot__drop',
    type: 'button',
    title: 'Add to misc',
    onClick: () => {
      store.ui.invSlot = openSlot === slot ? null : slot
      store.emit()
    },
  }, '+')
}

function picker(store, doc, sheet, slot) {
  const content = store.content
  const options = (doc.items ?? [])
    .map((inst) => ({ inst, reason: canEquip(doc, inst.uid, slot, content) }))
    .filter((entry) => entry.reason === null)

  return h('div', { class: 'slot__picker' },
    options.length
      ? options.map(({ inst }) =>
          h('button', {
            class: 'slot__option',
            type: 'button',
            onClick: () => {
              const result = equip(doc, inst.uid, slot, content)
              store.ui.invSlot = null
              if (result.doc) commit(store, result.doc)
            },
          }, nameOf(content, inst),
            h('span', { class: 'slot__optionmeta' }, `×${inst.qty}`)))
      : h('p', { class: 'slot__option slot__option--none' },
          slot === 'misc' ? 'Nothing else can be worn.' : 'Nothing carried fits this slot.'))
}

/** The inspector body for one item, shared by slots and the list. */
/**
 * The item card, in the order a DM reads it: what the thing *is*, then what its
 * properties do, then this character's numbers.
 *
 * The first paragraph is the pack's prose (inherited through `extends`, so a
 * family of swords says one thing once). The second is generated from
 * `properties`, never written by hand — the keyword and the rule cannot drift
 * apart that way. The numbers last, because they change and the rest does not.
 */
export function describeItem(def, doc, sheet, content = null, { weightLine = true } = {}) {
  const lines = []
  if (def.description) lines.push(def.description.trim())
  for (const entry of weaponProperties(def)) lines.push(entry.text)
  if (def.mastery) {
    const mastery = content?.get(`srd-5.2.1:${def.mastery}`) ?? content?.get(def.mastery)
    // `sheet.masteries` is one row per weapon whose mastery this character has
    // unlocked, so the question is about this weapon, not about the property.
    const unlocked = (sheet.masteries ?? []).some((entry) => entry.weaponId === def.id)
    lines.push(`Mastery · ${mastery?.name ?? def.mastery}${unlocked ? '' : ' (not unlocked for this character)'}`
      + `${mastery?.summary ? ` — ${mastery.summary}` : ''}`)
  }
  if (Array.isArray(def.damage)) {
    const attack = sheet.attacks.find((a) => a.name === def.name)
    for (const [index, part] of def.damage.entries()) {
      // The ability modifier rides the weapon's own dice, once, and an off-hand
      // attack does not get it at all (5.2.1, Light).
      const bonus = attack && index === 0 ? totalOf(sheet, 'damage', { slot: attack.slot }) : 0
      const dice = `${part.dice}${bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : ''}`
      lines.push(`${dice} ${part.type}`
        + (attack ? ` · ${fmt(attack.toHit.total)} to hit (${inlineSum(sheet, 'attack', { slot: attack.slot, fmt }).join(' · ')})` : ''))
    }
  }
  if (typeof def.armorBase === 'number') {
    lines.push(`Armour: base ${def.armorBase}, dexterity ${def.dexCap === 0 ? 'ignored' : `up to +${def.dexCap ?? 99}`}`)
  }
  if (typeof def.shieldBonus === 'number') lines.push(`Shield: +${def.shieldBonus} AC`)
  if (typeof def.effects?.ac === 'number') lines.push(`+${def.effects.ac} AC while worn`)
  if (def.use) {
    lines.push(`Use: ${def.use.cost}${def.use.effect?.length ? ` · ${def.use.effect.map((e) => e.kind).join(', ')}` : ''}`)
  }
  if (def.attunement) lines.push('Requires attunement')
  // the row's chips already carry the stack's weight, so the list omits it there
  if (weightLine && typeof def.weight === 'number') lines.push(`${def.weight} lb each`)
  return lines.length ? lines : ['No structured fields; this is gear.']
}

/* ── coins ──────────────────────────────────────────────────────────────── */

function coinsPanel(store, doc, inspector) {
  const coins = normalizeCoins(doc.coins)

  const field = (kind) => h('label', { class: 'coin', title: `${COIN_NAME[kind]} pieces` },
    h('span', { class: 'coin__name' }, COIN_LABEL[kind]),
    h('input', {
      class: 'coin__input',
      type: 'text',
      inputmode: 'numeric',
      value: String(coins[kind]),
      'aria-label': `${COIN_NAME[kind]} pieces`,
      onMouseEnter: () => inspector.show({
        kicker: 'Coins',
        title: COIN_NAME[kind],
        body: ['Type an amount, or +5 / -3 to adjust what is there.', 'An empty box rolls back.'],
      }),
      onKeyDown: (event) => {
        if (event.key === 'Enter') event.target.blur()
      },
      onBlur: (event) => {
        const next = parseAmount(event.target.value, coins[kind])
        if (next === null) {
          event.target.value = String(coins[kind])
          return
        }
        if (next === coins[kind]) {
          event.target.value = String(next)
          return
        }
        commit(store, { ...doc, coins: { ...coins, [kind]: next } })
      },
    }))

  return h('section', { class: 'inv__coins' },
    h('div', { class: 'coin__total' },
      h('span', { class: 'coin__totalcap' }, 'GP'),
      h('span', { class: 'coin__totalnum' }, fmtWeight(gpEquivalent(coins)))),
    h('div', { class: 'coin__pools' }, ...COINS.map(field)))
}

/* ── inventory list ─────────────────────────────────────────────────────── */

function itemRow(store, doc, sheet, inspector, inst) {
  const content = store.content
  const def = content.get(inst.itemId)
  const cost = def?.use?.cost ?? null
  const worn = SLOTS.filter((slot) => {
    const value = normalizeEquipped(doc.equipped)[slot]
    return MULTI_SLOTS.has(slot) ? value.includes(inst.uid) : value === inst.uid
  })

  return h('div', {
    class: 'itemrow',
    onMouseEnter: () => inspector.show({
      kicker: worn.length ? `Worn · ${SLOT_LABEL[worn[0]]}` : 'Carried',
      title: def?.name ?? inst.itemId,
      chips: [cost, typeof def?.weight === 'number' ? `${fmtWeight(def.weight)} lb` : null].filter(Boolean),
      body: def
        ? describeItem(def, doc, sheet, content, { weightLine: false })
        : ['This item is not installed in any pack.'],
    }),
  },
    icon(itemIcon(def) ?? { glyph: 'item', tone: 'item' }),
    h('span', { class: 'itemrow__name' }, def?.name ?? inst.itemId),
    h('span', { class: 'itemrow__meta' }, `×${inst.qty}`),
    h('span', { class: 'itemrow__meta' }, `${fmtWeight(weightOf(content, inst))} lb`),
    def?.use
      ? h('button', {
          class: 'itemrow__use',
          type: 'button',
          title: `${def.use.cost} to use`,
          onClick: () => {
            const result = useItem(doc, inst.uid, content, { hpMax: sheet.hpMax })
            if (result.doc) commit(store, result.doc)
          },
        }, `use · ${cost}`)
      : h('span', { class: 'itemrow__use itemrow__use--none' }))
}
