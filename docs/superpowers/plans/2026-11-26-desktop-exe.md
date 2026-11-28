# Desktop exe (Tauri shell) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a Windows `.exe` that opens the tool in its own window, serving the loose folder around it, so one person can double-click and get the app and `git pull` to get updates.

**Architecture:** The exe contains no app code. It registers a private URI scheme (`goobable://`, exposed inside WebView2 as `http://goobable.localhost/`) whose handler answers every request by reading a file from the exe's own directory, then opens a window on that scheme's `index.html`. Because the page keeps one origin, module scripts, `fetch` of the 63 pack YAMLs, and `localStorage` behave exactly as they do at `/v59/` today. The app itself changes by ~25 lines, all defensive.

**Tech Stack:** Tauri v2 (Rust 2021, `tauri` crate), WebView2; the existing zero-dependency vanilla HTML/ES-modules app; Node 24 for the staging script and tests (`node --test`, no dependencies).

**Spec:** `docs/superpowers/specs/2026-11-26-desktop-exe-design.md`

## Global Constraints

- **Windows only.** No macOS/Linux bundle, no cross-compilation target in v1.
- **No dependencies in the web app.** `desktop/stage.mjs` and every test use Node's standard library only. No bundler, no transpiler, no `node_modules` in the shipped folder.
- **The staged folder is byte-identical to the dev tree** for these paths: `index.html`, `app.css`, `BUILD.txt`, `app/`, `engine/`, `packs/`, `assets/`.
- **Nothing embedded.** The window URL is always the disk-backed scheme; `frontendDist` exists only because the toolchain demands a directory.
- **Two frozen strings** (changing either orphans every character): `identifier` = `com.mustroomf.goobable`, scheme host = `goobable`.
- **No IPC commands, no general fs plugin, no shell plugin.** Exactly two capabilities: answer HTTP from the folder, hand a browser-initiated download to the OS.
- **`Cache-Control: no-store` on every response** — a `git pull` must show up on the next F5.
- **`BUILD` stamp** in `app/build.js` is bumped for any change that reaches a user (`b55` for this work), together with `BUILD.txt`.
- Rust files carry no `unwrap()` on request handling: a handler panic is a blank window.

## Review Focus

Ordered by how likely each is to bite the one recipient:

