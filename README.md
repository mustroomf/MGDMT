> **This is the `publish` branch — build b94, ready to run.** Development happens on
> [`main`](https://github.com/mustroomf/MGDMT/tree/main): that is where the source, the tests and
> the documentation live. This branch is the app itself, rebuilt on every release.

# Mustroomf's Goobable Dungeon Master Tools — V1.0

[![checks](https://github.com/mustroomf/MGDMT/actions/workflows/checks.yml/badge.svg)](https://github.com/mustroomf/MGDMT/actions/workflows/checks.yml)

A D&D 5.2.1 character builder and sheet that runs in a window on your desktop, and takes new
content under the same ruleset into it without touching the app. No account, no
server, no telemetry: **a folder, one executable, and your characters in your own browser storage.**
Copy the folder anywhere and it still runs — that is the whole idea, not a side effect.

![The sheet, mid-level-up](docs/img/sheet.png)

**[Download](#download)** · [Portability](#portability) · [What it does](#what-it-does) ·
[Run from source](#run-from-source) · [Documentation](#documentation) · [Licence](#licence)

## Download

**[MGDMT-latest.zip](https://opa2.xyz/mgdmt/MGDMT-latest.zip)** — Windows, about 2.6 MB.
**[MGDMT-macos.zip](https://opa2.xyz/mgdmt/MGDMT-macos.zip)** — macOS, about 9 MB.

1. Unzip it anywhere. Desktop is fine. On macOS the folder you unzipped *is* the install:
   keep `MGDMT.app` beside `app/`, `packs/` and `index.html`, because that is where the window
   reads them from. Dragging it to `/Applications` is the one way to break it.
2. Double-click `MGDMT.exe` — or `MGDMT.app` on macOS. The window that opens **is** the app.
3. That's it. No installer, no admin rights, nothing to install, no network needed to play.

The archive contains the app, the whole SRD, and the window that serves it. Updates are a new
download; the app tells you when one exists and never installs anything by itself. Characters are
*yours* — they live in the window's own storage, not in that folder, so replacing or moving the
folder does not touch them. **Characters → Export all** writes them to a single JSON file if you
want a backup.

Windows will warn about an unsigned executable, and macOS asks once before it will run an app
signed by nobody Apple knows. On macOS 14 or earlier, right-click `MGDMT.app` → **Open**; on 15
and later, **System Settings → Privacy & Security → Open Anyway**. Either way, or with
`xattr -dr com.apple.quarantine MGDMT.app`, that is the last time it asks. The source is all here.

## Portability

The whole application is a folder, and everything below follows from that:

- **No install, no build, no dependencies.** Plain HTML, one stylesheet, ES modules. No
  `node_modules`, no toolchain, no runtime to install, no `npm install` before it will start. Unzip
  it and it runs.
- **Anywhere with a file system.** A USB stick, a network share, a school laptop, three copies on
  the same disk. `MGDMT.exe` is a window plus a file server for the folder beside it, so the same
  files run as a desktop app; point any static server at the same folder and the same files run in
  a browser.
- **Offline by default.** Nothing is fetched while you play. The SRD, all 339 spells, the 264-item
  magic catalogue, the fonts and the icons are in the folder already.
- **Content is folders too.** A book, a homebrew class or your own species is a directory with a
  `manifest.json`, dropped into `packs/`. No code, no rebuild, no fork — refresh the window and it
  is offered on the create screen. That is the difference between a builder you can extend and one
  you can only wait on.
- **Updating is replacing files.** The executable holds no application code, so a new build is a new
  folder; nothing to uninstall first. Your characters are not in that folder at all — they live in
  the window's own storage — so moving, replacing or copying the folder cannot lose them.
  **Characters → Export all** is the backup that travels with you.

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

## Bring your own 5.2.1 content

**Any content that follows the 5.2.1 ruleset is a folder.** Not a fork, not a plugin, not a build:
a directory with a `manifest.json` and some YAML. Drop it into `packs/`, refresh the window, and it
is offered on the create screen — classes, subclasses, species, lineages, backgrounds, feats,
spells, items, fighting styles, masteries, lands, action lists.

That is what "the content is data" buys you:

- **No JavaScript and no rebuild.** The engine reads entities; a class is a YAML file, a subclass is
  a file with `of: wizard` in it, a spell is a file with `level:` and `school:`. Every number the
  sheet prints is derived from those files on demand, so a house rule is an edit and a refresh.
- **Your own homebrew is a first-class pack.** `source: private` is the provenance for content that
  is not ours to distribute: a class you wrote, a house-ruled species, a table's own rules. It can
  sit in a folder of your own, outside the repository, and never be committed — the release step
  refuses to stage a pack that carries it.
- **It is checked, not hoped for.** `node dev/check-content.mjs --sample` loads every installed pack
  and derives a character from every class and subclass: a misspelled *field* warns, a broken
  *reference* refuses to load, and both name the file and the entity. In the app the same warnings
  appear under **Library → Content warnings**.
- **It is documented for a reader who is not a programmer.**
  [`docs/content/IMPORTING.md`](docs/content/IMPORTING.md) is the guide — a complete pack that
  loads, then one word changed to watch it fail —
  and [`docs/content/REF-PACK-FORMAT.md`](docs/content/REF-PACK-FORMAT.md) is the reference: every
  key, a generated table of the fields each kind accepts, a generated index of **where each kind
  appears on a screen**, and a complete minimal entity for all twenty kinds, each one loaded by the
  test suite on every run.
- **A pack cannot reach into another.** A character belongs to one pack and inherits only from it
  and what it requires, so copying a file and editing it is safe rather than a trap: your Fighter is
  never silently served by the SRD's Fighter. If you later want a character built under a different
  pack, the **Ruleset** row on the Origin tab moves it and tells you exactly what it will remove
  before it does.

**Scope, honestly:** packs speak the 5.2.1 ruleset. A 5.1 book is not an import — its class tables
change shape — so the app will refuse to move a character onto one rather than half-convert it.

DISCLAIMER:
> **What you add is yours, and we neither check it nor control it.** This software ships the D&D
> 5.2.1 System Reference Document by default because that document is published under CC-BY-4.0 and
> may be redistributed. We do not oversee, review or vet anything anyone ports into `packs/`. Be
> aware that some material does not permit its text to be digitised or distributed at all — the 2024
> Player's Handbook among it, which is precisely why this software ships the SRD and not that book.
> A pack **is** a digitisation: check the licence of anything you put in one before you make it,
> share it, or publish it.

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
| handing the job to someone — or something — that has never seen the format | [`docs/content/PORTING-GUIDE.md`](docs/content/PORTING-GUIDE.md): the one-file brief |
| changing the engine, the screen or the release | [`docs/engine/HANDOFF.md`](docs/engine/HANDOFF.md) first, then `DESIGN.md`, `DATA-MODEL.md`, `ROADMAP.md` |

Three tests keep those documents true: the reference's field tables are generated from the engine,
every example it prints is loaded by the suite, and every link has to resolve.

## Licence

- **Code** — MIT. See [`LICENSE`](LICENSE): use it, fork it, ship it, sell it.
- **SRD content** — the System Reference Document 5.2.1, CC-BY-4.0. The full text is in `refs/`,
  and every entity in `packs/` carries its own `source:` and `license:` line. MIT covers the
  software, not that text.
- **Content you add** — yours, and your responsibility. Nothing in this repository grants you a
  licence to any book; see the note in [Bring your own 5.2.1 content](#bring-your-own-521-content).
- **Inter** — SIL Open Font License, vendored in `assets/fonts/`.

Content that cannot be redistributed is never committed here, and the app never fetches anything from
the network while it runs. What is in this repository is the software and the SRD.
