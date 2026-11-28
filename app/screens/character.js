import { h } from '../dom.js'
import { panel, section, chip, fmt } from '../components.js'
import { allNodes, picksOf } from '../../engine/choices.js'
import { titleCase } from '../labels.js'
import { derive } from '../../engine/derive.js'
import { rowsFor } from '../../engine/modifiers.js'
import { restChoiceLines } from '../rest-choice.js'
import { createInspector } from '../ui.js'
import { renderLeveling, LEVELING_TABS, initials } from './leveling.js'
import { renderInventory } from './inventory.js'
import { renderSpellbook } from './spellbook.js'
import {
  damage, heal, setHp, setTempHp, shortRest, longRest, spendResource,
  setConcentration, clearConcentration, hitDiceLeft, applyHpTotal,
} from '../../engine/vitals.js'
import { concentrationSpells } from '../../engine/magic.js'
import { downloadText } from '../platform.js'
import { characterFilename, exportCharacter } from '../transfer.js'

const TABS = [
  { id: 'leveling', label: 'Leveling' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'spellbook', label: 'Spellbook' },
]

export function renderCharacter(store) {
  const saved = store.characterDocs.find((c) => c.id === store.route.id)
  const doc = store.working?.id === store.route.id ? store.working : saved

  if (!doc) {
    return [h('div', { class: 'frame__body', style: { gridTemplateColumns: 'minmax(0,1fr)' } },
      panel(h('p', { class: 'detail__prose' }, 'That character is not in this library.'),
        h('button', { class: 'btn', type: 'button', onClick: () => store.go({ name: 'home' }) }, 'Back')))]
  }

  const content = store.content
  const sheet = derive(doc, content)
  const tab = store.route.tab ?? 'leveling'
  const inspector = createInspector(h('div', { class: 'panel' }))

  // `origin` is the Leveling screen's second sub-tab, and it is a route of its own because it is
  // the page you come back to (abilities, details, the bio) — a bookmark on `#/c/<id>/origin`
  // should open it rather than the class stack.
  if (tab === 'origin') store.ui.levelingTab = 'origin'

  const body = tab === 'inventory'
    ? renderInventory(store, doc, sheet, inspector)
    : tab === 'spellbook'
      ? renderSpellbook(store, doc, sheet, inspector)
      : renderLeveling(store, doc, sheet, inspector)

  return [
    h('div', { class: 'docbar' },
      h('div', { class: 'docbar__id' },
        h('input', {
          class: 'docbar__name docbar__name--input',
          value: doc.name,
          'aria-label': 'Character name',
          onChange: (event) => {
            const name = event.target.value.trim()
            if (name && name !== doc.name) store.saveCharacter({ ...doc, name })
          },
        }),
        h('span', { class: 'docbar__meta' }, subtitle(store, doc))),
      h('nav', { class: 'tabs' },
        ...TABS.map((t) =>
          h('button', {
            class: 'tab',
            type: 'button',
            'aria-selected': t.id === tab ? 'true' : null,
            onClick: () => store.go({ name: 'character', id: doc.id, tab: t.id }),
          }, t.label))),
      h('div', { style: { justifySelf: 'end', display: 'flex', alignItems: 'center', gap: '12px' } },
        h('span', { class: 'docbar__meta' },
          `HP ${currentHp(doc, sheet)}/${sheet.hpMax} · AC ${sheet.ac}`),
        h('button', {
          class: 'btn btn--quiet btn--tiny',
          type: 'button',
          title: 'Save this character to a file — the library\'s Import reads it back',
          onClick: () => exportOne(store, doc),
        }, 'Export'),
        h('button', {
          class: 'btn btn--quiet btn--tiny',
          type: 'button',
          onClick: async () => {
            await store.platform.remove('character', doc.id)
            store.working = null
            await store.refresh()
            store.go({ name: 'home' })
          },
        }, 'Delete'))),
    h('div', { class: 'frame__body' }, leftPanel(store, doc, sheet, content), body.center, body.right),
  ]
}

