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

### Milestone 4: Game loop
- **Original word list** (`server/src/words.ts`):
  - Hand-curated original drawable word list of 1,500+ unique entries across animals, food, household, clothing, nature/space, vehicles, places, tools/tech, sports/music, people/fantasy, body, actions/verbs, and everyday objects (including multi-word and hyphenated terms like `ice cream`, `t-shirt`, `merry-go-round`).
- **Shared game & chat protocol** (`shared/src/types.ts`):
  - Added `TurnPlayerScore`, `ChatMessage`, `ChatMessageKind`, `WordChoicesPayload`, `SecretWordPayload`, `rank` on `PlayerSummary`, timer/hint/reveal/score fields on `RoomSnapshot`, and events `GAME_WORD_CHOICES`, `GAME_CHOOSE_WORD`, `GAME_SECRET_WORD`, `GAME_RETURN_LOBBY`, `CHAT_SEND`, `CHAT_MESSAGE`.
- **Server game services** (`server/src/`):
  - `WordService.ts`: merges custom words with built-in pool (or custom-only when `>= 10` words) and picks choices without repeats within a game.
  - `GuessService.ts`: NFKD Unicode/diacritic/whitespace/case normalization + iterative Levenshtein close-guess check (`<= 1`).
  - `ScoreService.ts`: time-scaled guesser points (`50–500`), rounded-average drawer points (`0` if nobody guesses), and competition ranking where ties share rank.
  - `HintService.ts`: blank pattern formatter preserving literal spaces/hyphens, skips very short words (`< 3` letters), evenly spaced reveal schedule that always leaves blanks remaining.
- **Server state machine** (`Room.ts`, `RoomManager.ts`, `app.ts`):
  - Drives `LOBBY` → `CHOOSING_WORD` → `DRAWING` → `TURN_END` → `GAME_END` → `LOBBY` with server-owned timers and optional `roomTimings` override for fast automated testing.
  - Auto-picks a random word if the drawer doesn't pick in time; drops timer to `30 s` on first correct guess; ends turn immediately when all non-drawers guess or drawer leaves (with `0` drawer points); returns to lobby if `< 2` players remain or on `GAME_END` timeout/host click with scores reset.
  - Chat box handles guessing, hides correct guess text, sends close-guess hints only to the guesser, isolates private drawer+guessed chat from unguessed players, and rate-limits chat (`CHAT_RATE_LIMIT_*`, max 100 chars).
  - Security: secret word and word choices are sent strictly to the drawer's socket; `settings.customWordsRaw` is masked (`''`) during active games so guessers cannot inspect custom words via DevTools; `TURN_END` state emits before the reveal system chat line.
- **Client game UI** (`client/src/`):
  - `components/ChatPanel.tsx`: single chat/guess input with color-coded `chat`, `private_chat` (`[G]`), `system`, `correct`, and `close` messages.
  - `components/GameView.tsx`: skribbl.io-style 3-column desktop layout (ranked players left, canvas + top round/timer/word bar center, chat right) with overlays for word choice, turn-end word reveal & score gains, and top-3 podium + host Return to Lobby button.
- **Tests & browser verification**:
  - `server/src/services.test.ts` (6 unit test suites confirming `>= 1,500` unique built-in words, custom word merging/no-repeat, normalization, Levenshtein close guess, scoring & tie ranking, hint formatting & caps).
  - `server/src/game-bot.test.ts`: scripted 3-player Socket.IO bot playing 2 full rounds (6 turns) verifying close-guess isolation, correct guess hiding, private chat isolation, auto-pick word timeout, zero-point drawer turn, exact rounded-average drawer points, zero word repeats, **zero secret-word leaks**, `GAME_END`, and auto-return to `LOBBY` with reset scores. Total Vitest suite: **24/24 passing**.
  - Verified in **3 real Chromium Headless Shell tabs** (drawer, guessed player, still-guessing player): confirmed word choice, blanks vs secret word, live stroke sync, timer dropping to `30` on first guess, green row highlight, private chat isolation, turn-end reveal & score math (`(498+212)/2 = 355`), and zero console/page errors.

