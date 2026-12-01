# The desktop exe

One window, one folder, no terminal. For the person who was given the tool and
does not want a dev server.

- **What ships:** a Windows `.exe` and the app folder beside it. The exe contains
  no app code.
- **What the exe does:** registers the URI scheme `goobable`, answers every
  request under it by reading a file from the directory it sits in, and opens a
  window on `goobable://localhost/index.html`. Inside the webview that origin is
  `http://goobable.localhost`.
- **Why that shape:** one origin means module scripts, `fetch` of the pack YAMLs
  and `localStorage` behave exactly as they do at `/v59/` today, and the files
  stay editable on disk.
- **Design and decisions:** `docs/superpowers/specs/2026-11-26-desktop-exe-design.md`.

There are two files of Rust and they are both shell: `src-tauri/src/serve.rs`
(the file server) and `src-tauri/src/main.rs` (the scheme + the window).
Everything else in `src-tauri/` is configuration: `Cargo.toml`, `build.rs`,
`tauri.conf.json`, `capabilities/default.json`, `icons/`.

## Two frozen strings

Changing either one orphans every character the recipient has made, because
`localStorage` is keyed by origin and lives in a directory named after the bundle
identifier:

| where | value | why it is frozen |
|---|---|---|
| `src-tauri/tauri.conf.json` → `identifier` | `com.mustroomf.goobable` | decides `%LOCALAPPDATA%\com.mustroomf.goobable\` — the webview store |
| `src-tauri/tauri.conf.json` → window `url` scheme, and `main.rs`'s scheme string | `goobable` | becomes the origin `http://goobable.localhost` |

## One-time toolchain (Windows)

```powershell
winget install --id Rustlang.Rustup
winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

Close and reopen the terminal afterwards so `cargo` is on `PATH`. WebView2 is
already on Windows 10/11; nothing to install.

## Build

In order — the staging step comes **first**, because `tauri.conf.json` points
`frontendDist` at `../desktop/dist` and the build refuses a missing directory:

```powershell
git pull
node desktop/stage.mjs                     # refresh desktop\dist
cd src-tauri
cargo build --release
copy target\release\mgdmt.exe ..\desktop\dist\MGDMT.exe
..\desktop\dist\MGDMT.exe
```

The exe lands at `src-tauri\target\release\mgdmt.exe` (about 6–9 MB). It only
runs correctly **when it sits inside the app folder** — that is the whole design.
A copy anywhere else opens a window that says `not found: /index.html`.

### If a crate download times out

The first build pulls ~160 crates. Two of them are the big ones for Windows —
`windows v0.62.x` (8.9 MB) and `webview2-com-sys` (5.5 MB) — and cargo gives up
when a download moves under 10 bytes/s for 30 s:

```
warning: spurious network error (3 tries remaining): [28] Timeout was reached
error: failed to download from `https://static.crates.io/crates/windows/0.62.2/download`
```

Nothing is wrong with the project; the fetch is just too slow for the default
budget. Raise the budget and retry — everything already downloaded stays cached:

```powershell
$env:CARGO_HTTP_TIMEOUT = "600"        # seconds, instead of 30
$env:CARGO_HTTP_LOW_SPEED_LIMIT = "1"  # bytes/s floor, instead of 10
$env:CARGO_NET_RETRY = "10"
cargo fetch                            # only downloads; retry this until it exits 0
cargo build --release
```

On a slow link to crates.io, point cargo at a mirror once. In
`%USERPROFILE%\.cargo\config.toml`:

```toml
[source.crates-io]
replace-with = "rsproxy-sparse"

[source.rsproxy-sparse]
registry = "sparse+https://rsproxy.cn/index/"

[net]
retry = 10

[http]
timeout = 600
low-speed-limit = 1
```

(`https://mirrors.tuna.tsinghua.edu.cn/crates.io-index/` with a `sparse+` prefix
is the other common mirror.) The committed `Cargo.lock` still applies: a mirror
serves the same crates, so the checksums match and nothing is silently swapped.

Once `cargo fetch` has completed, `cargo build --release --offline` works, and a
rebuild after a `git pull` needs no network at all.

## Shipping: the `publish` branch is what a stranger lands on

The repository is public, and a visitor should get a downloadable, runnable app instead of a
working tree that moves every hour. So there are **two branches with two jobs**:

| branch | what it is | who reads it |
|---|---|---|
| `main` | the source: `app/`, `engine/`, `packs/`, `tests/`, `docs/`, `refs/` | anyone changing the thing |
| `publish` | **the app only** — exactly what `desktop/stage.mjs` stages, plus `README.md` and its screenshots | anyone who wants to run it |

