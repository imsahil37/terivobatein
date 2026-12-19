# Terivobatein Progress

## Completed

### Milestone 1: Skeleton and rooms
- **Monorepo setup** (npm workspaces: `shared`, `server`, `client`, TypeScript everywhere, Node 20+, Vitest):
  - Root `npm run build` builds `shared`, `server`, and `client`.
  - Root `npm start` runs the Express + Socket.IO server serving the built client from the same origin.
  - `GET /healthz` returns `{ status, uptimeSec, rooms }`.
  - `trust proxy` enabled and binds to `process.env.PORT`.
  - Updated `.gitignore` (keeps `.env.example`, ignores `.env*`, `node_modules/`, `dist/`, etc.) and added `.env.example` with placeholders.
- **Shared package** (`shared/src/`):
  - `config.ts`: centralized `GAME_CONFIG` and `AVATAR_OPTIONS` holding all tunable numbers for rooms, settings, timing, scoring, hints, chat, drawing, and rate limits.
  - `types.ts`: shared Socket.IO event names/contracts, room/player/avatar/settings/ack types.
  - `validation.ts`: room code normalization/validation, display name sanitization, custom words parser, settings clamping (`maxPlayers`, bounds, `customWordsOnly` min 10 words), avatar sanitization/randomizer.
- **Server** (`server/src/`):
  - `Room.ts`: player list, host crown tracking, host handoff to next player on leave, host-only validated settings updates.
  - `RoomManager.ts`: cryptographically random unambiguous 5-char room codes, membership tracking, empty-room cleanup timer.
  - `RateLimiter.ts`: reusable sliding-window rate limiter (used for settings updates now; reusable for chat/drawing later).
  - `app.ts` & `index.ts`: Express + Socket.IO server, SPA static serving, `room:create`, `room:join`, `room:leave`, `room:update_settings`, `game:start` (stubbed until Milestone 4).
- **Client** (`client/src/`):
  - Home screen with display name input (persisted in `localStorage`), original SVG avatar preview/picker with Random button, create room, and join room by code or `?room=CODE` invite link.
  - Lobby screen with live player list, host crown icon, empty seat slots, copy code / copy invite link buttons, host-only editable settings synced live (read-only for non-hosts), host-only Start Game button (disabled until >= 2 players), and responsive desktop/mobile layout.
- **Tests**:
  - `shared/src/validation.test.ts` (5 unit tests)
  - `server/src/rooms.test.ts` (3 integration tests covering `/healthz`, 3-client lobby & settings sync, non-host denial, host handoff, room capacity, and unknown room handling)
  - Production smoke test against `node server/dist/index.js` confirming `/healthz`, SPA serving on `/` and `/?room=ABCDE`, and 3-client Socket.IO lobby + settings sync.

## Decisions made
- **Git repository already existed**: Initial commit (`9642a0d`) was already present on `master`, so `git init` was skipped.
- **Room code format**: 5-character uppercase codes from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (ambiguous `O`, `0`, `I`, `1`, `L` excluded).
- **Invite link format**: `/?room=CODE` query parameter (works identically under Vite dev proxy and Express production static serving; URL updates cleanly when creating, joining, or leaving).
- **Start button in Milestone 1**: Visible only to the host and disabled below 2 players. Clicking with >= 2 players emits `game:start` and displays an info notice that the game loop arrives in Milestone 4.
- **`autoMuteDrawer` setting**: Included in `RoomSettings` (default `false`) and synced in the lobby right away so the settings schema matches Section 5.3 from the start.
- **Basic avatar picker included now**: Built a compact original SVG avatar component with color/eyes/mouth/accessory cycling and Random button so joining meets Section 4.1 immediately. Full avatar builder polish remains in Milestone 6.
- **Custom words textarea debouncing**: Host edits are debounced by 250 ms before emitting `room:update_settings` so typing feels smooth while respecting the settings rate limiter.
- **Package manager note**: npm 12 blocked `esbuild` postinstall scripts by default, though `vite build` and `vitest` both ran cleanly without needing approval.

## Known issues / follow-ups
- Headless browser verification (3 actual browser tabs) could not be automated here because no Chrome/Chromium/Playwright binary is installed in this environment. Verified via 3 real Socket.IO clients against the built production server; please open 3 tabs at `http://localhost:3000` after `npm start` to visually confirm.
- Full session-token reconnection grace period (30 s seat hold) and mid-game join are scheduled for Milestone 5.

## Next
- **Milestone 2: Canvas sync** — 800x600 HTML Canvas with Pointer Events (`touch-action: none`), brush, eraser, palette colors, brush sizes, undo, clear, batched command streaming, server drawing log, and replay for late joiners/refreshes.
