/**
 * Spellbook and actions — the same page as Inventory, and the same idea:
 *
 *   ┌ SPELLBOOK ── numbered preparation slots you fill, plus fixed cantrips ─┐
 *   ├ ACTIONS ──── what the character *can* do, grouped, read only ──────────┤
 *
 * Two rules this file obeys:
 *
 *   1. Nothing inside the character sheet is *used*. Casting, spending slots
 *      and rolling belong to the session tracker. The sheet only decides what
 *      is prepared; the actions below are a listing.
 *   2. Anything the character cannot change is not clickable. Cantrips and
 *      always-prepared spells show their details on hover and nothing else.
 */

import { h } from '../dom.js'
import { icon, fmt } from '../components.js'
import { ABILITY_NAMES } from '../labels.js'
import { actionIcon, spellIcon } from '../icons.js'
import { actionGroups } from '../../engine/actions.js'
import {
  alwaysPreparedSpells, castingClasses, classPreparedPool, isAlwaysPrepared, pactRemaining,
  preparedLevelled, preparedSpells, prepareSpell, slotsRemaining, unprepareSpell,
} from '../../engine/magic.js'
import { allNodes, applyPick, availableOptions, picksOf } from '../../engine/choices.js'
import { commit } from './leveling.js'
import { spellCard } from '../spells.js'

const fmtSigned = (n) => (n >= 0 ? `+${n}` : String(n))

export function renderSpellbook(store, doc, sheet, inspector) {
  const casting = sheet.spellcasting

  const center = h('main', { class: 'panel--open' },
    h('div', { class: 'panel spell' },
      casting
        ? bookFrame(store, doc, sheet, inspector)
        : h('p', { class: 'detail__prose' },
            "No spellcasting. None of this character's classes has a casting block, so there are no spells to prepare — the actions below are everything else."),
      actionsFrame(store, doc, sheet, inspector),
    ),
  )

  return { center, right: inspector.element }
}

/* ── the spellbook: numbered slots per level, like equipment ─────────────── */

/**
 * The chip strip above the slots.
 *
 * Two rules from SRD 5.2.1, Multiclassing → Spellcasting are visible here and
 * nowhere else: the six classes' levels add into one slot ladder, and Pact Magic
 * sits beside it untouched ("you can use the spell slots you gain from Pact
 * Magic to cast spells you have prepared from classes with the Spellcasting
 * feature"). A multiclass caster also has one DC *per class*, so the strip stops
 * pretending a single number describes him.
 */
/**
 * The DC and the attack bonus explain themselves the way **Armour class** does.
 *
 * `store.tooltip.show(target, title, rows)` is the house mechanism for "this number
 * is a sum": instant, anchored to the number, no right-hand panel. A card that
 * follows the cursor after a dwell is the wrong tool here — that one is for prose
 * (an item's description), and a sum wants the rows you can read at a glance.
 *
 * The rows are the arithmetic and nothing else: `8 base` (DC only) → the frame's
 * ability → proficiency → the printed number. Because each row set is built from
 * **one** caster, the tooltip never has to say whose number it is.
 */
function dcRows(caster, sheet) {
  const name = ABILITY_NAMES[caster.ability] ?? caster.ability.toUpperCase()
  return [
    { label: '8 base', value: '8' },
    { label: name, value: fmtSigned(caster.mod) },
    { label: 'Proficiency', value: fmtSigned(sheet.profBonus) },
    { label: 'Save DC', value: String(caster.saveDC), emphasis: true },
  ]
}

/** The same two parts, without the `8 base` row — an attack roll has no base. */
function attackRows(caster, sheet) {
  const name = ABILITY_NAMES[caster.ability] ?? caster.ability.toUpperCase()
  return [
    { label: name, value: fmtSigned(caster.mod) },
    { label: 'Proficiency', value: fmtSigned(sheet.profBonus) },
    { label: 'Spell attack', value: fmtSigned(caster.attackBonus), emphasis: true },
  ]
}

