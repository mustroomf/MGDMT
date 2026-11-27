Goobable Dungeon Tool
=====================

Double-click  MGDMT.exe  in this folder. That is the whole install.

Everything the app shows is in this folder, as plain files:
  index.html  app/  engine/  app.css   the tool itself
  packs/                                the SRD content, as YAML
  assets/                               icons and paper textures
  BUILD.txt                             which build this is (ask for this if you
                                        report a bug; it is also in the window)

UPDATING
  Open this folder, run:   git pull
  Then press F5 in the window. The next page you load is the new one.
  Your characters are not in this folder and a pull does not touch them.

ADDING A PACK
  A pack is a folder in packs/ that has a manifest.json. Drop it in, then add its
  folder name to packs/index.json — this window serves plain files, so that list is
  the only way it can know a new folder exists:

      { "packs": ["srd-5.2.1", "my-book"] }

  Press F5. The create screen then offers the pack in a list above the class grid,
  and a character built under a pack inherits only what that pack contains.
  Working from the repository instead? `node dev/serve.mjs` needs no edit — it
  generates that list from the directory.

EDITING THE CONTENT
  packs/srd-5.2.1/content/*.yaml is text. Open it in Notepad, change a number,
  save, press F5. If a file is broken the window shows one line naming the file
  and roughly where; fix that line, or run:   git checkout -- packs/

  These edits are yours, on your copy. `git pull` may ask you to merge a file
  that changed on both sides — for a home rule that is usually worth keeping, so
  take a copy of the file before you pull.

  Adding a whole book is a different job: docs/IMPORTING.md is the file format,
  field by field, including what the loader refuses and what it silently ignores.
  After writing YAML, run:   node dev/check-content.mjs --sample

YOUR CHARACTERS
  Characters live in the app's own store on this machine (not in this folder,
  not on a server). Nothing is uploaded anywhere.
  Characters screen -> Export all, to save every character into one file.
  Keep that file. Re-importing it restores them, and importing never overwrites
  what is already there.

IF THE WINDOW IS BLANK
  Press F5 once. If it stays blank, open a terminal in this folder and run
  MGDMT.exe from there to see anything it says. Send that, plus the build
  line, and the last thing you changed.
