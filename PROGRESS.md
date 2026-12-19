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

### Milestone 2: Canvas sync
- **Shared drawing protocol & validation** (`shared/src/`):
  - Added `DRAW_RATE_LIMIT_*`, `MAX_POINTS_PER_STROKE`, and `MAX_STROKE_ID_LENGTH` to `GAME_CONFIG`.
  - Added `DrawPoint`, `StrokeCommand`, `ClearCommand`, `DrawingCommand`, `StrokeChunkPayload`, `DrawSyncPayload`, and `DRAW_*` socket events.
  - Added `clampPoint`, `isAllowedBrushColor`, `isAllowedBrushSize`, and `sanitizeStrokeChunk` (clamping coordinates to `800x600`, validating palette colors & brush sizes, capping points per packet).
- **Server drawing log & relay** (`server/src/`):
  - `DrawingLog.ts`: ordered command log merging streamed stroke chunks into single undoable commands, blocking late chunks for finalized/undone strokes, capping points per stroke and commands per turn, undoable `clear` (deduplicating consecutive clears).
  - `Room.ts`: tracks `drawingLog` and enforces `canDraw(playerId)` (during `LOBBY` before Milestone 4 turns, the host holds the brush).
  - `app.ts`: added rate-limited `draw:stroke_chunk`, `draw:clear`, and `draw:undo` handlers strictly gated to the active drawer; replays full command log (`draw:sync` + `drawingCommands` in join/create ack) to late joiners and refreshed tabs.
- **Client canvas & toolbar** (`client/src/`):
  - `drawing/renderer.ts`: logical `800x600` Canvas 2D renderer with midpoint quadratic-curve smoothing, single-tap dots, white-stroke eraser, and full command replay.
  - `components/DrawingBoard.tsx`: Pointer Events only (`touch-action: none`), offscreen base canvas for smooth 60fps overlay rendering, 35 ms point batching, defensive `setPointerCapture` handling, 20-color 2-row palette, 4 brush sizes, Brush/Eraser/Undo/Clear buttons, keyboard shortcuts (`B`, `E`, `Ctrl/Cmd+Z`), and read-only view for non-drawers.
  - `storage.ts` & `App.tsx`: `sessionStorage`-backed auto-rejoin on tab refresh so refreshing a tab rejoins the room and replays the full picture immediately.
  - `components/LobbyView.tsx` & `AvatarSvg.tsx`: integrated Shared Canvas preview in the lobby with active-drawer `PencilIcon` badge next to the host crown.
- **Tests & browser verification**:
  - `server/src/DrawingLog.test.ts` (3 unit tests) and `server/src/drawing.test.ts` (1 integration test covering relay, coordinate clamping, non-drawer rejection, late-joiner replay, clear, and undo-after-clear). Total Vitest suite: **12/12 passing**.
  - Verified in **3 real Chromium Headless Shell tabs** (2 desktop + 1 mobile touch viewport) via Playwright against the production build:
    - Also retroactively confirmed Milestone 1 lobby & live settings sync (read-only on guests).
    - Confirmed **0 differing pixels (`maxDiff=0`)** across mouse drawing, synthetic touch drawing, eraser, undo eraser, late-joiner mobile replay, refreshed-tab replay, clear, and undo clear, with zero console/page errors.

### Milestone 3: Fill bucket
- **Deterministic scanline flood fill** (`shared/src/`):
  - Added `floodFill.ts` with `parseHexColor` and iterative stack-based `scanlineFloodFill` operating directly on `Uint8ClampedArray` RGBA buffers using integer Chebyshev color distance (`GAME_CONFIG.FILL_COLOR_TOLERANCE`) and a `Uint8Array` visited mask so results are byte-for-byte identical across engines and cannot overflow the call stack or loop infinitely.
  - Added `FillCommand`, `FillPayload`, `EVENTS.DRAW_FILL`, and `sanitizeFillPayload` (integer clamping to `[0..799] × [0..599]`, strict palette color validation).
- **Server command log & relay** (`server/src/`):
  - Added `DrawingLog.appendFill()` (finalizes active stroke, respects `MAX_COMMANDS_PER_TURN`) and rate-limited `draw:fill` handler strictly gated to `room.canDraw(playerId)`.
  - Fill commands are stored directly in `DrawingLog` so `undo` and late-joiner/refresh replay stay exact.