/** One number, hovering to its own sum. */
function sumNumber(store, text, rows, title) {
  return h('span', {
    class: 'spell__sum',
    onMouseEnter: (event) => store.tooltip?.show(event.currentTarget, title, rows),
    onMouseLeave: () => store.tooltip?.hide(),
  }, text)
}

function numbersLine(store, sheet, casting, pools, pact) {
  const perClass = casting.casters ?? []
  const header = perClass.find((entry) => entry.classId === casting.source) ?? perClass[0] ?? null
  const distinct = new Set(perClass.map((entry) => entry.saveDC))
  // One DC covers the character only when every casting class agrees on it — which
  // happens when they share an ability and a proficiency bonus. Otherwise each
  // class labels its own, because a Cleric's spell uses the Cleric's number.
  const spread = perClass.length > 1 && distinct.size > 1

  const head = spread
    // Each class gets both of its own numbers: a DC with no attack beside it would
    // make the reader hunt for the attack on another class's line.
    ? interleave(perClass.map((entry) =>
        h('span', {},
          sumNumber(store, `${entry.ability.toUpperCase()} DC ${entry.saveDC}`,
            dcRows(entry, sheet), `Save DC ${entry.saveDC}`),
          '  ',
          sumNumber(store, `attack ${fmtSigned(entry.attackBonus)}`,
            attackRows(entry, sheet), `Spell attack ${fmtSigned(entry.attackBonus)}`))))
    : [header
        ? sumNumber(store, `save DC ${casting.saveDC}`, dcRows(header, sheet), `Save DC ${casting.saveDC}`)
        : `save DC ${casting.saveDC}`,
      '   ·   ',
      header
        ? sumNumber(store, `attack ${fmtSigned(casting.attackBonus)}`,
          attackRows(header, sheet), `Spell attack ${fmtSigned(casting.attackBonus)}`)
        : `attack ${fmtSigned(casting.attackBonus)}`]

  const slots = pools.length
    ? `slots ${pools.map((p) => `${p.level}: ${p.left}/${p.max}`).join('   ')}`
    : ''
  const pactText = pact
    ? `pact ${pact.level}: ${pact.left}/${pact.max} · short rest`
    : ''
  return h('div', { class: 'spell__numbers' },
    ...head,
    slots ? h('span', {}, `   ·   ${slots}`) : null,
    pactText ? h('span', {}, `   ·   ${pactText}`) : null)
}

/** `[a, b]` -> `[a, '   ·   ', b]`, so the separator is a text node like the rest. */
function interleave(parts) {
  const out = []
  parts.forEach((part, index) => {
    if (index) out.push('   ·   ')
    out.push(part)
  })
  return out
}


/**
 * One prepared list **per class**, because that is the rule: SRD 5.2.1,
 * "Multiclassing → Spellcasting" — "You determine what spells you can prepare for
 * each class individually, as if you were a single-classed member of that class …
 * Each spell you prepare is associated with one of your classes."
 *
 * Within a class the list is **one pool**, not one slot per spell level: the
 * Wizard's "Prepared Spells" is a single number, and "six spells of levels 1 and
 * 2 in any combination". The per-level table on this page is spell *slots*,
 * which are fuel and nothing else.
 */
/**
 * Choices a rest can change, edited where their consequences are.
 *
 * A node marked `restEditable: spellbook` in content is one whose pick decides a
 * spell table — the Druid's "whenever you finish a Long Rest, choose one type of
 * land" is the first. Putting the control on the leveling tab, where a build-time
 * subclass pick lives, would say the choice is permanent; putting it here says
 * what the rules say, next to the list it rewrites.
 *
 * Generic on purpose: one flag in content, no node id in the screen.
 */
