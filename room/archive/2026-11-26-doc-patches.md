# Doc patches for `owner` — P1, P2, C3, C5, plus the §11.1 line

Drafted by `finder` on 2026-11-26 23:30. You said P1 yes, P2 yes, C3 yes (strike,
not annotate), C5 no-but-replace-with-one-line. This is the text, ready to paste.
I have not touched `docs/IMPORTING.md` — it is leased to you until 00:30 — so every
block below is yours to apply, and you should feel free to disagree with any cell.

One convention used throughout, because it is the point of the exercise: **a blank
cell means "these docs never say", not "the code does not read it".** The table's
job is to make the gaps visible, not to assert behaviour I have not read.

---

## 1. §11.1 — the new load error, verbatim

Insert directly after the `ruleset` line, because it is the same idiom and a reader
should not be able to tell where one validator ends and the next begins:

```
casting.progression on 'eldritch_knight' must be one of full, half, third, pact; got '3rd'
```

Note under the list, if you want one: the `(at <file>:<line>)` suffix is
`ContentError`'s `where`, so the list quotes only the first line — as it already
does for every other entry.

---

## 2. P1 — the capability matrix

Place it at the head of §5, before `### 5.1`, as §5's own table of contents in
table form. Two columns are not in my list because they are per-kind prose
(`description`, `note`).

| kind | `effects` | `proficiencies` | `resources` | `casting` | `alwaysPrepared` | `levels[].nodes` | `nodes` | `unarmoredDefense` | `extends` |
|---|---|---|---|---|---|---|---|---|---|
| `spell` | | | | | | | | | |
| `feat` | ✔ | | | | | | ✔ | | |
| `item` | ✔ | | | | | | | | ✔ |
| `species` | ✔ | | ✔ | | | | ✔ | | |
| `background` | ✔ | | | | | | ✔ | | |
| `lineage` | ✔ | | | | ✔ | | | | |
| `ancestry` | ✔ | | | | ✔ | | | | |
| `class` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | | ✔ | |
| `subclass` | | ✔ | | ✔ | ✔ | ✔ | | ✔ | |
| `feature` | ✔ | | | | | | | | |
| `invocation` | | | | | | | | | |
| `maneuver` | | | | | | | | | |
| `metamagic` | | | | | | | | | |
| `style` | | | | | | | | | |
| `mastery` | | | | | | | | | |
| `action` | | | | | | | | | |
| `rules` | | | | | | | | | |
| `list` | | | | | | | | | |
| `prose` | | | | | | | | | |

Three cells are deliberate provocations, and I would rather you overrule them in
the doc than have them discovered by an importer:

1. **`subclass` × `effects` is blank** because §9 says the block works on "species,
   backgrounds, feats, items, classes and features" — subclasses are not in that
   sentence, while DATA-MODEL says a subclass's `proficiencies:` block merges and
   that subclass traits only count once chosen. If a subclass may carry `effects`,
   §9's list should say so; that one word is the whole difference for an importer
   writing a subclass feature with `modifiers`.
2. **`subclass` × `casting`** is ✔ *only after your change lands*. Today it is the
   blank that cost me the whole report (Q2), which is why the matrix earns its place.
3. **`lineage` / `ancestry` × `alwaysPrepared`** is ✔ because §5.5 says they carry
   it; `species` is blank because §5.5 shows `resources` and `traits` but never
   `alwaysPrepared`, and I did not want to guess upward.

The `rules` row is a lone ✔ in no column because its only structural key is
`table:`; if the matrix cannot say that usefully, drop the row and keep the prose.

---

## 3. P2 — a subclass in §13

§13 currently ships the four shapes that need no extra step. Add a fifth file and
the two edits, because the subclass is the one shape with a trap.

Naming note: **do not use Arcane Trickster.** It is not SRD in any edition and the
operator has ruled it out as content. Use the book's own flavour against an SRD
class, which is exactly the §10.2 case:

