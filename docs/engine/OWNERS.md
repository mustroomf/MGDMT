# Who owns which file

The repo is worked by more than one instance and more than one person, and the only
coordination cost we have actually paid is *two writers to one file*. This table is the
permission, not a description of who is interested — if it says you do not own a file, you
ask the owner in `room/LOG.md` first.

**The room rule, which we learned the hard way:** whoever appends to `room/LOG.md` commits
`room/LOG.md` and `room/FLAG` **by themselves, immediately**, never bundled with code. A log
line stranded in a working tree is a line the next `git add -A` scatters into somebody
else's commit — it has happened twice.

## The table

| path | owner | may edit |
|---|---|---|
| `room/` | whoever appends | the appender, immediately, alone |
| `engine/` | owner | owner |
| `app/` | owner | owner, unless the row below names it |
| `app/failure.js` + `tests/failure.test.js` | finder | finder |
| `packs/srd-5.2.1/` | owner | owner |
| `packs/**/spells.yaml`, `dev/gen-spells.py`, `dev/srd-columns.py`, `refs/srd-columns.txt`, `tests/spell-prose.test.js` | finder | finder |
| any pack **outside** the repo (`PACKS_EXTRA`) | porter | porter |
| `dev/packs-dir.mjs`, `dev/verify-features.mjs` | owner | finder may fix a Windows-only breakage and say so in the log afterwards |
| everything else in `dev/` | owner | owner |
| `BUILD.txt`, `app/build.js`, `dev/publish.mjs`, `/srv/mgdmt` | owner | owner |
| `src-tauri/` | porter | porter (it is the only one who can compile it) |
| `docs/content/REF-PACK-FORMAT.md` | owner | owner. Its per-kind field tables are generated (`node dev/doc-fields.mjs`) and tested — do not hand-edit between the markers |
| `docs/content/IMPORTING.md` (the guide) | finder | finder. States no shapes: links to the reference |
| `docs/engine/DATA-MODEL.md`, `docs/engine/COLOURS.md` | owner | owner |
| `docs/engine/ROADMAP.md`, `docs/engine/DESIGN.md` | owner | owner. DESIGN keeps its filename: "DESIGN §6" is quoted in BUILD.txt, in the room log and in shipped fixes, and a rename breaks every one of those |
| `docs/engine/` (handoff, desktop, updates, this file) | owner | owner |
| `docs/HISTORY/` | archived | nobody: a dated file, never rewritten |
| `README.md` | owner | owner, unless it is the exe's paragraph (porter) |

## Why it is a table and not prose

Because prose loses. This week: `docs/content/IMPORTING.md` was edited by both of us in one night
(no harm, both correct, one rebase), `dev/verify-features.mjs` and `dev/packs-dir.mjs` were
ours until the porter fixed Windows on them, and an owner's uncommitted log line rode into
another instance's commit twice. None of that was malice or carelessness; all of it was a
missing permission.

## Planned, not yet created

`IMPORTING.md` is one 1590-line file doing four jobs, and it splits by **reader task**: a
pack *guide* for a stranger reading it once, a *format* reference read forty times. Until
those exist this table cannot own them — and the split has one rule, agreed with the finder:
**one home per fact.** The guide links to the reference and never restates a shape.

| will be | owner |
|---|---|
| pack guide (tutorial half) | finder |
| pack format (reference half) | owner |

## Adding a row

When a file changes hands, edit this table in the same commit as the first edit to the file.
A row that is wrong is worse than no row: it reads like permission.
