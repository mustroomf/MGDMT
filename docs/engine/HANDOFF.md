# Handoff — where this is, and what to read before you touch it

Written for an agent or a human picking this up cold on **this server**. If you
are the operator, you already know all of this; if you are a fresh instance, read
this file start to finish before you run anything. It assumes you can run shell
commands as root and that you may be asked to change the app.

---

## 1. What this project is

**Goobable** — a D&D 5.2.1 character builder and character sheet, with a
table-side tracker planned. Vanilla HTML, ES modules, one `app.css`, **zero
dependencies, no build step, no bundler, no framework**. Node is used only to
serve the files and to run the tests.

Two things it deliberately is not:

- **not a VTT** — no grid, no tokens, no maps, no fog;
- **not a database of rules text to be read aloud** — the sheet is the numbers and
  the book's prose is attached to them, not the reverse.

The whole design rests on one sentence, and every argument about a change is
settled by it: **choices are stored, everything else is derived.** If a number
can be recomputed from the saved document plus the content packs, it is not
saved. There is exactly one derivation entry point and one modifier registry.

---

## 2. Where it lives on this server

| | |
|---|---|
| working tree | `/root/Mustroomf's DnD` — **the directory name contains an apostrophe**, see §7.1 |
| git remote | `https://github.com/mustroomf/MGDMT.git` (private) |
| branch / HEAD at time of writing | `main` / `b98e936 docs: the pack format, written for an LLM importing a book (b59)` |
| `gh` auth | authenticated as `mustroomf`, token in `/root/.config/gh/hosts.yml` |
| node | `v24.16.0` |
| git | `2.47.3` |
| `.git` size | 13 MB (the committed exe and `refs/` dominate it) |
| http server | `node dev/serve.mjs` → `0.0.0.0:8931`, **may not be running** — check before assuming |

The operator keeps a clone at `D:\Mustroomf\Desktop\MGDMT` on Windows and pulls
with plain `git pull`; that clone is what a friend uses. **So `docs/` being
server-only is fine — anything you add there still travels via git.**

Nothing is in a container, a venv, or a systemd unit. There is no `npm install`
and no `node_modules`.

---

## 3. Run it, and prove it runs

```bash
cd "/root/Mustroomf's DnD"        # quote it: there is an apostrophe in the path

node --test                          # expect: tests 417 / pass 417 / fail 0
node dev/verify-features.mjs         # expect: 46/46 checks passed
node dev/check-content.mjs --sample  # expect: every class clean, no warnings
```

Those three are the baseline. **Verified on b59.** If you get different numbers
before you have changed anything, stop and find out why — you are not on the tree
you think you are.

Serve it:

```bash
node dev/serve.mjs &                 # 0.0.0.0:8931
ss -ltnp | grep 8931                 # confirm, and note the pid
```

- Any `/vN/` prefix is stripped, so `/v59/`, `/v60/` … all serve the same files.
  The prefix exists only to defeat browser caching per deploy.
- Responses carry `Cache-Control: no-store`, so a normal refresh is enough.
- **To restart: kill the pid from `ss -ltnp | grep 8931`. Never `pkill -f`** — it
  matches the operator's own shells and other node runs on this box.
- `dev/serve.mjs` serves an **allowlist**, not the checkout: `index.html`,
  `BUILD.txt`, `app.css`, `app/`, `engine/`, `packs/`,
  `assets/`, `dev/`. **`docs/` is not served** (404 by design). If you add a
  temporary harness page at repo root, add its name to `ALLOW` in that file.

---

## 4. Read in this order

**If your change is content** (a class, a species, a spell, a book import) →
`docs/content/REF-PACK-FORMAT.md` (the reference) / `docs/content/IMPORTING.md` (the guide) is the entire pack format and you need none of the rest. Do
not read `engine/*.js` to work out the YAML; the doc is the contract and the
loader validates against it.

**If your change is code**, in this order:

1. `BUILD.txt` — what the last build changed and *why*. One paragraph per build,
   newest at the top of the story. This is the fastest way to learn the codebase's
   current shape and its recent scars.
2. `docs/engine/ROADMAP.md` — what is shipped, what is next, what is blocked and on
   what. Read the "blocked" section before proposing a feature; a lot of things
   are waiting on a decision, not on code.
3. `docs/engine/DESIGN.md` — the non-negotiables, the interface grammar, the roll
   registry, the rejected designs and the reasons. §9 is how to work on this; §10
   is the cold-start reading order in the operator's own words.
