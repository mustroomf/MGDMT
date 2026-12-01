/**
 * Leveling: Origin and Classes.
 *
 * The centre column is where you click; it expands in place. The right column
 * never takes a click — it only answers "what is this thing" on hover.
 */

import { h } from '../dom.js'
import { classGrid } from '../class-grid.js'
import { icon } from '../components.js'
import { optionCard, optionIcon } from '../options.js'
import { panel, section, chip, fmt } from '../components.js'
import { ABILITY_NAMES, nodeLabel, optionLabel, titleCase } from '../labels.js'
import { allNodes, applyPick, availableOptions, optionStates, picksOf, pendingNodes, prunePicks } from '../../engine/choices.js'
import { ALIGNMENTS, validateCharacter } from '../../engine/schema.js'
import { maxAtLevel } from '../../engine/derive.js'
import { setLevel, kitFor } from '../create.js'
import { packsFor, swapPack } from '../../engine/hotswap.js'

export const LEVELING_TABS = [
  { id: 'classes', label: 'Classes' },
  { id: 'origin', label: 'Origin' },
]

/** Persist only when the engine agrees the document is well-formed. */
export async function commit(store, next) {
  store.working = next
  try {
    validateCharacter(next, store.content, { spare: true })
  } catch (error) {
    // Unusable even as a work-in-progress: keep it on screen but say why, and
    // drop it so the next render cannot inherit a document that throws.
    store.flash = { tone: 'bad', text: error.message }
    store.emit()
    return
  }
  store.working = null
  await store.saveCharacter(next)
}

export function renderLeveling(store, doc, sheet, inspector) {
  const sub = store.ui.levelingTab ?? 'classes'

  const nav = h('nav', { class: 'tabs tabs--sub' },
    ...LEVELING_TABS.map((t) =>
      h('button', {
        class: 'tab',
        type: 'button',
        'aria-selected': t.id === sub ? 'true' : null,
        onClick: () => {
          store.ui.levelingTab = t.id
          store.ui.openNode = null
          store.emit()
        },
      }, t.label)))

  const center = h('main', { class: 'panel--open' },
    panel(nav, h('div', { style: { marginTop: '14px' } },
      sub === 'classes' ? classStack(store, doc, sheet, inspector) : originBody(store, doc, sheet, inspector))))

  return { center, right: inspector.element }
}

/* ─────────────────────────── classes ─────────────────────────── */

function classStack(store, doc, sheet, inspector) {
  const content = store.content
  const placed = doc.classes.reduce((n, c) => n + c.level, 0)
  const spare = doc.level - placed
  const pending = new Set(pendingNodes(doc, content).map((n) => n.id))

  const addButton = h('div', { class: 'addclass' },
    h('button', {
      class: 'btn btn--primary',
      type: 'button',
      disabled: spare <= 0 || doc.classes.length >= 4,
      title: spare > 0
        ? `Spend a level on a new class (${spare} unplaced)`
        : 'No unplaced levels — lower a class or raise the character level first',
      onClick: () => openClassPicker(store, doc),
      onMouseEnter: () => inspector.show({
        kicker: 'Add a class',
        title: 'Multiclass',
        body: spare > 0
          ? [`${spare} level${spare === 1 ? '' : 's'} still unplaced. A new class starts at 1.`]
          : ['Every level is already placed. Lower a class, or raise the character level, then add.'],
      }),
    }, '+ add class'))

  const frames = doc.classes.map((entry, index) =>
    classFrame(store, doc, sheet, inspector, entry, index, pending, spare))

  return h('div', { class: 'classstack' },
    levelDial(store, doc, inspector),
    addButton,
    spare > 0
      ? h('p', { class: 'classstack__note' },
          `${spare} unplaced level${spare === 1 ? '' : 's'} — give ${spare === 1 ? 'it' : 'them'} to a class.`)
      : null,
    ...frames)
}

/**
 * The character level is the budget: a big number with a smaller circle either
 * side. Classes spend it, + add class spends it on a new class, and taking a
 * level out of a class hands it back here as an unplaced level.
 */
function levelDial(store, doc, inspector) {
  const placed = placedLevels(doc)
  const spare = doc.level - placed
  const explain = () => inspector.show({
    kicker: 'Character level',
    title: String(doc.level),
    body: spare > 0
      ? [`${spare} level${spare === 1 ? '' : 's'} unplaced. Give ${spare === 1 ? 'it' : 'them'} to a class to finish.`]
      : ['Every level is placed. Raise the level, or take one out of a class to move it.'],
    chips: [`${placed} placed`, `${doc.classes.length} class${doc.classes.length === 1 ? '' : 'es'}`],
  })

  return h('div', { class: 'dial', onMouseEnter: explain },
    h('button', {
      class: 'dial__btn dial__btn--minus',
      type: 'button',
      disabled: spare <= 0 || doc.level <= 1,
      title: spare > 0
        ? 'Lower the character level — drops one unplaced level'
        : 'Every level is placed — lower a class first',
      'aria-label': 'Lower character level',
      onClick: () => commit(store, clampBudget(store, doc, doc.level - 1)),
    }, '−'),
    h('div', { class: 'dial__value' },
      h('span', { class: 'dial__num' }, String(doc.level)),
      h('span', { class: 'dial__cap' }, 'level')),
    h('button', {
      class: 'dial__btn dial__btn--plus',
      type: 'button',
      disabled: doc.level >= 20,
      title: 'Raise the character level',
      'aria-label': 'Raise character level',
      onClick: () => commit(store, clampBudget(store, doc, doc.level + 1)),
    }, '+'))
}

