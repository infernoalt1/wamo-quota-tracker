<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/drive/1iZftsT3Nd-jxKPSUg3tdNSJbS2vOFIKZ

## Run Locally

### Private access

All game pages, room links, assets, APIs, and browser WebSockets now require a
separate `users.private_access` permission. It defaults to false, including for
administrators. Unauthorized requests receive the same HTTP 404 as missing URLs.
The tracker and `/compiler` remain public entry points.

After starting the server once to apply the database migration, the operator can
grant or revoke permission using the configured database credentials:

```sh
npm run access -- grant person@example.com
npm run access -- revoke person@example.com
```

An approved person signs in through the normal tracker login, then opens their
privately shared game URL. Sign in again after four hours. Revocation invalidates
sessions immediately; active streams and sockets are checked every two seconds.
This permission is deliberately absent from public registration and user APIs.
The home desktop agent keeps its separate bearer-token authentication; browser
viewers additionally need account permission.

Build with `npm run build`, then run `npm start`. Set `NODE_ENV=production` and
serve over HTTPS so session cookies use Secure, HttpOnly, SameSite=Strict, and the
`__Host-` prefix. Keep frontend, authentication, and games on the same origin.
Leave `VITE_API_URL` empty. For development, build once and run `npm run dev:full`;
Vite proxies private routes and authentication to Node. Standalone game commands
are unauthenticated engine-development tools and must not be exposed publicly.

**Hosting requirement:** route all requests through `server.js`. Do not publish
`dist`, `public`, repository sources, standalone servers, or Vite as a separate
public static origin. The build separates game bundles under `/private-assets/`,
but a static host cannot enforce account permissions. Purge any old CDN/static
copies and retire alternate URLs when deploying. No hosting settings are changed
by this source update.

Hollow Knight now checks online permission before using cached assets. Its old
worker has a self-contained update path (only browser service-worker update
requests bypass the page gate) so returning installations can migrate even after
revocation. Logout clears this origin's CacheStorage and service workers while
preserving IndexedDB and local saves. Already downloaded files and browsers that
never reconnect cannot be remotely erased.

