# Colours

One reference for every colour in the tool, what it means, and how to pick one for
something new. If a value here disagrees with `app.css`, this file is the intent and
the stylesheet is the bug.

Status legend: **● shipped** — already in `app.css`. **○ proposed** — agreed, not yet
applied to the code.

---

## 1. Surfaces (never semantic)

The chrome. Nothing here carries meaning; never reuse these for a status.

| token | value | use |
|---|---|---|
| `--page` | `#35363a` | the page behind the panels |
| `--panel` | `#56575c` | the open panel |
| `--panel-2` | `#62636a` | a raised block, a frame fill |
| `--panel-3` | `#6e7076` | hover, one step up |
| `--sunk` | `#3c3d41` | an inset well |
| `--line` | `#141518` | 1px structural outline |
| `--edge` | `#0d0e10` | 2px hard chrome edge |
| `--ink` | `#f5f3ee` | primary text |
| `--ink-dim` | `#d0cdc6` | secondary text |
| `--ink-faint` | `#a8a59e` | labels, counts |
| `--hi` | `#f6f4ef` | selection ring |
| `--accent` | `#d9a752` | *unresolved* state, cursor marks. Not decoration. |

## 2. Action economy (shape + colour) ● shipped

Two channels, always both: the shape says *what it costs*, the colour reinforces it.

| cost | shape | colour |
|---|---|---|
| action | circle | `#8fd694` green |
| bonus action | triangle | `#e5a860` orange |
| reaction | diamond | `#b18ce8` purple |
| free / object | no glyph | `--ink-faint` |

Vitality: hit points use `#8e3b3b` crimson. It is the only red in the system, on
purpose — nothing else may use red.

## 3. Effect semantics ○ proposed

The operator's rule, written as an order of precedence. **The first match wins.**

1. **Healing** → greenish blue (teal). *Any* effect that restores hit points or
   removes a condition from someone.
2. **Elemental damage** → the element's own colour (§4).
3. **Positive effect on a teammate** (buff, advantage, extra action, a ward) → yellow.
4. **Harmful effect that is not damage** (a save-or-suffer, a debuff, a control
   spell) → purple.
5. **Physical damage** (bludgeoning, piercing, slashing) and plain weapon work →
   neutral white, `--ink`.

**Mixed effects take the colour of their main effect.** Main means: the thing the
effect is *for*. A heal that also removes poison is a heal (teal). A fire attack that
also pushes is fire (orange). A weapon that adds 2d6 fire is still a weapon hit
(white) — the fire is a rider, not the point.

### Why the order is this and not something else

Healing first, because a healing potion and a poison vial are both green-ish and
confusing each other is expensive at a table. Elemental second, because a player
reads "what does this do to me" before "is it good for me". Buff before debuff,
because a buff is the rarer case and needs to stand out.

## 4. Damage types ● shipped for species actions, ○ for spells

| type | colour | note |
|---|---|---|
| fire | `#e8836b` | already the evocation tone |
| lightning | `#7fb6d9` | the same blue as abjuration today — see §7 |
| cold / ice | `#b9dcf2` | pale, deliberately lighter than lightning |
| radiant | `#f2e08a` | pale gold |
| necrotic | `#4f6b55` | dark, desaturated green — reads as dead, not as poison |
| poison | `#5fae7a` | mid emerald |
| acid | `#b8d94a` | lime; must not be mistaken for poison (§7) |
| thunder | `#8f7fd6` | violet-indigo |
| psychic | `#d98fc4` | magenta |
| force | `#c9c3f0` | pale violet-white |
| bludgeoning / piercing / slashing | `--ink` white | physical, not elemental |

### Elements the operator did not name

Acid, psychic and force are the gaps in the original list. The values above are my
call, chosen to stay clear of their neighbours: acid is lime (yellow-green) so it does
not read as poison (emerald) or necrotic (dark green); psychic is magenta so it does
not read as thunder (violet); force is near-white violet because it is the most
"neutral" of the magical types.

## 5. Icon families ● shipped

The glyph says *what kind of thing this is*; the tone says *which one*.