1. **A relative URL carrying a query string** — `index.html` loads `app/boot.js?b=b2`. If the handler treats `?b=b2` as part of the filename, the app never boots.
2. **A folder path with spaces or non-ASCII characters** (`C:\Users\李\Desktop\Goobable\`) — a double-decode or a non-UTF-8 assumption turns every request into a 404.
3. **A missing file** — must be a 404 whose body names the path it looked for; an empty 200 shows as a blank screen with nothing to diagnose.
4. **A traversal attempt** (`GET /../../etc/passwd`, `%2e%2e%2f`) — must 404, never resolve outside the app directory.
5. **A stale app after `git pull`** — without `no-store`, updated `app/screens/*.js` keeps serving from the webview cache and the recipient reports "the update did nothing".

---

### Task 1: Stage the shippable folder

**Files:**
- Create: `desktop/stage.mjs`, `desktop/README-dist.txt`
- Test: `tests/stage.test.js`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `stage({ root, out }) -> Promise<{ files: string[], bytes: number }>` — `root` defaults to the repo root, `out` to `<root>/desktop/dist`. Later tasks run it; nothing imports its internals.
- Produces: `SHIPPED` — the exported array of top-level entries, in order: `['index.html', 'app.css', 'BUILD.txt', 'app', 'engine', 'packs', 'assets']`, plus `README.txt` which the script writes from `desktop/README-dist.txt`.

- [ ] **Step 1: Write the failing test**

```js
// tests/stage.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stage, SHIPPED } from '../desktop/stage.mjs'

test('stage: the shipped folder is the app, and only the app', async () => {
  const out = join(await mkdtemp(join(tmpdir(), 'goobable-stage-')), 'dist')
  const { files, bytes } = await stage({ out })

  for (const entry of [...SHIPPED, 'README.txt']) {
    assert.ok(files.some((f) => f === entry || f.startsWith(`${entry}/`)), `${entry} is staged`)
  }
  assert.equal((await stat(join(out, 'index.html'))).isFile(), true)
  assert.ok(bytes > 1_000_000, `the payload is ~1.3 MB, got ${bytes}`)

  // The dev tree must not travel: harnesses, tests, docs, git, scratch.
  for (const forbidden of ['dev', 'tests', 'docs', 'src-tauri', '.git', 'node_modules']) {
    assert.equal(files.some((f) => f === forbidden || f.startsWith(`${forbidden}/`)), false,
      `${forbidden} is not in the shipped folder`)
  }
})

test('stage: README.txt is the dist readme, verbatim', async () => {
  const out = join(await mkdtemp(join(tmpdir(), 'goobable-stage-')), 'dist')
  await stage({ out })
  const shipped = await readFile(join(out, 'README.txt'), 'utf8')
  const source = await readFile(join(import.meta.dirname, '..', 'desktop', 'README-dist.txt'), 'utf8')
  assert.equal(shipped, source)
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/stage.test.js`
Expected: FAIL — `Cannot find module '…/desktop/stage.mjs'`

- [ ] **Step 3: Implement `desktop/stage.mjs`**

Signature as in **Interfaces**. Body: `rm -rf out` (`fs.rm` with `recursive, force`), then `fs.cp(src, dest, { recursive: true })` for each `SHIPPED` entry, then `fs.cp` `desktop/README-dist.txt` → `out/README.txt`, then walk `out` collecting relative POSIX paths and summed byte sizes. Export `SHIPPED` and `stage`. Guard: throw if `out` resolves inside a `SHIPPED` entry or equals `root`. When run as a script (`import.meta.main` equivalent: compare `process.argv[1]`), call `stage()` and print `staged N files, X.X MB -> desktop/dist`.

- [ ] **Step 4: Write `desktop/README-dist.txt`** — plain text, ~25 lines: double-click `Goobable.exe`; `git pull` then F5 to update; the packs are plain YAML in `packs/srd-5.2.1/content/` and can be edited, press F5; if the window shows an error line, the file it names is the one to fix or `git checkout -- packs/`; characters live in the app's own store — Characters screen → Export all for a backup. No markdown.

- [ ] **Step 5: Run the test to verify it passes**

Run: `node --test tests/stage.test.js`
Expected: PASS, 2 tests.

- [ ] **Step 6: Ignore the build output**

Append to `.gitignore`:

```
# the staged desktop folder: produced by `node desktop/stage.mjs`
desktop/dist/
```

- [ ] **Step 7: Commit**

```bash
git add desktop/stage.mjs desktop/README-dist.txt tests/stage.test.js .gitignore
git commit -m "desktop: stage the shippable folder (b55)"
```

---

### Task 2: Survive a bad boot and an awkward download

**Files:**
- Create: `app/shell-keys.js`, `app/failure.js`
- Modify: `app/boot.js`, `app/screens/home.js`, `app/platform.js`
- Test: `tests/shell-keys.test.js`, `tests/failure.test.js`, `tests/download.test.js`

**Interfaces:**
- Produces: `installReloadKey(win = globalThis) -> () => void` — binds `keydown`; reloads on `F5`, and on `Ctrl+R`/`Cmd+R`; returns an uninstall that removes the listener.
- Produces: `renderFailure(host, error) -> host` — clears `host.children`, appends one `<p class="detail__prose">` whose text is `error?.message ?? String(error)`, plus the word `Reload` in a second paragraph telling the user to press F5 after fixing the file.
- Modifies: `downloadText(filename, text)` in `app/platform.js` — appends the anchor to `document.body`, clicks, removes it, and revokes the blob URL inside `setTimeout(…, 1000)`.
- Consumes: `downloadText` is the single download path; `app/screens/home.js`'s `downloadLibrary` calls it instead of building its own anchor.

- [ ] **Step 1: Write the failing tests**

```js
// tests/shell-keys.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { installReloadKey } from '../app/shell-keys.js'

function fakeWindow() {
  const listeners = {}
  let reloads = 0
  return {
    addEventListener: (type, fn) => { (listeners[type] ??= new Set()).add(fn) },
    removeEventListener: (type, fn) => { listeners[type]?.delete(fn) },
    reload: () => { reloads++ },
    fire: (type, event) => { for (const fn of listeners[type] ?? []) fn(event) },
    get reloads() { return reloads },
    get bound() { return Object.values(listeners).reduce((n, s) => n + s.size, 0) },
  }
}

test('shell-keys: F5 reloads the page', () => {
  const win = fakeWindow()
  installReloadKey(win)
  win.fire('keydown', { key: 'F5', ctrlKey: false, metaKey: false, preventDefault() {} })
  assert.equal(win.reloads, 1)
})

test('shell-keys: Ctrl+R and Cmd+R reload; R alone does not', () => {
  const win = fakeWindow()
  installReloadKey(win)
  win.fire('keydown', { key: 'r', ctrlKey: true, preventDefault() {} })
  win.fire('keydown', { key: 'r', metaKey: true, preventDefault() {} })
  win.fire('keydown', { key: 'r', preventDefault() {} })
  assert.equal(win.reloads, 2)
})

test('shell-keys: the returned uninstall removes every listener', () => {
  const win = fakeWindow()
  const off = installReloadKey(win)
  assert.ok(win.bound > 0)
  off()
  assert.equal(win.bound, 0)
})
```

```js
// tests/failure.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Minimal element: enough for renderFailure's clear-and-append.
class El {
  constructor() { this.childNodes = []; this.className = '' }
  append(...kids) { this.childNodes.push(...kids) }
  set textContent(v) { this.childNodes = [v] }
  get textContent() { return this.childNodes.map((c) => c?.textContent ?? c).join(' ') }
}
globalThis.document = {
  createElement: () => new El(),
  createTextNode: (t) => String(t),
}
const { renderFailure } = await import('../app/failure.js')

test('failure: the message is on screen, not a stack', () => {
  const host = new El()
  host.append('Loading…')
  renderFailure(host, new Error("bad dedent in 'srd-5.2.1/content/feats.yaml' at line 12"))
  assert.match(host.textContent, /srd-5\.2\.1\/content\/feats\.yaml/)
  assert.match(host.textContent, /line 12/)
  assert.doesNotMatch(host.textContent, /Loading…/, 'the placeholder is cleared')
  assert.match(host.textContent, /F5/, 'it says how to retry')
})

test('failure: a non-Error still renders', () => {
  const host = new El()
  renderFailure(host, 'pack index.json missing')
  assert.match(host.textContent, /pack index\.json missing/)
})
```

```js
// tests/download.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'

const calls = []
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.parent = null }
  set href(v) { this.attrs.href = v }
  set download(v) { this.attrs.download = v }
  click() { calls.push(['click', this.parent !== null]) }
  remove() { this.parent = null; calls.push(['remove']) }
}
const body = {
  kids: [],
  appendChild(el) { el.parent = body; body.kids.push(el) },
  removeChild(el) { el.parent = null; body.kids = body.kids.filter((k) => k !== el) },
}
globalThis.document = { body, createElement: (tag) => new El(tag) }
globalThis.URL = {
  createObjectURL: () => { calls.push(['create']); return 'blob:x' },
  revokeObjectURL: () => { calls.push(['revoke']) },
}
const { downloadText } = await import('../app/platform.js')

test('download: the anchor is in the document before it is clicked', () => {
  calls.length = 0
  downloadText('goobable.json', '{"a":1}')
  assert.deepEqual(calls.filter((c) => c[0] !== 'create'), [['click', true], ['remove']])
})

test('download: the blob URL is revoked after the click, on a later tick', async () => {
  calls.length = 0
  downloadText('goobable.json', '{"a":1}')
  assert.equal(calls.some((c) => c[0] === 'revoke'), false, 'nothing revoked synchronously')
  await new Promise((resolve) => setTimeout(resolve, 1200))
  assert.deepEqual(calls.at(-1), ['revoke'])
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/shell-keys.test.js tests/failure.test.js tests/download.test.js`
Expected: FAIL — the two new modules do not exist; `download` fails on the missing anchor-in-DOM ordering.

- [ ] **Step 3: Implement `app/shell-keys.js`** — signature per **Interfaces**; call `event.preventDefault()` before reloading, and ignore key events when `event.defaultPrevented` is already true.

- [ ] **Step 4: Implement `app/failure.js`** — signature per **Interfaces**. Keep it to two paragraphs: the message, then `Press F5 to try again.` Nothing else.

- [ ] **Step 5: Fix `downloadText` in `app/platform.js`** — append to `document.body`, click, remove, revoke on a 1 s timer. Change the return value to `undefined` (it has no callers depending on one).

- [ ] **Step 6: Wire both into `app/boot.js` and `home.js`**

`app/boot.js`: import `installReloadKey` and `renderFailure`; call `installReloadKey()` first; wrap the existing mount in `try { … } catch (error) { renderFailure(document.getElementById('app'), error) }`. `app/screens/home.js`: `downloadLibrary` becomes `downloadText(transferFilename(Date.now()), JSON.stringify(payload, null, 2))` plus the existing flash.

- [ ] **Step 7: Run the tests and the whole suite**

Run: `node --test tests/shell-keys.test.js tests/failure.test.js tests/download.test.js && node --test && node dev/verify-features.mjs`
Expected: new tests PASS; **373 + 7 = 380 pass / 0 fail**; `46/46 checks passed`.

- [ ] **Step 8: Prove the failure line by eye**

Run: `printf 'bad: [\n' >> packs/srd-5.2.1/content/feats.yaml` then reload `http://127.0.0.1:8931/v59/` in the headless shell and screenshot: the window must show one line naming `feats.yaml`, not a stack. Then `git checkout -- packs/srd-5.2.1/content/feats.yaml`.

- [ ] **Step 9: Commit**

```bash
git add app/shell-keys.js app/failure.js app/boot.js app/platform.js app/screens/home.js tests/shell-keys.test.js tests/failure.test.js tests/download.test.js
git commit -m "app: reload key, readable boot failure, download that cannot race (b55)"
```

---

### Task 3: The shell

**Files:**
- Create: `src-tauri/Cargo.toml`, `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src-tauri/src/main.rs`, `src-tauri/src/serve.rs`, `src-tauri/icons/icon.ico`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `serve::resolve(app_dir: &Path, uri_path: &str) -> Option<PathBuf>` — pure; `None` means 404. Strips the query string and fragment, percent-decodes once, rejects any component that is `..`, rejects absolute paths, and joins against `app_dir`.
- Produces: `serve::mime_for(path: &Path) -> &'static str` — `html, css, js, mjs, json, yaml, yml, png, svg, woff2, txt`; anything else `application/octet-stream`.
- Produces: `serve::respond(app_dir: &Path, path: &str) -> (u16, &'static str, Vec<u8>)` — `(status, content-type, body)`; 404 body is `not found: <decoded path>` as UTF-8 text.
- Produces: the window — title `Goobable Dungeon Tool`, 1440×900, min 1024×700, URL `goobable://localhost/index.html`, devtools available.

- [ ] **Step 1: Write the failing Rust tests** — in `src-tauri/src/serve.rs`, `#[cfg(test)] mod tests`:

```rust
#[test]
fn strips_query_and_fragment() {
    let dir = Path::new("/app");
    assert_eq!(resolve(dir, "/app/boot.js?b=b2"), Some(dir.join("app/boot.js")));
    assert_eq!(resolve(dir, "/index.html#/c/x"), Some(dir.join("index.html")));
}

#[test]
fn refuses_to_leave_the_app_directory() {
    let dir = Path::new("/app");
    for bad in ["/../etc/passwd", "/%2e%2e%2fetc/passwd", "/app/../../etc/passwd", "/etc/passwd"] {
        assert_eq!(resolve(dir, bad), None, "{bad} must not resolve");
    }
}

#[test]
fn handles_spaces_and_non_ascii() {
    let dir = Path::new("/app");
    assert_eq!(resolve(dir, "/packs/%E6%B5%8B%E8%AF%95.yaml"), Some(dir.join("packs/测试.yaml")));
    assert_eq!(resolve(dir, "/my%20folder/a.css"), Some(dir.join("my folder/a.css")));
}

#[test]
fn mime_covers_what_the_app_ships() {
    assert_eq!(mime_for(Path::new("a/b.js")), "text/javascript; charset=utf-8");
    assert_eq!(mime_for(Path::new("a/b.yaml")), "text/yaml; charset=utf-8");
    assert_eq!(mime_for(Path::new("a/b.png")), "image/png");
    assert_eq!(mime_for(Path::new("a/b.woff2")), "font/woff2");
    assert_eq!(mime_for(Path::new("a/b.bin")), "application/octet-stream");
}

#[test]
fn a_missing_file_is_a_named_404() {
    let (status, ctype, body) = respond(Path::new("/nonexistent-app-dir"), "/packs/index.json");
    assert_eq!(status, 404);
    assert_eq!(ctype, "text/plain; charset=utf-8");
    assert_eq!(String::from_utf8(body).unwrap(), "not found: /packs/index.json");
}
```

- [ ] **Step 2: Run them to verify they fail**

Run (on the Windows builder, or any machine with cargo): `cd src-tauri && cargo test`
Expected: FAIL — `resolve`, `mime_for`, `respond` not defined. *(This VPS has no cargo; the first honest run is on the operator's machine. Do not claim this step passed from here.)*

- [ ] **Step 3: Implement `serve::resolve`, `serve::mime_for`, `serve::respond`**

Percent-decode **once** (`percent_decode` over the path, then reject any resulting component equal to `..` or `ParentDir`), split on `/`, skip empty segments. No `unwrap()` on user input.

- [ ] **Step 4: Write `src-tauri/src/main.rs`** — `tauri::Builder::default().register_asynchronous_uri_scheme_protocol("goobable", move |app, request, responder| { … })`, resolving `app_dir` once at startup from `std::env::current_exe()?.parent()`, spawning a thread per request, replying with `Cache-Control: no-store` and the tuple from `respond`, then `.setup(|app| { WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into())) … .build()?; Ok(()) })`. Enable devtools in release (`tauri` feature `devtools`, window `.devtools(true)`).

- [ ] **Step 5: Write `src-tauri/tauri.conf.json`**

`productName: "Goobable"`, `identifier: "com.mustroomf.goobable"`, `build.devUrl: "http://127.0.0.1:8931"`, `build.frontendDist: "../desktop/dist"`, `build.beforeBuildCommand: "node desktop/stage.mjs"`, one window (`1440×900`, min `1024×700`, title `Goobable Dungeon Tool`), `bundle.targets: ["nsis"]`.

- [ ] **Step 6: Write `src-tauri/Cargo.toml`, `build.rs`, `capabilities/default.json`, and an icon**

`Cargo.toml` depends on `tauri` (v2, features `devtools`) and `serde_json`; `build.rs` runs `tauri_build::build()`; `capabilities/default.json` grants the window nothing beyond `core:default`; `icon.ico` is generated from the existing app glyph at 256 px. Append `src-tauri/target/` to `.gitignore`.

- [ ] **Step 7: Stage, build, and run from the staged folder**

Run, on Windows:
```
node desktop/stage.mjs
cd src-tauri && cargo build --release
copy target\release\goobable.exe ..\desktop\dist\Goobable.exe
..\desktop\dist\Goobable.exe
```
Expected: a window titled `Goobable Dungeon Tool` showing the Characters screen with `build b55` at the bottom of the Content block.

- [ ] **Step 8: Walk the acceptance checklist** *(each line is a step; do not skip any)*

- The Characters screen renders and the build stamp reads `b55`.
- DevTools (`Ctrl+Shift+I`) → Network: **exactly 63 pack YAML requests plus the manifests**, all `200`, all same-origin (`http://goobable.localhost`).
- Console: no CORS, no mixed-content, no module-loading errors.
- Open a character → Leveling shows its nodes; Spellbook shows spells (proves `fetch` and the engine run under the scheme).
- Edit one number in `packs/srd-5.2.1/content/feats.yaml`, press F5 in the window → the change appears (proves `no-store`).
- Characters → Export all → a file lands on disk (proves the download handoff). If nothing lands, stop and see Task 5.
- Close and reopen → the character is still there, and `%LOCALAPPDATA%\com.mustroomf.goobable` exists (proves the storage contract).

- [ ] **Step 9: Commit**

```bash
git add src-tauri .gitignore
git commit -m "desktop: tauri shell that serves the folder it sits in (b55)"
```

---

### Task 4: The download fallback (only if Task 3 Step 8 shows downloads do not land)

**Files:**
- Create: `app/screens/transfer-overlay.js`
- Modify: `app/screens/home.js`
- Test: `tests/transfer-overlay.test.js`

**Interfaces:**
- Produces: `openTransferOverlay(store, { filename, text })` — `store.overlay.open({ title, body })` where `body` holds a `<textarea readonly>` containing `text`, plus a line saying to copy it into a file named `filename`.

- [ ] **Step 1: Write the failing test** — open the overlay with `{ filename: 'goobable-1.json', text: '{"a":1}' }` against a stub `store.overlay.open` and assert the captured `body` contains a textarea whose `value` is the text and that the filename appears.
- [ ] **Step 2: Run it to verify it fails** — `node --test tests/transfer-overlay.test.js` → module not found.
- [ ] **Step 3: Implement `app/screens/transfer-overlay.js`** and have `downloadLibrary` call it when `typeof URL.createObjectURL !== 'function'` **or** when `store.config.shellDownloads === false` (a flag set by hand after the Task 3 finding).
- [ ] **Step 4: Run the tests** — new test PASS, full suite still green.
- [ ] **Step 5: Commit** — `git commit -m "app: transfer by paste when the shell refuses a download (b55)"`

---

### Task 5: Release and the recipient's first five minutes

**Files:**
- Create: `docs/DESKTOP.md`
- Modify: `README.md`, `BUILD.txt`, `app/build.js`, `docs/engine/ROADMAP.md`

**Interfaces:** no code. This task produces the text a stranger follows.

- [ ] **Step 1: Write `docs/DESKTOP.md`** — for the operator: the one-time toolchain install (`winget install --id Rustlang.Rustup`, then `winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools"`), the build command, where the exe lands, the zip command (`Compress-Archive -Path desktop\dist\* -DestinationPath Goobable-0.1.0-win64.zip`), and the checklist from Task 3 Step 8 as a pre-release gate.
- [ ] **Step 2: Add the recipient's section to `README.md`** — clone, drop the exe in, double-click, `git pull` to update, Export all for a backup, and the one-paragraph editing note from spec §6.5 (packs are plain YAML; a pull may conflict if we both touch a file; a broken file shows one error line).
- [ ] **Step 3: Bump the build** — `app/build.js` `BUILD = 'b55 · 2026-11-26'` and add `'desktop-shell'`, `'stage-folder'`, `'boot-failure-line'`, `'download-race'` to `FEATURES`; update `BUILD.txt` with a paragraph naming what shipped.
- [ ] **Step 4: Update `docs/engine/ROADMAP.md`** — status line to `b55`, test count, and a shipped row for the desktop shell.
- [ ] **Step 5: Verify the whole thing still holds**

Run: `node --test && node dev/verify-features.mjs && node dev/dump.js | head -3`
Expected: `380 pass / 0 fail`, `46/46 checks passed`, the pack load report.

- [ ] **Step 6: Commit and publish the release**

```bash
git add docs/DESKTOP.md README.md BUILD.txt app/build.js docs/engine/ROADMAP.md
git commit -m "docs: how to build the exe, and how the recipient lives with it (b55)"
git push origin main
```
Then on GitHub: create tag `desktop-0.1.0`, attach `Goobable-0.1.0-win64.zip`, and paste `docs/DESKTOP.md`'s recipient section into the release notes.

---

## Self-Review

**Spec coverage.** §6.1 shell → Task 3. §6.2 staging → Task 1. §6.3 app changes → Task 2 (and Task 4 for the conditional). §6.4 freshness → Task 3 Step 8 F5 line + the `no-store` constraint. §6.5 editing → Task 5 Step 2 (one paragraph, no code — deliberately). §6.6 distribution → Tasks 1, 5. §6.7 dev loop → untouched by every task. §6.9 storage contract → the frozen strings in Global Constraints and the `%LOCALAPPDATA%` check in Task 3 Step 8.

**Gaps found and fixed.** The spec's "download may not land" risk had no owning task → Task 4. The spec's "verify the shipping storage path with a release build" had no step → Task 3 Step 8's `%LOCALAPPDATA%` line.

**Type consistency.** `stage({ root, out })` returns `{ files, bytes }` in Task 1 and is called with `{ out }` only — defaulting `root` is stated in Task 1's Interfaces. `installReloadKey`, `renderFailure`, `downloadText`, `resolve`, `mime_for`, `respond` each appear once as a definition and once as a caller, spelled identically.

**Review Focus coverage.** (1) query string → `strips_query_and_fragment`; (2) spaces/non-ASCII → `handles_spaces_and_non_ascii`; (3) missing file → `a_missing_file_is_a_named_404`; (4) traversal → `refuses_to_leave_the_app_directory`; (5) staleness → Task 3 Step 8's edit-and-F5 line plus the `no-store` constraint.

**Proportion.** Five tasks, ~380 lines, against a ~300-line spec; most code blocks are tests, which the plan does not want rewritten by hand.
