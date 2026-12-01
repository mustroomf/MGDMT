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

import { clear, h } from '../dom.js'
import { inlineSum, totalOf } from '../../engine/modifiers.js'
import { section, fmt } from '../components.js'
import { SLOTS, MULTI_SLOTS, normalizeEquipped } from '../../engine/schema.js'
import { canEquip, equip, equippedList, unequip, useItem, weaponProperties } from '../../engine/equipment.js'
import {
  addToInventory, adjustQty, customItems, itemFor, makeCustomItem, priceOf,
} from '../../engine/custom-items.js'
import { COINS, gpEquivalent, normalizeCoins, parseAmount } from '../coins.js'
import { commit } from './leveling.js'
import { titleCase } from '../labels.js'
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

const nameOf = (doc, content, inst) => itemFor(doc, content, inst.itemId)?.name
  ?? inst.itemId.split(':').pop()
/**
 * "0 gp" is a price. An item the book does not price is *unpriced*, and the table cell
 * has to be able to say nothing at all.
 */
function costCell(def, inst) {
  const priced = (def?.value !== undefined && def?.value !== null) || typeof def?.price === 'number'
  if (!priced) return def?.rarity ? '—' : '0 gp'
  return `${fmtWeight(priceOf(def) * inst.qty)} gp`
}

function weightCell(doc, content, inst) {
  const def = itemFor(doc, content, inst.itemId)
  const each = typeof def?.weight === 'number' ? def.weight : null
  if (each === null) return '—'
  return `${fmtWeight(weightOf(doc, content, inst))} lb`
}

const weightOf = (doc, content, inst) => {
  const per = itemFor(doc, content, inst.itemId)?.weight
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
        h('div', { class: 'inv__list' },
          addItemRow(store, doc),
          carried.length
            ? h('div', { class: 'inv__rows' },
                ...carried.map((inst) => itemRow(store, doc, sheet, inspector, inst)))
            : h('p', { class: 'detail__prose' }, 'Nothing carried.'))),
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
                nameOf(doc, content, inst),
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
          const def = inst ? itemFor(doc, content, inst.itemId) : null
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
      }, inst ? nameOf(doc, content, inst) : '—'),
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
          }, nameOf(doc, content, inst),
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
  // Rarity first, because it is the line a DM reads before anything else: what this is
  // and how hard it should have been to find.
  if (def.rarity) lines.push(`${titleCase(String(def.rarity))}${def.attunement ? ', requires attunement' : ''}`)
  else if (def.attunement) lines.push('Requires attunement')
  if (def.charges) {
    lines.push(`${def.charges.max} charge${def.charges.max === 1 ? '' : 's'}`
      + (def.charges.regain ? ` · ${def.charges.regain}` : ''))
  }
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

/**
 * One carried row.
 *
 * The two controls are `−` and `+`, on **every** item: the list is the player's
 * record of what is in the sack, and a row you cannot change is a row you cannot
 * correct. `−` on the last one removes it (and takes it off if it was worn), `+`
 * adds another.
 *
 * `−` still *uses* a usable item rather than merely counting down when the item has
 * a printed use cost, because "spend one potion" is what a player means and the
 * healing has to happen somewhere. Anything else just counts.
 */
function itemRow(store, doc, sheet, inspector, inst) {
  const content = store.content
  const def = itemFor(doc, content, inst.itemId)
  const cost = def?.use?.cost ?? null
  const worn = SLOTS.filter((slot) => {
    const value = normalizeEquipped(doc.equipped)[slot]
    return MULTI_SLOTS.has(slot) ? value.includes(inst.uid) : value === inst.uid
  })

  const card = () => ({
    kicker: worn.length ? `Worn · ${SLOT_LABEL[worn[0]]}` : 'Carried',
    title: def?.name ?? inst.itemId,
    chips: [cost, `${fmtWeight(weightOf(doc, content, inst))} lb`, `${fmtWeight(priceOf(def) * inst.qty)} gp`]
      .filter(Boolean),
    body: def
      ? describeItem(def, doc, sheet, content, { weightLine: false })
      : ['This item is not installed in any pack.'],
  })

  const step = (delta) => {
    // Spending the last charge of a usable thing applies its effect; every other
    // case is arithmetic on the count.
    if (delta < 0 && def?.use && inst.qty === 1) {
      const result = useItem(doc, inst.uid, content, { hpMax: sheet.hpMax })
      if (result.doc) commit(store, result.doc)
      return
    }
    const result = adjustQty(doc, inst.uid, delta)
    if (result.doc) commit(store, result.doc)
  }

  return h('div', {
    class: 'itemrow',
    onMouseEnter: (event) => {
      inspector.show(card())
      // `currentTarget` is the row; a caller without an event (a test, a keyboard
      // pass) still gets the panel, just not the floating card.
      store.hoverCard?.show(event?.currentTarget ?? null, card)
    },
    onMouseLeave: () => store.hoverCard?.hide(),
  },
    icon(itemIcon(def) ?? { glyph: 'item', tone: 'item' }),
    h('span', { class: 'itemrow__name' }, def?.name ?? inst.itemId),
    // A magic item from the A–Z prints no price and often no weight, so the cells say
    // nothing instead of claiming "0 gp" — which reads as free rather than unpriced.
    h('span', { class: 'itemrow__meta' }, costCell(def, inst)),
    h('span', { class: 'itemrow__meta' }, weightCell(doc, content, inst)),
    h('span', { class: 'itemrow__stepper' },
      h('button', {
        class: 'itemrow__step',
        type: 'button',
        title: def?.use ? `Use one (${cost})` : 'Remove one',
        'aria-label': `Remove one ${def?.name ?? inst.itemId}`,
        onClick: () => step(-1),
      }, '−'),
      h('span', { class: 'itemrow__qty' }, String(inst.qty)),
      h('button', {
        class: 'itemrow__step',
        type: 'button',
        title: 'Add one',
        'aria-label': `Add one ${def?.name ?? inst.itemId}`,
        onClick: () => step(1),
      }, '+')))
}