/**
 * The multiclass prerequisite, as a sentence the player can act on.
 *
 * The warning lives in `sheet.warnings`, and warnings are a developer screen —
 * so the rule also has to be visible here, where the class was added, or it is a
 * rule nobody can see. Returns null when the class qualifies.
 */
function primaryGap(def, sheet) {
  const need = def?.primaryAbility
  if (!need?.length) return null
  const label = (key) => ABILITY_NAMES[key] ?? key
  const met = (key) => (sheet.abilities[key]?.score ?? 0) >= 13
  const ok = def.primaryAny ? need.some(met) : need.every(met)
  if (ok) return null
  const which = need.map(label).join(def.primaryAny ? ' or ' : ' and ')
  return `needs ${which} 13 — ${need.map((k) => `${label(k)} ${sheet.abilities[k]?.score ?? 0}`).join(', ')}`
}

function classFrame(store, doc, sheet, inspector, entry, index, pending, spare) {
  const content = store.content
  const def = content.get(entry.classId)
  const nodes = nodesForClass(doc, content, entry.classId)
  const { folded, hidden } = foldBranches(nodes, content)
  // Anything still unanswered tints the whole list, so "is there work left here?"
  // is answerable without scrolling back to the unanswered row.
  const incomplete = nodes.some((node) => pending.has(node.id))
  const byLevel = new Map()
  for (const node of nodes) {
    if (!byLevel.has(node.$level)) byLevel.set(node.$level, [])
    byLevel.get(node.$level).push(node)
  }

  const header = h('header', { class: 'klass__head' },
    h('span', { class: 'klass__name' }, def?.name ?? entry.classId),
    h('span', { class: 'klass__level' }, `level ${entry.level}`),
    h('span', { class: 'levelstep' },
      h('button', {
        class: 'levelstep__btn',
        type: 'button',
        disabled: entry.level <= 1,
        title: 'Remove a level from this class',
        onClick: () => commit(store, setLevelOnClass(doc, index, entry.level - 1, content)),
      }, '−'),
      h('button', {
        class: 'levelstep__btn',
        type: 'button',
        disabled: entry.level >= 20 || spare <= 0,
        title: spare > 0
          ? 'Place an unplaced level here'
          : 'No unplaced levels — raise the character level first',
        onClick: () => commit(store, setLevelOnClass(doc, index, entry.level + 1, content)),
      }, '+')),
    doc.classes.length > 1
      ? h('button', {
          class: 'klass__remove',
          type: 'button',
          title: 'Drop this class and return its levels',
          onClick: () => commit(store, {
            ...doc,
            classes: doc.classes.filter((_, i) => i !== index),
            picks: dropClassPicks(doc, content, entry.classId),
          }),
        }, '×')
      : null,
  )

  // Levels with nothing to pick still change something — slots, prepared spells,
  // proficiency — so they appear too, with the automatic part listed and inert.
  const levels = new Set([...byLevel.keys()])
  for (let level = 1; level <= entry.level; level++) {
    if (automaticGains(def, level).length) levels.add(level)
  }

  const body = h('div', { class: 'klass__nodes' },
    ...[...levels].sort((a, b) => a - b).map((level) =>
      h('div', { class: 'klass__level-group' },
        h('span', { class: 'klass__level-label' }, `Level ${level}`),
        ...automaticGains(def, level).map((gain) => passiveRow(gain, inspector)),
        ...(byLevel.get(level) ?? [])
          .filter((node) => !hidden.has(node.id))
          .map((node) => {
            const nested = folded.get(node.id) ?? []
            const open = pending.has(node.id) || nested.some((child) => pending.has(child.id))
            return nodeRow(store, doc, sheet, node, open, inspector, nested)
          }))))

  // Only a class added after the first has to qualify: the starting class is
  // whatever you brought to the table.
  const gap = index === 0 ? null : primaryGap(def, sheet)
  return h('section', { class: `klass${incomplete ? ' klass--incomplete' : ''}` },
    header,
    gap
      ? h('p', { class: 'klass__gap' }, `${def?.name ?? entry.classId} ${gap} to multiclass`)
      : null,
    body)
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']
const slotText = (slots) => Object.entries(slots ?? {})
  .map(([level, count]) => `${ORDINAL[level] ?? level} ${count}`)
  .join(' · ')

const sameSlots = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {})

/**
 * What a level gives without asking. Derived by comparing this level to the one
 * before it, so nothing here is a second copy of the tables.
 */
