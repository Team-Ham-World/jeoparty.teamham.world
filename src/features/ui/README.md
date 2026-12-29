# HAM Quiz UI kit

Shared pieces every screen uses. The look is "The Floor", described in
[DESIGN.md](../../../DESIGN.md): a color is a person, and whoever has the floor
owns the screen. Everything else is dark ink and pale type.

## Rules of thumb

- **Screens render views; they never decide rules.** Use `view.can.*`,
  `allowedCommands`, `startBlockers`, `wagerBounds` and `myFinal`. Disable every
  action while `connection.stale` is true.
- **Whose is it?** `floorOwner(view)` says whose color fills a screen and
  `seatOf(players, id)` gives a player's number, 1 to 6. Put the number in
  `data-seat` and add `on-seat` to whatever should be painted in that color.
  Never use a seat color for anything that isn't a player.
- **Four words for color.** Inside a component use `--field` (the surface),
  `--ink` (text), `--soft` (quieter text) and `--well` (a step into the
  surface). They follow the surface they are on, so the same button works on
  the dark room, on white and on all six seats. The tokens themselves are in
  `:root` in `src/app/globals.css`.
- **State always has a word** next to its color: "Correct", "Locked out",
  "Away".
- **Type.** One typeface, Georama, in the sizes `--fs-xs` to `--fs-8xl`. "HAM"
  is always the traced wordmark (`HamWordmark`), never typed in a font, so the
  wager brand renders as "Hot [wordmark]!".
- **Words people type** can be very long. Give names, answers and other big
  words to `FitText` or `BigWords` and clues to `FitBlock`; they always fit.
  Add `natural` for an answer, or a name in a list: then the letters get
  narrower but never wider than normal. `least` is the smallest a `FitBlock` may
  get, as a share of its CSS font size; below that it scrolls, so on the TV it is
  very small. Nothing ends in "…" except the four places DESIGN.md names.
- **Copy** is written with curly quotes and apostrophes ("You’re up!"). What
  people type goes through `tidy`: line breaks become spaces and quotes are
  drawn curly. An answer (`asTyped`, or `isAnswer` on `BigWords`) is drawn
  exactly as it was typed.
- **Motion** shows where the floor went and never blocks input. The buzzer
  lighting up is not animated. Under `prefers-reduced-motion` everything starts
  in its last frame. One-shot effects use `useFreshEvent(view, stale)`, so a
  reconnect never replays them. A screen that shows old news has the class
  `is-still`, which turns off every entrance on it.
- **Time.** A screen starts from `shownView(connection)`, which has no timer
  while the connection is lost: nobody knows then if the time still runs. Show
  the seconds with `clueTime` or `Countdown`, never with a clock of your own.

## Pieces

| File | What it is |
|---|---|
| `seat.ts` | Who has which color (`seatOf`) and who has the floor (`floorOwner`, `solverOf`) |
| `fit-text.tsx` | Big words that fill their box (`FitText`, `BigWords`) and prompts at the largest size that fits (`FitBlock`). CSS sets the box and the largest size; the size that fits is in `--fit` on each line, and `onFit` reports it in px |
| `use-fresh-event.ts`, `use-verdict.ts` | What just happened, if this screen saw it happen; a wrong answer, or one in the final round, keeps the floor for 2.4 s |
| `brand.tsx` | `Lockup` ("HAM Quiz"), `HotHam`, `FixtureTag` |
| `ham-wordmark.tsx` | Copy of the canonical traced wordmark from teamham.world |
| `icons.tsx` | The icons, one heavy stroke each; always next to a word or a spoken name |
| `dialog.tsx` | Native `<dialog>` (`showModal`: focus trap, Escape, focus return) and `ConfirmDialog` (safe choice focused first) |
| `toasts.tsx` | `ToastProvider` / `useToast` for rejected commands (polite live region) |
| `use-command.ts` | Sends a command, tracks `pending`, turns rejections into toasts. While stale it sends nothing and says so. A second one is ignored like a double click, unless it says `wait` |
| `clock.ts`, `countdown.tsx` | One shared ticking clock; the seconds, with or without a bar, read from the server timer with `clockOffsetMs`; "Time's up" stays until the host has judged |
| `connection-status.tsx` | Live/Reconnecting word, stale banner, closed-reason screens |
| `events.ts` | Screen-reader sentences for game events; pause copy |
| `format.ts` | Scores, places ("3rd"), lists of names, the winning margin |
| `pack-options.tsx` | The packs as the options of a menu; an unfinished one is off and says how much is to go |
| `wager-form.tsx` | Whole-number wager inside server-given bounds, with quick picks |
| `qr-code.tsx` | QR code as one SVG path (no images, no network) |
| `clue-picture.tsx` | A clue's picture in a frame the screen sizes; "Picture didn't load" on failure; the description is alt text only |
| `copy-field.tsx` | Read-only link + Copy button; `hideLabel` keeps the label for screen readers only |
| `page-chrome.tsx` | Top bar, `NoticeShell` (top bar + one message), loading/error/sign-in notices |
| `haptics.ts` | Optional `navigator.vibrate`, only after the person has tapped |
| `contrast.ts` | WCAG math and the list of color pairs we use |

## Measured contrast

`contrast.test.ts` reads the tokens from `globals.css` and checks every pair in
`contrast.ts` on each `npm test`. Recompute these tables if a token changes.

The room:

| Text | On | Ratio | Min | Used for |
|---|---|---|---|---|
| paper | dark | 17.50 | 4.5 | text on the open floor |
| paper | raise | 15.69 | 4.5 | text on panels |
| paper | lift | 13.67 | 4.5 | buttons |
| paper | line | 10.93 | 4.5 | buttons on panels |
| dim | dark | 9.34 | 4.5 | quieter text |
| dim | raise | 8.37 | 4.5 | quieter text on panels |
| dim | lift | 7.29 | 4.5 | quieter text on sunken rows |
| dark | paper | 17.50 | 4.5 | the main button, banners |
| dark | press | 14.54 | 4.5 | the main button, pressed |
| paper-dim | paper | 6.55 | 4.5 | quieter text on paper |
| paper-dim | press | 5.45 | 4.5 | quieter text on sunken paper |
| paper-alert | paper | 6.09 | 4.5 | error text on paper |
| alert | dark | 9.25 | 4.5 | error text |
| alert | raise | 8.30 | 4.5 | error text on panels |
| dark | alert | 9.25 | 4.5 | destructive buttons, error messages |
| edge | dark | 4.83 | 3 | input edges and switches (not text) |
| edge | raise | 4.33 | 3 | input edges on panels; the very large word on the unlit buzzer |

The six seats, all with a minimum of 4.5:

| Seat | Ink on the color | Ink on its well | Soft on the color | Paper on its low |
|---|---|---|---|---|
| 1 marigold | 10.49 | 7.77 | 6.71 | 7.55 |
| 2 indigo | 6.42 | 4.66 | 4.92 | 13.00 |
| 3 pink | 8.94 | 6.72 | 5.96 | 8.17 |
| 4 vermilion | 5.66 | 4.82 | 4.61 | 10.23 |
| 5 emerald | 6.56 | 5.25 | 5.03 | 9.34 |
| 6 lilac | 10.03 | 7.48 | 6.52 | 7.81 |