/**
 * The Add Item row: it looks like an item because that is where items come from,
 * and its icon slot is a plus because it is not one yet.
 */
function addItemRow(store, doc) {
  return h('button', {
    class: 'itemrow itemrow--add',
    type: 'button',
    onClick: () => openAddItem(store, doc),
  },
    h('span', { class: 'itemrow__addmark' }, '+'),
    h('span', { class: 'itemrow__name' }, 'Add Item'))
}

/**
 * Add an item: pick one that exists, or write a new one down.
 *
 * Existing items come from the packs, so the list is whatever is installed; a
 * created one lives on the document (`engine/custom-items.js`). Both paths end in
 * `addToInventory`, so the row that appears is the same row either way.
 */
function openAddItem(store, doc) {
  const content = store.content

  store.overlay.open({
    title: 'Add an item',
    body: 'Take something that already exists, or write down something new.',
    actions: [
      {
        label: 'Add existing item',
        primary: true,
        onClick: () => openExistingItem(store, doc),
      },
      { label: 'Create new item', onClick: () => openCreateItem(store, doc) },
    ],
  })
}

/**
 * The installed items, as a list with a search box.
 *
 * A pack has fifty-odd items and a homebrew pack can have hundreds, so a flat wall
 * of buttons is the wrong shape: the table almost always knows the word it is
 * looking for ("rope"). The list is filtered in place rather than by re-opening the
 * dialog, because re-opening would drop the caret out of the field after one
 * letter.
 */
function openExistingItem(store, doc) {
  const items = store.content.list('item')
  const list = h('div', { class: 'itemlist' })

  const paint = (query) => {
    const needle = String(query ?? '').trim().toLowerCase()
    // `clear`, not `childNodes.length = 0`: in a browser `childNodes` is a live
    // NodeList with a read-only `length`, and assigning it throws — inside a click
    // handler, which is why the dialog simply vanished instead of opening.
    clear(list)
    const matches = needle
      ? items.filter((def) => String(def.name ?? def.id).toLowerCase().includes(needle))
      : items
    if (!matches.length) {
      list.append(h('p', { class: 'detail__prose' }, `Nothing installed matches “${needle}”.`))
      return
    }
    for (const def of matches) {
      list.append(h('button', {
        class: 'itemlist__row',
        type: 'button',
        onClick: () => {
          const result = addToInventory(doc, def.$id ?? def.id)
          if (result.doc) commit(store, result.doc)
          store.overlay.close()
        },
      },
        h('span', { class: 'itemlist__name' }, def.name ?? def.id),
        h('span', { class: 'itemlist__meta' }, `${fmtWeight(priceOf(def))} gp`)))
    }
  }

  paint('')
  store.overlay.open({
    title: 'Add existing item',
    body: `${items.length} items installed.`,
    content: h('div', { class: 'itemsearch' },
      h('input', {
        class: 'field itemsearch__input',
        type: 'search',
        placeholder: 'Search items…',
        'aria-label': 'Search items',
        onInput: (event) => paint(event.target.value),
      }),
      list),
    actions: [
      { label: 'Back', onClick: () => openAddItem(store, doc) },
    ],
  })
}

/**
 * The create form. Only the name is required — a table often knows what a thing is
 * called long before it knows what it weighs.
 */
function openCreateItem(store, doc) {
  const fields = { name: '', description: '', weight: '', price: '' }
  const input = (key, label, extra = {}) => h('label', { class: 'fieldrow__field' },
    h('span', { class: 'hpblock__label' }, label),
    h('input', {
      class: 'field',
      type: 'text',
      value: fields[key],
      'aria-label': label,
      onInput: (event) => { fields[key] = event.target.value },
      ...extra,
    }))

  store.overlay.open({
    title: 'Create new item',
    body: 'A name is enough. Weight, price and description can wait.',
    content: h('div', { class: 'itemform' },
      input('name', 'Name'),
      input('description', 'Description'),
      h('div', { class: 'fieldrow' },
        input('weight', 'Weight (lb)', { inputmode: 'decimal' }),
        input('price', 'Price (gp)', { inputmode: 'decimal' }))),
    actions: [
      {
        label: 'Create',
        primary: true,
        onClick: () => {
          const made = makeCustomItem(doc, fields)
          if (made.error) {
            store.overlay.open({
              title: 'Not yet',
              body: made.error,
              actions: [{ label: 'Back', onClick: () => openCreateItem(store, doc) }],
            })
            return
          }
          const added = addToInventory(made.doc, `custom:${made.item.id}`)
          commit(store, added.doc)
          store.overlay.close()
        },
      },
      { label: 'Back', onClick: () => openAddItem(store, doc) },
    ],
  })
}