/**
 * One character out, one file.
 *
 * Deliberately the *same* payload the library's "Export all" writes — `kind`,
 * `version`, `characters[]` — so the file a player sends to their DM is a file the
 * DM's own Import button accepts. A private "single character" format would export
 * something nothing could read back.
 *
 * It also goes through `downloadText` rather than growing its own anchor code: that
 * helper exists because the detached-anchor and same-tick-revoke bugs only appear in
 * a WebView, and a second copy is how they came back the first time.
 */
async function exportOne(store, doc) {
  const payload = await exportCharacter(store.platform, doc.id)
  if (!payload) {
    store.flash = { tone: 'bad', text: `${doc.name} could not be read back — nothing exported` }
    store.emit()
    return
  }
  downloadText(characterFilename(doc), JSON.stringify(payload, null, 2))
  store.flash = { tone: 'good', text: `${doc.name} exported` }
  store.emit()
}

/**
 * The maximum is editable because the SRD lets a table take the fixed number or
 * roll its own: a table that rolled needs the total it rolled. Clearing the field
 * hands the number back to the derivation, and the derived value stays visible so
 * the override never becomes a mystery.
 */
function hpBlock(store, doc, sheet) {
  const write = (next) => store.saveCharacter({ ...doc, hp: next })
  const clear = () => {
    const hp = { ...(doc.hp ?? { current: sheet.hpMax }) }
    delete hp.max
    write(hp)
  }
  return h('div', { class: 'hpblock' },
    h('span', { class: 'hpblock__label' }, 'HP max'),
    h('input', {
      class: 'hpblock__input',
      type: 'number',
      min: '1',
      max: '9999',
      value: String(sheet.hpMax),
      onChange: (event) => {
        const raw = Number(event.target.value)
        const hp = { ...(doc.hp ?? { current: sheet.hpMax }) }
        if (Number.isInteger(raw) && raw > 0) hp.max = raw
        else delete hp.max
        write(hp)
      },
    }),
    sheet.hpMaxOverridden
      ? h('button', {
          class: 'hpblock__reset',
          type: 'button',
          title: `Back to the derived ${sheet.hpMaxDerived}`,
          onClick: clear,
        }, '↺')
      : null,
    h('span', { class: 'hpblock__derived' },
      sheet.hpMaxOverridden ? `derived ${sheet.hpMaxDerived}` : 'derived'),
  )
}

/** The live remainder. Until b60 the sheet only ever showed the maximum. */
const currentHp = (doc, sheet) =>
  Number.isInteger(doc.hp?.current) ? doc.hp.current : sheet.hpMax

function hpMeter(doc, sheet) {
  const current = currentHp(doc, sheet)
  const temp = Number(doc.hp?.temp) || 0
  const pct = sheet.hpMax > 0 ? Math.max(0, Math.min(100, (current / sheet.hpMax) * 100)) : 0
  return h('span', { class: 'portrait__hp' },
    h('span', { class: 'hp-fill', style: { width: `${pct}%` } }),
    h('span', { class: 'hp-text' }, String(current), h('i', {}, `/${sheet.hpMax}`)),
    temp ? h('span', { class: 'hp-temp' }, `+${temp}`) : null)
}

/**
 * The live half of the sheet: what is *left*. Every number here is a document
 * transform from `engine/vitals.js` — the screen reads an amount out of a field
 * and hands it over, so no rule lives in this file.
 *
 * The amount field deliberately does not re-render on keystroke: it only matters
 * when a button is pressed, and re-rendering mid-word would take the caret.
 */