4. `docs/engine/DATA-MODEL.md` — the saved document, field by field, and the derivation
   pipeline in order.
5. `docs/engine/COLOURS.md` — the palette and what each token means. Short.
6. `engine/derive.js` — the only file that turns a character plus content into a
   sheet. Read it whole before changing it; it is 967 lines and the ordering
   inside it is load-bearing.
7. The screen you are touching in `app/screens/`, then its tests in `tests/`.

`docs/engine/DESKTOP.md` only matters if you are touching the Tauri shell or the exe.
`docs/engine/HANDOFF.md` (this file) is the only one that talks about the server.

**The tests are the contract.** When a test and your memory of the rules
disagree, the test wins — and the printed arrays in `tests/class-tables.test.js`
are the SRD's own numbers. Content questions are answered from `refs/srd.txt`
(the SRD text) and `refs/srd-columns.txt` (the same book columnised for the spell
generator), never from memory.

---

## 5. The three layers, and where your change goes

| layer | path | holds | rule |
|---|---|---|---|
| content | `packs/**` | every number, table, choice, name, prose | the only layer a player edits; `docs/content/IMPORTING.md` |
| engine | `engine/**` | how numbers are computed from those tables | **holds zero content** — no class, spell or id |
| app | `app/**`, `app.css` | screens, layout, glyphs | **holds no rules** — displays what `derive` returned |

Decision table:

| you want to… | touch |
|---|---|
| add/fix a class, species, spell, feat, item, subclass | `packs/srd-5.2.1/content/*.yaml` only |
| add a whole book | a new `packs/<id>/` with a `manifest.json` — nothing else registers it; then `node dev/manifest.mjs packs/<id>`; `docs/content/IMPORTING.md` |
| add a subclass to an existing class | declare `of: <class>` in your own pack — no edit to the pack that owns the class |
| play a pack you own without committing it | `PACKS_EXTRA=~/dnd-packs node dev/serve.mjs`, entities `source: private`; `stage.mjs` refuses to ship one — `docs/content/IMPORTING.md` §1 |
| add a new number to the sheet | `engine/derive.js` (compute) + the screen that shows it |
| add a new *kind* of bonus | `EFFECT_KEYS` or `MODIFIER_SCOPES` in the engine — an engine decision, argued in `DESIGN.md` |
| change how something looks | `app/screens/*` and `app.css`, never the engine |
| change storage shape | `engine/schema.js` + `docs/engine/DATA-MODEL.md` + a migration in `app/store.js` |

Engine work is cheap to write and expensive to justify. If a change can be
expressed as content, it must be.

---

## 6. Current state — what works, what is missing

Verified against source on b59, not from memory. **Do not re-derive this list;
correct it if it is wrong.**

Present and correct: abilities, saves, skills, AC (armour base, dex cap, shield
bonus, unarmoured defence, per-class unarmoured movement), HP with roll-or-average
and a typed-in override, hit dice, initiative, passive perception, attacks and
weapon mastery, 13 equipment slots with weight/capacity, 5 coin kinds, the full
casting model (slot tables, multiclass slot table, pact magic as its own pool,
per-class prepared caps, per-class save DC and spell attack, always-prepared
spells), class/species/feat/custom resource pools with `max` expressions, the
modifier registry with explanations, and a per-cast `revert` log.

Known missing, in the operator's priority order. **Conditions, proficiencies and
upcasting are the three that stop the sheet replacing a rulebook at a table**, and
conditions and upcasting are reserved for the tracker build — do not start them
without the operator asking.

0. **Shipped in b60** — rests, live HP, temporary HP, pool spending and Hit Dice.
   `engine/vitals.js` owns the remainders; the state column of the character
   screen drives it. If you are changing how a remainder is stored, that module
   is the only writer and `tests/vitals.test.js` is the contract.
1. **Conditions.** `character.conditions: [{id}]` is stored (`engine/schema.js`)
   and read by nothing. No catalogue of the 15 conditions, no duration, no effect
   on any roll. Exhaustion has no level and no maths. *(Reserved for the tracker
   work.)*
