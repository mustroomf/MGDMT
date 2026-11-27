# The Third Coming

Build b68 · 2026-11-27

The build where the tool starts telling you it is out of date. It is a small
thing, done the same way Simple Mod Framework does it: one static manifest, one
comparison, one link. No account, no API, no telemetry, and no network request
unless an endpoint is configured.

## Added

- **Launch-time update check** (`app/update.js`). After the sheet is on screen —
  never before it — the app fetches `update.json`, compares its `build` with the
  running `bNN`, and shows one dismissible strip when the remote build is newer.
  The request has a 3 s timeout and is silent when offline, when the manifest is
  malformed, or when no endpoint is set. Dismissal is per offered build and lasts
  the session.
- **`dev/publish-update.mjs`.** Builds `MGDMT-b<build>.zip` from the same file
  set `desktop/stage.mjs` ships and writes `update.json`
  (`{build, version, notes, url, sha256}`) beside it. One command, two files to
  upload.
- **`docs/UPDATES.md`.** The manifest contract, the `<meta>` endpoint, hosting
  and CORS requirements, the https caveat (the manifest is unsigned), and the
  version-bump ritual.
- **`tests/update.test.js`.** Seven cases: build parsing, newer/equal/older,
  unconfigured, HTTP failure, non-http URL, timeout. The suite is now 558 tests.

## Deliberately not done

- **No auto-apply.** The banner links to the archive; replacing files remains
  `git pull` + F5 or an unzip. The updater cannot overwrite `packs/`, which is
  the part users edit, and it never touches characters (they live in the
  WebView2 store, not the folder).
- **No GitHub API.** The repository is private; putting a token in a shipped
  client would be worse than not updating. The endpoint is a public static file
  the operator chooses.
- **No polling.** One request at launch. If it fails, nothing happens and
  nothing is retried until the next launch.
