# Docs

Two folders, because two very different jobs read this repo. Pick yours, read the three things
it names, stop at the third.

```
docs/
  content/     adding a book's content — you never touch engine/
  engine/      changing the engine, the app, the exe, the release
  HISTORY/     dated and finished. Written once, never rewritten
```

---

## `content/` — I am adding a book (porter / content creator)

You write YAML and run one command. Nothing here requires reading `engine/`.

| read | what it gives you |
|---|---|
| **[`content/IMPORTING.md`](content/IMPORTING.md)** | the **guide**. Read it in the order it states at the top: §13 (a complete pack that loads — copy it, run the checker, change one word and watch it fail), §1 (where the files go), §4 (what a book usually adds), §14 (the checklist), §12 (verify) |
| **[`content/REF-PACK-FORMAT.md`](content/REF-PACK-FORMAT.md)** | the **reference**: every key, every shape, every limit. Start at **§5.0**: the first table there answers *"where does this entity show up, and what makes it show up?"* for all 20 kinds — `nowhere` is a printed answer, not an omission — then the fields each kind accepts (generated, so it cannot be wrong) and **§5.11** (a complete minimal entity per kind, each loaded by the test suite) |
| **[`content/PORTING-GUIDE.md`](content/PORTING-GUIDE.md)** | the **one-file brief**: what a pack is, the four-step loop, how each kind reaches a screen, the traps that cost a day, what the engine cannot express, and a done-checklist — written to be handed to a person or a model that has never seen the format |

Then, after every edit:

```sh
node dev/check-content.mjs --sample
```

A misspelled **field** warns — and appears in the app's **Library tab** under *Content
warnings*. A broken **reference** (a `ref`, a list name, a missing file) refuses to load, with
the file and the entity named.

**You are done when** the checker is clean, `node --test` is green, and the screens read right —
§14 lists which screens to open, because a pack can load perfectly and still read badly.

---

## `engine/` — I am changing the engine, the app, or the release

| read first | why |
|---|---|
| **[`engine/HANDOFF.md`](engine/HANDOFF.md)** | the cold-start note: where this runs, what to read in what order, the traps that have already cost time |
| **[`engine/OWNERS.md`](engine/OWNERS.md)** | who may edit which file. Several instances work this repo at once; a wrong row is worse than no row |

Then, for the job you actually have:

| file | for |
|---|---|
| [`engine/DESIGN.md`](engine/DESIGN.md) | the whole design and why the shapes are what they are. **It keeps its filename on purpose** — "DESIGN §6" is quoted in `BUILD.txt`, in the room log and in shipped fixes |
| [`engine/DATA-MODEL.md`](engine/DATA-MODEL.md) | the document, the sheet and the registry — the shapes the code holds |
| [`engine/ROADMAP.md`](engine/ROADMAP.md) | what is done, what is next, and what "done" means for each step |
| [`engine/DESKTOP.md`](engine/DESKTOP.md) | the exe, and the release path (`node dev/publish.mjs`) |
| [`engine/UPDATES.md`](engine/UPDATES.md) | the update channel: manifest, `<meta>` endpoint, hashes, why it only ever notifies |
| [`engine/COLOURS.md`](engine/COLOURS.md) | the colour vocabulary, so a new screen does not invent one |
| [`content/REF-PACK-FORMAT.md`](content/REF-PACK-FORMAT.md) | still the authority on content shapes — the engine reads that format, so a schema change belongs in both places in the same commit |

---

## `HISTORY/` — nobody's job

Dated and finished: `QUESTIONS.md` (the reader's report that became b64) and
`SPELLBOOK-FRAMES.md` (shipped as b71). Each opens with a header saying what answered it. They
are kept because *what a stranger could not work out from the docs* is the best evidence a doc
set has of its own gaps — and because rewriting history to look tidy is how documentation starts
believing itself.

---

## Why it is split this way, and what keeps it honest

The pack format used to be one 1590-line file doing four jobs — tutorial, reference, policy,
checklist. That is why its §1 kept rotting, and why §9 and §15 contradicted each other for three
builds. It is split by **reader task** now, under one rule:

> **One home per fact.** A shape lives in `content/REF-PACK-FORMAT.md` and nowhere else; the
> guide says one sentence and links to it.

Two tests enforce the parts that used to rot:

- **`tests/docs-fields.test.js`** — the reference's per-kind field tables must equal
  `ENTITY_FIELDS` in the engine. The document cannot describe a field that is not read.
- **`tests/docs-examples.test.js`** — every `<!-- loads -->` example in the reference, plus the
  guide's whole example pack, is extracted from the markdown and loaded. A doc that stops
  working fails the suite.

Plus `tests/docs-links.test.js`: every relative link and every `docs/…md` reference in the live
docs must resolve. History (`room/`, `BUILD.txt`, `CHANGELOG.md`) is exempt — a log entry naming
a file is telling you where it was that day.

**Adding a doc?** Put it in the folder of the reader it serves, and add a row above, or it is a
file nobody finds.
