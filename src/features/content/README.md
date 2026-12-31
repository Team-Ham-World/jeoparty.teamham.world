# HAM Quiz content

Packs use `schemaVersion: "3.0.0"`. Earlier versions are rejected. Import types
and the functions below from this directory's index. They are pure and preserve
optional metadata.

| Function | Use it for |
|---|---|
| `validateQuestionPack`, `parseQuestionPackJson` | A finished pack, before a game plays it |
| `validatePackDraft`, `parsePackDraftJson` | A pack somebody is still writing: titles, clues and answers may be blank and the final clue may be missing. Everything else is checked as usual |
| `packGaps` | What a valid draft still needs, as field paths in board order. Empty exactly when the pack is finished |
| `roundSizes`, `roundsOf`, `clueCount` | How big each round of a pack is, the categories of each, and how many clues that makes. They read older packs too |
| `copyTitle` | What a second pack of the same name is called |

Each pack declares its dimensions, categories, and scoring rounds. Every category
has ordinary text clues with tiers 1–5 and may have a `finalClue` with tier
`"final"`. A finished pack has at least one, because a game plays one.

`dimensions` lists the size of each round, and `categories` has the first round's,
then the second's:

```json
"dimensions": [
  { "categories": 5, "cluesPerCategory": 4 },
  { "categories": 6, "cluesPerCategory": 5 }
]
```

A pack has one or two rounds, a round at most 6 categories (`MAX_CATEGORIES`), and
a category at most 5 clues (`MAX_CLUES`). An older pack has a single size instead
of the list, for up to 12 categories together: the first six are round 1, the rest
round 2. Always read both forms with `roundSizes` or `roundsOf`.

Every scoring round defines positive integer points for all five tiers, each at
most 1,000,000; `defaultRoundId` references one of those rounds. IDs are unique across all
pack, round, category, and clue definitions within a pack.

An ordinary or final clue may include `picture: { id, alt }`. These are the only two keys. The id must match `pic_` followed by 43 base64url characters and comes from `POST /api/pictures`. The description is a string of 0–200 characters; it may be empty. `picture: undefined` counts as absent. The prompt is still required and the pack schema version stays `"3.0.0"`.

`pictureSrc` builds the public URL. `pictureOf` copies a reference into engine state, `pictureRefs` lists references with validator field paths, and `replacePictures` swaps them or leaves them out. The engine's `promptView` hides pictures whenever it hides their prompt. Bytes live as JPEG BLOBs in SQLite. Exports carry references, not pictures. Saving a pack in another account copies its pictures there. One that was swept, or that belongs to another server, has to be added again; the pack list offers to import the rest without it.

Validation reports exact field paths. Blank required text, invalid dimensions,
unsupported clue types, static clue points, circular objects, and live game
state keys are rejected, including inside extension metadata.

Bundled packs live in `samples/`:

- `ham-starter-pack.json`: two rounds of 6 categories × 5 clues.
- `sample-pack-3x3.json`: Ham Snack, one round of 3 categories × 3 clues.

Both include final-round content. Prompts and question-form answers are content;
the engine owns board selection, timers, wagers, scores, and clue progress.

Answer-bearing JSON must stay on the server. `load-sample-pack.server.ts` loads
the small sample by default and accepts developer-controlled paths. The public
index performs no file I/O and imports no pack. Run
`node src/features/content/verify-server-boundary.mjs` to check Next's server-only
boundary in an isolated build fixture. Run `npm test -- src/features/content`
for validator, loader, and pack tests.
