# End-to-end tests

Real browsers against the real server: Next.js pages, `/api/*`, the `/ws`
WebSocket, SQLite and the local HAM sign-in fixture. Nothing is mocked.

```sh
npm run test:e2e        # build, start the server, run every spec (about 3 minutes)
npm run screenshots     # refresh docs/screenshots/ from the real app
```

`npm run check` does not run these; they are a separate step.

## What runs

| Spec | Covers |
|---|---|
| `game.spec.ts` | Host laptop, TV and three phones in separate browser contexts play the 3×3 pack: settings changed in the lobby, the big screen link (key stripped from the address bar), TV sound check with music and effects while the host stays muted, joining, a concurrent buzz race with exactly one winner, incorrect → reopen → correct (which shows the answer at once), three wager clues (player wagers, host enters it for them, host skips), a late joiner on the bench, the final round (private wagers and answers, reveal then judge), results, play again with the late joiner seated, and muting all sound. |
| `resilience.spec.ts` | Removing a lobby player, who can join again, the big screen in a window of its own and on another device, a new link (asks first, old screen revoked, old key refused, gone from the host's other tab), pause/resume, a phone refreshing mid-clue (same identity and score), a phone going offline (stale banner, buzzing off, recovery), the host's tab closing (auto-pause everywhere, host returns and resumes), a score correction with a reason, ending the attempts on a clue without showing its answer, round 2 of the starter pack, ending early, and signing out. |
| `picture.spec.ts` | The author attaches pictures in the pack editor (Chromium re-encodes a generated PNG to JPEG), tries to leave during an upload, saves and reloads them. Then a TV, the host and two phones play the pack: no picture on the TV before a pick; a standard clue's picture loads on the TV and host while phones keep only the buzzer; a wager clue's and the final clue's pictures stay host-only until the wager is in or the clue is shown, then load on the TV and both phones. At the end one of the players imports the pack's file, and the pictures come along. |
| `pack-editor.spec.ts` | Writing a pack with the keyboard, saving it half done, finishing it, the question before leaving with unsaved changes, hosting it, editing it from the lobby and going back there, exporting it, importing files (one of them broken), copying and deleting packs, and copying a built-in one with two rounds and their final clues, each on a tab of its own, on a phone too. Then what can be done with a whole category or row: a click before its buttons are all there, or right after typing, which is for the clue below (with normal motion, because it depends on the fade), all of it with the keyboard alone, two clicks at one place, where nothing gets removed, a double click on a clue, one on a name in a window so low that the page moves under it, and adding a row and a category to the smallest boards. The same with a finger, in a browser with a touch screen: on two sizes of tablet and on a 320 px phone, where the page moves up as well, and the notice with "Undo" must not cover what is pressed next. Then a pack whose two rounds have different sizes: undoing a removal, naming a round, and playing it to the end with a TV and two players, one category per round, a wager on the highest value of round 2, and the final clue of the category that was left out. Then going Back while the first save of a new pack is still on its way, where the list waits for the answer, and saving a pack that was deleted in another tab: neither loses an edit. And the browser's Undo in one clue, which leaves the others alone. |
| `screenshots.spec.ts` | Skipped unless `E2E_SCREENSHOTS=1` (`npm run screenshots`). Writes `<screen>-<state>-<width>x<height>.png` at phone 390×844 and 360×740, laptop 1366×768 and TV 1920×1080. |

## How it works

- `start-server.mjs` runs `npm run build`, then `dist/server.cjs` on
  `http://127.0.0.1:3501` with `APP_ENV=test`, `HAM_MODE=fixture` and a new
  SQLite database in a temp folder that is deleted afterwards.
- Each person is a separate browser context, so cookies and sessions are
  separate, like separate devices. Every test signs in with its own usernames
  through the fixture's consent page.
- Tests run one at a time: they share one server, and the server rate-limits
  sign-ins (20 a minute) and sockets per IP address.
- Contexts use `reducedMotion: "reduce"` so animations never race the checks.
  Only what is about an animation turns it on for a moment (`emulateMedia`).

## Useful switches

| Variable | Effect |
|---|---|
| `E2E_SKIP_BUILD=1` | Reuse the current `.next` and `dist` build while iterating. |
| `E2E_PORT=3601` | Use another port. |
| `PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome` | Use a specific Chromium. |
| `E2E_SCREENSHOTS_DIR=/tmp/shots` | Write screenshots somewhere else (with `npm run screenshots`). |

Playwright 1.63 expects its own Chromium build (`npx playwright install
chromium`). If that build is missing, `playwright.config.ts` uses the newest
Chromium already in the Playwright cache (`~/.cache/ms-playwright`), preferring
the headless shell. Only Chromium is covered; WebKit (iOS Safari) and Firefox
are not.

Failures keep a trace, screenshots and an error snapshot in
`test-results/e2e/` (`npx playwright show-trace <trace.zip>`).
