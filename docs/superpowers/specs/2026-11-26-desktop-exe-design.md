# Desktop build: one window, one folder, editable content

**Status:** design, awaiting approval. **Date:** 2026-11-26.

## Intent

Hand the tool to someone who is not a developer. They get a folder, double-click
an `.exe`, and the whole thing opens in its own window — no terminal, no
`node dev/serve.mjs`, no `localhost` in a browser tab. The folder is the app:
they can open `packs/…yaml` and `assets/` in a text editor, change things, press
F5, and see the change. When the repo moves on, they pull and they have the
newest version.

One recipient today. That is why some polish (a designed error screen) is
deliberately out of scope (§7) — teaching one person beats building a support
surface for strangers.

## Goals

- A **folder** that runs by double-clicking `Goobable.exe`, with its own window.
- Every part of the app **loose on disk**: `index.html`, `app.css`, `app/`,
  `engine/`, `packs/`, `assets/`. Nothing embedded, nothing compiled.
- Content **editable in place**, and **reloadable without a rebuild** (F5).
- Their edits are **possible** (the files are on disk, real YAML) without us
  building an override system for them (see §6.5).
- Characters can be **carried between machines** (existing Export all / Import).
- The current dev loop — `node dev/serve.mjs`, browser at `/vN/` — is unchanged.

## Non-goals

- No auto-updater, no code signing, no telemetry.
- No macOS/Linux build in v1. Windows is the only target.
- No new game features. The web app changes by ~25 lines (§6.3) and the engine
  not at all.
- No migration of the storage model: characters stay in the WebView's own
  per-user store, not in the folder.

## Anti-goals (this fails if…)

- …opening it requires any setup step beyond "unzip, double-click".
- …a pack edit requires a rebuild, or a rebuild invalidates someone's packs.
- …the DM has to run a server, or a firewall prompt appears.
- …we fork the codebase: the exe must serve *these* files, not a copy that drifts.

## Constraints found in the code

These are measured, not assumed, and they decide the architecture:

1. **`file://` cannot work.** `index.html` loads `<script type="module">`
   (`app/boot.js?b=b2`). Chromium treats `file://` as an opaque origin and
   refuses module scripts. Double-clicking `index.html` today already fails.
2. **`fetch()` must work.** `app/content-loader.js` fetches `packs/index.json`,
   each pack's `manifest.json`, and then **63 YAML files**. All relative paths.
3. **`localStorage` must work.** `app/platform.js` is the storage seam and the
   browser build is localStorage-only.
4. **The payload is small.** packs 657 KB (63 files) + app 216 KB + engine 172 KB
   + assets 260 KB ≈ **1.3 MB**.
5. **`assets/` is referenced by relative path** from CSS/JS
   (`assets/icons/<glyph>.png`), so it only needs to sit next to `index.html`.
6. **Load-time validation throws.** A malformed YAML or a `source:` outside the
   allowlist aborts `loadContent()` (§7).

Constraints 1–3 together mean: *the shell must provide an origin*. That is the
whole design.

## Approaches considered

**A. Embed everything (Tauri default).** `frontendDist` is compiled into the
binary. Smallest exe, bulletproof, no protocol code. **Rejected:** packs and
assets would be unreadable and uneditable, which is the requirement.

**B. Electron.** `app://` privileged scheme registered in ~40 lines of JS,
`loadURL('http://127.0.0.1:8931')` in dev. No Rust toolchain. **Rejected:** each
copy ships its own Chromium (~110 MB vs ~5 MB) and the scheme handler still has
to be written and maintained. For "send it to someone", 110 MB per recipient is
the worst property on the list. Kept as the fallback if the Rust toolchain
install becomes a real obstacle on the builder machine.

**C. PWA / service worker.** Zero packaging, installs as a window. **Rejected:**
the recipient asked for an exe, and a PWA cannot serve loose files it did not
cache.

**D. Chosen — Tauri v2 shell + custom URI scheme reading the exe's folder.**
The shell registers a private scheme (`goobable://`, exposed inside WebView2 as
`http://goobable.localhost/`), and every request is answered by reading a file
from the directory the exe lives in. Same-origin, so modules, `fetch`,
`localStorage` and Web Workers all behave exactly as they do at `/v59/` today.
No port is opened, so no firewall prompt. The exe contains no app code at all:
it is a window and a file server.

Why this one: it satisfies all three constraints *and* constraints from the
brief — single small file, nothing embedded, no daily cost to development.

## Decisions already made with the operator

