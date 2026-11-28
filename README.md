# Goobable Dungeon Tool

[![checks](https://github.com/mustroomf/MGDMT/actions/workflows/checks.yml/badge.svg)](https://github.com/mustroomf/MGDMT/actions/workflows/checks.yml)

A D&D 5.2.1 character builder and sheet — and, later, a DM's notebook for running
a table. No framework, no build step, no dependencies: a static folder of ES
modules and one stylesheet.

**Live:** `http://108.165.65.211:8931/v59/` (the `/vN/` prefix is a cache-buster;
`dev/serve.mjs` strips it, so any number serves the current build).

## What is here

| path | what it is |
|---|---|
| `engine/` | pure derivation. `derive(character, content) -> Sheet`; nothing derived is stored |
| `app/` | the browser: shell, screens, storage, the right-hand inspector |
| `packs/srd-5.2.1/` | all content as YAML — 12 classes, 14 subclasses, 339 spells, 53 items, 19 feats … |
| `tests/` | 430 tests, `node --test`, no test framework |
| `docs/` | **start at [`docs/README.md`](docs/README.md)** — it splits the folder into two shelves: *adding a book's content* (`IMPORTING.md` + `REF-PACK-FORMAT.md`) and *changing the engine* (`op/HANDOFF.md` first, then the rest) |
| `dev/` | dev server, screenshots, `verify-features.mjs`, and `check-content.mjs` (loads every pack; `--sample` derives a character from every class) |
| `desktop/` | `stage.mjs` (build the folder that gets handed over) and `README-dist.txt` (the note that ships *inside* it) |
| `src-tauri/` | the window: ~200 lines of Rust that serve the folder the exe sits in. No app code |
| `refs/` | the SRD itself: the CC-BY-4.0 PDF and text extractions. The authority for every number |

## Get the files

From the running server, one command:

```
curl -fL -o goobable.tar.gz   http://108.165.65.211:8931/download
curl -fL -o goobable-full.tgz "http://108.165.65.211:8931/download?git=1&shots=1"
```

`?git=1` adds the commit history, `?shots=1` the screenshots. Unpack and you have
a working checkout:

```
tar xzf goobable.tar.gz -C goobable && cd goobable && node --test
```

The server also has a read-only file browser at `/files` for looking at a single
YAML file without downloading anything.

## Where characters live

In the browser: `localStorage`, key `goobable/v1/character/<id>` (+
`goobable/v1/meta` for the data version). Nothing is on the server, and
`localStorage` is per **origin** — `http://108.165.65.211:8931` and
`http://127.0.0.1:8931` are two separate libraries.

To move a library: **Characters → Export all** downloads one JSON file;
**Import** on the other origin reads it back. Existing ids are imported beside the
local copy under a fresh id, never on top of it.

## Give it to someone (the exe)

They get a folder and double-click `MGDMT.exe`; the window is the app, and
`packs/srd-5.2.1/content/*.yaml` is plain text they can edit and reload with F5.
Nothing is embedded in the exe and no server is involved — the exe is a window
plus a file server for the folder beside it.

`MGDMT.exe` at the repo root is committed, so a clone is runnable in one step:
`git clone`, then double-click it. The exe is a file server with no way to list a
folder, so the clone boots off `packs/index.json` — a generated file, committed, and
kept honest by a test. Add or remove a pack and run `node dev/packs-index.mjs`; the dev
server does not need it (it answers that path itself). Updates are `git pull` and F5 — the exe holds
no app code, so it only needs rebuilding when `src-tauri/` itself changes
(`docs/op/DESKTOP.md` has the rule and the release path for people who will not
clone). If you are the one *receiving* the folder, `README.txt` inside it is
written for you:
double-click, `git pull` then F5 to update, **Characters → Export all** for a
backup, and if the window ever shows one line naming a file, that line is the
file to fix.

## Run it

```
node dev/serve.mjs          # http://127.0.0.1:8931/
```

That is the whole setup. `node dev/serve.mjs` serves only the files the browser
build needs (`ALLOW` in that file) plus a read-only text browser at `/files`.

## Test it

```
node --test                      # expect 417 pass / 0 fail
node dev/verify-features.mjs     # expect 46/46 — walks every feature the app claims
node dev/check-content.mjs --sample  # every pack loads, every class derives
```

## Where to change things

- **You want to add a book** → [`docs/README.md`](docs/README.md) picks your shelf; the guide is
  `docs/IMPORTING.md` and the reference is `docs/REF-PACK-FORMAT.md`. Together they are the whole
  pack format:
  every entity kind, the choice nodes, the filters, the effects vocabulary, and
  the two catalogues of mistakes (the loud ones and the silent ones). Write the
  YAML, then `node dev/check-content.mjs --sample`.
- **A number is wrong** → `packs/srd-5.2.1/content/*.yaml`, and check it against
  `refs/srd.txt`. The printed tables transcribed in `tests/class-tables.test.js`
  are the contract.
- **A rule is missing** → read `docs/DESIGN.md` §2 ("where does a change go?")
  before touching `engine/derive.js`. Most content work never needs code.
- **Something looks wrong** → `app.css` and `docs/REF-COLOURS.md`; `DESIGN.md` §4 is
  the interface grammar (flat mid-grey, black edges, shapes outside boxes, the
  right bar is hover-only and read-only).

## Build stamp

`app/build.js` carries `BUILD` and a list of `FEATURES`; `BUILD.txt` carries the
changelog for the current build. Bump both on a deploy-shaped change.

## Licence

Code: the operator's. Content: SRD 5.2.1, CC-BY-4.0 — see
`refs/SRD_CC_v5.2.1.pdf` and the `source:` / `license:` fields on every entity in
`packs/`. Inter is vendored under the SIL Open Font License
(`assets/fonts/OFL.txt`).