function automaticGains(def, level) {
  const at = (lvl) => (lvl < 1 ? null : lvl)
  const gains = []
  const prev = at(level - 1)

  const slots = maxAtLevel(def.casting?.slots, level)
  const before = maxAtLevel(def.casting?.slots, prev ?? 0)
  if (slots && !sameSlots(slots, before)) {
    // Pact Magic is its own pool: same-size slots at one level, back on a Short
    // Rest. Calling it "Spell slots … on a long rest" would teach the wrong rule.
    const pact = def.casting?.progression === 'pact'
    const rest = (def.casting?.slotReset ?? 'long_rest') === 'short_rest' ? 'short rest' : 'long rest'
    gains.push({
      key: 'slots',
      label: pact ? 'Pact Magic slots' : 'Spell slots',
      value: slotText(slots),
      kicker: `Automatic · level ${level}`,
      title: pact ? 'Pact Magic' : 'Spell slots',
      chips: [`level ${level}`],
      body: pact
        ? [
          `Two numbers, not a ladder: ${slotText(slots)} — and every pact slot is that one level.`,
          `Regained on a short rest. Warlock levels add nothing to another class's slots.`,
          'What you can prepare is a separate number.',
        ]
        : [
          `Casting fuel, not spells known: ${slotText(slots)}. Regained on a ${rest}.`,
          'What you can prepare is a separate number.',
        ],
    })
  }

  const prepared = maxAtLevel(def.casting?.prepared, level)
  const preparedBefore = maxAtLevel(def.casting?.prepared, prev ?? 0)
  if (prepared > preparedBefore) {
    gains.push({
      key: 'prepared',
      label: 'Prepared spells',
      value: `${prepared}`,
      kicker: `Automatic · level ${level}`,
      title: 'Prepared spells',
      chips: [`${prepared} total`],
      body: [`You may keep ${prepared} spells prepared at once, in any mix of levels you have slots for.`],
    })
  }

  const cantrips = maxAtLevel(def.casting?.cantripsKnown, level)
  const cantripsBefore = maxAtLevel(def.casting?.cantripsKnown, prev ?? 0)
  if (cantrips > cantripsBefore) {
    gains.push({
      key: 'cantrips',
      label: 'Cantrips known',
      value: `${cantrips}`,
      kicker: `Automatic · level ${level}`,
      title: 'Cantrips known',
      chips: [`${cantrips} total`],
      body: ['Cantrips are known, not prepared: they cost no slot and never leave the list.'],
    })
  }

  const attacks = maxAtLevel(def.attackCount, level)
  const attacksBefore = maxAtLevel(def.attackCount, prev ?? 0)
  if (attacks > attacksBefore) {
    gains.push({
      key: 'attacks',
      label: 'Attacks per action',
      value: `${attacks}`,
      kicker: `Automatic · level ${level}`,
      title: 'Attacks per action',
      chips: [`${attacks} attacks`],
      body: ['The Attack action lets you make this many attacks.'],
    })
  }

  const prof = proficiencyAt(level)
  if (prof !== proficiencyAt(prev ?? 0)) {
    gains.push({
      key: 'prof',
      label: 'Proficiency bonus',
      value: `+${prof}`,
      kicker: `Automatic · level ${level}`,
      title: 'Proficiency bonus',
      chips: [`+${prof}`],
      body: ['Applies to every save, skill and attack you are proficient with, and to spell save DCs.'],
    })
  }

  return gains
}

const proficiencyAt = (level) => (level < 1 ? 0 : 2 + Math.floor((Math.min(20, level) - 1) / 4))

function passiveRow(gain, inspector) {
  return h('div', {
    class: 'node node--passive node--auto',
    onMouseEnter: () => inspector.show(gain),
  },
    h('span', { class: 'node__glyph' }, '·'),
    h('span', { class: 'node__name' }, gain.label),
    h('span', { class: 'node__meta' }, gain.value))
}

/**
 * A branch that asks a question with the same name as its parent — the ASI's
 * "Feat" opening a list of feats — is one thing to the person reading it. Left
 * alone it renders as two rows both called "Feat", which reads like a duplicate
 * and hides the feats behind one more click. Folding keeps the parent row and
 * hangs the child's options underneath it.
 */
function foldBranches(nodes, content) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const folded = new Map()
  const hidden = new Set()
  for (const node of nodes) {
    const slash = node.id.lastIndexOf('/')
    if (slash < 0) continue
    const parent = byId.get(node.id.slice(0, slash))
    if (!parent || (parent.kind !== 'choice' && parent.kind !== 'either')) continue
    const branch = node.id.slice(slash + 1)
    if (!(parent.options ?? []).some((option) => option.id === branch)) continue
    hidden.add(node.id)
    if (!folded.has(parent.id)) folded.set(parent.id, [])
    folded.get(parent.id).push(node)
  }
  return { folded, hidden }
}

function nodesForClass(doc, content, classId) {
  const bare = String(classId).split(':').pop()
  return allNodes(doc, content).filter((node) => {
    const def = content.get(node.$def)
    return node.$def === classId || def?.of === bare
  })
}

