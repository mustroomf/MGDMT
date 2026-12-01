# Adding your own pack

A **pack** is a folder inside `packs/` that has a `manifest.json`. There is no
installer and no code to write: the window reads the pack list when the page
loads, so dropping the folder in and pressing **F5** is enough. Only replacing
the launcher itself (`MGDMT.exe`, or `MGDMT.app` on macOS) needs the window
closed and reopened.

## 1. Make the folder

```
packs/
  my-book/
    manifest.json
    content/
      feat_my_thing.yaml
```

Start with one small file, not a whole book. You can add more files later.

Only `manifest.json` and the YAML files it names are read. Anything else in the
folder — PDFs, notes, your own scripts, the pack's own README — is never loaded,
so it is optional. A pack you hand to someone else can be just `manifest.json`
and `content/`.

## 2. Write `manifest.json`

```json
{
  "id": "my-book",
  "name": "My Book",
  "version": "0.1.0",
  "ruleset": "5.2.1",
  "license": "CC-BY-4.0",
  "requires": ["srd-5.2.1"],
  "loadPriority": 10,
  "files": ["content/feat_my_thing.yaml"]
}
```

| key | rule |
|---|---|
| `id` | **must equal the folder name** |
| `requires` | `["srd-5.2.1"]` if your content uses SRD classes, spells or items; `[]` for a fully standalone pack |
| `loadPriority` | higher than the SRD's `0` (use `10`); it decides who wins a name collision |
| `files` | **every YAML in the pack, one path per line** |

**The one step that fails silently: `files`.** The app reads exactly that list. A
YAML you add and do not name there is not loaded — no error, no warning, the content
simply does not exist. Every time you add or rename a file, add or change its line.

## 3. The pack list

The current window **scans `packs/` and finds the pack itself** — no list to edit.
Press F5 and it appears.

A folder link (junction or symlink) works too, if the real pack lives somewhere
else on your machine — the app only needs a folder with a manifest in it. Do not
give a link to anyone else: it points at a path on your disk, not at the files.
Copy the folder when you hand a pack over.

In the window that ships here, `packs/index.json` is **generated from the folder** every time the
page asks for it — a directory holding a `manifest.json` is a pack, and that is the whole rule. A
dropped folder appears with nothing else to do.

A folder served by a plain static web server is the exception: it cannot list a directory, so there
the pack id has to be written into `packs/index.json` by hand.

```json
{ "packs": ["srd-5.2.1", "my-book"] }
```

## 4. Create a character on it

F5, then **Characters → Create**. With more than one pack installed the creator asks
which pack to use. A character inherits only its own pack plus what that pack
`requires`; existing characters keep the pack they were built on.

## 5. What goes in a YAML

One entity per block, in a file under `content/`:

```yaml
- id: feat_my_thing
  kind: feat
  name: My Thing
  category: general
  source: original
  license: CC-BY-4.0
  description: >-
    What the feat does, in your own words.
  effects:
    modifiers:
      - { scope: save:wis, kind: flat, value: 1, label: My Thing }
```

Every entity needs `id`, `kind`, `name`, `source` and `license`.

- **Your own writing:** `source: original` with `CC0-1.0`, `MIT` or `CC-BY-4.0`.
- **Licensed text you keep to yourself:** `source: private` with any licence string
  (for example `LicenseRef-Proprietary`). Do not redistribute a pack that contains it.
- An unknown `effects` key is ignored with a warning and does nothing; do not invent
  keys. A misspelled key looks like a feature that silently fails.

A broken file is loud: the window shows one line naming the file and roughly where.
Fix that line, or remove the file and its `files` entry.

## 6. Common mistakes

- a YAML missing from `manifest.files` — invisible, no error;
- `id` in the manifest not equal to the folder name;
- `requires` missing while the content uses SRD entities;
- copying a whole class from the SRD — node ids are global, so a second copy fails
  to load; add subclasses or new content instead;
- two files defining the same `id` or node id.

## 7. Where the full format lives

This folder does not ship the authoring tools or the full reference. If you have the
source repository, the field-by-field reference is `docs/content/REF-PACK-FORMAT.md`
and the one-page contract for bulk porting is `docs/content/PORTING.md`. Without the
repository, the examples above and the shipped SRD pack (`packs/srd-5.2.1/content/`)
are the model to copy from.