### Milestone 5: Robustness
- **Shared moderation & reconnect protocol** (`shared/src/`):
  - Added `KICK_RATE_LIMIT_*` to `GAME_CONFIG`.
  - Added `ROOM_VOTE_KICK`, `ROOM_HOST_KICK`, `ROOM_KICKED` events, `kickVotes` / `kickVotesNeeded` on `RoomSnapshot`, and `reconnected` on `JoinRoomSuccess`.
- **30 s seat hold & session-token reconnection** (`server/src/Room.ts`, `RoomManager.ts`, `app.ts`):
  - `disconnect` marks players offline (`connected: false`) and holds their seat, score, host crown, and turn-order slot for `RECONNECT_GRACE_MS` (30 s).
  - If the active drawer disconnects during `CHOOSING_WORD` or `DRAWING`, the turn ends immediately with `0` drawer points so the room never stalls.
  - Reconnecting with the same `sessionToken` cancels the grace timer, restores the exact seat/score/crown (even if the room is full), replays the canvas, and restores private drawer state if applicable.
  - Explicit `room:leave` removes immediately, hands off host right away, and schedules empty-room cleanup.
  - Abandoned seats expire after the grace period, transfer the crown if needed, return to lobby if `< 2` players remain, and trigger empty-room cleanup (`emptyRoomTtlMs` configurable for tests).
- **Mid-game join**:
  - New players joining during an active game immediately receive the current canvas and word hint (never the secret word), can guess right away, and are queued into `pendingNextRoundPlayers` to draw starting next round.
- **Vote kick & direct host kick**:
  - Majority vote kick (`max(2, floor(connected / 2) + 1)`) for rooms with `>= 3` players; direct host kick anytime; rate-limited via `SlidingWindowRateLimiter`.
  - Kicked players receive `room:kicked`, leave immediately without seat hold, and their `sessionToken` is blocked from rejoining that room.
- **Client UI** (`client/src/`):
  - Shows dimmed `.is-offline` row with `Reconnecting...` label during seat hold.
  - Adds compact **Kick** (host) and **Vote** / `votes/needed` (non-host, `>= 3` connected players) buttons in both `LobbyView` and `GameView`.
  - Handles `ROOM_KICKED` cleanly by clearing `sessionStorage`, returning to `HomeView`, and showing the reason.
  - Automatic room rejoin on socket reconnect (brief network drops as well as full page refreshes).
- **Tests & browser verification**:
  - `server/src/robustness.test.ts` (3 integration tests covering seat hold + reconnect + drawer disconnect 0 pts + mid-game join, abandoned host expiry/handoff + empty-room cleanup, and majority vote kick + direct host kick + blocked rejoin + chat rate limiting). Total Vitest suite: **27/27 passing**.
  - Verified in **3 real Chromium Headless Shell tabs**: lobby host refresh keeps crown, choosing-word drawer refresh ends turn without stalling, mid-game join during drawing sees blanks only, guesser refresh mid-game keeps seat & score, and host kick returns kicked tab to HomeView with alert — zero console/page errors.

### Milestone 6: Polish
- **Original Web Audio sound effects & mute toggle** (`client/src/`):
  - `sound.ts`: zero-dependency Web Audio synthesizer for `tick` (last 10 s of drawing), `correct`, `turnStart`, `join`, `leave`, and `gameOver`. Lazily creates and unlocks `AudioContext` on first user gesture for iOS Safari/Chrome compatibility.
  - `components/MuteButton.tsx`: global mute toggle persisted in `localStorage` (`terivobatein:muted`), available on Home, Lobby, and Game screens.
- **Upgraded Avatar Builder** (`client/src/components/AvatarBuilder.tsx`):
  - Circular animated preview, Random button, single-row 10-color grid, and `‹ / ›` steppers for Eyes, Mouth, and Gear.
- **"Waking up the server" connection UI** (`App.tsx`, `HomeView.tsx`, `styles.css`):
  - Shows a reassuring animated spinner card on `HomeView` and a sticky top reconnecting bar inside rooms when disconnected or retrying (no keep-alive tricks — purely client retry feedback).