`node dev/publish-branch.mjs` rebuilds it: it stages the shipped set into `/tmp`, adds the front
page, makes **one orphan commit** named after the build (`build b83 — the app, ready to run`), and
force-pushes it to `origin/publish`. `--dry-run` builds without pushing. `main` is never touched.

**It is allowed to lag, and that is the point.** `publish` is a *release* branch, not a mirror:
`main`'s newest commits are exactly the ones that have not been played at a table yet, and a public
front page is the worst place to discover that. So the branch is rebuilt when a build is being
handed out, not when a commit lands — `main` being several commits ahead of `publish` is the normal
state, never a bug to fix. **Do not automate it**: a hook that republished on every push would
reinstate the thing this branch exists to prevent.

Four properties worth keeping:

- **Orphan history on purpose.** Sharing history with `main` would show a visitor forty thousand
  lines of documentation they did not ask for; the branch's `git log` is instead a changelog, one
  line per release.
- **It is generated, never edited.** Fix something on `main`, publish again. A hand edit on
  `publish` disappears at the next release.
- **The default branch is `publish`**, so the repository's front page is the download page. Switch
  to `main` in the branch dropdown to read the source.
- **It carries the licence.** `LICENSE` travels in `SHIPPED`, so a downloaded folder states the
  terms it is offered under; the branch and the zip are the same files.

CI does not run on `publish` (the workflow triggers on `main` only) and must not: the branch
carries no tests, so a check there would be a false red.

## Shipping: the exe is *in* the repo

`MGDMT.exe` sits at the repo root, committed. That is the whole distribution
story for the preferred recipient:

```
git clone https://github.com/mustroomf/MGDMT
cd MGDMT
.\MGDMT.exe
```

One step each way. Updates are `git pull` and F5 — and because the exe contains no
app code, a pull that changes `app/`, `engine/` or `packs/` needs **no new exe at
all**. Close the window before pulling: a running exe is a locked file on Windows.

The window boots off `packs/index.json`, because neither it nor a browser can list a
directory. **The exe now answers that path by listing `packs/` itself** — `serve.rs`
does the scan on every request, with 12 Rust tests — so a fresh clone, a staged folder
and a folder someone dropped a pack into all agree. The committed file
(`node dev/packs-index.mjs`, tested against the directory) stays because a plain static
server still needs it. b73 removed the hand-kept copy and regenerated it only inside a
staged folder, so every clone between then and b80 opened to "404 Not Found —
packs/index.json"; the exe no longer depends on the file being present or fresh.

**Commit a new exe only when `src-tauri/` changed.** Every rebuild adds another
~7 MB to the history permanently, and the shell changes a handful of times in its
life. To see which case you are in:

```powershell
git log -1 --format="%h %s" -- src-tauri/src   # when the shell last changed
git log -1 --format="%h %s" -- MGDMT.exe    # when the exe last changed
```

If the exe's commit is at or after the shell's, the exe in the repo is current —
nothing to commit.

For an installer or a copy without git, there are Releases:

```powershell
.\desktop\release.ps1 -Publish
```

It stages the folder, **refuses an exe older than `src-tauri/src/*.rs`** (the
"forgot to rebuild" case, which otherwise ships silently), builds
`Goobable-0.1.0-win64.zip`, and creates or replaces the release with two assets:

| asset | for whom | how they update |
|---|---|---|
| `MGDMT.exe` | the same build as the committed one, for release-only visitors | download again |
| `Goobable-0.1.0-win64.zip` | someone who will not clone — unzip anywhere, double-click | download a newer zip |

Without `-Publish` it only builds and prints the `gh` command it would run; the
release notes live in `desktop/RELEASE-NOTES.md`, so the text is a text file and
not a PowerShell string.

## macOS

The same folder runs on macOS; only the window changes shape. A `.app` is a directory, and
its executable lives at `MGDMT.app/Contents/MacOS/mgdmt` — three levels below the folder a
person unzipped. `folder_for()` in `src-tauri/src/main.rs` climbs out of the bundle for
exactly that reason, and it is a pure function so the macOS branch is tested on Linux, where
the tests actually run.

**It cannot be built here.** A `.app` needs Apple's toolchain, so that build happens on
GitHub's `macos-latest` runner:

```
Actions -> macos -> Run workflow      # a downloadable artifact, no release
git push origin v1.1                  # the same zip attaches to that release
```

That job does five things worth knowing: `cargo test`, stage the folder, build a **universal**
binary (`--target universal-apple-darwin`, so one download covers Intel and Apple Silicon),
drop the committed `MGDMT.exe` out of the staged folder, and then run

