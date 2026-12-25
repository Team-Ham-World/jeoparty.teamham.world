# Social cards

The shipped cards are `public/og/home.png` and `public/og/invite.png`, each 1200×630.

## Edit and render

Use Node 24, run `npm ci`, then `npm run render:og`. The script uses Playwright Chromium with `--no-sandbox` and Sharp to produce palette PNGs under 300 KB. It uses an installed headless shell from the Playwright cache, or `PLAYWRIGHT_CHROMIUM_PATH`.

Edit the copy and the seat colors in `scripts/og/render.mjs`, and the layout in `design/og/card.html`. The typeface comes from the installed Fontsource package. The script reads the original HAM drawing from `src/features/ui/ham-wordmark.tsx` on every render, so it cannot drift from the app.

For review copies, run `npm run render:og -- /absolute/output/directory`. This also writes self-contained HTML and 400×210 PNGs. The default writes only the two production PNGs.

## Design

Each card is one moment of the game: a floor in one player's color, big words that fill it, and the six seats along the bottom edge. The seat whose color it is joins onto the floor. Home stands on seat 1 with the headline of the home page; the invitation stands on seat 3, whose tab says "You".

Everything on the cards is HTML, CSS and the traced HAM drawing. There is no picture, no generated art and no room code. The words must stay readable at 400×210, the size most chats use.

## Metadata and serving

Docker builds without `PUBLIC_ORIGIN`. The root layout therefore has safe defaults at `https://quiz.teamham.world` when Next builds in production, never a localhost fallback. In `npm run dev`, those defaults use `PUBLIC_ORIGIN` or the local `PORT`.

Home calls Next's `connection()` in its page metadata hook before reading `PUBLIC_ORIGIN`. Room pages already render dynamically through their route parameters, and their metadata hook reads the startup configuration too. This lets the same build serve either production or the local smoke-test origin for both shareable routes. Only home gains dynamic rendering; host, packs and display keep their existing rendering behavior and inherit the home card. Prerendered pack pages use the production origin in a production build; dynamic host and display pages inherit the startup origin. No root-level request API makes every page dynamic. Metadata never trusts request Host headers, queries rooms, or includes names. Invalid room codes receive generic metadata and the origin URL, with no input echoed.

Next serves `/og/*` from `public/`, through the custom server's existing public fallback. `next.config.ts` sets `Cache-Control: public, max-age=86400`, without immutable caching because the filenames are stable. No sign-in is required. Existing CSP, frame and opener policies do not block a crawler fetching HTML or PNGs. The smoke test checks anonymous Discordbot metadata in the HTML head, PNG signatures, image content types and caching.

Deployment needs only the normal image rebuild and restart with `APP_ENV=production` and `PUBLIC_ORIGIN=https://quiz.teamham.world`. Docker already copies `public/`. Actual platform cache refreshes and production crawler fetches remain deployment checks.
