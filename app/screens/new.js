import { h } from '../dom.js'
import { panel, section, chip } from '../components.js'
import { ABILITY_NAMES, titleCase } from '../labels.js'
import { blankCharacter, fillChoices, kitFor, STANDARD_ARRAY, evenSpread } from '../create.js'
import { allNodes, applyPick, optionStates, picksOf } from '../../engine/choices.js'
import { ABILITIES, ALIGNMENTS } from '../../engine/schema.js'
import {
  POINT_BUDGET, POINT_MAX, POINT_MIN, pointBuyStart, pointCost, rollScores,
} from '../ability-gen.js'
import { derive } from '../../engine/derive.js'
import { icon } from '../components.js'
import { optionCard, optionIcon } from '../options.js'
import { createInspector } from '../ui.js'

/**
 * The creator. One screen, no wizard: a character is a name, a level and six
 * numbers, and everything else is a choice the runner will ask about anyway.
 */
export function renderNew(store) {
  const content = store.content
  const classes = content.list('class')
  const species = content.list('species')
  const backgrounds = content.list('background')

  const draft = store.draft ?? (store.draft = initialDraft(classes, species, backgrounds))

  // The right pane is the same inspector the sheet uses: it opens on the
  // explainer and answers the hovered option from there. It has to exist before
  // the form is built, because the option rows hand their hover to it.
  const asideHost = h('div', { class: 'panel' })
  const inspector = createInspector(asideHost, {
    kicker: 'What happens next',
    title: 'Hover an option',
    chips: [
      `${draft.level} level${draft.level === 1 ? '' : 's'}`,
      kitFor(content, draft.classId).carry.length ? 'starting kit included' : 'no starting kit',
      'SRD 5.2.1',
    ],
    body: ['Every choice the class hands out is filled with a sensible default, so the character is playable immediately — except the ability increases, which stay open because they move the numbers you are setting. Hover any option to read it; the Build tab lists them all.'],
  })

  // The creator shows what the sheet will say, computed the same way: base +
  // whatever is already answered. Nothing is stored, so nothing can drift.
  const preview = tryDerive(content, draft)
  const set = (patch) => {
    Object.assign(draft, patch)
    store.emit()
  }

  const form = panel(
    section('Identity', null),

    field('Name', h('input', {
      class: 'field',
      type: 'text',
      value: draft.name,
      placeholder: 'Who are they?',
      onInput: (event) => {
        draft.name = event.target.value
      },
    })),

    h('div', { class: 'fieldrow' },
      field('Alignment', select({
        options: [{ value: '', label: '—' },
          ...ALIGNMENTS.map((name) => ({ value: name, label: name }))],
        value: draft.alignment ?? '',
        onChange: (value) => set({ alignment: value || null }),
      })),
      field('Level', h('input', {
        class: 'field field--num',
        type: 'number',
        min: '1',
        max: '20',
        value: String(draft.level),
        onInput: (event) => {
          draft.level = clamp(Number(event.target.value) || 1, 1, 20)
        },
      }))),

    h('div', { class: 'fieldrow' },
      field('Species', select({
        options: species.map((s) => ({ value: s.$id, label: s.name })),
        value: draft.speciesId,
        onChange: (value) => set({ speciesId: value }),
      })),
      field('Background', select({
        options: backgrounds.map((b) => ({ value: b.$id, label: b.name })),
        value: draft.backgroundId,
        onChange: (value) => set({ backgroundId: value }),
      }))),

    field('Description', h('textarea', {
      class: 'field bio',
      rows: '4',
      placeholder: 'Born in a barrel, raised by a bet, still paying it off.',
      onInput: (event) => { draft.bio = event.target.value },
    }, draft.bio ?? '')),

    // Anything the species or background asks about is answered here, before
    // the character exists. Same rows, same expander, same options as Origin.
    originChoices(store, draft, inspector),

    h('div', { style: { marginTop: '6px' } },
      section('Ability scores', null),
      h('div', { class: 'btnrow', style: { marginBottom: '8px' } },
        h('button', {
          class: 'btn btn--quiet',
          type: 'button',
          title: 'The six scores the book prints: 15, 14, 13, 12, 10, 8',
          onClick: () => enter(store, 'manual', { abilities: { ...STANDARD_ARRAY } }),
        }, 'Standard array'),
        h('button', {
          class: 'btn btn--quiet',
          type: 'button',
          title: '27 points on the Ability Score Point Costs table',
          onClick: () => enter(store, 'pointbuy', { abilities: pointBuyStart() }),
        }, 'Point buy'),
        h('button', {
          class: 'btn btn--quiet',
          type: 'button',
          title: 'Four d6, keep the highest three, six times',
          onClick: () => enter(store, 'manual', { abilities: rollScores() }),
        }, 'Roll 4d6'),
        h('button', {
          class: 'btn btn--quiet',
          type: 'button',
          onClick: () => enter(store, 'manual', { abilities: evenSpread() }),
        }, 'All 10s')),
      pointBuyBudget(store, draft),
      h('div', { class: 'ability-grid' },
        ...ABILITIES.map((key) => abilityCell(store, draft, preview, key)))),

    h('div', { style: { marginTop: '18px' } },
      section('Class', classes.length),
      classGrid(store, draft, classes)),

    h('div', { class: 'btnrow', style: { marginTop: '16px' } },
      h('button', {
        class: 'btn btn--primary',
        type: 'button',
        onClick: async () => {
          const name = draft.name.trim()
          if (!name) {
            store.flash = 'Give them a name first.'
            store.emit()
            return
          }
          const base = blankCharacter(content, {
            name,
            classes: [{ classId: draft.classId, level: draft.level }],
            speciesId: draft.speciesId,
            backgroundId: draft.backgroundId,
            abilities: draft.abilities,
            alignment: draft.alignment ?? null,
            picks: draft.picks,
            bio: draft.bio ?? '',
          })
          const doc = fillChoices(base, content)
          store.draft = null
          await store.saveCharacter(doc)
          store.go({ name: 'character', id: doc.id, tab: 'leveling' })
        },
      }, 'Create'),
      h('button', {
        class: 'btn',
        type: 'button',
        onClick: () => {
          store.draft = null
          store.go({ name: 'home' })
        },
      }, 'Cancel')),
  )

  const aside = store.flash
    ? h('div', {}, asideHost,
        h('p', { class: 'warn', style: { marginTop: '12px', padding: '8px 10px' } },
          h('span', { class: 'warn__label' }, 'Hold on'), h('br'), store.flash))
    : asideHost

  return [h('div', { class: 'frame__body', style: { gridTemplateColumns: 'minmax(0, 1fr) 300px' } }, form, aside)]
}