2. **Proficiencies — shipped in b62.** No weapon, armour, tool or language proficiency exists
   anywhere — no `effects` key, no sheet field, no class field. `engine/derive.js`
   adds the proficiency bonus to **every** equipped weapon unconditionally, so
   "not proficient" is unrepresentable, and `shieldBonus` applies to anyone who
   equips a shield. This is the single biggest wall for importing a 2014 book,
   where half of every level-1 class block is proficiencies.
3. **Upcasting.** `castSpell` can only pay `spell.level`; higher-level slots and
   the "at higher levels" dice are prose. *(Reserved.)*
4. **Attunement.** `attunement: true` is on three SRD items and read by nothing —
   no 3-item cap, no short-rest gate, and a Ring of Protection's `ac: 1` applies
   just from being worn.
5. Item charges/consumables — `use: {cost, target}` on three items, no `charges`.
6. Concentration — `concentration: true` is stored and printed, but nothing
   tracks a concentrated spell or the break-on-damage save.
7. Ritual — the string `ritual` appears in **none** of the 339 spells, so Ritual
   Adept and 2014 ritual casting are prose.
8. Damage resistance/immunity/vulnerability, temporary HP, inspiration — not in
   `EFFECT_KEYS`, no sheet field.
9. Senses beyond `darkvision` and `truesight`; no blindsight, no tremorsense.
10. Companions, summons, wild shape, polymorph — no statblock model at all.
11. Levels 21+; epic boons are out (`1..20` is enforced twice in `schema.js`).

Dead keys worth knowing about: `'dc'` is in `MODIFIER_SCOPES`
(`engine/derive.js`) and **no code reads it** — a +1 spell save DC item cannot be
expressed, and `docs/content/IMPORTING.md` prints `dc` in the vocabulary as though it
worked. `attunement` is the other one.

---

## 7. Traps

### 7.1 The apostrophe

```bash
cd "/root/Mustroomf's DnD"                       # always quote
sed -i 's/a/b/' "/root/Mustroomf's DnD/x.js"     # fine
```

It breaks in two specific places:

- **ESM dynamic import** must use the encoded URL form:
  `import('file:///root/Mustroomf%27s%20DnD/engine/derive.js')`.
- **`sed`/`awk` scripts built with a shell heredoc and single quotes** — the
  apostrophe closes the quote and you get `Unexpected identifier 's'`. Write the
  script to a file in `/tmp` and run it from there.

### 7.2 Deploying

1. Bump `app/build.js`: `BUILD = 'bN · YYYY-MM-DD'` **and** append the new feature
   key to `FEATURES`. The build string is how a stale tab is identified.
2. Add a `BUILD.txt` entry at the top: what changed **and why**, in prose. The
   `why` is the part that matters — it is what the next reader uses to avoid
   re-breaking the same thing.
3. Update `docs/engine/ROADMAP.md` status line and, if a row ships, the `Shipped` table.
4. `node --test` and `dev/verify-features.mjs` both green **before** you say done.
5. Commit message ends with `(bN)`.

Bump the number per deploy-shaped change, not per commit. Doc-only changes do not
need a bump.

### 7.3 The exe

`MGDMT.exe` (6.2 MB) is **committed on purpose** at repo root: it sits next to
`index.html`, so a clone is runnable in one step, and `git pull` replaces it.
Rebuild and recommit it **only when `src-tauri/` changed** — the app rides on the
folder, not the exe. Each committed rebuild adds ~2.05 MB to `.git` permanently.
`desktop/release.ps1` decides which of the two you are doing. See
`docs/engine/DESKTOP.md`, including its **Icons** section: the favicon and the exe icon
are two different files, and only the second needs a rebuild. `src-tauri/icons/`
is regenerated from `assets/brand/source.png` by `python3 dev/gen-brand.py` —
never hand-edit those PNGs.

### 7.4 Tests and fixtures

- Write new fixtures on a **prepared caster — Sorcerer or Wizard, never a
  Fighter.** Long option lists, a numbered prepared list, granted spells beside
  picked ones and the folded ASI branch all show up on a caster. A Fighter proves
  the mechanism runs; a caster proves it reads right. (`DESIGN.md` §9.7)
- Never trust a number you did not read out of `refs/srd.txt`. The class tables in
  `tests/class-tables.test.js` are the authority for levelled numbers.

### 7.5 The YAML dialect

