# Goobable Dungeon Tool

[![checks](https://github.com/mustroomf/MGDMT/actions/workflows/checks.yml/badge.svg)](https://github.com/mustroomf/MGDMT/actions/workflows/checks.yml)

A D&D 5.2.1 character builder and sheet that runs in a window on your desktop. No account, no
server, no telemetry: a folder, one executable, and your characters in your own browser storage.

![The sheet, mid-level-up](docs/img/sheet.png)

**[Download](#download)** · [What it does](#what-it-does) · [Run from source](#run-from-source) ·
[Documentation](#documentation) · [Licence](#licence)

## Download

**[MGDMT-latest.zip](https://opa2.xyz/mgdmt/MGDMT-latest.zip)** — about 2.6 MB.

1. Unzip it anywhere. Desktop is fine.
2. Double-click `MGDMT.exe`. The window that opens **is** the app.
3. That's it. No installer, no admin rights, nothing to install, no network needed to play.

The archive contains the app, the whole SRD, and the executable that serves it. Updates are a new
download; the app tells you when one exists and never installs anything by itself. Characters are
*yours* — they live in the window's own storage, not in that folder, so replacing or moving the
folder does not touch them. **Characters → Export all** writes them to a single JSON file if you
want a backup.

Windows will warn about an unsigned executable the first time. That is what an unsigned binary
gets; the source is all here.

## What it does

**Build a character.** Twelve classes, their subclasses, 339 spells, the complete magic-item
catalogue of the SRD (264 items), feats, species and backgrounds — every choice is a step you can
undo, and every unresolved choice is marked in yellow rather than hidden.

**Play from the sheet.** Current hit points with temporary HP and arithmetic in the field, both
rests (a long rest returns half your Hit Dice), pact magic and slots, the spellbook with its own
prepared pool per class, inventory with equipment slots, attunement, weight and carrying capacity,
defences (resistance, immunity, vulnerability), a damage-type menu that applies the printed order,
senses, speeds, passive Perception.

**Read it, don't hunt for it.** Hover anything — a trait, a spell, a node, an item — and the right
bar explains it. The numbers on the left always show what is derived and why.

![Inventory and equipment](docs/img/inventory.png)

**Not** a virtual tabletop: no map, no tokens, no dice tray. The DM side (a session notebook with
the tracker) is the next stage and is not built yet.

## The content is data

Every number, name and rule lives in YAML under `packs/`, never in the code. `packs/srd-5.2.1/` is
the SRD transcribed; the app reads whatever packs are installed, so a book, a homebrew class or
your own species is a file, not a fork. A pack is a directory with a `manifest.json` — that is the
whole registration ritual.

Adding a book takes no JavaScript: [`docs/content/IMPORTING.md`](docs/content/IMPORTING.md) is the
guide, [`docs/content/REF-PACK-FORMAT.md`](docs/content/REF-PACK-FORMAT.md) is the reference (every
key, plus a complete minimal entity for all twenty kinds, each one loaded by the test suite).

## Run from source

The app is plain HTML, one stylesheet and ES modules. No build step, no dependencies, no
`node_modules`.

```
node dev/serve.mjs            # http://127.0.0.1:8931/
```

Then the three gates, which are the same three a pull request runs:

```
node --test                          # the suite
node dev/verify-features.mjs         # walks every capability the app claims
node dev/check-content.mjs --sample  # loads every pack, derives a character from every class
```

`MGDMT.exe` is committed at the repo root, so a clone is also runnable in one step: clone, then
double-click it. The executable holds no app code — it is a window plus a file server for the
folder beside it — so a `git pull` and F5 updates the app without rebuilding anything.

## Where characters live

In the browser's `localStorage`, keyed by the **origin** the app was served from. The executable
serves `http://goobable.localhost`, the dev server serves `http://127.0.0.1:8931`, and those are
two separate libraries. Moving one to the other is **Characters → Export all** on one side and
**Import** on the other.

## Documentation

Start at [`docs/README.md`](docs/README.md). It splits the folder by who you are:

| you are | read |
|---|---|
| adding a book's content | [`docs/content/IMPORTING.md`](docs/content/IMPORTING.md) (guide) + [`REF-PACK-FORMAT.md`](docs/content/REF-PACK-FORMAT.md) (reference) |
| changing the engine, the screen or the release | [`docs/engine/HANDOFF.md`](docs/engine/HANDOFF.md) first, then `DESIGN.md`, `DATA-MODEL.md`, `ROADMAP.md` |

Three tests keep those documents true: the reference's field tables are generated from the engine,
every example it prints is loaded by the suite, and every link has to resolve.

## Design notes in one paragraph

Flat mid-grey with black edges, Inter, and no browser dialogs anywhere: the interface is one
window with an inspector, and anything unresolved is *shown* rather than blocking. Every number on
the sheet is derived from the document on demand — nothing computed is ever stored, so a rule
change is a YAML edit and a refresh, not a migration. The reasoning lives in
[`docs/engine/DESIGN.md`](docs/engine/DESIGN.md).

## Licence

- **Code** — the operator's. Ask before redistributing.
- **SRD content** — the System Reference Document 5.2.1, CC-BY-4.0. The full text is in `refs/`,
  and every entity in `packs/` carries its own `source:` and `license:` line.
- **Inter** — SIL Open Font License, vendored in `assets/fonts/`.

Packs whose content is *not* ours to publish are never committed here; they are delivered by hand
through a password-protected channel, and the app never fetches them.
