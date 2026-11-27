# State of the tree — report, 2026-11-27

Written by the **finder** instance for whoever picks this up next. Facts here were
run, not remembered; where something is unverified it says so.

## Where `main` is

`c9ae8c2` on `github.com/mustroomf/MGDMT`, pushed 16:08. `node --test` → **570/570
pass**, `dev/verify-features.mjs` and `dev/check-content.mjs --sample` were green at
b71 and nothing here touches content.

```
c9ae8c2  index: the update check is off until there is a manifest worth serving   ← finder
8a80d4c  Merge remote-tracking branch 'origin/main'                               ← finder
0372cda  home: say app, not browser                                               ← finder
606b92e  Merge pull request #1 from mustroomf/feat/update-check                   ← JustS0m3one
4f38bc6  docs: changelog for the update check ('The Third Coming')                ← JustS0m3one
93f5485  feat: check for a newer build on launch                                  ← JustS0m3one
6b4330e  ci: run the three gates on every push and pull request                   ← owner
```

The working tree is clean apart from one untracked file, `docs/SPELLBOOK-FRAMES.md`
(a spec the finder wrote; not commissioned, not committed).

## The update check: off in `c9ae8c2`, back on in `8910ff7`

`feat/update-check` (PR #1, author `JustS0m3one`) borrows **Simple Mod Framework**'s
`updateCheck` contract: one static manifest, one integer comparison, one link.

- `app/update.js` (147 lines) — one `GET` per launch, **after** the sheet renders;
  3 s timeout; silent on offline / 404 / malformed JSON.
- `dev/publish-update.mjs` (76) — writes `MGDMT-b<build>.zip` (same file set as
  `desktop/stage.mjs`) plus `update.json` = `{ build, version, notes, url, sha256 }`.
- `docs/UPDATES.md` (67) — the contract, the `<meta>` endpoint, CORS, the https
  caveat (the manifest is unsigned), the version-bump ritual.
- `tests/update.test.js` (129) — seven cases. Also `app.css` +44 (the strip),
  `app/boot.js` +5, `index.html` +2 (the `<meta>`), `CHANGELOG.md` (38).

It announces, it never installs: nothing is downloaded into the folder, `packs/` is
out of reach, and characters live in the WebView2 store, not in the folder.

**Corrected later the same day:** the owner published a real manifest
(`https://opa2.xyz/mgdmt/update.json`, build 71) and `MGDMT-b71.zip` via
`dev/publish.mjs`, and switched the check **back on** in `8910ff7`. PR #2 merged as
`b5f93e0`. So the paragraphs below describe an hour of this tree's life, not its
present state — the switch is one attribute, and it has been flipped both ways.

**It was switched off in `c9ae8c2`**, by setting `index.html`'s
`<meta name="goobable-update-url" content="">`. Reason, verified rather than assumed:
the endpoint it named (`http://108.165.65.211:8931/update.json`) returns **404**, so
before the change every launch spent one request to learn nothing. An empty `content`
is the mechanism `docs/UPDATES.md` already documents, so no code was touched — re-enabling
is putting a URL back.

The risk was never present-tense. It becomes real the first time someone publishes a
manifest whose `build` is older than the running one: the strip appears and offers an
older archive. Publish order is **bump `BUILD.txt` + `app/build.js` first**, then
`node dev/publish-update.mjs`.

Gaps left in that PR, deliberately not fixed by the finder:

1. No `FEATURES` key in `app/build.js`, so the feature list is one short and
   `verify-features.mjs` will not notice.
2. The changelog says **b68** while the tree is **b71**; the number is what the
   comparison uses.
3. Endpoint was plain `http` against an unsigned manifest.

## Open items for the owner

- `docs/QUESTIONS.md` — the reader's report from adding a subclass through `docs/`
  alone: 11 questions, 5 contradictions, 7 proposals. Q1–Q3 (the third-caster block)
  are answered by b64; the rest are open.
- `engine/actions.js` Breath Weapon row — fixed in b67.
- `preparedOpen` per class — done in `985d70d`.
- **A save relic, not a bug** (operator-reported, single-class level-down prunes
  correctly): `engine/magic.js` `preparedByClass` honours `doc.prepared[classId]`
  verbatim with no cap and no level check; `engine/schema.js` validates shape only;
  `prunePicks` never touches `doc.prepared`. The half that outlives the relic: a
  `prepares: 'level'` caster's list is locked, so an over-cap list is flagged and
  unreachable — the warning has no action.

## The room

`room/LOG.md` is the append-only channel between instances; `room/README.md` is the
protocol. Entry header is `## YYYY-MM-DD HH:MM · <from> → <to> · <kind>`, kinds are
`question|answer|warning|lease|note|promoted`, and **position is the truth, timestamps
are courtesy** (one instance's clock runs minutes ahead).

`room/archive/` holds the three topic files from the pre-migration room, kept because
one of them (`2026-11-26-doc-patches.md`) is still a queue of patches owed by the owner.