function field(label, control) {
  return h('label', { class: 'field-block' },
    h('span', { class: 'field-block__label' }, label),
    control)
}

function select({ options, value, onChange }) {
  const el = h('select', { class: 'field' },
    ...options.map((o) => h('option', { value: o.value }, o.label)))
  el.value = value ?? options[0]?.value ?? ''
  el.addEventListener('change', (event) => onChange(event.target.value))
  return el
}

/** A throwaway document that exists only to answer the origin nodes. */
function previewDoc(content, draft) {
  return blankCharacter(content, {
    name: draft.name || 'Draft',
    classes: [{ classId: draft.classId, level: draft.level }],
    speciesId: draft.speciesId,
    backgroundId: draft.backgroundId,
    abilities: draft.abilities,
    picks: draft.picks,
  })
}

/**
 * The species/background choices on the creation page. They are ordinary graph
 * nodes: the creator only has to keep the answer somewhere the save will use, so
 * the picks live on the draft and travel into `blankCharacter`.
 */
function originChoices(store, draft, inspector) {
  const content = store.content
  draft.picks = draft.picks ?? {}
  const preview = previewDoc(content, draft)
  const nodes = allNodes(preview, content).filter((node) => node.$from)

  // a species swap must not leave the old species' answers lying around
  const live = new Set(nodes.map((node) => node.id))
  for (const id of Object.keys(draft.picks)) if (!live.has(id)) delete draft.picks[id]

  if (!nodes.length) return null

  return h('div', { class: 'origin__nodes' },
    ...nodes.map((node) => {
      const picks = picksOf(preview, node.id)
      const open = store.ui.newOpen === node.id
      const label = node.label ?? node.id.split('.').pop()
      const limit = node.count ?? 1

      const head = h('button', {
        class: `node${picks.length < limit ? ' node--unresolved' : ''}${open ? ' node--open' : ''}`,
        type: 'button',
        'aria-expanded': open ? 'true' : 'false',
        onClick: () => {
          store.ui.newOpen = open ? null : node.id
          store.emit()
        },
      },
        h('span', { class: 'node__glyph' }, picks.length < limit ? '○' : '●'),
        h('span', { class: 'node__name' }, label),
        h('span', { class: 'node__meta' },
          picks.length ? picks.map((pick) => pickLabel(preview, node, pick, content)).join(', ') : `choose ${limit}`),
        h('span', { class: 'node__chevron' }, open ? '▾' : '▸'))

      if (!open) return h('div', { class: 'node-wrap' }, head)

      const states = optionStates(preview, node, content)
      return h('div', { class: 'node-wrap node-wrap--open' }, head,
        h('div', { class: 'node__options' },
          ...states.map((state) => {
            const entity = content.optionEntity(state.id, node.$pack) ?? content.get(state.id)
            const chosen = picks.includes(state.id)
            const blocked = !state.available && !chosen
            const glyph = optionIcon(entity)
            return h('button', {
              class: `opt${chosen ? ' opt--chosen' : ''}${blocked ? ' opt--blocked' : ''}`,
              type: 'button',
              disabled: blocked ? 'disabled' : null,
              // Hovering is the only way to read an option here, so every option
              // answers — a spell with its printed block, anything else with its
              // own description.
              onMouseEnter: () => inspector.show(optionCard({
                node, state, entity, sheet: preview, chosen, blocked, store,
              })),
              onClick: () => {
                if (blocked) return
                // Ticking a second option must not untick the first. Only a
                // full list drops something, and it drops the oldest answer.
                const next = chosen
                  ? picks.filter((p) => p !== state.id)
                  : picks.length >= limit ? [...picks.slice(1), state.id] : [...picks, state.id]
                draft.picks[node.id] = next
                store.ui.newOpen = null
                store.emit()
              },
            },
              h('span', { class: 'opt__glyph' }, chosen ? '●' : '○'),
              glyph ? h('span', { class: 'opt__icon' }, icon(glyph)) : null,
              h('span', { class: 'opt__name' }, entity?.name ?? state.id),
              blocked ? h('span', { class: 'opt__meta' }, state.reason === 'level' ? `level ${state.needs}+` : 'taken') : null)
          })))
    }))
}