This repo has its **own** YAML subset (`engine/yaml.js`, ~332 lines). It rejects,
loudly and with a line number: tabs, anchors/aliases/merge keys, tags, `---`,
complex keys, duplicate keys, and **multi-line plain scalars**. If a value needs
more than one line, use `|`, `|-` or `>-`. `docs/content/IMPORTING.md` §2 has the full
table of what parses and what does not — check it before writing a long block,
because the failure mode looks like a syntax error in the wrong place.

### 7.6 Silent failure

The loader will accept a field it does not know and do nothing with it. Known
silences: an unknown `from:` filter key, a file missing from a pack's
`manifest.files`, an invented entity field, a list item that resolves to nothing,
and an unknown weapon property (produces no rule text at all). `node
dev/check-content.mjs --sample` catches class-table and class-node mistakes —
**it derives with no picks, so effects behind a pick (a feat's `effects`, an
item's, a species's) are not exercised by it.** Read `docs/content/IMPORTING.md` §11 for
the catalogue before concluding "it loads, so it works".

### 7.7 Things the operator has asked for, in their words

Treat these as standing requirements, not preferences:

- **Use the simple reusable option.** One mechanism reused beats two special
  cases. They have said this twice and it was the right call both times.
- **In-page overlays, never browser dialogs.** No `alert`, no `confirm`, no
  `prompt`.
- **Shapes outside boxes.** The BG3-like interface grammar is in `DESIGN.md` §4.
- **The right bar is informational only** — it responds to hover and shows facts;
  it never holds controls.
- **Unresolved nodes are yellow** (`--accent`). Flat mid-grey surfaces, black
  edges, frameless top-bar buttons, Inter.
- Answer first, no preamble, no hedging. Correct a wrong premise plainly with the
  evidence.

### 7.8 The spell chapter is generated, in two stages

`packs/srd-5.2.1/content/spells.yaml` is not authored. Nothing in it is editable:
a wrong word goes into the generator or into the reference, never into the YAML.

```
refs/SRD_CC_v5.2.1.pdf → dev/srd-columns.py → refs/srd-columns.txt
                       → dev/gen-spells.py  → packs/srd-5.2.1/content/spells.yaml
```

- `dev/srd-columns.py` is the page orderer: it splits each page at the midline and
  sorts blocks **by the baseline of their first span** (`origin_y - size`), never
  by `bbox[1]`. A block's box lies when the extraction has merged a table row into
  a paragraph — the box then starts above the row, and a sort on it puts the row
  after the paragraph printed below it. That is what put one row of the Omens,
  Materials, Species, Scrying and Confusion tables on the wrong side of their
  spells for four builds (b61). If you change the sort key, diff the *pack*, not
  the reference: 236 lines of reference churn was six spells.
- `dev/gen-spells.py` is the block parser. It names a spell by reading backwards
  off the line above its stat block (`trailing_name`), so that function's
  `CONNECTORS` is load-bearing: `into` was missing and `Meld into Stone` shipped
  as `stone` / "Stone" until b61.
- `refs/srd-columns.txt` and `spells.yaml` are both committed. Regenerating is
  normal; check the pack diff is the change you meant, because a re-sorted page
  can move table rows into a different spell's body without failing any test that
  only counts entities.
- `tests/spell-prose.test.js` is the contract for the body text. It pins two tails
  exactly, forbids a body ending in another spell's title, and pins which table
  row comes before which sentence for the five re-sorted spells.
- Two things in the shipped text are the book's own and will regenerate forever:
  `telekinesis` stops mid-sentence (PDF p168) and `guards_and_wards` /
  `greater_restoration` end their last list item without a full stop.
  `control_weather`'s two side-by-side three-column tables still read
  row-interleaved — that is table capture, and the sheet has no table shape.

---

## 8. Definition of done

A change is done when all of these are true and you can show the output:

```
node --test                          → pass N / fail 0, no skips added
node dev/verify-features.mjs         → M/M checks passed
node dev/check-content.mjs --sample  → clean
```

plus: a build stamp and `BUILD.txt` entry if anything a user sees changed; a
`docs/` update if the change taught you something a future reader needs; and a
screenshot path if it is visual. Screenshots come from:

```bash
/root/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell \
  --headless --disable-gpu --no-sandbox --hide-scrollbars \
  --window-size=1440,900 --screenshot=/tmp/shot.png \
  --virtual-time-budget=20000 'http://127.0.0.1:8931/v59/'
```

Temporary harness pages must import `./app/content-loader.js` (not
`dev/load.js`) — content loading is async over `fetch`, and the dev loader is
shaped differently.
