Goobable Dungeon Tool
=====================

Double-click  MGDMT.exe  (Windows) or  MGDMT.app  (macOS) in this folder.
That is the whole install. On macOS the app must stay beside these folders:
Dragging it to /Applications is the one way to break it.

Extract this folder before running anything. Running the launcher from inside the
zip starts it from a temporary folder on its own, and the window then has nothing
to show.

Everything the app shows is in this folder, as plain files:
  index.html  app/  engine/  app.css   the tool itself
  packs/                                the SRD content, as YAML
  assets/                               icons and paper textures
  BUILD.txt                             which build this is (ask for this if you
                                        report a bug; it is also in the window)
  ADDING-PACKS.md                       how to add your own pack, step by step

UPDATING
  Open this folder, run:   git pull
  Then press F5 in the window. The next page you load is the new one.
  Your characters are not in this folder and a pull does not touch them.

ADDING A PACK
  A pack is a folder in packs/ that has a manifest.json. Drop it in and press F5:
  this window scans packs/ itself, so there is no list to edit. (An older window,
  or a folder served by a plain static web server, needs the folder name added to
  packs/index.json.)

  ADDING-PACKS.md beside this file has the manifest shape, a minimal entity to
  copy, and the one step that fails silently: every YAML must be named in
  manifest.files, or it is not loaded and nothing says so.

  The create screen then offers the pack above the class grid, and a character
  built under a pack inherits only what that pack contains.

EDITING THE CONTENT
  packs/srd-5.2.1/content/*.yaml is text. Open it in Notepad, change a number,
  save, press F5. If a file is broken the window shows one line naming the file
  and roughly where; fix that line, or run:   git checkout -- packs/

  These edits are yours, on your copy. `git pull` may ask you to merge a file
  that changed on both sides — for a home rule that is usually worth keeping, so
  take a copy of the file before you pull.

  Adding a whole book is a different job: ADDING-PACKS.md covers the pack itself;
  the field-by-field reference lives in the source repository
  (docs/content/REF-PACK-FORMAT.md). If you have the repository, after writing
  YAML run:   node dev/check-content.mjs --sample

YOUR CHARACTERS
  Characters live in the app's own store on this machine (not in this folder,
  not on a server). Nothing is uploaded anywhere.
  Characters screen -> Export all, to save every character into one file.
  Keep that file. Re-importing it restores them, and importing never overwrites
  what is already there.

IF THE WINDOW IS BLANK
  Press F5 once. If it stays blank, open a terminal in this folder and run
  MGDMT.exe (or MGDMT.app/Contents/MacOS/mgdmt) from there to see what it
  says. Send that, plus the build
  line, and the last thing you changed.
