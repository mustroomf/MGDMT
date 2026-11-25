import { h } from '../dom.js'
import { panel, section, chip } from '../components.js'
import { ABILITY_NAMES, titleCase } from '../labels.js'
import { blankCharacter, fillChoices, kitFor, STANDARD_ARRAY, evenSpread } from '../create.js'
import { allNodes, applyPick, optionStates, picksOf } from '../../engine/choices.js'
import { ABILITIES } from '../../engine/schema.js'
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
      field('Class', select({
        options: classes.map((c) => ({ value: c.$id, label: c.name })),
        value: draft.classId,
        onChange: (value) => set({ classId: value }),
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
          onClick: () => set({ abilities: { ...STANDARD_ARRAY } }),
        }, 'Standard array'),
        h('button', {
          class: 'btn btn--quiet',
          type: 'button',
          onClick: () => set({ abilities: evenSpread() }),
        }, 'All 10s')),
      h('div', { class: 'ability-grid' },
        ...ABILITIES.map((key) => abilityCell(store, draft, preview, key)))),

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
        min: '3',
        max: '20',
        value: String(base),
        onInput: (event) => {
          draft.abilities[key] = clamp(Number(event.target.value) || 10, 3, 20)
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