```
./desktop/dist/MGDMT.app/Contents/MacOS/mgdmt --selftest
```

`--selftest` is the point of the job. It resolves the app folder exactly as the window does
and checks that `index.html`, `app.css`, `app/`, `engine/` and `packs/` are there. A bundle
that climbs the wrong number of parents serves nothing, and the only symptom is a window that
opens empty — which nobody on this project would ever see. It is also the command to ask a Mac
user for when something looks blank.

If the window cannot find them it no longer says `not found: /index.html` — that page is
replaced by an explanation that prints the folder it looked in, which separates the three causes
without anybody having to ask: the launcher was run **from inside the zip** (Explorer extracts
that one file to `%Temp%\Temp1_<name>.zip\`), the launcher was **moved away** from its folders, or
macOS is running a **quarantined** download from an `AppTranslocation` shadow. A `.zip` in the
resolved path means the first, `AppTranslocation` means the third, anything else means the
second. Every other 404 stays a plain 404, so a missing module still looks like a missing module.

The archive is zipped with `ditto`, never `zip`, so the bundle's symlinks and extended
attributes survive. It ships as a **zip and never a dmg**: the usual dmg invites people to drag
the app into `/Applications`, and that separates `MGDMT.app` from `packs/` — the one mistake
that breaks the design.

|  | Windows | macOS |
|---|---|---|
| launcher | `MGDMT.exe`, beside the folders | `MGDMT.app`, beside the folders |
| unsigned | SmartScreen warning | first launch refused: right-click -> Open, or `xattr -dr com.apple.quarantine MGDMT.app` |
| characters | WebView2 profile | WKWebView store — **not** shared; export and import |

`node dev/publish.mjs --macos <zip>` publishes both. It opens the archive and refuses it unless
its `BUILD.txt` names the build being published, copies it to `MGDMT-macos-bNN.zip` and
`MGDMT-macos.zip`, and adds a `macos` block to `update.json`, so a macOS window is offered the
macOS folder. The install page's macOS paragraphs sit between `<!-- macos:begin -->` markers,
and a publish without `--macos` removes them — the page never advertises a file nobody
uploaded. The README is static on two branches, so a Windows-only publish leaves its macOS
link dead; `publish.mjs` says so out loud rather than pretend.

## What is verified here, and what is not

`serve.rs` is pure and std-only, so it is verified on any machine with a Rust
toolchain:

```bash
cd src-tauri && cargo test          # 9 tests
```

The nine tests are the review-focus list from the plan: a query string on a
relative URL, a path with spaces or non-ASCII, a missing file, three shapes of
`..`, a double-encoded escape, the MIME table, and a real file read.

`tauri.conf.json` is validated against the published schema, so the window URL
form (`goobable://localhost/index.html`), `minWidth`/`minHeight`, `devtools` and
`bundle.targets` are the spellings tauri 2 actually reads:

```bash
curl -sS -o /tmp/tauri-schema.json https://schema.tauri.app/config/2
python3 - <<'EOF'
import json, jsonschema
schema = json.load(open('/tmp/tauri-schema.json'))
jsonschema.Draft7Validator(schema).validate(json.load(open('src-tauri/tauri.conf.json')))
print('valid')
EOF
```

`Cargo.lock` is committed, so the tauri version the operator builds is the one
this was written against (`2.12.x`) rather than whatever is newest that day.

**Not verified without Windows:** `main.rs` (it needs the tauri crate and a
WebView2 build) and everything in the checklist below. Do not claim otherwise.
For the record, the attempt on this Linux box stops in a dependency, not in our
code:

```
The system library `glib-2.0` required by crate `glib-sys` was not found
```

That is the whole reason `cargo test` on `serve.rs` is split out into a std-only
crate with no tauri in it: the part that can be wrong about paths, MIME and 404s
is checked here, and the part that can only be wrong about a window is checked on
Windows.

The staged folder itself is checked by serving it as a plain static directory —
if `stage.mjs` missed a file the app fails to boot, so this is the cheapest proof
that what travels is complete:

```bash
node desktop/stage.mjs
cd desktop/dist && python3 -m http.server 8932 --bind 127.0.0.1
# open http://127.0.0.1:8932/ — Characters screen, the build stamp, the pack counts
```

## Pre-release checklist

Each line is a step; none of them are optional, because each one is a way the
recipient's first day goes wrong.

1. The window opens, titled `Goobable Dungeon Tool`, on the Characters screen.
2. The build stamp at the bottom of the Content block matches `BUILD.txt`.
3. `Ctrl+Shift+I` → Network: the pack YAMLs and manifests are the only requests,
   all `200`, all `http://goobable.localhost` — no CORS, no mixed content, no
   module errors.
4. Open a character: Leveling shows its nodes and the Spellbook shows spells.
   (Proves `fetch` and the whole engine run under the scheme.)
5. Edit one number in `packs/srd-5.2.1/content/feats.yaml`, press **F5** in the
   window: the change appears. (Proves `Cache-Control: no-store`.)
6. Characters → **Export all**: a file lands on disk. If it does not, the shell
   refuses the download handoff → implement Task 4 of the plan
   (`app/screens/transfer-overlay.js`, paste-the-JSON fallback).
7. Close, reopen: the character is still there, and
   `%LOCALAPPDATA%\com.mustroomf.goobable\` exists. (Proves the storage contract
   — this is the line that only a **release** build can prove, because `tauri dev`
   runs at `127.0.0.1:8931` and therefore has a *separate* library.)

## Notes for whoever touches this next

- **`tauri dev` is not the shipping path.** It loads `devUrl`
  (`127.0.0.1:8931`), which is a different origin and a different storage
  directory. The dev loop for the app itself stays `node dev/serve.mjs` + a
  browser; the shell is verified by building a release and double-clicking it.
- **No IPC, no fs plugin, no shell plugin.** The window answers HTTP and nothing
  else, and `capabilities/default.json` grants it `core:default` only. A download
  is handed to the OS by the webview itself.
- **The window is declared in `tauri.conf.json`**, not built in `setup`. Creating
  windows from Rust needs tauri's `unstable` feature; the config needs nothing.
- **`beforeBuildCommand` is deliberately absent.** Tauri runs hooks in a
  working directory that depends on how the project is laid out, and a wrong
  `node desktop/stage.mjs` path fails the build in a way that reads as a broken
  toolchain. The build order above is explicit instead.
- **The staged folder is not the app.** It is a copy for the bundle step and for
  handing over; the running exe always reads its own directory. Re-staging is
  cheap (`node desktop/stage.mjs`), so do it rather than editing `desktop/dist`.


## Icons

Two different things are called "the icon", and only one of them needs a build.

| what | file | changes without a rebuild? |
|---|---|---|
| the browser tab | `assets/brand/icon-{16,32,48,64,128}.png`, linked from `index.html` | yes |
| the window, the taskbar and File Explorer | `src-tauri/icons/icon.ico` + `128x128.png`, listed in `tauri.conf.json → bundle.icon` | **no** |

The `.ico` is compiled **into** `MGDMT.exe` by `tauri_build` at build time. So
editing it in the repo changes nothing about an exe that is already committed:
Windows will keep showing the old mark until you rebuild on Windows and commit
the new binary (which costs ~2.05 MB in `.git`, permanently — see the exe rule
above).

### Regenerating the set

`assets/brand/source.png` is the only artwork under version control: the mark as
it was drawn, white glyph on a flat plate. Everything else is output.

```
python3 dev/gen-brand.py
```

It measures the plate colour from the source rather than assuming it, keys the
glyph to alpha, trims to the glyph's own bounding box, and emits every size plus
a multi-resolution `.ico` (16/24/32/48/64/128/256). Two numbers are worth knowing
because they were chosen by eye at 32 px, which is the size that decides:

- the glyph fills 72% of the tile, and the tile's corners are 22% round;
- below 32 px both change (86% / 16%) — at 16 the mark turns into three grey
  smudges if it keeps the generous margins. Full-bleed small sizes are what every
  OS icon family does.

16 px is still the weakest size: the mark's thin accent stroke and its counter do
not survive it. If that matters, the fix is a hand-drawn two-shape variant for
`icon-16.png`, not a bigger glyph.

### Which exe is the build

While you work there are **three** files called `MGDMT.exe` on disk, and only one
of them is a build:

| path | produced by | committed? |
|---|---|---|
| `src-tauri\target\release\mgdmt.exe` | `cargo build --release` | no |
| `desktop\dist\MGDMT.exe` | `desktop/release.ps1` | no |
| `MGDMT.exe` (repo root) | `desktop/release.ps1` | **yes** — a clone runs this |

The root copy used to be updated by hand, which meant it could sit for weeks as
the *previous* build: a file named like the app, in the place you expect the app,
carrying the old icon. `release.ps1` now writes all three, so after one release
run they cannot disagree. If an icon "refuses to change", settle it before
anything else:

```powershell
Get-ChildItem .\MGDMT.exe, .\desktop\dist\MGDMT.exe, .\src-tauri\target\release\mgdmt.exe |
  Select-Object FullName, Length, LastWriteTime
```

Same length and an old timestamp on the root copy means it is not a build.

### When the cache is the whole problem

Measured, not guessed, after an hour of chasing a "stubborn" icon:

- **A reboot does not clear it.** Windows 11 keeps the icon cache in
  `%LOCALAPPDATA%\Microsoft\Windows\Explorer\iconcache_*.db`, not in the old
  `IconCache.db`, and it survives restarts.
- **Two views can disagree, and that is the diagnostic.** The content peek on a
  Desktop folder is a *thumbnail* render (thumbcache); the icon you see after
  opening the folder is the *file icon* (iconcache, keyed by **path**). New mark
  in the peek and the old one inside the folder means the binary is already
  correct and only the path's cached icon is stale.
- **Overwriting a file keeps its cache entry.** Pasting a rebuilt exe over the
  old one is the operation the cache handles worst: same path, new bytes.

What actually cleared it, in this order:

```bat
ie4uinit.exe -ClearIconCache
taskkill /f /im explorer.exe
del /a "%LOCALAPPDATA%\IconCache.db"
del /a "%LOCALAPPDATA%\Microsoft\Windows\Explorer\iconcache*"
del /a "%LOCALAPPDATA%\Microsoft\Windows\Explorer\thumbcache*"
start explorer.exe
```

Or, without surgery, because the cache is keyed by path: `ren MGDMT.exe a.exe`
then `ren a.exe MGDMT.exe`.

The shortcut that wastes the most time: judging the build by Explorer's file
icon. `ExtractAssociatedIcon` reads the PE resource directly and cannot lie —
but note it must be run in **PowerShell**, not `cmd`; in `cmd` `Add-Type`,
`$env:TEMP` and `[Type]::Method` are all just "not recognized as a program".

### Why the old mark survives a rebuild

The icon reaches Windows by **two routes, rebuilt by two different tools** — and
a mismatch between them is the most useful clue you will get:

| where you see it | comes from | compiled by |
|---|---|---|
| File Explorer, the file's icon | `icons/icon.ico` → PE resource | `tauri_build`, from `build.rs` |
| title bar and taskbar | `icons/128x128.png` → the window's default icon | `generate_context!`, when `main.rs` compiles |

Both facts are in `tauri-build`'s own source, and they disagree about freshness:

- its Windows step picks the **first `.ico` in `bundle.icon`** (else
  `icons/icon.ico`) and compiles it into the resource — but it emits
  `cargo:rerun-if-changed` for the *config files only*, never for the icon, which
  is why replacing an icon used to build nothing at all;
- `generate_context!` inlines the window's default icon, and the crate only
  regenerates that **when the crate recompiles** — its documentation says so in as
  many words. Hence the `include_bytes!` in `main.rs`.

So: Explorer shows the new mark but the title bar shows the old one means the
`.ico` landed and the crate did not recompile. Both old means neither landed.

Four things can hide a new icon, and only the last is the exe:

1. **You are looking at the wrong file** — see the table above. A build is
   `src-tauri\target\release\mgdmt.exe`; the root copy is only a build after
   `release.ps1` has run.
2. **The tree never got the artwork.** A rename of a tracked binary is exactly the
   kind of thing a `git pull` refuses half way through.
3. **Explorer's per-file icon cache.** It will happily show a cached icon for a
   path it has seen before; a *new* filename is usually enough to break it, a
   re-copied file is not.
4. **Cargo built nothing**, because no `.rs` file changed — see `build.rs`, which
   now declares `icons`, `tauri.conf.json` and `capabilities`, and `main.rs`,
   which `include_bytes!`s both icons so replacing them recompiles the crate.

Prove which one it is, in PowerShell, without trusting the shell:

```powershell
# 1. does this checkout have the artwork at all?
git hash-object src-tauri/icons/icon.ico
git rev-parse origin/main:src-tauri/icons/icon.ico      # the two must match

# 2. what is actually inside the binary? reads the PE resource, no cache involved
Add-Type -AssemblyName System.Drawing
[System.Drawing.Icon]::ExtractAssociatedIcon(
  "$PWD\src-tauri\target\release\mgdmt.exe").ToBitmap().Save("$env:TEMP\exe-icon.png")
start $env:TEMP\exe-icon.png
```

If that PNG is the mark, the exe is correct and anything still showing "G." is a
cache — move the file, or reboot, or test on a copy with a different name. If it
is still "G.", the resource is stale and the build did not happen:

```powershell
cd src-tauri
cargo clean -p mgdmt
cargo build --release
```
