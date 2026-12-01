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

One release ships two folders, so the manifest may carry the second as an addition:

```json
{
  "build": 94,
  "url": "https://example.com/mgdmt/MGDMT-b94.zip",
  "sha256": "…",
  "macos": { "url": "https://example.com/mgdmt/MGDMT-macos-b94.zip", "sha256": "…" }
}
```

`url` stays the default archive (Windows) and is what a client written before `macos`
existed keeps using; a Windows window ignores the extra key entirely. `pickDownload()`
in `app/update.js` takes `macos` only when the user agent says `Macintosh` **and** the
alternate url passes the same https rule — a broken or insecure entry falls back to the
default rather than offering a link nobody can verify. `osName()` is the whole platform
detection: WebView2 says `Windows NT`, WKWebView says `Macintosh`.

## The endpoint (live)

`index.html` carries it:

```html
<meta name="goobable-update-url" content="https://opa2.xyz/mgdmt/update.json">
```

Served by the `opa2.xyz` site in `/etc/caddy/Caddyfile` — the one host with a real
Let's Encrypt certificate, which the client insists on:

```caddyfile
route /mgdmt* {
	header Access-Control-Allow-Origin "*"
	header Access-Control-Allow-Methods "GET, HEAD, OPTIONS"
	uri strip_prefix /mgdmt
	root * /srv/mgdmt
	file_server
}
```

Public and unauthenticated, unlike the sibling `/dl*` route, because the app has no
credentials and never will; `/srv/mgdmt` therefore holds nothing but the archive and
the manifest. `admin off` is set globally, so a Caddyfile edit needs
`caddy validate --config /etc/caddy/Caddyfile` then `systemctl restart caddy` — there
is no admin API to reload through.

### Publishing

```sh
node dev/publish.mjs            # stage -> zip -> manifest, into /srv/mgdmt
node dev/publish.mjs --out DIR  # somewhere else
```

It stages `desktop/dist`, zips it to `MGDMT-bNN.zip`, hashes it, and rewrites
`update.json` with the build number from `app/build.js` and the first sentence of the
newest `BUILD.txt` entry. Nothing restarts: the folder is served statically, so a
published build is live the moment the files land.

It also writes `index.html` — the install page — by copying `desktop/install-page.html`
and rewriting the archive name in it to this build. The page is the one place a human
reads a filename, and the served page therefore cannot disagree with the manifest about
which build is current. Edit the page in `desktop/`, never in `/srv/mgdmt`; the copy
there is generated.

Verify from outside the machine before believing it:

```sh
curl -sS https://opa2.xyz/mgdmt/update.json | head
```

An empty `content=""` disables the check entirely. That is deliberate: a URL that is
not actually public is worse than no URL, because the app looks broken by
silence.

Requirements for that host:

- **public** — the app has no credentials and never will;
- **https** — enforced in code, not just advised. An unsigned `http` manifest is
  trivially spoofed, and a page on a secure origin cannot fetch it anyway
  (mixed content). The client refuses a non-TLS manifest before making any
  request, and also refuses an `http` archive URL inside the manifest.
  Loopback (`localhost`, `127.0.0.1`, `::1`) is the one exception, for local
  testing;
- **CORS** — `Access-Control-Allow-Origin: *`, because the app is served from
  its own folder, not from the manifest's origin.

Free TLS is easy: Cloudflare Pages and Netlify both issue certificates
automatically, and either can serve `update.json` + the zip from a static
folder. A VPS works too with Caddy or `certbot` in front of the port — but never
expose the plain `http` port as the update endpoint.

`sha256` is shown in the banner's tooltip so a download can be verified by hand.

To try it without hosting anything: put `update.json` beside `index.html`, set
the meta to `update.json` (a relative path is same-origin, so no CORS), run
`node dev/serve.mjs`, and open <http://127.0.0.1:8931/>. Loopback http is
accepted for exactly this; any other http is refused with *"insecure (https
required)"*. Or open `#/dev` and press *Check for updates* — the status line
reports what happened.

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
- `http` manifest (not loopback) → refused before any request; dev screen says
  *insecure (https required)*
- offline, 404, malformed JSON, > 3 s → nothing happens (silent); dev screen
  shows the reason
- remote build ≤ local → nothing happens
- remote build > local → one dismissible strip above the app, with a Download
  link; dismissal is per offered build and lasts the window session

## Testing

`node --test tests/update.test.js` covers parsing, comparison, HTTP failures,
https enforcement, bad URLs, the timeout, and the dev-screen status text. The
banner is deliberately not unit-tested: it is three DOM nodes whose only logic
is the per-build dismissal key.

---

## The private pack channel (a pack that cannot ship in the repo)

Some packs are licensed material that is not ours to publish, and they still have to reach the
people who own the book. They go out on the same host through a **second, password-protected**
path — never through the update channel, which the app reads by itself.

| | |
|---|---|
| URL | `https://opa2.xyz/mgdmt/pack/<slug>.zip` (directory listing at `/mgdmt/pack/`) |
| auth | HTTP basic, user `goobable`; the hash lives in the Caddyfile, the plaintext in `/root/.mgdmt-pack-password` |
| files | `/srv/mgdmt-private/` — deliberately **outside** `/srv/mgdmt`, which `/mgdmt*` serves without auth |
| publish | `node dev/publish-private-pack.mjs <pack-dir> --slug name` |

Three properties worth keeping:

- **The route is ordered before `/mgdmt*`.** Caddy evaluates `route` blocks in order, and
  `/mgdmt*` strips the prefix and serves `/srv/mgdmt`; a private block placed after it would be
  shadowed and the files would be public. That ordering is the whole security property.
- **The publisher loads the pack first.** A file missing from `manifest.files`, a dangling `ref`,
  a bad `rarity` — all refused before anything is uploaded, because the person who downloads it
  cannot debug it.
- **The archive holds one directory named after `manifest.id`**, not the URL slug: the loader
  requires `id` to equal the directory name, so a prettier filename would ship a pack the app
  silently ignores. The recipient unzips it into `packs/` and presses F5.

Rotating the password: generate a new one, `caddy hash-password --plaintext '<new>'`, replace the
line inside the `basic_auth` block, `caddy validate --config /etc/caddy/Caddyfile`, then
`systemctl restart caddy` (the admin API is off, so a reload has to go through systemd). Every
link issued under the old password stops working at that moment, which is the only revocation
this channel has — there are no per-user credentials.