- **Client tool & renderer** (`client/src/`):
  - `drawing/renderer.ts`: handles `type: 'fill'` via `getImageData` -> `scanlineFloodFill` -> `putImageData` inside command replay.
  - `components/DrawingBoard.tsx`: added **Fill** tool button (`data-testid="tool-fill"`, keyboard shortcuts `F`/`G`), `willReadFrequently: true` 2D context option, cell cursor indicator, `applyRemoteFill`, and keeping Fill selected when switching color swatches (skribbl.io-like behavior).
  - Wired `EVENTS.DRAW_FILL` through `LobbyView.tsx` and `App.tsx`.
- **Tests & browser verification**:
  - `shared/src/floodFill.test.ts` (5 unit tests covering hex parsing/payload sanitization, enclosed box fill without leak, tolerance + non-convex U-shape determinism, target-within-tolerance safe termination, and full `800×600` fill).
  - Extended `server/src/drawing.test.ts` with clamped fill relay, non-drawer fill rejection, and undo-fill check. Total Vitest suite: **17/17 passing**.
  - Verified in **3 real Chromium Headless Shell tabs** (2 desktop + 1 mobile late joiner): draw closed box → yellow fill inside → undo → green fill inside → blue fill outside → mobile late-joiner replay, all with **0 differing pixels (`maxDiff=0`)** and zero console/page errors.

## Decisions made
- **Git repository already existed**: Initial commit (`9642a0d`) was already present on `master`, so `git init` was skipped.
- **Room code format**: 5-character uppercase codes from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (ambiguous `O`, `0`, `I`, `1`, `L` excluded).
- **Invite link format**: `/?room=CODE` query parameter (works identically under Vite dev proxy and Express production static serving; URL updates cleanly when creating, joining, or leaving).
- **Start button in Milestone 1**: Visible only to the host and disabled below 2 players. Clicking with >= 2 players emits `game:start` and displays an info notice that the game loop arrives in Milestone 4.
- **`autoMuteDrawer` setting**: Included in `RoomSettings` (default `false`) and synced in the lobby right away so the settings schema matches Section 5.3 from the start.
- **Basic avatar picker included now**: Built a compact original SVG avatar component with color/eyes/mouth/accessory cycling and Random button so joining meets Section 4.1 immediately. Full avatar builder polish remains in Milestone 6.
- **Custom words textarea debouncing**: Host edits are debounced by 250 ms before emitting `room:update_settings` so typing feels smooth while respecting the settings rate limiter.
- **Package manager note**: npm 12 blocked `esbuild` postinstall scripts by default, though `vite build` and `vitest` both ran cleanly without needing approval.

- **Milestone 2 lobby canvas drawer**: Before Milestone 4 introduces turn rotation, `Room.getActiveDrawerId()` returns `hostId` during `LOBBY` so server-side drawer-only validation is enforced immediately while allowing live drawing, replay, and refresh checks.
- **Undoable `clear`**: Clearing appends a `{ type: 'clear' }` command to `DrawingLog` (rather than wiping the log), so Clear replays identically and can be undone cleanly. Consecutive clears are deduplicated.
- **Tab refresh auto-rejoin**: Stored `activeRoomCode` in `sessionStorage` so refreshing a tab automatically rejoins the room and immediately receives the replayed `DrawingLog` (full 30 s seat-hold reconnection still arrives in Milestone 5).
- **Defensive pointer capture**: Wrapped `setPointerCapture`/`releasePointerCapture` in `try/catch` so synthetic `PointerEvent` dispatches and edge-case mobile browsers don't throw.
- **Headless browser testing**: Used the installed Playwright `chromium_headless_shell-1260` binary for real multi-tab verification (also confirmed Milestone 1's 3-tab check visually).

- **Shared deterministic flood fill**: Placed `scanlineFloodFill` in `shared/src/floodFill.ts` using integer Chebyshev distance and a visited mask so it can be unit-tested cleanly in Node without DOM mocks and guarantees identical pixels across every client.
- **Color swatch with Fill active**: Clicking a palette swatch while `tool === 'fill'` keeps Fill selected (matching skribbl.io); clicking a swatch while `tool === 'eraser'` switches back to Brush.
- **Keyboard shortcuts**: Added `F` and `G` for Fill (alongside `B` brush, `E` eraser, `Ctrl/Cmd+Z` undo).

## Known issues / follow-ups
- Full session-token reconnection grace period (30 s seat hold so a refreshing host keeps the crown even with other players present) and mid-game join are scheduled for Milestone 5.

## Next
- **Milestone 4: Game loop** — original 1,500+ word list + custom words, turn order, word choice, server timer, hints, guessing with Unicode/diacritic normalization and close-guess detection, private guesser/drawer chat, scoring, turn-end and game-end podium screens, and a scripted 3-player Socket.IO bot test verifying scoring and zero secret-word leaks.