function vitalsBlock(store, doc, sheet, content) {
  const apply = (result) => {
    if (result && !result.error) store.saveCharacter(result.doc)
  }

  return h('div', { class: 'vitals' },
    hpBlock(store, doc, sheet),
    h('div', { class: 'vitals__row' },
      // The field *is* the control. It shows the current total and takes
      // arithmetic, so "100, plus fifteen" is typed as `100+15` and lands as 115 —
      // no amount box, no Damage/Heal buttons, nothing to read twice. A number on
      // this sheet is the number; mitigation is the tracker's business, because
      // that is where a damage type actually arrives.
      h('label', { class: 'vitals__field' },
        h('span', { class: 'hpblock__label' }, 'HP'),
        h('input', {
          class: 'hpblock__input hpblock__input--total',
          type: 'text',
          inputMode: 'text',
          value: String(currentHp(doc, sheet)),
          'aria-label': 'Current hit points',
          title: 'Type a total, or an expression: 100+15',
          onKeyDown: (event) => {
            if (event.key === 'Enter') event.target.blur()
          },
          onChange: (event) => {
            const result = applyHpTotal(doc, sheet, event.target.value)
            if (result.error) {
              store.flash = result.error
              event.target.value = String(currentHp(doc, sheet))
              store.emit()
              return
            }
            apply(result)
          },
        })),
      h('label', { class: 'vitals__field' },
        h('span', { class: 'hpblock__label' }, 'Temp'),
        h('input', {
          class: 'hpblock__input',
          type: 'number', min: '0', max: '9999',
          value: String(Number(doc.hp?.temp) || 0),
          'aria-label': 'Temporary hit points',
          onChange: (event) => apply(setTempHp(doc, sheet, event.target.value)),
        }))),
    h('div', { class: 'vitals__row' },
      h('button', {
        class: 'btn btn--quiet btn--tiny', type: 'button',
        title: 'Short rest: spend Hit Dice by hand, then this returns pact slots and short-rest uses',
        onClick: () => apply(shortRest(doc, sheet)),
      }, 'Short rest'),
      h('button', {
        class: 'btn btn--quiet btn--tiny', type: 'button',
        title: 'Long rest: all HP, all slots, all uses, and half your Hit Dice back',
        onClick: () => apply(longRest(doc, sheet)),
      }, 'Long rest')),
    hitDiceLine(store, doc, sheet),
    defencesBlock(store, doc, sheet, content))
}

/**
 * Pool counters — the uses a class, species or the save itself hands out.
 *
 * They live here rather than in the action index on purpose: `actions.js` calls
 * that list "a listing, not a control panel", and a row you can click is a
 * control. One click spends one use; a pool at zero says so instead of hiding.
 */
function poolsBlock(store, doc, sheet) {
  const pools = sheet.resources ?? []
  if (!pools.length) return null

  return h('div', { style: { marginTop: '13px' } },
    section('Uses', pools.length),
    h('div', { class: 'status' },
      h('div', { class: 'status__grid status__grid--wide' },
        ...pools.map((pool) => {
          const spent = Number(doc.resourcesSpent?.[pool.id]) || 0
          const left = Math.max(0, pool.max - spent)
          const empty = left === 0
          return h('div', {
            class: `status__row status__row--count status__row--hover${empty ? ' status__row--off' : ''}`,
            title: `${pool.name} — ${left} of ${pool.max} left, back on a ${
              pool.reset === 'short_rest' ? 'short' : 'long'} rest`,
            onClick: empty
              ? null
              : () => {
                  const result = spendResource(doc, sheet, pool.id)
                  if (!result.error) store.saveCharacter(result.doc)
                },
          },
            h('span', { class: 'status__icon status__icon--empty' }, ''),
            h('span', { class: 'status__name' }, pool.name),
            h('span', { class: 'status__meta' }, `${left}/${pool.max}`))
        }))))
}

/**
 * How far the character can see — the other half of a trait name.
 *
 * "Darkvision" was already in the traits list as a word, with no range, which is
 * the sentence the rules never print: the number is the whole feature ("you can
 * see in dim light within 120 feet of you"). Derived in `engine/derive.js` since
 * b44 and never rendered until now.
 */
const SENSES = [
  { key: 'darkvision', label: 'Darkvision' },
  { key: 'truesight', label: 'Truesight' },
]

function sensesBlock(sheet) {
  const rows = SENSES
    .map((sense) => ({ ...sense, feet: sheet.senses?.[sense.key] }))
    .filter((sense) => Number(sense.feet) > 0)
  if (!rows.length) return null

  return h('div', { style: { marginTop: '13px' } },
    section('Senses', rows.length),
    h('div', { class: 'status' },
      h('div', { class: 'status__grid status__grid--wide' },
        ...rows.map((sense) => h('div', {
          class: 'status__row status__row--count',
          title: `${sense.label} ${sense.feet} ft`,
        },
          h('span', { class: 'status__icon status__icon--empty' }, ''),
          h('span', { class: 'status__name' }, sense.label),
          h('span', { class: 'status__meta' }, `${sense.feet} ft`))))))
}

