# Project guide

HAM Quiz is a HAM-themed browser quiz-show game: a host runs it, a shared display shows it, and players use their phones as buzzers. Prioritize **fun, reliability, easy setup, then extra features**.

The repository is named `jeoparty.teamham.world` for history; the product, OAuth client and subdomain are **HAM Quiz**, `quiz`, `quiz.teamham.world`. The org brand rule forbids trademarked names such as "Jeopardy" in product names, so the UI also never says "Daily Double" or "Final Jeopardy" (see [Rules](RULES.md#ham-quiz-rules)).

## Decisions

Labels: **Agreed** (owner decided), **Implemented** (code exists), **Verified** (checks demonstrate it).

| Decision | Status |
|---|---|
| Name HAM Quiz; slug `quiz` | Agreed 2026-11-07 |
| Full game: up to two 6×5 rounds, wager clues, final round, server timers, pause, reconnect, restart recovery, pack editor | Agreed, implemented, verified by engine, server integration, smoke and e2e tests |
| Host and players sign in with TeamHam.world; the TV uses a host-issued display link | Agreed, implemented, verified against the local fixture. The production client is registered; the [deployment record](DEPLOYMENT.md#current-deployment) says what was checked live |
| Runtime: one persistent Node 24 service (Next.js + `/api` + `/ws`) with SQLite, deployed with Docker behind the shared Caddy on the Oracle host | Agreed, implemented, deployed; see the [deployment record](DEPLOYMENT.md#current-deployment) |
| Introspection: fresh on every HTTP request, WebSocket connect and `startGame`; ≤ 30 s lease for other in-socket commands | Agreed; see [security decisions](SECURITY.md) |
| Its own look, "The Floor", unique to this game; no imitation of the TV show or of other HAM apps | Agreed 2026-12-24, implemented. Replaces HAM's "Cut & Paste" look here |
| Optional [sound on the host and TV](../README.md#sound-on-game-night). Each screen uses public game events and server times for playback and keeps its volume and switches local. | Implemented and verified with screen and end-to-end tests |
| Picture clues have one optional JPEG; bytes live in SQLite, URLs are public and unguessable, phones show pictures where there is no buzzer | Agreed, implemented; verified by content, engine, HTTP, socket, screen and end-to-end tests |
| Players 2–6, one non-playing host, verbal answers judged by the host | Agreed, implemented |

The game rules themselves live in [RULES.md](RULES.md). Change rules there first, then the engine and its tests.

## Technical boundaries

An **authoritative server** is the single place that accepts or rejects game actions and decides the resulting state.

```text
Host / player action → server identity and permission checks → engine rules
                    → saved state → the appropriate view for each screen
```

- **One rule implementation.** The engine takes state and an action and returns a result. The server runs it in order. UI code requests actions; it never awards points or picks buzz winners.
- **Safe retries.** A unique command ID prevents a retry from applying an action twice. Buzzes name the clue and opening, and judgments name the clue and attempt. The server derives the actor from credentials, never from the payload.
- **Ordered updates.** Each accepted change increments the state revision. Clients ignore older revisions and get a fresh view on reconnect.
- **Private views.** Host, player and display receive different data. Answers appear publicly only after reveal. Credentials, HAM subjects and private wagers never leave the server in public payloads. Hiding a field on screen is not enough.
- **Pictures.** Packs hold picture references. The engine copies them next to the prompt and sends a picture URL only under the same visibility gate as the prompt. The host sees both throughout. The server owns uploads, ownership checks, quotas and cleanup. Anyone holding a picture URL can fetch it without signing in.
- **Stable content.** Packs are validated before use. A running game keeps a fixed copy; used clues and scores belong to live state, not the editable pack.
- **Honest recovery.** An action is acknowledged only after it is saved. Reconnect preserves identity and score. After a restart, games resume paused.

Keep typed definitions, examples and tests beside the code (`contract.ts`, `protocol.ts`, `connection.ts`) rather than in long documents.

## Room setup

On the home page the signed-in host picks a built-in or saved pack and creates the game. If the pack list is unavailable, the room opens with the server's default pack. In the lobby they can switch packs and change the settings until the game starts. Lobby settings use the dimensions of the room's own copy of the pack, even if the author edits or deletes the library copy. Switching packs or reloading a saved pack replaces the room's copy and resets the settings to the pack's defaults. Players use the room code, join link or QR to sign in and join. The TV uses a separate host-issued display link.

## Visual baseline

"The Floor" ([DESIGN.md](../DESIGN.md)): a color is a person. Each player has one of six seat colors for the whole game, and whoever has the floor owns the screen: the TV, their phone and the host's judging area fill with their color. When nobody has it, the room is dark. One typeface, Georama, stretches so big words fill their line. Readable text, large phone targets, keyboard access, visible focus, measured contrast (`src/features/ui/contrast.test.ts`), and state in words as well as color. Animation never delays or decides a game action, and stops under reduced motion.

## Picture clues on screen

`CluePicture` (`src/features/ui/clue-picture.tsx`) draws every clue picture in a frame that each screen sizes, so nothing moves when it loads. The picture is as large as fits the frame, whole and with rounded corners. A failed load says "Picture didn't load". The description is alt text only and is never drawn, so it can't give an answer away on the TV.

- **TV.** The picture fills the right half while the clue is read, and 46% once someone answers or the answer shows. The prompt takes the largest size that fits beside it, and what to do and the seconds run the full width below. In a tall window the picture sits above the prompt. Final judging and results leave it out.
- **Host.** Beside the prompt in every stage, as tall as the reading panel leaves room for, so the answer and the buttons stay on a 768 px laptop screen. During final judging it shrinks to a thumbnail. On a phone it sits above the prompt.
- **Phones.** Only on wager clues once the wager is in, and in the final round. "You're up!" is one line there, so the picture gets the room. When that player's right answer, or the final answer being judged, fills their phone, the picture stays small beside the clue. Standard clues keep the buzzer screen exactly as it was.
- **Editor.** Every clue and final clue has Add, Replace and Remove, and takes a picture pasted or dropped on it. The browser re-encodes to JPEG (1600 px long edge, quality 0.82, one retry at 1200 px and 0.7) before uploading. Save waits for uploads, and a late upload never undoes a newer Remove or Replace.

## Fair buzzing handoff

The wire protocol is version 4. Existing tabs on versions 1–3 must reload. `GameSettings` and `SettingsPatch` include `fairBuzzing` and `falseStartLockout`, both default on and editable only in the lobby. Every audience receives these two public booleans under `view.buzzing`; the host also receives the full `view.settings`.

Every `ClueView` has `opensAt: number | null` in server epoch milliseconds and `openingId: number | null`. The engine uses the room revision of the command that opened the window as its ID in both modes. After a fair decision, `buzzResult` contains `winnerId`, `marginMs`, and `contenderCount`. Reopening clears it. Collection stays in the `open` stage. Private candidates are persisted for recovery and are never copied into a view. `can.buzz` becomes false for a player who has already submitted a candidate. The ordinary buzz countdown disappears during collection. The collection deadline still runs with game timers disabled.

Clients send `{ type: "openBuzzers", clueId }`. Only the server adds `leadMs` for the engine. The player wire command is `{ type: "buzz", clueId, openingId, reactionMs, falseStart }`. A reconnect retry keeps its original opening ID. Only the server adds `arrivalMs`, `uplinkBoundMs`, and `maxOtherUplinkMs`. The last field is the largest other eligible connected player's bound when the buzz arrives. Strict validation rejects client attempts to provide these fields and requires an opening ID.

The server sends each player connection `{ t: "probe", id, at }` every two seconds, and the socket handler immediately answers `{ t: "probeAck", id }`. It retains ten RTT samples per socket and accepts outstanding probe IDs for up to ten seconds. Unknown, expired or duplicate IDs contribute no sample. The host alone receives `{ t: "pings", pings: Record<PlayerId, number | null> }` on connection changes and successful samples. Values are median RTT in ms, or null before sampling or after disconnection. With multiple sockets for one player, the host sees the lowest socket median; timing bounds remain per socket. This data is never persisted in the game.

`RoomConnection` retains `clockOffsetMs`, now estimated from the lowest-RTT of the last ten client ping samples, and adds `rttMs: number | null` for that best sample and `pings: Record<PlayerId, number | null>`. Players and displays always have an empty `pings` map. Estimate local opening time as `view.clue.opensAt - connection.clockOffsetMs`. Existing ping/pong heartbeats and reconnect replay still run.

The phone's `useBuzzerTiming` hook owns local `lit`, `lockedOut`, and `falseStart` booleans and exposes `recordEarlyTap()` and `reactionMs()`. Reaction measurement uses `performance.now()` immediately after the lit state commits. The button captures pointer taps in its wrapper while disabled, lights at the opening, disables presses for a flagged player's 250 ms lockout, then includes the flag with the eventual buzz. The TV waits for `opensAt` before showing "Buzz now!".

The front end on top of this (see [DESIGN.md](../DESIGN.md), "The buzzer" and "Small words about buzzing"):

- **Phone buzzer.** "Wait" → "Buzz!" snaps on the frame the hook lights, with no fade and no layout shift (measured in Chromium and WebKit: the button, its zone and the help line keep their positions). A false start shows "Too early!" for the 250 ms lockout in the low version of the player's color, with one 240 ms shake that reduced motion turns off, the help "Locked for a moment: you tapped before it lit.", and a short double vibration where supported. Once the lockout lifts the button is their normal lit "Buzz!" and the help says "Go! You were held back for tapping early." A phone that can't buzz this clue never shows "Too early!". The lobby tells players "Wait for the light." while the lockout is on. `PinnedBuzzerTiming` (in `buzz-button.tsx`) lets previews hold these brief states; play never provides it.
- **Lobby settings.** "Fair buzzing" and "False-start lockout" are switches in a "Buzzing" group under "Settings", each with a one-line explanation as its accessible description. They are part of the settings draft, so Save, "Undo changes", the dirty blocker and the start bar's "Save changes" cover them. The "Question pack" panel sums the saved settings up in one line, with a button that goes down to them. Settings are not shown after the start, so there is no read-only copy.
- **Host pings.** `connection.pings` shows beside each name in the lobby roster and the score sidebar: quiet "38 ms", an underlined "312 ms · slow" above a 250 ms median, an early warning that the phone's 90th-percentile round trip may be nearing the roughly 500 ms where compensation is capped (reasoning in `src/features/host/ping.tsx`), "measuring…" before the first sample, and nothing for an away phone. The lobby adds a one-line note when any phone is slow. Player and TV screens never read `pings`; tests render them with a non-empty map to check.
- **Winning margin.** `formatMargin` (`src/features/ui/format.ts`) turns `buzzResult.marginMs` into "by 0.04 s", "by a hair" under 10 ms, and nothing for a single contender. It shows only while the race winner is answering: on the TV in the line under the winner's name ("Buzzed in, first by 0.04 s"), in the host's status line ("Medchu is answering · first by 0.04 s."), on the winner's phone ("You got there first by 0.04 s."), and in the other phones' help line ("Medchu got there first by 0.04 s.").
- **Room note.** The TV lobby's header corner says "Fair buzzing on · fastest reaction wins" while the setting is on.
- **Previews.** `/preview` plays the light-up (tap early to false-start) and someone taking the floor on the TV and both phones. It also has the held "Too early!" and after-lockout states, races won by 0.04 s and by a hair (TV, host, both phones), and host lobby and board pings with a slow and an unmeasured phone. Every host preview carries normal pings.

Timing choices are documented in [Rules](RULES.md#standard-clue): 300 ms fallback RTT, p90/2 uplink estimate capped at 250 ms, 40 ms tolerance, 120–400 ms opening lead including 60 ms delivery slack, at most 250 ms collection, and a 250 ms lockout for taps in the preceding second. These bounds limit waiting and dishonest timing gains while allowing ordinary Wi-Fi/mobile jitter. They assume roughly symmetric network travel. Clock estimates, browser scheduling and self-reported false starts cannot prove a phone is honest. Live mixed-network behavior still needs a real-device playtest.

Pause during collection preserves candidates and decides immediately on resume. Resuming an open window without candidates gives it a new ID and starts a new reaction clock. It preserves the remaining lead and buzz time. Restart restores paused at the last saved game clock, including the original pause time if already paused. Older saves receive missing settings and timing fields, and open windows without an ID receive the saved room revision. Transport samples start over after reconnect or restart.