- **Mobile tabbed layout & on-screen keyboard handling** (`GameView.tsx`, `styles.css`):
  - At `<= 960px`: compact pinned top bar (round, timer, mute, leave, full-width word blanks), 4:3 canvas on top, tools below, and a **Chat / Players** tab switcher with unread message badge.
  - Tracks `window.visualViewport` resize to add `.is-keyboard-open` when the on-screen keyboard shrinks the viewport, capping height and shrinking the canvas cleanly so the keyboard never covers the canvas or word display.
  - Widened desktop Players column (`minmax(248px, 290px)`) so `"Alice (you)"` + pencil + crown icons no longer truncate.
- **Verification**:
  - `npm run build` passed cleanly; `npm test`: **27/27 passing**.
  - Verified **laptop (1360×860) + phone (390×844 touch)** live game in Chromium Headless Shell: avatar builder steppers, mute toggle persistence across reload, live drawing & mobile Chat/Players tab switching, guessing to turn end, desktop name non-truncation, and `"Waking up the server..."` banner when Socket.IO is unreachable — zero console/page errors.

### Milestone 7: Voice
- **Security & dependencies**:
  - Added `*.env` to `.gitignore` so `terivobatein.env` can never be committed.
  - Installed `livekit-server-sdk` (server) and `livekit-client` (client).
- **Server token endpoint** (`server/src/app.ts`, `index.ts`):
  - Loads `.env` and optional `terivobatein.env` without ever logging secrets.
  - `POST /api/voice-token`: validates room existence, rate-limits (`VOICE_TOKEN_RATE_LIMIT_*`), rejects kicked tokens and non-members (`403`), returns `503` cleanly when unconfigured, and issues a short-lived `AccessToken` JWT scoped to `terivobatein-<roomCode>` (`canPublish: true`, `canSubscribe: true`, `canPublishData: false`).
  - Added `voiceConfigured` boolean to `GET /healthz`.
- **Client voice architecture & UI** (`client/src/`):
  - `voice/VoiceProvider.ts`: swappable audio-only voice interface (`join`, `leave`, `setMuted`, `setParticipantVolume`, state/speaking/participants/error listeners).
  - `voice/LiveKitVoiceProvider.ts`: `livekit-client` adapter with echo cancellation, noise suppression, auto gain control, Safari/iOS-friendly mic prompt inside user gesture, `startAudio()`, hidden managed `<audio>` elements, and per-participant volume control.
  - `components/VoiceControls.tsx`, `App.tsx`, `LobbyView.tsx`, `GameView.tsx`, `styles.css`: visible **Join voice**, **Mic On/Off**, and **Leave voice** buttons; green speaking-indicator ring around avatars; per-player volume slider on remote players in voice; automatic drawer muting during their own drawing turn when `autoMuteDrawer` is enabled (preserving manual mute).
- **Tests & live verification**:
  - `server/src/voice.test.ts` (2 security integration tests covering 400/403/404/503, cross-room rejection, JWT claim verification, and ensuring API secrets never leak). Total Vitest suite: **29/29 passing**.
  - Verified **2 real Chromium Headless Shell tabs** (with fake mic streams) connecting live to **LiveKit Cloud** via `terivobatein.env`: both obtained HTTP 200 tokens, joined the voice room, displayed each other's per-player `Vol 100%` slider, toggled manual mute (`Mic Off`), auto-muted the drawer during their turn (`Muted (drawing)`), and left cleanly.

### Milestone 8: Deploy prep
- **Render Blueprint** (`render.yaml`):
  - Single free web service serving both client and server from the same origin (`runtime: node`, `plan: free`).
  - Build command: `npm ci && npm run build`, Start command: `npm start`, Health check path: `/healthz`.
  - Sets `NODE_ENV=production` and marks `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` as `sync: false`.
- **Documentation** (`README.MD`):
  - Added features overview, local development instructions, exact GitHub → Render deploy steps, environment variable setup, and final device playtest matrix (Chrome desktop, Safari iOS, Chrome Android).
