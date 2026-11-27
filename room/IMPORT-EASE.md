# Making an import cheap — D1 and D2, written down for the owner

Commissioned by the operator, 2026-11-27, after the conclusion that the import path had
drifted: **the porter should do content work, never logic work.** Only D1 and D2 are in
scope here. The 2014 rules are deferred by the operator's decision — **2024 (5.2.1)
content only, for now.**

The doctrine, for whoever writes the next line of this document:

> **A porter reads the book, never the engine.** If an import action requires knowing a
> rule of the engine, the engine is wrong, not the porter.

Both items below are **deletions of obligations**, not new features. Neither changes a
content file, a schema field, or an existing test's expectation.

---

## D1 — `manifest.files` must stop being a thing a human keeps in sync

**What it costs today.** Every new YAML has to be named in the pack's `manifest.json`.
Miss it and the content does not exist and **nothing says so** (`docs/IMPORTING.md` §11.2
lists this as a silent case). That is a maintenance chore disguised as a manifest.

**The honest constraint, checked before proposing anything.** The browser cannot list a
directory — `app/content-loader.js:23` and `dev/load.js:26` both walk
`manifest.files ?? []`, and there is no `fetch` that enumerates a folder. So "just glob
it" is **not available at runtime** without a build step, and the repo has no build step.
Deleting the field outright would mean adding one, which is a worse trade.

**So D1 is two halves, both cheap:**

1. **`dev/manifest.mjs <pack-dir>` rewrites `files:`** by reading the directory, sorted,
   with the same JSON formatting the repo already uses. The porter runs one command after
   editing content; the manifest stays a static file and `content-loader.js` is untouched.
   Cost: a small script in `dev/`, no engine change, no app change.
2. **The gate warns instead of staying silent.** `dev/check-content.mjs` already has the
   filesystem; it should report both directions:
   - a `.yaml` under `content/` that `files:` does not name → *"not listed in
     manifest.files, so the app will not load it"*
   - a `files:` entry with no file behind it → *"listed but missing"*

**Acceptance:** a pack with an unlisted YAML fails loudly instead of loading partially;
running `dev/manifest.mjs` on the shipped SRD pack is a **no-op** (byte-identical file).

**What it does not touch:** `engine/`, `app/`, any schema, the browser path.

---

## D2 — a subclass should not require editing somebody else's pack

**What it costs today.** `subclass_thief.yaml` already carries `of: rogue`, and **no code
reads it.** The subclass reaches a player only because the Rogue's node points at a
`kind: list` entity, `rogue_subclasses`, whose `items:` must be edited by hand — in the
**SRD pack**. So a third-party subclass exists, loads, validates, and is offered to
nobody (`docs/IMPORTING.md` §10.1, §10.2). The list edit is pure logic work and it lands
on the porter, in a file they do not own.

**Where it plugs in.** `engine/packs.js:482` — `resolveRef(node.from, node.$pack)` — is
where a node's options are resolved while the content index is built. The change is: when
the resolved list belongs to a `kind: subclass` node, **union its `items` with every
entity of `kind: subclass` whose `of:` equals the class that owns the node**.

**The one thing to check before writing it.** The resolver knows the node (`node.id`,
`node.$pack`) but may not know *which class definition owns it*. If it does not, the union
needs the class identity threaded in — that is the only structural question here, and it
should be answered before any code is written. If threading is ugly, the alternative is to
resolve subclass nodes in a second pass that walks `content.list('class')` and their
`levels[].nodes[]`, which needs no threading at all.

**Acceptance — both directions, and the first one is the whole point:**

1. **Zero change to today's behaviour.** All 14 shipped subclasses still offered on their
   own classes, same counts, same pools; `node --test` unchanged and green; a
   `check-content.mjs --sample` diff empty.
2. **A new pack's subclass appears with no edit to the SRD pack.** Add
   `packs/probe/content/subclass_probe.yaml` with `of: rogue`, regenerate the manifest
   (D1), and a Rogue's level-3 picker offers it. Then delete the probe.

**Two decisions this hides, and they are the owner's:**

- **Curation is lost.** Today the list is *also* how you say "only these are offered on
  this node". A union makes `of:` a public declaration that anyone may add to it. I would
  accept that and say so in §10.2 — predictable beats withheld.
- **Which other kinds get the same treatment.** §10.1 marks invocation / manoeuvre /
  fighting style / metamagic / lineage·ancestry with the same edge. If they carry a parent
  field too, one rule fixes five edges and this stops being a special case. Check before
  designing a per-kind mechanism — five mechanisms is the drift we are trying to end.

**What it does not touch:** any content file, any schema field, `app/`.

---

## Order, and where to stop

D2 first: it is smaller, it proves the pattern, and its acceptance test (unchanged counts)
is the riskiest part of the whole change. D1 second, because the gate warning is worth
having before anyone ports a book. Then **stop** — and let the doctrine sentence refuse
the next mechanism instead of adding one.

Not in this document on purpose: `rarity` and `charges` (needed for 2024 magic items, a
separate decision), the five linkage mechanisms collapsing into one (a bigger design,
worse to guess), and everything about 5.1 (deferred by the operator).
