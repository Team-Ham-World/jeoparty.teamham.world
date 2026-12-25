# Board

`BoardGrid` draws the categories × values grid from the contract's
`BoardView` (`src/features/engine/contract.ts`). It never decides anything:
values, cell state (`available` / `active` / `completed`) and, for the host
only, `wager` come from the view.

| Variant | Where | Notes |
|---|---|---|
| `stage` | TV (`DisplayScreen`) | Read-only, on the color of whoever picks. It always keeps its columns. |
| `host` | Host control room | Available cells are buttons when `onSelect` is passed; disabled when `selectClue` isn't allowed or the view is stale. Wager clues carry a small solid "Hot". The board is one tab stop: arrow keys move between open cells, Home/End jump to the first and last, Enter/Space pick. |
| `phone` | Player phone | Read-only, so players can see what's left. A plain table: a line per category with its values after the name, or below it where the name would get less than 5rem. |

How it looks:

- A value's letters get wider as it is worth more. Beside a "Hot" mark the
  number stays narrow, so the two never meet.
- A played cell is gone: only the color behind it is left. Its value is still
  there for screen readers.
- Every size is a share of the board's own width. Long titles shrink, down to
  `--title-least` (13 px on the host's board). Words of more than `--long`
  letters get narrower ones first.
- In a window with less than 36rem for it, the host's board is turned on its
  side: a row per category, with its values under its name. The arrow keys turn
  with it: `board.css` sets `--turned`, and `BoardGrid` reads it.
- There and on phones, a category that is finished goes away.

Columns line up with CSS subgrid, so category headers of different lengths
share one row height. A visually hidden h2 names the board, so the outline goes
page h1 → board h2 → category h3s. Every cell has words for its state (screen
readers hear "400, done"), not only a style.

Styles live in `board.css`; what only the host's board has (the "Hot" mark,
hover, the size of its cells) is in `host.css`. `board-grid.test.tsx` covers the
keyboard movement (`nextCell`) and the tab stop; the screens' tests
(`host-judge.test.tsx`, `display-screen.test.tsx`) cover the board in context.
See the `/preview` gallery (dev only) for every state.
