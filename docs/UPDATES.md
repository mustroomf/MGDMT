# Updates

The app checks a static JSON file for a newer build — the same contract Simple
Mod Framework uses (`updateCheck`): a manifest, a version comparison, a download
link. No API, no token, no telemetry.

The check runs:

- **once on launch**, after the sheet has rendered (never before it);
- **every 6 hours** while the window stays open, so a long session still learns
  about a release;
- **on demand** from the dev screen (`#/dev` → **Updates** → *Check for updates*),
  which shows the result in words — `Up to date (b70)`, `Update b71 available`,
  `Could not check (timeout)`, `No update manifest configured`.

The check only *announces* an update. It never writes to the folder: a user
replaces files with `git pull` (then F5) or by unzipping the archive. That keeps
`packs/` — the part users edit — out of the blast radius.

## The manifest

```json
{
  "build": 69,
  "version": "0.3.0",
  "notes": "b69: inventory prices",
  "url": "https://example.com/mgdmt/MGDMT-b69.zip",
  "sha256": "…"
}
```

Only `build` and `url` are required. `build` is the integer from
`BUILD.txt`/`app/build.js` (`b68` → `68`). `url` must be `http(s)`; it is opened
in the real browser, never fetched into this window.

## Configuring the endpoint

`index.html` carries the endpoint:

```html
<meta name="goobable-update-url" content="https://example.com/mgdmt/update.json">
```

It ships **empty**, which disables the check. That is deliberate: a URL that is
not actually public is worse than no URL, because the app looks broken by
silence. Set it only once the manifest is reachable from a machine that is not
yours.

Requirements for that host:

- **public** — the app has no credentials and never will;
- **https** — the manifest is unsigned, and an attacker who can rewrite it can
  point the Download button at another archive;
- **CORS** — `Access-Control-Allow-Origin: *`, because the app is served from
  its own folder, not from the manifest's origin.

`sha256` is shown in the banner's tooltip so a download can be verified by hand.

To try it without hosting anything: put `update.json` beside `index.html`, set
the meta to `update.json` (a relative path is same-origin, so no CORS), run
`node dev/serve.mjs`, and open <http://127.0.0.1:8931/>. Or open `#/dev` and
press *Check for updates* — the status line reports what happened.

## Publishing a build

```sh
node dev/publish-update.mjs --base https://example.com/mgdmt/ --notes "b69: …" --version 0.3.0
```

It writes `desktop/update/MGDMT-b<build>.zip` (the same file set as
`desktop/stage.mjs`) and `desktop/update/update.json`, with the archive's
SHA-256. Upload both to the `--base` location and bump the build first
(`BUILD.txt` + `app/build.js`) so the numbers agree.

## Behaviour

- no endpoint → nothing happens, and the dev screen says so
- offline, 404, malformed JSON, > 3 s → nothing happens (silent); dev screen
  shows the reason
- remote build ≤ local → nothing happens
- remote build > local → one dismissible strip above the app, with a Download
  link; dismissal is per offered build and lasts the window session

## Testing

`node --test tests/update.test.js` covers parsing, comparison, HTTP failures,
bad URLs, the timeout, and the dev-screen status text. The banner is
deliberately not unit-tested: it is three DOM nodes whose only logic is the
per-build dismissal key.