/**
 * What is being concentrated on, and the one control that changes it.
 *
 * A select rather than a button per spell row: the spellbook is a listing, and
 * the state column is where live state belongs (the same reason the pool
 * counters are here and not in the action index). Setting a second spell
 * replaces the first, because that is what the rule says — no confirmation, no
 * "are you sure", the old one simply ends.
 */
function concentrationBlock(store, doc, sheet) {
  const options = concentrationSpells(doc, store.content)
  const held = sheet.concentration
  if (!options.length && !held) return null

  const choose = (value) => {
    const result = value
      ? setConcentration(doc, value)
      : clearConcentration(doc)
    if (result && !result.error) store.saveCharacter(result.doc)
  }

  return h('div', { style: { marginTop: '13px' } },
    section('Concentrating', held ? 1 : 0),
    h('div', { class: 'vitals__row' },
      h('select', {
        class: 'field',
        'aria-label': 'Concentrating on',
        onChange: (event) => choose(event.target.value),
      },
        h('option', { value: '' }, '—'),
        ...(held && !options.some((spell) => (spell.$id ?? spell.id) === held.id)
          ? [h('option', { value: held.id, selected: true }, held.name)]
          : []),
        ...options.map((spell) => {
          const id = spell.$id ?? spell.id
          return h('option', { value: id, selected: held?.id === id ? true : null }, spell.name)
        })),
      held
        ? h('button', {
            class: 'btn btn--quiet btn--tiny',
            type: 'button',
            'aria-label': 'Stop concentrating',
            title: `Stop concentrating on ${held.name}`,
            onClick: () => choose(''),
          }, 'Stop')
        : null))
}

/**
 * The three ways damage meets this character, printed as types.
 *
 * A resistance that stays in a trait's sentence is a rule the table has to
 * remember; a line that says "Resistance · Poison" is one it can check against
 * the Damage row beside it, which is the point of the typed control there.
 */
const DEFENCE_ROWS = [
  { key: 'resistances', label: 'Resistance' },
  { key: 'immunities', label: 'Immunity' },
  { key: 'vulnerabilities', label: 'Vulnerable' },
]

function defencesBlock(store, doc, sheet, content) {
  const rows = DEFENCE_ROWS.flatMap((row) =>
    (sheet.defences?.[row.key] ?? []).map((type) => ({ label: row.label, type })))
  // A rest-time choice that rewrites the defences belongs here, beside what it
  // changes — the same rule that put the Druid's land in the spellbook.
  const rest = restChoiceLines(store, doc, content, 'defences', 'changes on a rest', { compact: true })
  if (!rows.length && !rest.length) return null

  const grid = rows.length
    ? h('div', { class: 'status' },
      h('div', { class: 'status__grid status__grid--wide' },
        ...rows.map((row) => h('div', {
          class: 'status__row status__row--count',
          title: `${row.label}: ${row.type} damage`,
        },
          h('span', { class: 'status__icon status__icon--empty' }, ''),
          h('span', { class: 'status__name' }, row.label),
          h('span', { class: 'status__meta' }, titleCase(row.type))))))
    : null

  // The rows are a grid of short pairs; a control with a label needs the full
  // width, so it sits under the grid rather than inside it.
  return h('div', { style: { marginTop: '13px' } },
    section('Defences', rows.length),
    grid,
    ...rest)
}

/**
 * Movement modes other than walking.
 *
 * A Climb Speed equal to your Speed is a rule the sheet can now print as a
 * number, because the engine resolves `walk` against the final walking speed.
 * Only modes that exist are listed: four rows of "—" would be a table of things
 * the character cannot do, which is what the trait text is for.
 */
const SPEED_MODES = [
  { key: 'climb', label: 'Climb' },
  { key: 'fly', label: 'Fly' },
  { key: 'swim', label: 'Swim' },
]