Run `npm run test:access` and `npm run test:hollowknight` for authorization and
cache regression tests. The access suite uses a simulated database and real HTTP,
WebSocket, and event-stream connections; verify with real accounts and the
production proxy before deployment.

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`

## Remote desktop

Open `/vm` for an embedded noVNC desktop viewer and `/vm/setup.html` for the Windows setup guide. The home connector makes an outbound WebSocket connection to the existing Render server; no Cloudflare access, external viewer, or router port forwarding is needed. Configure a password-protected loopback-only VNC server on the home PC, then set `VM_PUBLIC_ORIGIN`, `VM_ACCESS_PASSWORD`, and `VM_AGENT_TOKEN` on Render. Use one Render instance. See [remote-desktop/README.md](remote-desktop/README.md). Run `npm run test:vm` for authenticated relay and connector tests.

## Hollow Knight launcher

Open `/hollowknight` (redirects to `/hollowknight/`). The supplied Unity port and a standalone launcher live in `public/hollowknight/` and are copied to `dist` by the normal Vite build. Deploy the entire directory: it contains **about 1.01 GB** of game assets. The hosting service needs enough disk space and bandwidth for this; the app does not fetch game assets from a third-party host.

The launcher downloads up to three files at once, checks each file's byte length and SHA-256 hash, and stores completed files in a versioned browser Cache Storage cache. Pause, interrupted downloads, and retries retain completed files. Subsequent launches read data/wasm chunks locally and assemble Blob URLs for Unity; they still require engine initialization and sufficient memory. Cutscenes support cached byte-range requests. A service worker scoped to `/hollowknight/` caches the launcher and serves local assets, including offline after a completed installation. Offline bookmarks should use the trailing-slash URL.

HTTPS (or localhost), WebGL 2, browser storage, and a desktop browser are required. Persistent storage is requested but browsers can deny it; private browsing, browser cleanup, or eviction can remove the cache. **Clear downloaded files** deletes only this game's asset caches and preserves IndexedDB game saves. Saves are local to the browser and origin, not synced to WAMO accounts. The original port credits remain in the launcher and bundled README.

`npm run build` automatically regenerates the integrity manifest; use `npm run prepare:hollowknight` after editing files during development too. Asset and launcher versions are separate, so a launcher-only update does not force another 1 GB download. Service worker updates wait for existing game tabs to close. Run `npm run test:hollowknight` for download, integrity, resume, range-serving, and launcher checks. These tests do not validate actual Unity rendering or full gameplay.

## Cookie Clicker

The supplied Cookie Clicker 2.058 archive is served directly at `/cookieclicker/` (with `/cookieclicker` redirecting there), without an iframe. Vite copies `public/cookieclicker/` into the production build; deploy with the existing `npm run build` and Node server workflow. Images, fonts, sounds, translations, and minigames are bundled locally. Original credits and notices are preserved. Copied advertising, tracking, and Cloudflare injection scripts are removed; remote metadata is replaced with local defaults, so live upstream update notifications, community names, and live herald counts are unavailable.

Progress saves in this browser under `CookieClickerGame-WAMO`. Existing saves from another domain do not transfer automatically: use the game's Options → Export save / Import save. Game assets and code remain attributed to their original creators; the supplied source includes a notice requesting no rehosting. No deployment or permission grant is implied by this local integration.

Run `npm run test:cookieclicker` to check local assets, routing, and the game startup/click/save flow.

## HTML compiler

Open `/compiler` (or `/compiler/`) in development or on the deployed site. Edit HTML, CSS, and JavaScript, then choose **Run code** to open the result in a new browser tab without an iframe. The editor saves drafts locally and can download a combined `index.html`. Full HTML documents, fragments, and inline scripts are supported; use absolute URLs for external assets. JavaScript in the JavaScript tab runs as a classic script after the HTML. Preview code is not sandboxed and shares the site's origin, so only run trusted code. Run `npm run test:compiler` to check document generation and script execution.

## Decrypto

Open `/mafia/` for the multiplayer social deduction game: private rooms, host settings, secret roles, server-run day and night timers, private Mafia and dead chats, reconnects, and rematches. Production uses the existing Node server. For local Vite development, also run `npm run dev:mafia`. Run `npm run test:mafia`; see [the game README](mafia/README.md).

Open `/wardmoor/` for the real-time multiplayer hack-and-slash prototype: one shared world with bots, nine capturable regions, warbands, and renown-unlocked gear. Production uses the existing Node server. For local Vite development, also run `npm run dev:wardmoor`. Run `npm run test:wardmoor`.

Open `/eldyn/` for Hanbin Island, a top-down multiplayer MMO whose combat follows Eldyn's toolbelt model: 78 tools (weapons, shields, duellist maneuvers, ranged weapons, traps, alchemy, heals, stealth, banners and hired troops) in four unlock paths, a 10-slot toolbelt (6 open at the start, the rest opening with Soma tier) where every tool has its own cooldown and an attack keeps you busy while it plays out, fixed-rate turning, and one damage formula for everyone (80 HP, attack and defence modifiers with caps). Soma tiers give one key each (quick at first: tier 1 in a minute or two, tier 3 in about ten; then long: tier 30 takes an average player about 140 hours); Valor lasts one life, grows with itself, drives Soma rewards and gives rank privileges (troop orders, quick travel, faction chat, renaming). The world is a designed archipelago: new players start at the tip of the Hanbin Reach, a peninsula whose single road leads through three gentle regions into the heartland, and bridges lead from there to seven more isles, deadlier the further out they lie. Sound is synthesized in the browser (N mutes). Three public factions plus private factions of up to 10, 58 forts, castles and citadels that fall when only one faction is inside the walls, commandable garrisons, Wood and Gold, and six shared dungeons. `node eldyn/balance.mjs` runs the duel simulator; `npm run test:eldyn` includes its balance gates. Accounts, progress, factions and castle owners are stored in Postgres (`hanbin_*` tables) when `DATABASE_URL` is set, otherwise in memory. Production uses the existing Node server. For local Vite development, also run `npm run dev:eldyn`.

Open `/decrypto/` for the multiplayer codebreaking game: private rooms, two switchable lobby teams, spectators, rotating encryptors, team chat, automatic scoring, tiebreakers, reconnects, and rematches. Production uses the existing Node server. For local Vite development, also run `npm run dev:decrypto`. Run `npm run test:decrypto`; see [the game README](decrypto/README.md).

## Blood on the Clocktower

Open `/botc/` for Ravenswood, a multiplayer Trouble Brewing table with an automated Storyteller. Production uses the existing Node server, and `npm run dev` serves it locally too. Rooms live in server memory, so a restart ends games in progress. Run `npm run test:botc`; see [the game README](ravenswood/README-GAME.md).

## Categories party game

The Node server also serves the standalone multiplayer game in [`categories/`](categories/README.md) at `/categories/`, alongside `/sketch-party/`. Deploy the folder and root `server.js` together using the existing hosting setup. Run `npm run test:categories` for game tests. Friends judge every category through Call Outs; no external service or API key is needed.