| glyph | family | tone source |
|---|---|---|
| `cantrip` | a cantrip | school (§6) |
| `magic` | a levelled spell | school (§6) |
| `buff` | a beneficial effect | yellow (§3.3) ○ |
| `debuff` | a harmful non-damage effect | purple (§3.4) |
| `melee` | a weapon swung in a hand | `--ink` |
| `ranged` | a weapon fired | `--ink` |
| `interact` | a generic action that is not an attack | `#a9bcc7` cool grey |
| `movement` | an action that moves you (Dash, Disengage) | `#a9bcc7` cool grey |
| `item` | gear that does nothing by itself — armour, rope, tools | `#b8b4ab` warm grey |
| `buff` (potion) | a consumable | `#b7c98a` |

**Plate rule ● shipped:** the icon sits on a plate of its own hue, darkened —
`background-color: color-mix(in srgb, currentcolor 22%, #26272a)` with an inset
`#232427` edge. Add a tone colour and the plate follows; never set a plate colour by
hand.

## 6. Schools ● shipped

| school | colour |
|---|---|
| evocation | `#e8836b` |
| abjuration | `#7fb6d9` |
| conjuration | `#c9a3e0` |
| enchantment | `#e0a3c9` |
| illusion | `#9f9fd9` |
| transmutation | `#d9c07f` |
| necromancy | `#9ba58f` |
| divination | `#d9d2a3` |

## 7. Known collisions

These are real and need a decision before the effect palette ships.

1. **Necrotic `#4f6b55` vs necromancy school `#9ba58f`.** Both grey-greens. Proposal:
   schools keep their own row and stop being used for damage; damage colour always
   wins when a spell deals one type (§3.2). A necromancy spell that deals fire is
   fire orange.
2. **Lightning `#7fb6d9` = abjuration `#7fb6d9`.** Proposal: shift abjuration to
   `#6f9fc4` (a shade deeper) so a ward never reads as a lightning bolt.
3. **Poison `#5fae7a` vs the current `buff` green `#8fd694`.** Proposal: `buff`
   becomes yellow (§3.3), which removes the clash entirely. Healing takes the teal
   `#7fc9c0`.
4. **Thunder `#8f7fd6` vs reaction purple `#b18ce8`.** They are close. Proposal:
   reaction keeps `#b18ce8` because shape already carries it (diamond); thunder
   damage only appears as an icon tone, never as a border. If a conflict ever
   appears on the same element, the shape wins and the purple moves to `#9d7bd8`.
5. **Radiant `#f2e08a` vs buff yellow.** Proposal: buff is amber `#e8c46a`, radiant
   is paler and greener `#f2e08a`. Different enough at 15px.

## 8. Adding something new

1. Does it restore hit points? → teal `#7fc9c0`.
2. Does it deal one damage type? → that type's colour from §4.
3. Is it good for someone? → amber `#e8c46a`.
4. Is it bad for someone without damage? → purple `#b18ce8`.
5. Is it a plain weapon action? → `--ink`.
6. Is it a spell that only does one of the above *and* the school matters more? →
   the effect colour wins; schools are for spells with no damage and no clear effect.

If none of these fit, stop and add a row to §3 with the operator instead of inventing
a colour. Two similar greens cost more at a table than one ugly colour costs in a
screenshot.

## 9. Not colours

Two rules that keep this system usable:

- **Never encode meaning in colour alone.** Every coloured thing also has a shape, a
  glyph or a word. Colour is the second signal, not the first.
- **Never introduce a new hue for emphasis.** Emphasis is brightness (`--ink` vs
  `--ink-faint`) and weight, not saturation.

---

## Divergence from the code, today

| rule | code now | needs |
|---|---|---|
| healing teal | heals wear the `buff` glyph in action green `#8fd694` | a `heal` tone |
| buffs yellow | `buff` is action green `#8fd694` | split `buff` (amber) from `heal` (teal) |
| damage by element | `damageTone()` exists and the breath weapon uses it (`icon--fire` … `icon--force`); spells still colour by school | `spellIcon` should prefer the damage type when a spell deals one |
| abjuration distinct | `#7fb6d9`, same as proposed lightning | shift to `#6f9fc4` |