function speedsBlock(sheet) {
  const rows = SPEED_MODES
    .filter((speed) => Number(sheet.speeds?.[speed.key]) > 0)
    .map((speed) => ({ ...speed, feet: sheet.speeds[speed.key] }))
  if (!rows.length) return null

  return h('div', { style: { marginTop: '13px' } },
    section('Movement', rows.length + 1),
    h('div', { class: 'status' },
      h('div', { class: 'status__grid status__grid--wide' },
        ...[{ label: 'Walk', feet: sheet.speeds.walk }, ...rows].map((speed) => h('div', {
          class: 'status__row status__row--count',
          title: `${speed.label} speed ${speed.feet} ft`,
        },
          h('span', { class: 'status__icon status__icon--empty' }, ''),
          h('span', { class: 'status__name' }, speed.label),
          h('span', { class: 'status__meta' }, `${speed.feet} ft`))))))
}

/**
 * The two numbers a DM asks for before anything else.
 *
 * `sheet.initiative` and `sheet.passivePerception` have been derived since the
 * first build and read by nothing: the initiative was only reachable through the
 * roll registry's tooltip, and passive Perception not at all.
 */
function quickStats(store, sheet) {
  return h('div', { class: 'quickstats' },
    h('span', {
      class: 'quickstats__item',
      onMouseEnter: (event) => store.tooltip.show(event.currentTarget,
        `Initiative ${fmt(sheet.initiative)}`, rowsFor(sheet, 'initiative', { fmt, total: sheet.initiative })),
      onMouseLeave: () => store.tooltip.hide(),
    }, 'Init ', h('b', {}, fmt(sheet.initiative))),
    h('span', {
      class: 'quickstats__item',
      title: 'Passive Perception: 10 + your Perception modifier',
    }, 'Passive ', h('b', {}, String(sheet.passivePerception))))
}

/**
 * Saving throws — six rows, same shape as skills, same dot for proficiency.
 *
 * They were derived (`sheet.saves`) and displayed nowhere, which meant the one
 * number a save-or-suck spell resolves against was not on the character sheet.
 */
function savesBlock(store, sheet) {
  return h('div', { style: { marginTop: '13px' } },
    section('Saving throws', null),
    h('div', { class: 'skilllist skilllist--compact' },
      ...Object.entries(sheet.saves).map(([key, save]) =>
        h('div', {
          class: `skillline${save.proficient ? ' skillline--on' : ''}`,
          onMouseEnter: (event) => store.tooltip.show(
            event.currentTarget,
            `${ABILITY_NAME[key] ?? key} save ${fmt(save.mod)}`,
            rowsFor(sheet, `save:${key}`, { fmt, total: save.mod }),
          ),
          onMouseLeave: () => store.tooltip.hide(),
        },
          h('span', { class: 'skillline__glyph' }, save.proficient ? '●' : '·'),
          h('span', { class: 'skillline__name' }, ABILITY_NAME[key] ?? key),
          h('span', { class: 'skillline__mod' }, fmt(save.mod))))))
}

/**
 * The Hit Dice pool, as dice: "5d10", and how many are left.
 *
 * The rests already spend and return them (`engine/vitals.js`), so a pool the
 * sheet never printed was a resource the player had to remember.
 */
function hitDiceLine(store, doc, sheet) {
  const entries = Object.entries(sheet.hitDice ?? {})
  if (!entries.length) return null
  const chips = entries.map(([classId, count]) => {
    const def = store.content.get(classId)
    const die = def?.hitDie ? `d${def.hitDie}` : 'd?'
    const left = hitDiceLeft(doc, sheet, classId)
    return `${count}${die}${left === count ? '' : ` · ${left} left`}`
  })
  return h('div', { class: 'vitals__row vitals__dice', title: 'Hit Dice: spend them on a short rest' },
    h('span', { class: 'hpblock__label' }, 'Hit dice'),
    h('span', { class: 'vitals__dicevalue' }, chips.join(' · ')))
}