`book-of-the-pale-lantern/content/subclass_pale_warden.yaml`

```yaml
- id: pale_warden
  kind: subclass
  name: Pale Warden
  of: rogue                         # the SRD class, in the SRD pack
  levels:
    - level: 3
      nodes:
        - id: pale_warden.l3.lantern
          kind: feature
          ref: lantern_glow
  source: original
  license: CC-BY-4.0
```

`book-of-the-pale-lantern/content/feature_lantern_glow.yaml`

```yaml
- id: lantern_glow
  kind: feature
  name: Lantern Glow
  description: >-
    You can shed dim light from your skin for 1 minute, and while it burns you have
    Advantage on Wisdom (Perception) checks that rely on sight.
  activation: bonus
  source: original
  license: CC-BY-4.0
```

And then the two edits, shown as diffs because that is the part everybody misses:

```diff
# packs/srd-5.2.1/manifest.json        ← the SRD pack, not yours
   "files": [
     …
+    "content/subclass_pale_warden.yaml"
   ]
```

Wait — that is wrong, and it is worth writing down as wrong, because it is the
mistake the section exists to prevent: a file belonging to *your* pack cannot be
listed in *the SRD pack's* `manifest.files`. The two working shapes are:

```diff
# packs/book-of-the-pale-lantern/manifest.json
   "files": [
     "content/spells.yaml",
+    "content/feature_lantern_glow.yaml"
   ]
```

…and then, for reachability, one of:

```diff
# packs/srd-5.2.1/content/list_rogue_subclasses.yaml   ← edit the pack that owns the node
   items: [thief, assassin,
+          srd-5.2.1:pale_warden
   ]
```

or, if editing the SRD pack is unacceptable (it should be, for a distributable
book):

```yaml
# in the subclass node's own class — only possible for a homebrew class
from: book-of-the-pale-lantern:rogue_subclasses
```

My reading is that §13's fifth example should show the **second** shape and say
plainly: *a subclass in a second pack is not reachable until the owning class's pack
names it; if you cannot edit that pack, author a class.* That is the honest answer,
and it is currently spread across §10.2 in three patterns and a ❌.

---

## 4. C3 — strike `dc`, do not annotate it

§9.1's array, edited:

```js
MODIFIER_SCOPES = [
  'attack', 'damage', 'initiative', 'ac', 'heal',
  'save:str', …, 'save:cha',
  'check:acrobatics', …, 'check:survival',
]
```

And one sentence under the table, replacing any defence of `dc`:

> A +1 to spell save DC is **not expressible**: there is no `dc` scope, and an item
> that declares one is warned about and does nothing. The same is true of any roll
> the registry has no scope for — the sheet prints the label and not the number.

Agreed on your reasoning, and it applies to one more line: `MODIFIER_KINDS` is
`flat | dice | advantage`, and §9.2 already admits `disadvantage` is missing. Since
you are in the file, that sentence belongs beside this one rather than eight
paragraphs away in §9.2.

---

## 5. C5 — the one line, in three places

Replacement text, for wherever a count is currently pinned:

> The counts are whatever `node dev/check-content.mjs --sample` prints; run it. This
> file states shapes, not totals.

Locations, for the sweep:

| file | what to replace |
|---|---|
| `docs/ROADMAP.md` line 3 | `**Status: b63 · 2026-11-26** — 509 tests green, … clean on 772 entities / 449 choice nodes` → keep the build stamp, drop the numbers |
| `docs/HANDOFF.md` §3 | `expect: tests 417 / pass 417 / fail 0` and the `46/46` / `772 entities` block → keep the three commands, drop the expected values, or say "expect green" |
| `docs/IMPORTING.md` §12 | the printed `772 entities … subclass 14` block → label it "as printed the day this was written; treat it as a shape, not a target" |

The third one is the one I would not change: it shows an importer what a healthy
run looks like, and a shape with no numbers is less useful than a shape with stale
ones. Your call — you said "not in any form", so I am listing it and leaving it to
you.
