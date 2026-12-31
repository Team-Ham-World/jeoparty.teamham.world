# Roadmap

## Done (2026-11-07)

The original milestones 0–5 are implemented and covered by automated tests:

| Milestone | Result |
|---|---|
| 0. Foundation | Runtime chosen (persistent Node service + SQLite), shared contract, checks and CI |
| 1. One clue end to end | Select, buzz, judge, reveal, return to board through the real engine and server |
| 2. Real phones | Rooms, HAM sign-in, join flow, permission checks, filtered views per recipient, concurrent buzz race with one winner |
| 3. First release | Results with shared winners, score correction with reason, refresh/reconnect, stale/offline indicators, pause and host-offline auto-pause |
| 4. Content and durability | Pack editor with validation, import/export; saved packs; games restored (paused) after a backend restart |
| 5. Fuller gameplay | Two rounds, server timers, wager clues, final round with private wagers and answers |

UI/UX polish (2026-11-08): an [Impeccable](https://github.com/pbakaus/impeccable) audit of every screen at phone, laptop and TV sizes found 48 issues (one blocking: the 6-player final round ran off the TV). All were fixed or deliberately adjusted; the design system as built is recorded in [DESIGN.md](../DESIGN.md) and the product context in [PRODUCT.md](../PRODUCT.md).

Easier setup (2026-12-28): the lobby and the [pack editor](PROJECT.md#pack-editor) were reworked so that making a game or a pack needs no explaining. Settings apply as they are changed, a pack is written on its own board and can be saved unfinished, an open lobby has every saved edit at once, and the big screen opens with one click. Judging an answer Correct now shows it to everyone at once.

Packs by round (2026-12-31): the [pack editor](PROJECT.md#pack-editor) shows one round at a time, each clue opens in a dialog, and each round has its own number of categories and clues, up to 6×5.

The host and TV have optional [music and sound effects](../README.md#sound-on-game-night).

Evidence: `npm run check` (engine, content, server, security and UI tests), `npm run test:smoke` (production build plays a clue), `npm run test:e2e` (separate browsers for host, TV and players play complete games).

## Before launch

1. ~~Register the HAM client~~: done 2026-11-07. See [HAM registration](HAM_REGISTRATION.md).
2. ~~Deploy~~: live at https://quiz.teamham.world since 2026-11-07. See [Deployment](DEPLOYMENT.md#current-deployment).
3. **Live verification:** fair buzzing and the false-start lockout on real phones on mixed Wi-Fi and mobile data (iOS Safari first), link previews in Discord and iMessage, real HAM sign-in and sign-out, a superseding login, two or more real phones on different networks, a TV at 10 feet, iOS Safari and Android Chrome, one backend restart mid-game.
4. **Playtest** a full game with the group and record what to change.
5. **Per-client rate limits:** IP rate limits currently key on Cloudflare's edge address, because the live path is Cloudflare, then Caddy, then Node, and Caddy has no `trusted_proxies`. Fixing it needs a reviewed change to the shared Caddy on the host.

## Backlog

Choose from actual playtests, one at a time, each with its rules written in [RULES.md](RULES.md) first: teams, chat/reactions, media clues, configurable rules, host transfer, statistics/history, richer animation, spectators.