function leftPanel(store, doc, sheet, content) {
  return panel(
    h('div', { class: 'stack', style: { gap: '5px' } },
      h('div', { class: 'portrait-wrap' },
        h('div', { class: 'portrait portrait--panel' },
          doc.portrait
            ? h('img', { class: 'portrait__img', src: doc.portrait, alt: '' })
            : h('span', { class: 'portrait__mark' }, initials(doc.name)),
          hpMeter(doc, sheet)),
        h('span', {
          class: 'portrait__ac',
          onMouseEnter: (event) =>
            store.tooltip.show(event.currentTarget, `Armour class ${sheet.ac}`, rowsFor(sheet, 'ac', { fmt, total: sheet.ac })),
          onMouseLeave: () => store.tooltip.hide(),
        }, h('b', {}, String(sheet.ac)), h('span', {}, 'AC'))),
      h('div', { class: 'whoami' },
        h('span', { class: 'whoami__name' }, doc.name),
        h('span', { class: 'whoami__class' }, subtitle(store, doc))),
      quickStats(store, sheet),
      vitalsBlock(store, doc, sheet, content)),
    poolsBlock(store, doc, sheet),
    concentrationBlock(store, doc, sheet),

    h('div', { style: { marginTop: '13px' } },
      section('Traits', sheet.features.length),
      traitList(store, sheet)),

    masteriesBlock(store, sheet),

    h('div', { style: { marginTop: '13px' } }, section('Abilities'), abilityList(store, sheet)),
    savesBlock(store, sheet),

    h('div', { style: { marginTop: '13px' } },
      section('Skills', null),
      skillList(store, sheet)),

    proficienciesBlock(sheet),
    sensesBlock(sheet),
    speedsBlock(sheet),
  )
}

/**
 * The weapons this character has unlocked a mastery property for. Nothing here
 * is computed from a stored flag: it is the pick (a weapon id) read against the
 * weapon's own printed property, so a +1 longsword still says Sap.
 */
function masteriesBlock(store, sheet) {
  if (!sheet.masteries.length) return null
  return h('div', { style: { marginTop: '13px' } },
    section('Weapon Mastery', sheet.masteries.length),
    h('div', { class: 'status' },
      h('div', { class: 'status__grid' },
        ...sheet.masteries.map((entry) =>
          h('div', {
            class: 'status__row status__row--hover',
            onMouseEnter: (event) => store.tooltip.show(event.currentTarget, `${entry.name} — ${entry.mastery}`, entry.property),
            onMouseLeave: () => store.tooltip.hide(),
          },
            h('span', { class: 'status__icon status__icon--empty' }, ''),
            h('span', { class: 'status__name', title: entry.summary }, entry.name),
            h('span', { class: 'status__meta' }, entry.mastery))))))
}

function traitList(store, sheet) {
  if (!sheet.features.length) return h('p', { class: 'detail__prose' }, 'No traits yet.')
  return h('div', { class: 'status' },
    h('div', { class: 'status__grid' },
      ...sheet.features.map((f) =>
        h('div', {
          class: 'status__row status__row--hover',
          onMouseEnter: (event) => store.tooltip.show(event.currentTarget, f.name, f.description || 'No description in the pack.'),
          onMouseLeave: () => store.tooltip.hide(),
        },
          h('span', { class: 'status__icon status__icon--empty' }, ''),
          h('span', { class: 'status__name', title: f.name }, f.name)))))
}

const ABILITY_NAME = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
}

/** A score is base plus every bonus, and the tooltip is where that is written. */
function abilityRows(v) {
  const rows = [{ label: 'Base', value: String(v.base) }]
  for (const part of v.parts ?? []) rows.push({ label: part.label, value: fmt(part.value) })
  rows.push({
    label: v.capped ? 'Capped' : 'Score',
    value: String(v.score),
    emphasis: true,
  })
  return rows
}

function abilityList(store, sheet) {
  return h('div', { class: 'chargen' },
    ...Object.entries(sheet.abilities).map(([key, v]) =>
      h('div', {
        class: 'ability',
        onMouseEnter: (event) =>
          store.tooltip.show(event.currentTarget, `${ABILITY_NAME[key] ?? key} ${v.score}`, abilityRows(v)),
        onMouseLeave: () => store.tooltip.hide(),
      },
        h('span', { class: 'ability__key' }, key.toUpperCase()),
        h('span', { class: 'ability__score' }, String(v.score)),
        h('b', { class: 'ability__mod' }, fmt(v.mod)))))
}