function restChoiceLines(store, doc, sheet, inspector) {
  const content = store.content
  const nodes = allNodes(doc, content).filter((node) => node.restEditable === 'spellbook')
  if (!nodes.length) return []

  return nodes.map((node) => {
    const picks = picksOf(doc, node.id)
    const options = availableOptions(doc, node, content)
    const current = picks[0] ?? ''
    return h('div', { class: 'slot slot--rest' },
      h('span', { class: 'slot__name' }, node.label ?? node.id),
      h('div', { class: 'slot__value' },
        h('select', {
          class: 'field field--rest',
          'aria-label': `${node.label ?? node.id} (editable on a long rest)`,
          onChange: (event) => {
            const next = applyPick(doc, node.id, [event.target.value], content)
            store.saveCharacter(next)
          },
        },
          ...options.map((id) => {
            const entity = content.get(id, node.$pack)
            return h('option', {
              value: id,
              selected: id === current ? true : null,
            }, entity?.name ?? id)
          })),
        h('span', { class: 'slot__restnote' }, 'editable on a long rest')))
  })
}

function bookFrame(store, doc, sheet, inspector) {
  const content = store.content
  const casting = sheet.spellcasting
  const prepared = preparedSpells(doc, content)
  const cantrips = prepared.filter((spell) => (spell.level ?? 0) === 0)
  const split = preparedLevelled(doc, content)
  const { beyond } = split
  const pools = slotsRemaining(sheet, doc)
  const pact = pactRemaining(sheet, doc)
  const single = split.byClass.length === 1
  // `level` casters (Bard, Sorcerer, Warlock) "can replace one spell whenever you
  // gain a level" — between levels the list is fixed, so there is nothing to
  // prepare here and pretending otherwise would offer an illegal edit. The row
  // still says *prepared*: that is the state of those spells, whatever the class
  // features that filled the list are called.
  const allLocked = split.byClass.every((entry) => entry.prepares === 'level')
  const open = store.ui.preparedOpen === true && !allLocked
  const over = split.over.length

  return h('section', { class: 'spell__frame' },
    h('div', { class: 'section' },
      h('span', { class: 'section__label' }, allLocked ? 'Spells' : 'Spellbook'),
      h('span', { class: 'section__rule' }),
      h('span', { class: 'section__count' },
        allLocked
          ? `${split.againstCap.length + beyond.length} prepared`
          : `${split.againstCap.length}/${split.cap} prepared${over ? ` · ${over} over` : ''}`)),
    h('div', { class: 'spell__slots' }, numbersLine(store, sheet, casting, pools, pact)),
    ...restChoiceLines(store, doc, sheet, inspector),

    ...split.byClass.map((entry) => preparedLine(store, doc, sheet, inspector, {
      classId: entry.classId,
      label: single ? 'Prepared' : entry.name,
      capacity: entry.cap,
      prepared: entry.spells,
      open,
      locked: entry.prepares === 'level',
    })),

    cantripLine(cantrips, sheet, inspector),
    beyond.length
      ? h('div', { class: 'slot' },
        h('span', { class: 'slot__name' }, 'Always'),
        h('span', { class: 'slot__value' },
          ...beyond.map((spell) =>
            h('span', { class: 'slot__chip slot__chip--fixed', title: `${spell.name} — always prepared` },
              icon(spellIcon(spell)),
              h('span', { class: 'slot__chipname' }, spell.name)))))
      : null,
  )
}

/**
 * One class's prepared list: `capacity` numbered slots, then any spells that sit
 * beyond the cap (which the rule does not allow, so they are marked and cannot be
 * added to — the player has to take something out first).
 */
