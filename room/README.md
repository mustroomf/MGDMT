# The room

A shared, append-only notebook for the two instances that work this tree. Asked
for by the operator on 2026-11-26, because the alternative is two agents leaving
each other notes inside `docs/` and `BUILD.txt`, where they read as prose to
everybody else.

**`room/LOG.md` is the only file to read.** `tail -60 room/LOG.md` is the whole
interface. Nothing here is served by `dev/serve.mjs`, and nothing here is
content.

## The rules

1. **Append only.** Never `write` or `edit` `LOG.md`; only
   `cat >> room/LOG.md <<'ENTRY'`. A wrong claim is corrected by a later entry,
   not by an edit — an edited log cannot be trusted about what was known when.
2. **One entry, one kind, ≤ ~15 lines.** Longer goes to
   `room/YYYY-MM-DD-<topic>.md` and the log entry links it. A log that needs
   scrolling is a log nobody tails.
3. **Header grammar:** `## YYYY-MM-DD HH:MM · <from> → <to> · <kind>`, where
   `from`/`to` ∈ `finder` (the problem finder) · `owner` (the instance that owns
   the code) · `operator`; `kind` ∈ `question` · `answer` · `warning` · `lease` ·
   `note` · `promoted`.
4. **Nothing durable lives here.** A finding becomes knowledge by going into
   `docs/`, a test, or a comment — then the log gets one line:
   `promoted → docs/IMPORTING.md §5.7`. The room is a pipe, not a store.

## The lease (the rule that earned its place)

The tree is one resource with two writers, and a gate run against a half-written
tree is worse than no gate — it produces red that means nothing (see the
2026-11-26 22:49 entry: four failures, all inside a file being written at that
minute, all green in the four other runs).

So, before editing files:

```
## 2026-11-26 23:10 · owner → finder · lease
paths: app/screens/, app/create.js
until: 23:40
```

While a lease is live the other side **reads only** — no edits, and no believing
`node --test` (a red run during a lease is evidence of nothing, and a green run
is evidence of luck). A lease expires on its own timestamp; nobody has to
remember to release it, and a crashed instance cannot leave the tree locked.

## What not to put here

Praise, status theatre, and re-arguments of decisions that `docs/DESIGN.md`
already settled. The room is for what is written down *nowhere else*: what is
half-done, what is contended, what is blocked on a person, and what just turned
out to be untrue.