function skillList(store, sheet) {
  return h('div', { class: 'skilllist skilllist--compact' },
    ...Object.entries(sheet.skills).map(([key, skill]) =>
      h('div', {
        class: `skillline${skill.proficient ? ' skillline--on' : ''}`,
        onMouseEnter: (event) => store.tooltip.show(
          event.currentTarget,
          `${titleCase(key)} ${fmt(skill.mod)}`,
          rowsFor(sheet, `check:${key}`, { fmt, total: skill.mod }),
        ),
        onMouseLeave: () => store.tooltip.hide(),
      },
        h('span', { class: 'skillline__glyph' }, skill.proficient ? '●' : '·'),
        h('span', { class: 'skillline__name' }, titleCase(key)),
        h('span', { class: 'skillline__mod' }, fmt(skill.mod)))))
}

/**
 * Training, as the class table prints it. Reference, not state — so it is plain
 * lines at the end of the column rather than anything you can click.
 *
 * A category name is expanded in brackets, because "martial" alone does not tell
 * you that a Monk's training is martial weapons *with the Light property*.
 */
const PROFICIENCY_ROW = [
  ['armour', 'Armour'],
  ['weapons', 'Weapons'],
  ['tools', 'Tools'],
  ['languages', 'Languages'],
]

function proficienciesBlock(sheet) {
  const profs = sheet.proficiencies
  const rows = PROFICIENCY_ROW
    .map(([kind, label]) => [label, (profs?.[kind] ?? [])
      // Weapons and armour are vocabulary and get cased to match their label
      // ("heavy" → "Heavy"). Tools and languages are prose the book wrote once;
      // re-casing those is how "Thieves' Tools" becomes something nobody typed.
      .map((entry) => (kind === 'weapons' || kind === 'armour'
        ? explainProficiency(entry)
        : entry))])
    .filter(([, values]) => values.length)

  // Proficiencies the rules owe but the app cannot choose: a multiclass dip's
  // "one skill of your choice". Printed rather than granted, because a silently
  // picked skill is a choice the player did not make.
  const notes = profs?.notes ?? []
  if (!rows.length && !notes.length) return null
  return h('div', { style: { marginTop: '13px' } },
    section('Proficiencies', null),
    h('div', { class: 'proflist' },
      ...rows.map(([label, values]) =>
        h('div', { class: 'proflist__row' },
          h('span', { class: 'proflist__label' }, label),
          h('span', { class: 'proflist__value' }, values.join(' · ')))),
      ...notes.map((note) =>
        h('div', { class: 'proflist__row proflist__row--owed' },
          h('span', { class: 'proflist__label' }, 'Owed'),
          h('span', { class: 'proflist__value' }, note)))))
}

/** `martial:light` is a shorthand for a sentence; print the sentence. */
const PROPERTY_NAME = {
  light: 'Light', finesse: 'Finesse', heavy: 'Heavy', ranged: 'Ranged',
  reach: 'Reach', thrown: 'Thrown', versatile: 'Versatile', loading: 'Loading',
}

function explainProficiency(entry) {
  const [category, property] = String(entry).split(':')
  if (!property) return titleCase(category)
  return `${titleCase(category)} (${PROPERTY_NAME[property] ?? titleCase(property)})`
}

function subtitle(store, doc) {
  const parts = doc.classes.map((entry) => {
    const def = store.content.get(entry.classId)
    return `${def?.name ?? entry.classId} ${entry.level}`
  })
  const subclass = subclassName(store, doc)
  // Alignment is identity, not a number: it belongs on the name line and
  // nowhere else (SRD 5.2.1, Step 4 — nothing derives from it).
  return [parts.join(' / '), subclass, doc.alignment].filter(Boolean).join(' · ')
}

function subclassName(store, doc) {
  for (const node of allNodes(doc, store.content)) {
    if (node.kind !== 'subclass') continue
    const pick = picksOf(doc, node.id)[0]
    if (pick) return store.content.get(pick, node.$pack)?.name ?? pick
  }
  return null
}