function nodeRow(store, doc, sheet, node, unresolved, inspector, nested = []) {
  const picks = picksOf(doc, node.id)
  const limit = node.kind === 'feature' ? 0 : (node.count ?? 1)
  const isOpen = store.ui.openNode === node.id
  const label = nodeLabel(node)

  if (node.kind === 'feature') {
    const entity = content(store, node.ref, node.$pack)
    return h('div', {
      class: 'node node--passive',
      onMouseEnter: () => inspector.show({
        kicker: `Feature · level ${node.$level}`,
        title: entity?.name ?? label,
        body: [entity?.description?.trim() ?? 'No description in the pack.'],
      }),
    }, h('span', { class: 'node__glyph' }, '·'), h('span', { class: 'node__name' }, entity?.name ?? label))
  }

  // With a fold, the useful summary is the child's answer ("Alert"), not the
  // branch that got there ("Choose a feat").
  const nestedPicks = nested.flatMap((child) => picksOf(doc, child.id))
  const summary = picks.length
    ? (nestedPicks.length
        ? nestedPicks.map((id) => optionLabel(store.content, id, node.$pack)).join(', ')
        : picks.map((id) => optionLabel(store.content, id, node.$pack, node)).join(', '))
    : `choose ${limit}`

  const head = h('button', {
    class: `node${unresolved ? ' node--unresolved' : ''}${isOpen ? ' node--open' : ''}`,
    type: 'button',
    'aria-expanded': isOpen ? 'true' : 'false',
    onClick: () => {
      store.ui.openNode = isOpen ? null : node.id
      store.emit()
    },
    onMouseEnter: () => inspector.show({
      kicker: `${node.kind} · level ${node.$level}`,
      title: label,
      chips: [picks.length ? `chosen ${picks.length}/${limit}` : `needs ${limit}`],
      body: [hintFor(node)],
      stats: [{ label: 'Node', value: node.id, wide: true }],
    }),
  },
    h('span', { class: 'node__glyph' }, unresolved ? '○' : '●'),
    h('span', { class: 'node__name' }, label),
    h('span', { class: 'node__meta' }, summary),
    h('span', { class: 'node__chevron' }, isOpen ? '▾' : '▸'),
  )

  const options = isOpen ? optionsBody(store, doc, sheet, node, limit, picks, inspector) : null

  // The folded branch's options, in place: shown while it is unanswered (so it
  // is visible without a click) and whenever the row itself is open.
  const branch = nested
    .filter((child) => picks.includes(child.id.slice(child.id.lastIndexOf('/') + 1)))
    .filter((child) => isOpen || picksOf(doc, child.id).length === 0)
    .map((child) => h('div', { class: 'node-wrap node-wrap--nested' },
      // Same question by another name ("Feat" under the ASI): the caption is the
      // only thing that would repeat, so it goes. A different question ("Cantrips",
      // "Spell") keeps a small caption so the groups stay tellable apart.
      nodeLabel(child) === nodeLabel(node)
        ? null
        : h('span', { class: 'node__subtitle' }, nodeLabel(child)),
      optionsBody(store, doc, sheet, child, child.count ?? 1, picksOf(doc, child.id), inspector)))

  return h('div', { class: `node-wrap${isOpen ? ' node-wrap--open' : ''}` }, head, options, ...branch)
}

function optionsBody(store, doc, sheet, node, limit, picks, inspector) {
  const states = optionStates(doc, node, store.content)

  const option = (state) => {
    const entity = store.content.optionEntity(state.id, node.$pack) ?? store.content.get(state.id)
    const chosen = picks.includes(state.id)
    const blocked = !state.available && !chosen
    return h('button', {
      class: `opt${chosen ? ' opt--chosen' : ''}${blocked ? ' opt--blocked' : ''}`,
      type: 'button',
      'aria-selected': chosen ? 'true' : null,
      disabled: blocked,
      // The panel updates at once; the card also follows the row after a dwell,
      // because a spell list is long enough that the panel is off-screen by the
      // time you reach the option you want to read.
      onMouseEnter: (event) => {
        const card = () => optionCard({ node, state, entity, sheet, chosen, blocked, store })
        inspector.show(card())
        store.hoverCard?.show(event?.currentTarget ?? null, card)
      },
      onMouseLeave: () => store.hoverCard?.hide(),
      onClick: () => {
        if (chosen) {
          return commit(store, applyPick(doc, node.id, picks.filter((p) => p !== state.id), store.content))
        }
        if (picks.length >= limit) {
          store.overlay.open({
            title: `${nodeLabel(node)} ${limit}/${limit} already chosen`,
            body: `Unselect the current ${limit === 1 ? 'one' : 'selection'} to change it.`,
          })
          return
        }
        return commit(store, applyPick(doc, node.id, [...picks, state.id], store.content))
      },
    },
      h('span', { class: 'opt__glyph' }, chosen ? '●' : '○'),
      optionIcon(entity) ? h('span', { class: 'opt__icon' }, icon(optionIcon(entity))) : null,
      h('span', { class: 'opt__name' }, entity?.name ?? optionLabel(store.content, state.id, node.$pack, node)),
      blocked ? h('span', { class: 'opt__meta' }, state.reason === 'level' ? `level ${state.needs}+` : 'taken') : null,
    )
  }

  // The list says it is open work, on the list. A spell chapter runs past the
  // window, and a folded branch can put a second list beside this one, so the
  // cue cannot live only on the row that owns it.
  const open = picks.length < limit
  return h('div', { class: `node__options${open ? ' node__options--pending' : ''}` },
    ...bySpellLevel(node, states, store).map((row) =>
      row.heading
        ? h('div', { class: 'node__level' }, row.heading)
        : option(row.state)))
}