- **Package sync**:
  - Committed `package.json` alongside the already-committed `package-lock.json` so `npm ci` succeeds cleanly from a fresh clone.
- **Clean-checkout verification**:
  - Cloned into `/tmp/terivobatein-clean-check` and confirmed `npm ci && npm run build && npm test` (**29/29 passing**) and `npm start` serving `/healthz` (`200`) and `/` (`200`), then removed the temp clone.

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

- **Masking `customWordsRaw` during active games**: The bot leak-checker caught that `room:state` carried `settings.customWordsRaw` during `DRAWING`. Fixed by blanking `customWordsRaw` in snapshots whenever `phase !== 'LOBBY'` while preserving `customWordCount` and keeping the real list on the server.
- **Reveal ordering on `TURN_END`**: Emit `ROOM_STATE` (`phase: 'TURN_END'`) before the `"The word was: ..."` system chat line so clients never receive the revealed word while still in `DRAWING`.
- **Hint cap formula**: At most `Math.min(hintLimit, Math.floor((revealableLetters - 1) / 2))`, skipping words shorter than 3 letters, so hints help without revealing the whole word.
- **Fast test timings**: Added optional `roomTimings` on `createServerApp()` so the 3-player bot test executes a full 6-turn game in ~4 seconds while production uses `GAME_CONFIG` defaults.

- **Disconnect vs explicit Leave**: Clicking `Leave` removes a player immediately (instant host handoff / cleanup), while a dropped socket holds the seat for 30 s (`RECONNECT_GRACE_MS`) so refreshes keep place, score, and crown. Drawer disconnects still end the current turn immediately with `0` drawer points so gameplay never stalls.
- **Majority vote kick threshold**: `Math.max(2, Math.floor(connectedCount / 2) + 1)` so 3 players need 2 votes, 4 need 3, 5 need 3, 6 need 4 (prevents solo kicking in 2-player rooms).
- **Disconnected non-drawers in `allNonDrawersGuessed`**: Only connected non-drawers are required to guess so a dropped player cannot stall the turn timer for 80 s.
- **Mid-game join turn order**: Added to `pendingNextRoundPlayers` and appended to `turnOrder` when the next round starts, matching Section 4.1.

- **Synthesized Web Audio sounds**: Used pure Web Audio API tones/sweeps in `sound.ts` instead of external audio files so sounds are 100% original, instant, offline-safe, and add zero bundle weight.
- **Single-DOM mobile tabs**: Used `data-mobile-tab` CSS toggling on `.game-grid` so switching between Chat and Players on mobile never loses chat scroll position or input draft text.
- **Keyboard handling**: Paired `interactive-widget=resizes-content` in `index.html` with a `window.visualViewport` height threshold (`< 0.78 * innerHeight`) so both Android Chrome and iOS Safari keep the word bar and canvas visible above the on-screen keyboard.

- **`.env` filename hardening**: Added `*.env` to `.gitignore` alongside `.env*` after noticing `terivobatein.env` was not matched by `.env*`. Server loads standard `.env` first and optionally `terivobatein.env` (`override: false`).
- **Voice token scope**: JWTs grant `roomJoin`, `canPublish`, `canSubscribe`, and explicitly disable `canPublishData` (`false`) since all game state flows over Socket.IO.
- **Auto-mute drawer state**: Tracks whether muting was applied automatically (`autoMutedRef`) so ending a drawing turn only unmutes players who were auto-muted, never overriding a manual mute.

## Known issues / follow-ups
- Automated Chromium verification uses fake audio devices; please test voice chat with 2+ real physical devices (e.g., Chrome desktop, Safari iOS, Chrome Android) to confirm echo cancellation and real mic muting.
- Vite prints a benign chunk-size advisory (> 500 kB) after adding `livekit-client`; app loads cleanly and gzipped bundle is ~268 kB.

## Next
- **All 8 build-plan milestones are complete.** Manual steps remaining for the user:
  1. Push `master` to GitHub.
  2. Create the Render Blueprint web service from `render.yaml`.
  3. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in Render.
  4. Verify `/healthz` returns `voiceConfigured: true` and playtest on desktop + phone.
