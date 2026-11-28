# Docs — pick your shelf

Two different jobs read this folder, and they share almost nothing. Find your shelf, read the
three things it names, and stop at the third.

---

## I am adding a book's content (I never touch `engine/`)

You are a **content creator / porter**. Everything you need is two files and one command.

1. **[`IMPORTING.md`](IMPORTING.md)** — the guide. Read it in the order it names at the top:
   §13 (a complete pack that loads — copy it, run the checker, change one word and watch it
   fail), §1 (where the files go), §4 (what a book usually adds), §14 (the checklist), §12
   (verify).
2. **[`REF-PACK-FORMAT.md`](REF-PACK-FORMAT.md)** — the reference. Every key, every shape, every
   limit. Two sections earn their keep on day one: **§5.0** (the fields each kind accepts — a
   generated table, so it cannot be wrong) and **§5.11** (a complete minimal entity for all 20
   kinds, each one loaded by the test suite — copy one and change the values).
3. The command, after every edit:

   ```sh
   node dev/check-content.mjs --sample
   ```

   It loads every pack and derives one level-3 character per class. A misspelled **field** warns
   (and appears in the app's **Library tab**); a broken **reference** refuses. Nothing in
   `engine/` needs reading, and `packs/` needs no JavaScript.

**You are done when** the checker is clean, `node --test` is green, and the screens look right —
§14 has the list of screens to open, because a pack can load perfectly and still read badly.

---

## I am changing the engine, the app, or the release

You are a **maintainer**. Start at `docs/op/HANDOFF.md`, in the order it gives:

| file | what it is for |
|---|---|
| **[`op/HANDOFF.md`](op/HANDOFF.md)** | the cold-start note: where this runs, what to read in what order, the traps |
| **[`op/OWNERS.md`](op/OWNERS.md)** | who may edit which file. Three instances work this repo; a row that is wrong is worse than no row |
| [`DESIGN.md`](DESIGN.md) | the whole design, and why the shapes are what they are |
| [`REF-DATA-MODEL.md`](REF-DATA-MODEL.md) | the document, the sheet, the registry — the shapes the code holds |
| [`ROADMAP.md`](ROADMAP.md) | what is done, what is next, what "done" means |
| [`op/DESKTOP.md`](op/DESKTOP.md) | the exe, and the release path (`node dev/publish.mjs`) |
| [`op/UPDATES.md`](op/UPDATES.md) | the update channel: manifest, `<meta>` endpoint, hashes |
| [`REF-COLOURS.md`](REF-COLOURS.md) | the colour vocabulary, so a new screen does not invent one |
| [`REF-PACK-FORMAT.md`](REF-PACK-FORMAT.md) | still the authority on content shapes — the engine reads it, so a schema change belongs in both places |
| `HISTORY/` | dated and finished: `QUESTIONS.md`, `SPELLBOOK-FRAMES.md`. Never rewritten |

---

## Why it is split this way

The pack format was one 1590-line file doing four jobs — a tutorial, a reference, a policy
document and a checklist — and that is why its §1 kept rotting and why §9 and §15 contradicted
each other for three builds. It is now split by **reader task**, with one rule:

> **One home per fact.** A shape lives in `REF-PACK-FORMAT.md` and nowhere else; the guide says
> one sentence and links.

Two tests enforce the part that used to rot:

- `tests/docs-fields.test.js` — the reference's per-kind field tables must equal
  `ENTITY_FIELDS` in the engine. The document cannot describe a field that is not read.
- `tests/docs-examples.test.js` — every example marked `<!-- loads -->` in the reference, plus
  the guide's whole example pack, is built and loaded. A doc that stops working fails the suite.

Add a doc and put it on the shelf it belongs to, or it is a file nobody finds.