/**
 * A spell list reads by level, not as one long alphabet: "Level 1 … / Level 2 …".
 * Nothing is decided here — the rows are the same `optionStates` — the list just
 * gets the heading a printed spell chapter would have. A node whose options are
 * not spells comes back untouched, so every other choice costs nothing.
 */
function bySpellLevel(node, states, store) {
  const entries = states.map((state) => {
    const entity = store.content.optionEntity(state.id, node.$pack) ?? store.content.get(state.id)
    return {
      state,
      entity,
      level: entity?.kind === 'spell' ? entity.level : null,
      name: entity?.name ?? state.id,
    }
  })

  // A spell list is ordered by level, then by name — the order the book prints.
  // Without the sort the headings would interleave, because the catalogue is
  // alphabetical and a level 2 spell can sit between two level 1 spells.
  const spells = entries.every((entry) => entry.level != null)
  if (spells) {
    entries.sort((a, b) => (a.level - b.level) || a.name.localeCompare(b.name))
  }

  const rows = []
  let current = null
  for (const entry of entries) {
    if (spells && entry.level !== current) {
      current = entry.level
      rows.push({ heading: current === 0 ? 'Cantrips' : `Level ${current}` })
    }
    rows.push({ state: entry.state })
  }
  return rows
}

function effectSentence(effects) {
  const parts = []
  if (effects.ac) parts.push(`${fmt(effects.ac)} AC`)
  if (effects.speed) parts.push(`${fmt(effects.speed)} ft speed`)
  if (effects.hpPerLevel) parts.push(`${fmt(effects.hpPerLevel)} HP per level`)
  if (effects.senses?.darkvision) parts.push(`darkvision ${effects.senses.darkvision} ft`)
  return parts.length ? parts.join(' · ') : 'No mechanical effect recorded.'
}

const hintFor = (node) => {
  if (node.kind === 'either') return 'Two routes to the same slot. Pick one, then answer the branch underneath.'
  if (node.kind === 'subclass') return 'One subclass for this class. Changing it prunes the choices that hung off it.'
  if (node.kind === 'grant') return 'Chosen from a global category rather than a class list.'
  if ((node.count ?? 1) > 1) return `Choose ${node.count} distinct options. One already taken elsewhere stays greyed.`
  return 'One option. Anything already taken in the same vocabulary is greyed and cannot be chosen again.'
}

/* ─────────────────────────── origin ─────────────────────────── */

function originBody(store, doc, sheet, inspector) {
  const content = store.content
  const species = content.list('species')
  const backgrounds = content.list('background')

  const portrait = h('div', { class: 'origin__portrait' },
    doc.portrait
      ? h('img', { class: 'origin__img', src: doc.portrait, alt: '' })
      : h('span', { class: 'origin__initials' }, initials(doc.name)),
    h('label', { class: 'origin__upload' },
      'Upload portrait',
      h('input', {
        type: 'file',
        accept: 'image/*',
        style: { display: 'none' },
        onChange: (event) => {
          const file = event.target.files?.[0]
          if (!file) return
          const reader = new FileReader()
          reader.onload = () => commit(store, { ...doc, portrait: String(reader.result) })
          reader.readAsDataURL(file)
        },
      })))

  const nameField = h('label', { class: 'field-block' },
    h('span', { class: 'field-block__label' }, 'Name'),
    h('input', {
      class: 'field',
      type: 'text',
      value: doc.name,
      onChange: (event) => {
        const name = event.target.value.trim()
        if (name && name !== doc.name) commit(store, { ...doc, name })
      },
    }))

  const levelField = h('div', { class: 'field-block' },
    h('span', { class: 'field-block__label' }, 'Character level'),
    h('span', { class: 'field-block__hint' },
      `${doc.level} · ${placedLevels(doc)} placed across ${doc.classes.length} class${doc.classes.length === 1 ? '' : 'es'}`),
    h('span', { class: 'field-block__hint' }, 'Change it on the Classes tab.'))

  const speciesField = selectField('Species', species.map((s) => ({ value: s.$id, label: s.name })), doc.species, (value) =>
    commit(store, setOrigin(doc, store.content, { species: value })), inspector, store)

  const backgroundField = selectField('Background', backgrounds.map((s) => ({ value: s.$id, label: s.name })), doc.background, (value) =>
    commit(store, setOrigin(doc, store.content, { background: value })), inspector, store)

  return h('div', { class: 'origin' },
    h('div', { class: 'origin__top' }, portrait,
      h('div', { class: 'origin__id' }, nameField, levelField)),

    h('div', { style: { marginTop: '6px' } },
      section('Ruleset', null),
      rulesetBody(store, doc)),

    h('div', { style: { marginTop: '6px' } },
      section('Origin', null),
      h('div', { class: 'fieldrow' }, speciesField, backgroundField),
      ...originChoices(store, doc, sheet, inspector)),

    h('div', { style: { marginTop: '6px' } },
      section('Skill proficiencies', null),
      skillsBody(store, doc, sheet, inspector)),

    h('div', { style: { marginTop: '6px' } },
      section('Starting kit', null),
      kitBody(store, doc)),

    // Last on purpose: the least load-bearing things on the page.
    h('div', { style: { marginTop: '6px' } },
      section('Abilities', null),
      abilitiesBody(store, doc, sheet)),

    h('div', { style: { marginTop: '6px' } },
      section('Details', null),
      detailsBody(store, doc, inspector)),

    h('div', { style: { marginTop: '6px' } },
      section('Description', null),
      h('textarea', {
        class: 'field bio',
        rows: '5',
        placeholder: 'Raised by wolves who were, on closer inspection, three gnomes in a coat.',
        // the local copy keeps typing smooth; the document is written on blur
        onInput: (event) => { doc.__bioDraft = event.target.value },
        onChange: (event) => {
          const text = event.target.value
          if (text !== (doc.bio ?? '')) commit(store, { ...doc, bio: text })
        },
      }, doc.bio ?? '')),
  )
}