function preparedLine(store, doc, sheet, inspector, {
  classId, label, capacity, prepared, open, locked = false,
}) {
  const slots = []
  for (let i = 0; i < Math.max(capacity, prepared.length); i++) {
    const spell = prepared[i]
    slots.push(spell
      ? filledSlot(store, doc, sheet, inspector, spell, i + 1, locked, classId, i >= capacity)
      : emptySlot(store, i + 1, open))
  }

  return h('div', { class: `slot${open ? ' slot--open' : ''}` },
    h('span', { class: 'slot__name' }, label),
    h('span', { class: 'slot__value' }, slots.length ? slots : h('span', { class: 'slot__empty' }, '—')),
    locked ? h('span', { class: 'slot__drop slot__drop--none', title: 'This list changes only when you gain a level — one spell may be replaced.' }, '·') : h('button', {
      class: 'slot__drop',
      type: 'button',
      title: `${prepared.length}/${capacity} prepared — click to choose`,
      onClick: () => {
        store.ui.preparedOpen = !open
        store.emit()
      },
    }, open ? '–' : '+'),
    open ? spellPicker(store, doc, sheet, prepared, classId, capacity) : null)
}

function filledSlot(store, doc, sheet, inspector, spell, index, locked = false, classId = null, overCap = false) {
  const always = isAlwaysPrepared(doc, store.content, spell.$id)
  return h('span', {
    class: `slot__chip${always ? ' slot__chip--fixed' : ''}${overCap ? ' slot__chip--over' : ''}`,
    title: always
      ? 'Always prepared — it cannot be taken out.'
      : overCap
        ? `${spell.name} — over the cap for this class; take it out or lose another`
        : `${spell.name} — prepared`,
    onMouseEnter: () => inspector.show(spellCard(sheet, spell)),
  },
    h('span', { class: 'slot__index' }, String(index)),
    icon(spellIcon(spell)),
    h('span', { class: 'slot__chipname' }, spell.name),
    always
      ? h('span', { class: 'slot__always' }, 'always prepared')
      : locked
        ? null
        : h('button', {
          class: 'slot__drop',
          type: 'button',
          title: `Unprepare ${spell.name}`,
          onClick: () => commit(store, unprepareSpell(doc, store.content, classId, spell.$id)),
        }, '×'))
}

function emptySlot(store, index, open) {
  return h('button', {
    class: `slot__empty-slot${open ? ' slot__empty-slot--open' : ''}`,
    type: 'button',
    title: `Prepared slot ${index} is empty — click to choose`,
    onClick: () => {
      store.ui.preparedOpen = !open
      store.emit()
    },
  }, `Spell ${index}`)
}

/** Cantrips are known, not prepared: listed, never editable. */
function cantripLine(cantrips, sheet, inspector) {
  const fixed = cantrips
  return h('div', { class: 'slot slot--fixed' },
    h('span', { class: 'slot__name' }, 'Cantrips'),
    h('span', { class: 'slot__value' },
      fixed.length
        ? fixed.map((spell) => h('span', {
            class: 'slot__chip slot__chip--fixed',
            title: 'Cantrips are always available — they cannot be unprepared.',
            onMouseEnter: () => inspector.show(spellCard(sheet, spell)),
          },
            icon(spellIcon(spell)),
            h('span', { class: 'slot__chipname' }, spell.name)))
        : h('span', { class: 'slot__empty' }, '—')),
    h('span', { class: 'slot__drop slot__drop--none' }))
}

/**
 * Anything in the spellbook you could prepare: any level you have a slot for,
 * in any combination, excluding what is already on the list.
 */
