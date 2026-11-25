Goobable Dungeon Tool 0.1.0 — the window
=========================================

This is the shell only. It is not the app, and it does not contain the app: it
opens a window and serves the folder it is sitting in. That is why it works for
every future build without being rebuilt, and why an update is a `git pull` and
an F5.

Two ways to have it, and only the first one updates itself.

PREFERRED  (updates with `git pull`)
  1. Clone the repo somewhere you can find it:
       git clone https://github.com/mustroomf/MGDMT
  2. Download Goobable.exe from this release and put it in that folder, next to
     index.html.
  3. Double-click it. That is the whole install.
  4. To update: `git pull` in the folder, then press F5 in the window.
     To update the window itself (rare): download Goobable.exe again.

ALTERNATIVE  (no git, no updates)
  Download Goobable-0.1.0-win64.zip, unzip it, double-click Goobable.exe. This is
  a frozen copy of the app at the moment the zip was made; the only way to update
  it is to download a newer zip.

Windows will warn that the exe is unsigned (it is: no code signing, by design).
More info → Run anyway.

Your characters live in the window's own storage on that machine
(%LOCALAPPDATA%\com.mustroomf.goobable), not in the folder and not on a server.
Characters → Export all is the backup; Import reads it back on any machine.

If the window shows one line naming a file, that line is the file to fix — a pack
YAML, most likely — and F5 retries.

Build, contents and the pre-release checklist: docs/DESKTOP.md in the repo.