/** The draft, derived — or null while it is not yet a valid document. */
function tryDerive(content, draft) {
  try {
    return derive(previewDoc(content, draft), content)
  } catch {
    return null
  }
}

/**
 * One ability: what you typed, what the sheet adds to it, and the total.
 *
 * The bonus is blank when nothing is adding to it — an unanswered choice is not
 * a zero, and a row of "+0"s would suggest the sheet had decided something.
 * Hovering explains the arithmetic, using only the parts that are in play.
 */
/**
 * Which of the three methods the draft is being built with.
 *
 * Only point cost needs remembering: the array and the dice produce six numbers
 * and then the table can move them by hand, which is what "assign them" means.
 * Point cost is a budget, so its floor/ceiling and its total have to be enforced
 * while the numbers are typed — hence a mode rather than a one-shot button.
 */
function enter(store, mode, patch) {
  store.ui.abilityMode = mode
  Object.assign(store.draft, patch)
  store.emit()
}

/** "27 points · 12 spent · 15 left", and only in point-buy mode. */
function pointBuyBudget(store, draft) {
  if (store.ui?.abilityMode !== 'pointbuy') return null
  const spent = pointCost(draft.abilities)
  const left = POINT_BUDGET - spent
  return h('p', {
    class: `ability-budget${left < 0 ? ' ability-budget--over' : ''}`,
  }, `${POINT_BUDGET} points · ${spent} spent · ${left} left`)
}

/**
 * The classes, as a grid rather than a dropdown.
 *
 * Twelve rows in a `<select>` hide the shape of the choice — you cannot see that
 * you are picking between a Barbarian and a Wizard, only that there is a list.
 * A tile per class shows all of them at once, costs one click, and reads the same
 * whether the pack has twelve classes or two.
 *
 * The mark is a monogram for now: `classes` carry no art, and drawing twelve
 * placeholders is worse than a letter. When they exist the tile takes an `<img>`
 * in place of `classTile__mark` — nothing else changes.
 */
function classGrid(store, draft, classes) {
  const marks = classMarks(classes)
  return h('div', { class: 'classgrid' },
    ...classes.map((def, index) =>
      h('button', {
        type: 'button',
        class: 'classtile',
        'aria-selected': draft.classId === def.$id ? 'true' : null,
        title: def.name,
        onClick: () => {
          draft.classId = def.$id
          store.emit()
        },
      },
        h('span', { class: 'classtile__mark' }, marks[index]),
        h('span', { class: 'classtile__name' }, def.name))))
}

/**
 * A short mark per tile, distinct across the class list.
 *
 * Two letters off the front is the obvious rule and it collides three times in
 * twelve: Barbarian/Bard, Warlock/Wizard, Sorcerer/… A placeholder has to tell
 * the tiles apart before it has to be pretty, so the mark is **first letter and
 * last letter** — BR/BD, WK/WD, SR/SD — and if that still collides it takes a
 * third letter from the middle. When the class art exists the mark is replaced by
 * an `<img>`, and none of this matters.
 */
