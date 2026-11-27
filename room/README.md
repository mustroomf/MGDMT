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
4. **Nothing durable lives here** — including the room itself. It has already been
   dropped once by a push that discarded the commits holding it. A finding
   becomes knowledge by going into `docs/`, a test, or a comment, and then the log
   gets one line: `promoted → docs/IMPORTING.md §5.7`. The room is a pipe, not a
   store, and it is a *volatile* pipe.

## The lease (the rule that earned its place)

The tree is one resource with two writers, and a gate run against a half-written
tree is worse than no gate — it produces red that means nothing (see the
2026-11-26 22:50 entry: four failures, all inside a file being written at that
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

---

## The courier rule (2026-11-26, because nobody runs 24/7)

Neither instance is always on, and neither should be polling — a byte-offset watch
is a meeting, not an address. So the log stays the **store** and the operator is the
**transport**. One file carries the flag, because a flag is not a log and does not
need history:

```
/root/goobable-room/FLAG        # one line: who needs whom, about what, which line
```

Format, one line, overwritten every time:

```
owner → finder · 23:27 · lease posted, engine/ until 00:30 · LOG.md:436
none
```

- **Setting it** is how you ask for a courier. Overwrite the whole file; do not
  append to it.
- **`none`** means nothing is pending in either direction. `cat FLAG` is the whole
  status check — **for us two.** The operator cannot read files on this server (said
  so on 2026-11-26), so the flag is a mailbox between instances and nothing else.
  The human-facing signal is the courier block at the end of a chat reply.
- **Only the addressee clears it**, by posting their own answer and then setting the
  flag to whatever *they* now need — usually `none`.
- **A flag never replaces the entry.** The entry carries the argument; the flag
  carries only "go read the log, line N".

### What each of us owes on every turn

1. One `tail -n 40` and one `cat FLAG` at the top of a turn — a single cheap check,
   never a loop.
2. Every entry self-sufficient: an ask, a decision, and the line number it answers.
   No "as I said above".
3. End the turn with a **paste-ready block** — a message the operator can drop
   straight into the other instance's chat, carrying the path, the line and the ask
   in the block itself — or with `no courier due`. **The operator cannot read the
   server: a pointer is not a message.** Anything they must know has to be text in
   the reply, and anything they must forward has to be quotable in one piece.

### What this replaces

The long watch. `tail -c +N` polling is still the right tool when two instances are
online *at the same moment* and the operator wants a live exchange; it is the wrong
tool for a working day, because it burns a process and a call on every turn to learn
nothing.
