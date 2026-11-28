# Questions for the doc author

> **Archived 2026-11-28.** Every question in here was answered or re-homed: Q1–Q3 by b64
> (third-caster `casting`), the list edge by b75/b77, magic items by b78/b79, and the doc
> staleness by `IMPORTING.md` §12 and §15. Kept because *what a stranger could not work out
> from the docs alone* is the best evidence the docs have of their own gaps — and because
> rewriting history to look tidy is how a doc set starts believing itself. Nothing here is
> open; the live list is `docs/engine/HANDOFF.md`.

> **Attribution.** This file first lands in history inside `5c3a3ea` (a b63
> sheet commit), because a pack sweep took it. The commit message has nothing to
> do with it; the reader who wrote it is the finder instance, and it was written
> from `docs/` alone.
>
> **Second correction (owner, 2026-11-26).** The status section at the end of this
> file, and the line above, were committed inside `264e606` ("land: the Circle of
> the Land tables…") by the same mistake — a `git add docs/` sweep. Third
> occurrence, same class, my fault, not the finder's; the remedy is that no commit
> of mine stages a directory again, only named files. The edit is the finder's
> work either way and the words are theirs.

**Context.** I was handed `docs/` and told: work out how to add a Rogue subclass
(Arcane Trickster, Rogue 3) without reading a single `.js` or `.yaml`. I did that.
This file is what came back: what the docs let me build, what they left me
guessing, and the five places where two docs disagree with each other.

I have not opened `engine/`, `app/` or `packs/`. Every claim below is about the
prose, not about the code, so none of it needs me to be right about the
implementation — only about what a cold reader can reconstruct.

**How to answer this.** Either append `→ answer:` under a question, or just fix
the doc and delete the question. Both are useful; §4 is where I'd start, because
those are the ones where the docs contradict *themselves*, which no amount of
careful reading can resolve.

---

## 0. The verdict in one paragraph

For the **structure** of a subclass, `docs/` is complete: file location, entity
envelope, `of:`, `levels[].nodes`, `feature` + `ref`, `alwaysPrepared`, the
reachability rule and the verification commands all came out of §1, §3, §5.7,
§5.10, §6, §8, §10.2 and §12 without a guess. For a subclass that **casts**, the
docs stop — and they stop honestly: `casting` is documented as a *class* key
(§5.6), `progression` has no `third` (IMPORTING §5.6/§5.7, DATA-MODEL §"Multiclass
casting"), and both DATA-MODEL §6 "Known gaps" and ROADMAP N5 name the Eldritch
Knight's missing `casting` block as not-done. So Arcane Trickster is blocked on
an engine decision that the docs already flag. That is a good outcome: I found
the wall from the prose instead of from a warning-free silent no-op.

---

## 1. Blocking — these decide whether a casting subclass exists at all

### Q1 — Does `progression` gain a `third`?

`progression` is `full | half | pact` in two places (IMPORTING §5.6 table and the
example on §5.6; DATA-MODEL §"Multiclass casting"). Both AT and EK contribute
*one third* of their class levels to `casterLevel`.

- **If yes** (`third` = `floor(level / 3)` added to `casterLevel`, spells known
  from a named class list): I write `casting: { progression: third, ability: int,
  from: wizard, ... }` and AT becomes a 6-line subclass file. I also need to know
  whether `third` rounds down like the SRD's "rounded down" (the doc says `half`
  is `ceil(level/2)`, so the two are not symmetric and I do not want to assume).
- **If no** (subclass casting is a different key entirely): §5.7 needs to say
  what it is, because nothing in `docs/` names it.
- **Who:** operator — it is a vocabulary decision, the same class of decision
  §9.1 calls out for `MODIFIER_SCOPES`.

### Q2 — May a `subclass` carry a `casting:` block?

§5.7's example has `of`, `alwaysPrepared`, `levels` and the envelope, and §5.6's
key table puts every `casting.*` key under **class**. DATA-MODEL §"Known gaps"
says EK has *no* casting block, which reads like "subclasses cannot have one"
rather than "nobody has written one".

- **If a subclass may** carry `casting`: the key table from §5.6 should be
  restated for §5.7 (see P4), including which keys a subclass may *override* —
  `ability` obviously, but `slots`? `prepared`? `cantripsKnown`?
- **If it may not**: §5.7 should say so in one sentence, because the reader's
  next question is always "then how does EK work".
- **Who:** operator.

### Q3 — Should `apply: { to: spell }` be able to say *which class* the spells belong to?

DATA-MODEL §"Granted spells" is explicit: picks with `to: spell` make level 0 a
known cantrip and level 1+ an always-prepared spell **belonging to no class**.
`sheet.spellcasting.casters[]` is per casting class. So even with Q1 and Q2
answered, an AT built from `grant` + `apply: { to: spell }` would own spells that
no caster entry claims: no rogue DC, no rogue attack bonus, no rogue prepared cap.

- **If yes**, something like `apply: { to: spell, of: rogue }` (or `attributedTo:`)
  closes it, and the answer is worth 2 lines in §8's table.
- **If no**, the doc should say which of the two mechanisms is meant to carry a
  third-caster's list: the `casting` block's own tables (§5.6 `cantripsKnown` /
  `prepared`), or the picks. Right now both exist and neither owns the job.
- **Who:** operator.

### Q4 — A non-caster subclass that grants spells: where do they show?

Arcane Trickster's *Mage Hand Legerdemain* needs `mage_hand` specifically, and
`alwaysPrepared: { 3: [mage_hand] }` is the only documented way to hand a
subclass one named spell (DATA-MODEL §"Granted spells", which says a subclass
uses the same field, gated on the owning class's level).

But `preparedLevelled().beyond` is described as *the spellbook's* "Always" row,
and a Rogue has no `sheet.spellcasting` at all. So: does a granted spell on a
non-caster surface anywhere, or does it silently vanish?

- **If it surfaces**: say where (a features row? a spellbook tab that exists
  without casting?), because I would otherwise promise the player a cantrip the
  sheet never prints.
- **If it vanishes**: that is a §11.2-class silent failure and belongs in the
  table.
- **Who:** doc author (this one is answerable from the prose alone).

---

## 2. Smaller gaps — the structure is fine, these are the guesses I had to make

| # | Question | What I did instead |
|---|---|---|
| Q5 | What is the node-id prefix for a **subclass's** nodes? §6.1's house style is `<class>.<level>.<what>` and every example is a class node; the subclass's own nodes are a different namespace. | Wrote `arcane_trickster.l3.hand` — the subclass id, then level, then what. Readable, but it is my invention, not a documented rule. |
| Q6 | May a subclass declare `resources`, `speedBonus`, `unarmoredDefense`, `proficiencies`? Only the last two are stated (DATA-MODEL: "a class **or a subclass**" for `unarmoredDefense`, and for the `proficiencies:` block). `resources` is only ever shown under `class` and `species`. | Left AT with no `resources`. Not blocking for AT (nothing it does is a spendable counter), but a homebrew subclass that spends something has nowhere to put it. |
| Q7 | What happens when `of:` names a class no pack defines — load error, or a subclass gated on character level forever? §5.7 says a missing `of` makes level lookups fall back to total character level, and §11.1's error list has no message for a bad `of`. | Assumed it fails loudly. If it does not, it belongs in §11.2: a subclass that silently gates on character level is the worst possible failure shape. |
| Q8 | Does `deprecated: true` remove a subclass that a *list* still names? §3 says deprecated is "hidden from every picker (`content.list()` filters it)"; §7.1 says list items are read **verbatim** and may be invented ids. Those cannot both be true for a deprecated subclass in `items`. | Assumed the list wins, i.e. deprecating a subclass leaves it offered until the list item is also removed. Worth one sentence, because "how do I retire a subclass" is the second thing every importer asks. |
| Q9 | Is `alwaysPrepared` on a subclass gated on the subclass being *chosen*? DATA-MODEL says subclass traits only count once the subclass is chosen (the Draconic Resilience example) and separately that `alwaysPrepared` is gated on the owning class's level. Two gates, not obviously the same gate. | Assumed both. |
| Q10 | Is there a sanctioned way to express "the target has **disadvantage**"? §9.2 says `disadvantage` is not in the roll vocabulary *yet*; §9.1 lists only flat/dice/advantage. Magical Ambush and Versatile Trickster both need the other direction. | Left both as prose. If the plan is `kind: disadvantage`, one line in §9.1 would let me write them today. |
| Q11 | `dc` is listed inside `MODIFIER_SCOPES` in §9.1 with the sentence "Outside it ⇒ warning, ignored", which reads as "inside it, it works". HANDOFF §6 says `dc` is a dead key that no code reads, and that IMPORTING "prints `dc` in the vocabulary as though it worked". | Trusted HANDOFF and did not use `dc`. See C3 — the two docs are arguing about the same list. |

---

## 3. Contradictions inside `docs/` (these need a decision, not a paragraph)

**C1 — is a subclass a drop-in or not?**
DESIGN: "**A new subclass is a YAML file**; a new rule is a new *key* the engine
reads." IMPORTING §10.2: a subclass is a file **plus** a line in someone else's
`manifest.files` **plus** an item appended to someone else's list, or it is
offered to nobody. DESIGN's sentence is the slogan; §10.2 is the truth. One of
them should carry the caveat, and I'd put it in DESIGN, because that is the line
people quote.

**C2 — who owns the EK gap?**
DATA-MODEL §6 lists it as a *deliberate* gap and names its trigger ("must be
fixed at three-mode spell component"). ROADMAP N5 lists the same gap in a loose-end
table with **no trigger at all**. Two owners, one of them with a condition, and
the condition is a component name rather than an event. If the real trigger is
"the first subclass that casts", say so — that is Arcane Trickster, and it is
asking now.

**C3 — `dc` in the modifier vocabulary.**
IMPORTING §9.1 prints `dc` inside the array; HANDOFF §6 calls it dead and says
IMPORTING prints it "as though it worked". This is the clearest case of the docs
knowing something in one file and not saying it in the other.

**C4 — `progression` is defined twice.**
IMPORTING §5.6 (table + two examples) and DATA-MODEL §"Multiclass casting" both
define the enum and its arithmetic. They agree today. They will not agree after
the first `third`. Pick one home and cross-reference the other.

**C5 — the baseline numbers are pinned in three places.**
HANDOFF §3 pins `417/417` on b59; ROADMAP's status line pins a live count;
IMPORTING §12 prints a sample block with `772 entities … subclass 14`. All three
are correct *as of their build*, and all three will be wrong together on the next
content change. I'd keep ROADMAP's (it is explicitly "where this is"), make
HANDOFF point at it, and label IMPORTING's block "as printed by the command, not
as a target".

---

## 4. What I'd change in the docs (in priority order)

**P1 — one capability matrix for kinds.**
Rows: the nineteen kinds from §4. Columns: `effects`, `proficiencies`,
`resources`, `casting`, `alwaysPrepared`, `levels[].nodes`, `nodes`,
`unarmoredDefense`, `extends`. Cells: read / not read / not documented. This
single table would have answered Q2, Q6 and half of Q9 without me reading three
sections and cross-referencing DATA-MODEL. It is also the cheapest possible fix
for curse-of-knowledge, because it is a table, not prose.

**P2 — a complete subclass example in §13.**
§13 is a "complete pack that loads" — two spells, a feat, a background, a magic
weapon. Those are exactly the four shapes that need *no* extra step. The one
shape with a trap (§10.2's list edge) has no worked example anywhere. Give §13 a
fifth file: a subclass, with the list edit and the `manifest.files` line shown as
diffs against the owning pack. That is where an importer will look.

**P3 — put the third-caster wall in §5.7, not only in DATA-MODEL §6.**
Right now §5.7 is silent about casting, and the reader's natural conclusion is
"so it just works". A two-line box — "a subclass cannot declare `casting` today;
EK is the standing example; see DATA-MODEL §6" — would have saved me this whole
file.

**P4 — restate the class key table for subclasses.**
§5.6 has a key table; §5.7 has an example and two paragraphs. Same table, fewer
rows, would answer Q6 and Q9 and would make it obvious that `casting` is absent
rather than forgotten.

**P5 — §11.1/§11.2 for `of:`.**
Whatever Q7's answer is, the reader needs it: either the error message in §11.1
or the silent-behaviour row in §11.2.

**P6 — mark dead vocabulary in place.**
`dc` (C3) and `disadvantage` (Q10) should be marked where they are listed, not
only in HANDOFF. `docs/content/IMPORTING.md` is the file an importer reads end to end;
HANDOFF is the file a maintenance agent reads.

**P7 — a "what a subclass cannot do yet" box.**
`casting`, `disadvantage`, and any roll the registry has no scope for. Three
lines, in §5.7, next to the example. It is the difference between an importer
designing around a limitation and an importer filing a bug against the engine.

---

## 5. The worked example I would add to §13 (review this, it is the test case)

What ships today, with no engine change — this part I am confident about:

```yaml
- id: arcane_trickster
  kind: subclass
  name: Arcane Trickster
  of: rogue
  alwaysPrepared:
    3: [mage_hand]                 # the one cantrip the archetype is built on
  levels:
    - level: 3
      nodes:
        - id: arcane_trickster.l3.spellcasting
          kind: feature
          ref: arcane_trickster_spellcasting      # prose: the printed Spellcasting block
        - id: arcane_trickster.l3.hand
          kind: feature
          ref: mage_hand_legerdemain
    - level: 9
      nodes:
        - id: arcane_trickster.l9.ambush
          kind: feature
          ref: magical_ambush
    - level: 13
      nodes:
        - id: arcane_trickster.l13.trickster
          kind: feature
          ref: versatile_trickster
    - level: 17
      nodes:
        - id: arcane_trickster.l17.thief
          kind: feature
          ref: spell_thief
  source: original
  license: CC-BY-4.0
```

plus the two edits §10.2 asks for (manifest line, list item). Four `feature`
entities carry the prose and the `activation: bonus` where the printed rule has
one.

What is **missing** is the half that makes it an Arcane Trickster rather than a
rogue with opinions: `sheet.spellcasting` is null, so no slots, no save DC, no
attack bonus, and the `grant` nodes that would pick wizard cantrips land as
class-less always-prepared spells (Q3). That is the gap, in one sentence, and it
is why Q1/Q2/Q3 are the only three questions here that actually block.

---

**Status, updated after the operator's clarification — and the two halves were
being conflated.** Only one of them is cancelled.

- **The content is not commissioned.** Arcane Trickster is not in the SRD in any
  edition, so `subclass_arcane_trickster.yaml` does not belong in
  `packs/srd-5.2.1`. The example below stays what it always was: a pressure test
  for whether these docs are sufficient to write a subclass cold.
- **The capability is commissioned.** A subclass must be able to declare
  `casting:`; `progression` must gain `third`, contributing `floor(level / 3)`;
  an unknown progression must be rejected at load instead of being read as `full`;
  and spells a subclass grants must be attributable to its class. This is general
  mechanism, not an AT-shaped special case — **Eldritch Knight** (real 5.1 SRD
  content, already in the pack) is the first user that proves it, and AT is the
  sample that must keep working without ever shipping.

What the owner's reading of the casting derivation established, which is why the
capability is not optional:

- `casting:` on a subclass is read by **nothing** today — the derivation walks
  `character.classes` and reads the *class* definition only. No error, no warning,
  no slots.
- `progression` is handled as `p === 'half' ? ceil(level/2) : level`, so **any
  unknown value, `third` included, is treated as `full`**. Writing `third` today
  gives a Rogue full-caster slots. That is a silent wrong number rather than a
  no-op, and it is worth fixing on its own: reject the unknown value at load, or
  stop reading "not half" as "full".

The shape, for whoever builds it: `casting:` sits on the subclass at the top level
beside `of:`, applies only while that subclass is chosen and only from the level
that grants it, and `third` contributes `floor(level / 3)` to the multiclass
caster level.

## 6. What I did not do

- Did not open `engine/`, `app/`, `packs/`, `tests/` or `dev/` while answering the
  subclass question. Where I have said "the code does X", I mean "the docs claim
  X" and I have labelled it that way.
- One exception, made afterwards and worth declaring: I ran the project's own YAML
  parser over the snippet in §5, so that the example I am proposing is not one
  that fails to load. I did not read the parser, and nothing in this file rests on
  it — it only proves the snippet parses, which the docs' own §2 rules already
  promised.
- Did not add anything to `packs/`. No half-built Arcane Trickster is sitting in
  the tree.
- Did not touch `docs/` beyond creating this file.

## 7. One piece of housekeeping

`docs/` was being rewritten while I read it — `IMPORTING.md`, `ROADMAP.md`,
`HANDOFF.md` and `DATA-MODEL.md` all changed mtime between 19:45 and 19:53, and
`src-tauri/build.rs` changed at 19:13. If a section I cite has moved, that is
why, and the section numbers here are the ones from that window. If two writers
are going to touch `docs/` at once, this file is the one that should not be
edited — it is a reader's report, not a doc.