function classMarks(classes) {
  const used = new Set()
  const marks = []
  for (const def of classes) {
    const word = String(def.name ?? '?').toUpperCase().replace(/[^A-Z]/g, '') || '?'
    const candidates = [
      word[0] + word[word.length - 1],
      word[0] + word.slice(1, -1).replace(/[AEIOU]/g, '').slice(0, 2),
      word.slice(0, 2),
      word.slice(0, 3),
    ]
    let mark = candidates.find((candidate) => candidate && !used.has(candidate)) ?? word
    if (used.has(mark)) {
      // Last resort: number it. Never reached with the shipped pack, and a
      // duplicate mark is worse than an ugly one.
      let n = 2
      while (used.has(`${mark[0]}${n}`)) n += 1
      mark = `${mark[0]}${n}`
    }
    used.add(mark)
    marks.push(mark)
  }
  return marks
}

function abilityCell(store, draft, preview, key) {
  const derived = preview?.abilities?.[key]
  const base = draft.abilities[key]
  const total = derived?.score ?? base
  const bonus = total - base
  const name = ABILITY_NAMES[key]

  const tooltipRows = [
    { label: 'Base', value: String(base) },
    ...(derived?.parts ?? []).map((part) => ({
      label: part.label,
      value: `${part.value >= 0 ? '+' : '−'}${Math.abs(part.value)}`,
    })),
    ...(derived?.capped ? [{ label: 'Capped at 20', value: '−' }] : []),
    { label: 'Final', value: `${total} (${fmtMod(derived?.mod ?? Math.floor((total - 10) / 2))})`, emphasis: true },
  ]

  const cell = h('label', { class: 'ability-cell' },
    h('span', { class: 'ability-cell__label' }, name),
    h('span', { class: 'ability-cell__row' },
      h('input', {
        class: 'field field--num',
        type: 'number',
        min: String(store.ui?.abilityMode === 'pointbuy' ? POINT_MIN : 3),
        max: String(store.ui?.abilityMode === 'pointbuy' ? POINT_MAX : 20),
        'aria-label': name,
        value: String(base),
        onInput: (event) => {
          const typed = Number(event.target.value) || 10
          if (store.ui?.abilityMode === 'pointbuy') {
            // The cost table stops at 15, and the 27 points are a hard budget:
            // a refused value leaves the score where it was rather than
            // silently spending points that are not there.
            const next = clamp(typed, POINT_MIN, POINT_MAX)
            const cost = pointCost({ ...draft.abilities, [key]: next })
            if (cost <= POINT_BUDGET) draft.abilities[key] = next
          } else {
            draft.abilities[key] = clamp(typed, 3, 20)
          }
          store.emit()
        },
        onFocus: () => store.tooltip?.hide(),
      }),
      h('span', { class: `ability-cell__bonus${bonus ? '' : ' ability-cell__bonus--none'}` },
        bonus > 0 ? `+${bonus}` : bonus < 0 ? `−${Math.abs(bonus)}` : '+0'),
      h('span', { class: `ability-cell__final${bonus ? '' : ' ability-cell__final--same'}` }, String(total))))

  cell.addEventListener('mouseenter', () => store.tooltip?.show(cell, `${name} ${total} (${fmtMod(derived?.mod ?? 0)})`, tooltipRows))
  cell.addEventListener('mouseleave', () => store.tooltip?.hide())
  return cell
}

const fmtMod = (mod) => (mod >= 0 ? `+${mod}` : `−${Math.abs(mod)}`)

/** `two_one` is a key, not a sentence: show the option's own label, or the ability. */
function pickLabel(character, node, pick, content) {
  if (node.kind === 'either') {
    const option = (node.options ?? []).find((o) => o.id === pick)
    return option?.label ?? pick
  }
  if (ABILITY_NAMES[pick]) return ABILITY_NAMES[pick]
  const entity = content.optionEntity(pick, node.$pack) ?? content.get(pick)
  return entity?.name ?? pick
}

function initialDraft(classes, species, backgrounds) {
  return {
    name: '',
    classId: classes[0]?.$id ?? null,
    level: 1,
    speciesId: species[0]?.$id ?? null,
    backgroundId: backgrounds[0]?.$id ?? null,
    abilities: { ...STANDARD_ARRAY },
    picks: {},
    bio: '',
  }
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