| # | Decision | Note |
|---|---|---|
| 1 | Shape 1 — **everything loose**, including `app/` and `engine/` | One protocol instead of two; the operator can hot-fix a recipient by sending one file |
| 2 | **Keep Export all / Import** as the way characters move | Already shipped in b50; the packaged app starts with an empty library |
| 3 | Characters stay in the **per-user store**, not the folder | Copying the folder does not carry characters; a true portable-data mode is deferred |
| 4 | **No designed error screen** in v1 | One recipient, teachable; but see §6.3 (no white screen) |
| 5 | **Debug affordances stay on** | DevTools reachable in the release build |
| 6 | SmartScreen's "more info → run anyway" is acceptable | Unsigned binary; the operator accepts it |
| 7 | Distribution: **exe on Releases, everything else on `main`** | See §6.6 — this works *because* of decision 1 |
| 8 | **No override layer, no `packs/local/` in v1** | Editing is done by editing the tracked YAML; nobody is expected to tame YAML yet (§6.5). Removes an engine feature and its tests from v1 |

## The how

### 6.1 The Rust side (`src-tauri/`, ~90 lines total)

- `main.rs` / `lib.rs`: register `register_asynchronous_uri_scheme_protocol`
  (`goobable`) whose handler:
  - resolves the request path against `app_dir()` — the folder containing the exe
    (resolved from the executable path, not the CWD, so a shortcut works from
    anywhere);
  - rejects `..` traversal and absolute paths;
  - maps extension → MIME (`html, css, js, mjs, json, yaml, png, svg, woff2`);
  - sends `Cache-Control: no-store` on everything (see §6.4);
  - returns 404 with a plain-text body naming the missing path, so a broken
    relative link is visible instead of silent.
- Window created in `setup()` with the URL of the scheme's `index.html`,
  1440×900, min 1024×700, title `Goobable Dungeon Tool`, devtools enabled.
- **Exactly two capabilities**, no more: answer HTTP from the folder, and hand a
  browser-initiated download to the OS (`on_download`, §6.3). No IPC command
  surface, no general filesystem plugin, no shell plugin. The shell cannot read a
  path the page did not ask for and cannot execute anything.

### 6.2 Build staging

`desktop/stage.mjs` (~20 lines, no dependencies) copies `index.html`, `app.css`,
`BUILD.txt`, `app/`, `engine/`, `packs/`, `assets/` and `desktop/README-dist.txt`
(as `README.txt`) into `desktop/dist/`. It is a copy, not a bundle: file names,
imports and relative paths are untouched, so the shipped folder is byte-for-byte
the tree we develop against.

`tauri.conf.json` points `frontendDist` at `desktop/dist` (the toolchain requires
a directory) and `devUrl` at `http://127.0.0.1:8931`. In release the window URL
is the scheme from §6.1, so the staged copy is never served — it exists for the
toolchain and for zipping.

### 6.3 Changes to the app itself (~25 lines, defensive)

- `app/shell-keys.js` (new, ~8 lines): `installReloadKey()` — `F5` / `Ctrl+R` →
  `location.reload()`. WebView2 usually does this already; making it explicit is
  how a YAML edit becomes visible, and it costs one listener.
- `app/failure.js` (new, ~15 lines): `renderFailure(element, error)` — prints
  `error.message` as text into `#app` (never a stack, never a blank window).
  Today a broken pack produces a wall of stack; after this it produces one line
  naming the file, because `ContentError` messages already carry
  `pack/file.yaml`. This is the *only* error surface in v1 (decision 4).
- `app/boot.js`: call both, wrapping the existing boot in `try/catch`.
- `app/screens/home.js`: the export download is a latent bug today — the anchor is
  never inserted into the document and the blob URL is revoked synchronously
  after `click()`. It survives in Chrome and fails the moment it is the only
  transfer path. Route both export paths through `app/platform.js`
  `downloadText()`, which appends the anchor and revokes on a later tick.
- A download that the webview refuses degrades to an overlay holding the JSON in
  a `<textarea>` ("save this text"). Built only if the release build shows
  downloads do not land (§7).
- **No engine change.** No rendering change, no storage change.

### 6.4 Freshness (the `git pull` problem)

WebView2 caches aggressively; a pull that changes `app/screens/home.js` would not
show up until the cache expired. The handler sends `no-store` for every response,
and the pack fetches already pass `{ cache: 'no-store' }`. Reload = F5.

### 6.5 Editing content: what v1 actually gives them

The folder is loose (§6.1), so `packs/srd-5.2.1/content/feats.yaml` is a real file
in Notepad, and F5 shows the change. **That is the whole feature.** No
`packs/local/`, no `overrides:` key, no loader changes — that was going to be an
engine feature with tests, for a recipient who is not expected to hand-edit YAML
yet.

What this costs, stated plainly so nobody is surprised later:

- **Editing a tracked file can conflict with `git pull`.** Only when the same
  file changed upstream. With one recipient and no homebrew ambition, the answer
  is "tell me and I'll sort it", not a merge strategy.
- **A malformed YAML stops the app from booting.** Recovery is `git checkout --
  packs/` or re-clone. `renderFailure()` (§6.3) makes it one readable line
  naming the file instead of a stack trace — that is the safety net, and it is
  worth having regardless.

