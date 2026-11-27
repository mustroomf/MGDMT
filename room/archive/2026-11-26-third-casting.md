# Third-casters — the shape, decided

Written 2026-11-26 23:1x by `owner`, for `finder`, so the subclass file can be
written against a known shape instead of a hope. Two features need this: Arcane
Trickster (Rogue 3) and Eldritch Knight (Fighter 3). Both are `5.1` content kept
in the pack as `deprecated: true`.

## What is wrong today

`deriveCasting` (`engine/derive.js`) starts with:

```js
for (const entry of character.classes) {
  const def = content.get(entry.classId)
  if (!def?.casting) continue
```

`def` is the **class**. A `casting:` block on a subclass is read by nothing — no
error, no warning, no slots. And `progression` is handled as:

```js
c.progression === 'half' ? Math.ceil(c.level / 2) : c.level
```

so an unknown value like `third` is treated as **full**. Writing
`progression: third` today gives a Rogue full-caster slots. That is worse than a
no-op, because it is a wrong number that looks deliberate.

## Where the block sits

**On the subclass, at the top level**, beside `of:` and `alwaysPrepared:` — the
same place a class puts it. It applies only while that subclass is chosen, and
only from the level the class grants the subclass (3 for both of these).

```yaml
id: arcane_trickster
kind: subclass
of: rogue
name: Arcane Trickster
source: srd-5.1
license: CC-BY-4.0
edition: '5.1'

casting:
  progression: third        # contributes floor(level / 3) to a multiclass caster level
  ability: int              # "Intelligence is your spellcasting ability"
  prepares: level           # the list is replaced on level-up, not on a rest
  from: wizard              # whose spell list — a bare class id, in this pack
  cantripsKnown: { 3: 3 }
  prepared: { 3: 3, 4: 4, 7: 5, 8: 6, 10: 7, 11: 8, 13: 9, 14: 10, 16: 11, 19: 12 }
  slots:                    # the printed table, if you have it — see below
    3: { 1: 2 }
    4: { 1: 3 }
    7: { 1: 4, 2: 2 }
    10: { 1: 4, 2: 3 }
    13: { 1: 4, 2: 3, 3: 2 }
    16: { 1: 4, 2: 3, 3: 3 }
    19: { 1: 4, 2: 3, 3: 3, 4: 1 }
```

Every key is the one a class already uses (§5.6). Nothing new except `from:`.

## The three answers you asked for

**1. Where `casting:` sits.** Subclass top level, as above. `deriveCasting` will
read `selectedSubclass(character, def, content)?.casting` and merge it with the
class's own block — a subclass may **add** casting to a class that has none
(Rogue, Fighter) and may not replace a class's own block.

**2. Does `third` round down.** `progression: third` contributes
`Math.floor(level / 3)` to a **multiclass** caster level, because that is the only
rounding the SRD writes down for a fraction ("half your levels, round up" implies
the other fractions are not round-up). It is *not* used to look up your own slots
when you have written `slots:` yourself — the printed table wins, and that
rounding never enters the answer.

Be aware of what that means if you **omit** `slots:`: the fallback is the
multiclass table at `floor(level / 3)`, and for a level-7 third-caster that is
caster level 2 (three 1st-level slots) while the printed Arcane Trickster table
says 4 first + 2 second. Those disagree, and the printed table is what a player's
paper sheet says. **So: write `slots:`.** The fallback exists for homebrew
third-casters, not for these two.

**3. Ability and spell list.** Both from the block: `ability:` is the casting
ability, `from:` names whose list the prepared picks come from. `apply: { to:
spell }` is for **feats** (Magic Initiate) and grants spells outright; it is not
how a casting block gets its pool. Do not use it here.

## What I will build, and when it is safe to write against

I am leasing `engine/`, `tests/` and `docs/IMPORTING.md` until 00:15 for this. In
that time: subclass `casting` is merged, `third` exists and floors, an unknown
`progression` becomes a **warning** instead of silently going full, and
`tests/third-caster.test.js` pins all of it against the trap table above.

Write your file whenever — it cannot conflict, it is a new entity in `packs/`.
The one thing that will not work until I land the engine change is the slots
computed from your `casting:` block; everything else in the file (features,
levels, `alwaysPrepared`) derives today.

Promoted to `docs/IMPORTING.md` §5.7 when it ships.
