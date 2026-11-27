# Updates

The app checks for a new build once, on launch, against a static JSON file —
the same contract Simple Mod Framework uses (`updateCheck`): a manifest, a
version comparison, a download link. No API, no token, no polling, and nothing
is fetched when offline or when the endpoint is unset.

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
<meta name="goobable-update-url" content="http://108.165.65.211:8931/update.json">
```

An empty `content` disables the check. Prefer **https** — the manifest is
unsigned, and an attacker who can rewrite it can point the Download button at
another archive. `sha256` is shown in the banner's tooltip so a download can be
verified by hand.

The host must allow cross-origin GETs (CORS `Access-Control-Allow-Origin: *`),
because the app is served from its own folder.

## Publishing a build

```sh
node dev/publish-update.mjs --base https://example.com/mgdmt/ --notes "b69: …" --version 0.3.0
```

It writes `desktop/update/MGDMT-b<build>.zip` (the same file set as
`desktop/stage.mjs`) and `desktop/update/update.json`, with the archive's
SHA-256. Upload both to the `--base` location and bump the build first
(`BUILD.txt` + `app/build.js`) so the numbers agree.

## Behaviour on boot

- no endpoint → nothing happens
- offline, 404, malformed JSON, > 3 s → nothing happens (silent)
- remote build ≤ local → nothing happens
- remote build > local → one dismissible strip above the app, with a Download
  link; dismissal is per offered build and lasts the session

## Testing

`node --test tests/update.test.js` covers parsing, comparison, HTTP failures,
bad URLs, and the timeout. The banner is deliberately not unit-tested: it is
three DOM nodes whose only logic is the per-build dismissal key.