/**
 * Which pack answers for this character — and the only honest way to change it.
 *
 * A character belongs to one pack (b72), so pointing it at another is a removal, not a
 * conversion: everything it picked came out of the pack it names. Two things keep that from being
 * a trapdoor. The count is computed by the same call that does the swap, so the sentence cannot
 * disagree with the result; and nothing is written until the player presses the second button,
 * which is why Cancel is first and unchanged-by-default.
 *
 * Only packs with the same `ruleset` are offered. A 5.1 pack rewrites the class tables themselves,
 * which is a conversion — and a conversion is a flow, not a dropdown.
 */
function rulesetBody(store, doc) {
  const content = store.content
  const packs = packsFor(doc, content)
  const currentId = doc.pack ?? content.packs[0]?.id
  const current = content.packs.find((pack) => pack.id === currentId)
  const label = (pack) => `${pack.name}${pack.id === currentId ? ' — current' : ''}`

  if (packs.length < 2) {
    return h('div', { class: 'field-block' },
      h('span', { class: 'field-block__label' }, 'Ruleset'),
      h('span', { class: 'field-block__hint' },
        `${current?.name ?? currentId} is the only ${current?.ruleset ?? ''} pack installed.`))
  }

  const select = h('select', { class: 'field', 'aria-label': 'Ruleset' },
    packs.map((pack) => h('option', { value: pack.id, selected: pack.id === currentId }, label(pack))))

  select.addEventListener('change', () => {
    const target = select.value
    if (target === currentId) return
    const result = swapPack(doc, content, target)
    if (result.error) {
      store.flash?.(result.error)
      select.value = currentId
      return
    }
    const name = content.packs.find((pack) => pack.id === target)?.name ?? target
    if (!result.total) {
      // Nothing to lose — say so and do it. A dialog that always appears is a dialog nobody reads.
      commit(store, result.character)
      return
    }
    store.overlay.open({
      title: `Change the ruleset to ${name}?`,
      body: `Switching this character to ${name} will remove ${describeLoss(result.removed)} — `
        + 'everything on it that the new pack does not have. This cannot be undone.',
      actions: [
        {
          label: 'Cancel',
          onClick: () => {
            store.overlay.close()
            select.value = currentId
          },
        },
        {
          label: 'Change ruleset',
          primary: true,
          onClick: () => {
            store.overlay.close()
            commit(store, result.character)
          },
        },
      ],
    })
  })

  return h('label', { class: 'field-block' },
    h('span', { class: 'field-block__label' }, 'Ruleset'),
    h('span', { class: 'field-block__hint' },
      'What this character is built from. Changing it keeps only what the new pack also prints.'),
    select)
}