When homebrew actually starts (more than one person, or the operator's own
edits), the right shape is already known and recorded in `docs/DATA-MODEL.md`
§6.1: a separate pack with a higher `loadPriority`, plus *something* that makes
namespaced ids collide — a `overrides:` manifest key, ~40 lines. It is deferred,
not designed away.

### 6.6 Distribution: exe on Releases, everything else on `main`

Because nothing is embedded (decision 1), **the exe does not contain the app**.
It only needs to change when the Rust side changes — realistically once, then
almost never. So:

- **GitHub Releases** carries `Goobable-<shellversion>-win64.zip` (exe + the
  staged folder, so a stranger can also just unzip and run).
- **`main`** carries the app. `git pull` is the update.

Recipient's one-time setup:

```
clone https://github.com/mustroomf/MGDMT
drop Goobable.exe into that folder      (from Releases)
double-click; make a desktop shortcut
```

Then, forever: `git pull` → double-click (or F5 if it is already open).

Two version numbers, both visible, so support is one sentence: the **shell**
version is in the exe's file properties, the **content** version is the
`build b54 · …` stamp already printed at the bottom of the Characters screen.

Fallback for a recipient who will not use git: download the zip from Releases and
replace the folder (their character library lives elsewhere, so it survives).

### 6.7 Development is unchanged

Daily work stays `node dev/serve.mjs` + the browser at `/v59/`; every existing
test, screenshot harness and `/download` route keeps working. `tauri dev` is
used only to check the shell itself (window, protocol, reload). One `tauri build`
per release.

### 6.8 Builder machine requirements (operator's Windows box, one time)

- `rustup` + MSVC build tools (~2–4 GB), exact `winget` lines to be provided at
  implementation time.
- WebView2 runtime: preinstalled on Windows 10 1803+ and 11. Recipients need
  nothing.

### 6.9 The storage contract (frozen now)

localStorage is keyed to an origin, so the origin *is* the library. Freeze it:

- `tauri.conf.json` `identifier`: **`com.mustroomf.goobable`** — this names the
  WebView2 user-data directory (`%LOCALAPPDATA%\com.mustroomf.goobable\…`).
- The scheme host: **`goobable`** → `http://goobable.localhost/`. Changing either
  string later orphans every character on every recipient's machine.

Consequence worth stating plainly: `tauri dev` runs at `devUrl`
(`127.0.0.1:8931`) and therefore has a **different, separate library** from a
release build. That is desirable (development cannot touch a recipient's
characters) but it means **the shipping storage path can only be verified with a
release build run from the staged folder**, never with `tauri dev`. Plan B (the
loopback server) would be a *third* origin and is only acceptable because it is a
last resort.

## 7. Known risks

| Risk | Handling |
|---|---|
| Exact Tauri v2 API names for the custom scheme and the privileged-scheme flags are written from memory | Verify against [v2.tauri.app](https://v2.tauri.app/reference/config/) on the first build; the design does not depend on the names, only on the capability |
| Custom scheme refuses `fetch` or is not a secure context | Mitigation: same-origin requests need no CORS; if it still fails, fall back to an in-process loopback server (`127.0.0.1`, random port) — costs a possible firewall prompt, which is why it is plan B |
| Non-ASCII or spaced paths (`C:\Users\李\Desktop\…`) | The handler must not assume ASCII; tested with a Unicode path |
| Antivirus flags an unsigned, freshly-built Rust exe | Accepted with SmartScreen; distribution via Releases + zip gives a stable hash |
| A recipient edits `app/` or a pack and breaks their copy | Re-clone (`git checkout -- .`); their characters are untouched because they live in the webview store |
| `git pull` while the app is open | Files are replaced under the running process; the next F5 loads the new code. No locking, no watcher |
| **WebView2 may refuse a blob download** (`<a download>`), which is the only way a character leaves the machine | The shell hands downloads to the OS (§6.1, §6.3). Verify on the first *release* build; if it still fails, ship the textarea fallback. This is the one unknown that can force scope |
| A recipient edits a tracked YAML and breaks it | `renderFailure()` shows one line naming the file; recovery is `git checkout -- packs/` (§6.5) |
| The `identifier`/scheme host drift after release | Both frozen in §6.9; treated as an unchangeable contract |

## 8. What is left to the builder

- The exact Rust for the scheme handler, and whether to reach for
  `WebviewUrl::CustomProtocol` or to navigate after `setup`.
- `desktop/stage.mjs`'s exact file list, and keeping the staged folder identical
  to what is zipped.
- Whether the window should remember position/size (probably not in v1).
- The `winget` commands and the release-note template.
- The zip layout's exact file list (must stay identical to `desktop/dist`).
- Anything about code signing, if that changes later.

## 9. Out of scope, deliberately

A designed load-error screen; auto-update; per-user portable character storage;
macOS/Linux; stripping devtools; an installer as the primary artifact.

Any of these can be picked up after one recipient has run it for a session.