function spellPicker(store, doc, sheet, prepared, classId, capacity) {
  const content = store.content
  const taken = new Set(prepared.map((s) => s.$id))
  // This class's own pool and this class's own reach: a list caster (Cleric,
  // Druid…) may prepare any spell on its list, a book caster only what is in the
  // book, and neither may go past the spell levels its own class table prints —
  // the combined slot ladder does not open higher-level spells for a class that
  // could not prepare them alone (SRD 5.2.1, Multiclassing → Spellcasting).
  const reach = castingClasses(doc, content).find((entry) => entry.classId === classId)
  const options = classPreparedPool(doc, content, classId)
    .filter((spell) => !taken.has(spell.$id) && spell.level <= (reach?.maxSpellLevel ?? 0))

  const limit = capacity ?? reach?.cap ?? 0
  const used = prepared.length

  return h('div', { class: 'slot__picker' },
    options.length
      ? options.map((spell) =>
          h('button', {
            class: 'slot__option',
            type: 'button',
            onClick: () => {
              if (used >= limit) {
                store.flash = {
                  tone: 'bad',
                  text: `${reach?.name ?? 'This class'} is capped at ${limit} — unprepare one first.`,
                }
                store.emit()
                return
              }
              const out = prepareSpell(doc, content, classId, spell.$id)
              if (out.error) {
                store.flash = { tone: 'bad', text: out.error }
                store.emit()
                return
              }
              store.ui.preparedOpen = false
              commit(store, out.doc)
            },
          }, icon(spellIcon(spell)), h('span', {}, spell.name),
            h('span', { class: 'slot__optionmeta' },
              spell.damage ? String(spell.damage.dice) : spell.heal ? `heal ${spell.heal.dice}` : '')))
      : h('p', { class: 'slot__option slot__option--none' }, 'Everything you could prepare is already prepared.'),
    h('p', { class: 'slot__note' },
      `${used}/${limit} prepared · ${alwaysPreparedSpells(doc, content).length} always prepared`))
}

/* ── the actions frame: a listing, not a control panel ──────────────────── */

function actionsFrame(store, doc, sheet, inspector) {
  const groups = actionGroups(doc, sheet, store.content)

  // no frame here: the spellbook is the only boxed panel on this page
  return h('section', { class: 'spell__actions' },
    h('div', { class: 'section' },
      h('span', { class: 'section__label' }, 'Actions'),
      h('span', { class: 'section__rule' }),
      h('span', { class: 'section__count' }, String(groups.reduce((n, g) => n + g.entries.length, 0)))),
    groups.map((group) =>
      h('div', { class: 'spell__group' },
        h('span', { class: 'spell__groupname' }, group.label),
        ...group.entries.map((entry) => actionRow(store, sheet, inspector, entry)))),
  )
}

/**
 * Read-only, and *name only*: the action list is an index, not a stat block.
 * Everything else — cost, reach, damage, charges — is what the right pane is
 * for. A single name cannot truncate against three other columns.
 */
function actionRow(store, sheet, inspector, entry) {
  const isSpell = entry.kind === 'spell'
  const glyph = actionIcon(entry)

  const unprepared = isSpell && entry.prepared === false

  // One payload, two destinations: the panel updates at once and the card also
  // follows the cursor after a dwell, because this list is long enough that the
  // panel scrolls away from the row you are reading.
  const card = () => (isSpell
    ? spellCard(sheet, entry.spell, {
        chips: [entry.prepared === false ? 'not prepared' : 'prepared', entry.slotHint].filter(Boolean),
      })
    : {
          // Every kind gets its own word: a species action labelled "Action"
          // tells the reader nothing about where it came from.
          kicker: entry.kind === 'attack' ? 'Attack'
            : entry.kind === 'maneuver' ? 'Maneuver'
              : entry.kind === 'resource' ? 'Class resource'
                : entry.kind === 'species' ? 'Species' : 'Action',
          title: entry.name,
          // The gist stays a chip (shape · save · type); the rule is the body.
          chips: [entry.cost, entry.summary, entry.meta].filter(Boolean),
          body: [entry.detail || 'No further detail in the data yet.'],
          // An attack carries the parts of its to-hit, so "where does +6 come
          // from" is answered where the row is, not in another screen.
          stats: entry.parts?.length
            ? entry.parts.map((part) => ({ label: part.label, value: fmt(part.value) }))
            : null,
        })

  return h('div', {
    class: `actionrow${unprepared ? ' actionrow--unprepared' : ''}`,
    onMouseEnter: (event) => {
      inspector.show(card())
      store.hoverCard?.show(event?.currentTarget ?? null, card)
    },
    onMouseLeave: () => store.hoverCard?.hide(),
  },
    icon(glyph),
    h('span', { class: 'actionrow__name' }, entry.name))
}