/** "3 picks, 1 spell and 2 items" — the sentence the confirmation reads. */
function describeLoss(removed) {
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`
  const parts = []
  if (removed.picks) parts.push(plural(removed.picks, 'choice', 'choices'))
  if (removed.subclass && removed.picks === 0) parts.push('its subclass')
  if (removed.spells) parts.push(plural(removed.spells, 'spell', 'spells'))
  if (removed.items) parts.push(plural(removed.items, 'item', 'items'))
  if (parts.length <= 1) return parts[0] ?? 'nothing'
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/**
 * The six scores, editable.
 *
 * They were writable only at creation: a typo in Strength stayed forever, and a table rolling by
 * hand had nowhere to put the result. Each label carries the modifier that score produces, so the
 * number being edited and its consequence are one line apart.
 */
function abilitiesBody(store, doc, sheet) {
  const field = (key) => h('label', { class: 'abilityfield' },
    h('span', { class: 'abilityfield__head' },
      ABILITY_NAMES[key],
      h('span', { class: 'abilityfield__mod' }, fmt(sheet.abilities[key].mod))),
    h('input', {
      class: 'field',
      type: 'number',
      min: '1',
      max: '30',
      value: String(doc.abilities[key]),
      'aria-label': ABILITY_NAMES[key],
      // Written on blur or Enter, like every other field: a commit per keystroke would re-derive
      // the sheet while someone types "1" then "0".
      onChange: (event) => {
        const score = Math.round(Number(event.target.value))
        if (!Number.isFinite(score)) return
        const clamped = Math.max(1, Math.min(30, score))
        event.target.value = String(clamped)
        if (clamped === doc.abilities[key]) return
        commit(store, { ...doc, abilities: { ...doc.abilities, [key]: clamped } })
      },
    }))

  return h('div', {},
    h('div', { class: 'fieldrow' }, field('str'), field('dex'), field('con')),
    h('div', { class: 'fieldrow' }, field('int'), field('wis'), field('cha')))
}

/** The sheet's prose fields, with the label each one carries. The keys live in the schema. */
const DETAIL_LABELS = {
  gender: 'Gender', age: 'Age', height: 'Height', weight: 'Weight',
  eyes: 'Eyes', hair: 'Hair', skin: 'Skin', deity: 'Deity',
}
const DETAIL_FIELDS = Object.entries(DETAIL_LABELS)

function detailsBody(store, doc, inspector) {
  const text = ([key, label]) => h('label', { class: 'field-block' },
    h('span', { class: 'field-block__label' }, label),
    h('input', {
      class: 'field',
      type: 'text',
      value: doc[key] ?? '',
      'aria-label': label,
      onChange: (event) => {
        const value = event.target.value.trim()
        if (value === (doc[key] ?? '')) return
        commit(store, { ...doc, [key]: value || null })
      },
    }))

  return h('div', {},
    h('div', { class: 'fieldrow' },
      selectField('Alignment',
        [{ value: '', label: '—' },
          ...ALIGNMENTS.map((name) => ({ value: name, label: name }))],
        doc.alignment ?? '',
        (value) => commit(store, { ...doc, alignment: value || null }),
        inspector, store),
      text(DETAIL_FIELDS[0]), text(DETAIL_FIELDS[1])),
    h('div', { class: 'fieldrow' }, ...DETAIL_FIELDS.slice(2, 6).map(text)),
    h('div', { class: 'fieldrow' }, ...DETAIL_FIELDS.slice(6).map(text)))
}

/**
 * Choices a species or background asks for — a dragonborn's ancestry, an
 * acolyte's bonus language. They are ordinary graph nodes, so they are rendered
 * by the same `nodeRow` the Classes tab uses: same row, same expander, same
 * options, same rules. Origin adds no UI of its own.
 */
function originChoices(store, doc, sheet, inspector) {
  const nodes = allNodes(doc, store.content).filter((node) => node.$from)
  if (!nodes.length) return []

  return [h('div', { class: 'origin__nodes' },
    ...nodes.map((node) => nodeRow(store, doc, sheet, node, picksOf(doc, node.id).length < (node.count ?? 1), inspector)))]
}

function skillsBody(store, doc, sheet, inspector) {
  const content = store.content
  const nodes = allNodes(doc, content).filter((n) => n.from?.category === 'skill')
  if (nodes.length === 0) return h('p', { class: 'detail__prose' }, 'This class grants no skill choices.')

  const owner = (id) => nodes.find((n) => picksOf(doc, n.id).includes(id))
  const withRoom = () => nodes.find((n) => picksOf(doc, n.id).length < (n.count ?? 1))

  return h('div', { class: 'skilllist' },
    ...Object.entries(sheet.skills).map(([key, skill]) =>
      h('button', {
        class: `skillrow${skill.proficient ? ' skillrow--on' : ''}`,
        type: 'button',
        onMouseEnter: () => inspector.show({
          kicker: `${skill.ability.toUpperCase()} skill`,
          title: titleCase(key),
          chips: skill.proficient ? ['proficient'] : [],
          body: [`${fmt(skill.mod)} total — ${fmt(sheet.abilities[skill.ability].mod)} ability${skill.proficient ? ` + ${fmt(sheet.profBonus)} proficiency` : ''}.`],
        }),
        onClick: () => {
          const held = owner(key)
          if (held) {
            return commit(store, applyPick(doc, held.id, picksOf(doc, held.id).filter((p) => p !== key), content))
          }
          const open = withRoom()
          if (!open) {
            store.overlay.open({
              title: 'Skill slots are full',
              body: 'Unselect a proficiency before choosing another one.',
            })
            return
          }
          return commit(store, applyPick(doc, open.id, [...picksOf(doc, open.id), key], content))
        },
      },
        h('span', { class: 'skillrow__glyph' }, skill.proficient ? '●' : '○'),
        h('span', { class: 'skillrow__name' }, titleCase(key)),
        h('span', { class: 'skillrow__mod' }, fmt(skill.mod)),
      )))
}

function kitBody(store, doc) {
  const kit = kitFor(store.content, doc.classes[0].classId, doc.background)
  if (!kit.carry.length) return h('p', { class: 'detail__prose' }, 'No starting kit for this class yet.')
  return h('div', { class: 'chiprow' }, ...kit.carry.map((entry) => {
    const name = store.content.get(entry.itemId)?.name ?? entry.itemId.split(':').pop()
    return chip(entry.qty > 1 ? `${name} ×${entry.qty}` : name, 'key')
  }))
}

function selectField(label, options, value, onChange, inspector, store) {
  const el = h('select', { class: 'field' },
    ...options.map((o) => h('option', { value: o.value }, o.label)))
  el.value = value ?? options[0]?.value ?? ''
  el.addEventListener('change', (event) => onChange(event.target.value))
  el.addEventListener('mouseenter', () => {
    const entity = value ? store.content.get(value) : null
    inspector.show({
      kicker: label,
      title: entity?.name ?? '—',
      body: [entity?.description?.trim() ?? 'No description in the pack.'],
    })
  })
  return h('label', { class: 'field-block' },
    h('span', { class: 'field-block__label' }, label), el)
}

/* ─────────────────────────── helpers ─────────────────────────── */

const content = (store, ref, pack) => store.content.get(ref, pack)
const placedLevels = (doc) => doc.classes.reduce((n, c) => n + c.level, 0)

/** Character level is a budget; lowering it below the placed total is refused. */
function clampBudget(store, doc, next) {
  const placed = placedLevels(doc)
  if (next < placed) {
    store.overlay.open({
      title: 'Levels are still placed',
      body: `${placed} levels sit in ${doc.classes.length} class${doc.classes.length === 1 ? '' : 'es'}. Lower a class first.`,
    })
    return doc
  }
  return { ...doc, level: next }
}

/**
 * `keepBudget` is what makes the level a point system: taking a level away
 * leaves the character total alone, so that level becomes unplaced and can go
 * to another class. Adding one moves the total with it.
 */
/**
 * Move one class up or down. The character level is the operator's *budget* (the
 * dial on this tab), and placing a level never changes it — raising a class
 * spends a spare level, lowering one hands a level back. Only the dial sets the
 * budget, so `level` here is `max(old, sum)` and never a fresh sum.
 *
 * A raise that would exceed the budget is capped: the budget is the ceiling, and
 * `level 5 of 5` cannot become `level 6 of 5`.
 */
/**
 * Swap a species or background, and take the old one's answers with it.
 *
 * A dragonborn's ancestry pick is meaningless to an elf, but leaving it in the
 * save means it comes back the moment the species is swapped back — and an
 * invisible pick is the exact orphan this tool is supposed to avoid. So the swap
 * prunes: anything the character no longer has a node for is dropped.
 */
export function setOrigin(doc, content, patch) {
  const next = { ...doc, ...patch }
  return prunePicks(next, content)
}

export function setLevelOnClass(doc, index, level, content) {
  const others = doc.classes.reduce((n, c, i) => (i === index ? n : n + c.level), 0)
  const allowed = Math.max(1, Math.min(20, Math.min(level, doc.level - others)))
  const classes = doc.classes.map((entry, i) => (i === index ? { ...entry, level: allowed } : entry))
  const sum = classes.reduce((n, c) => n + c.level, 0)
  const next = { ...doc, classes, level: Math.max(doc.level, sum) }
  return { ...next, picks: pruneFor(next, content) }
}

function pruneFor(doc, content) {
  const live = new Set(allNodes(doc, content).map((n) => n.id))
  const picks = {}
  for (const [id, value] of Object.entries(doc.picks ?? {})) if (live.has(id)) picks[id] = value
  return picks
}

function dropClassPicks(doc, content, classId) {
  const bare = String(classId).split(':').pop()
  const drop = new Set(Object.keys(doc.picks ?? {}).filter((id) => id.split('.').includes(bare)))
  const picks = { ...doc.picks }
  for (const id of drop) delete picks[id]
  return picks
}

export function initials(name) {
  const words = String(name).trim().split(/\s+/)
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? words[0]?.[1] ?? '')).toUpperCase()
}

/* ─────────────────────── add-class picker ─────────────────────── */

function openClassPicker(store, doc) {
  const classes = store.content.list('class')
  const taken = (def) => (doc.classes ?? []).some((c) => c.classId === def.$id)

  store.overlay.open({
    title: 'Add a class',
    body: 'A new class starts at level 1. It does not move the level dial down.',
    // The same grid the creator uses, so the two places that ask "which class"
    // look like the same question.
    content: classGrid(classes, {
      selectedId: null,
      disabled: taken,
      onPick: (def) => {
        if (taken(def)) return
        const placed = placedLevels(doc)
        // The new class needs a level, so the total has to fit it — but the dial
        // is the operator's and it never goes **down**. Adding a class while
        // spare levels were in hand used to reset the total to `placed + 1`,
        // which threw the spare ones away.
        commit(store, {
          ...doc,
          classes: [...doc.classes, { classId: def.$id, level: 1 }],
          level: Math.max(doc.level ?? placed, placed + 1),
        })
        store.overlay.close()
      },
    }),
    actions: [{ label: 'Close' }],
  })
}
