# Terivobatein: build plan

Terivobatein is a private-room multiplayer drawing and guessing game that mimics skribbl.io's gameplay, with voice chat. It is for a handful of friends (up to 6 players per room), runs fully on free services, and works on desktop and mobile browsers.

You are the coding agent. Read this whole file first, then work through the milestones in section 6 one at a time.

## 1. Working rules

- Write original code, original art, original sounds and an original word list. Match skribbl.io's gameplay behavior, not its code or assets. Do not fetch, scrape or copy skribbl.io's client code. If you want a reference for game logic, you may read a permissively licensed open-source skribbl-style clone, but check its license first and still write your own implementation.
- Work one milestone at a time. After finishing a milestone: run the tests, run its acceptance check, commit with a clear message, update `PROGRESS.md` (what is done, what is next, known issues), then stop and report to the user. Do not start the next milestone until the user says to continue.
- Keep every tunable number in `shared/src/config.ts` so the user can adjust values after playtesting.
- Never commit secrets. `.env` must be in `.gitignore`. Provide `.env.example` with placeholder values.
- If a requirement here is ambiguous or conflicts with reality, pick the most skribbl.io-like behavior, note the decision in `PROGRESS.md`, and continue.
- You cannot deploy or sign in to external services. Anything needing the user's accounts is called out explicitly in milestones 7 and 8: stop there and tell the user exactly what to do.

## 2. Constraints

- Game name: Terivobatein.
- Private rooms only, joined by link or short code. No public matchmaking.
- Fully free to run, no database, no paid services. All state is in server memory. A restart ends active games, which is acceptable.
- The server may sleep when idle (Render free tier). Do not add keep-alive tricks. Clients should simply keep retrying the connection and show a "waking up the server" message while connecting.
- Desktop and mobile (Chrome, Safari iOS, Chrome Android).
- Extras in scope: custom words, avatars, sound effects. Voice chat via LiveKit Cloud.

## 3. Stack

- TypeScript everywhere, Node 20+.
- Server: Express + Socket.IO.
- Client: Vite + React + TypeScript. Drawing uses the plain HTML Canvas API.
- Voice: `livekit-server-sdk` on the server (token endpoint), `livekit-client` in the browser.
- Tests: Vitest.
- Repo layout (npm workspaces):
  - `shared/`: types, event names, config constants (`config.ts`)
  - `server/`: game server and voice token endpoint
  - `client/`: React app
- One `npm run build` builds the client and server. One `npm start` runs the server, which also serves the built client from the same origin.
- Expose `GET /healthz`.

## 4. Game behavior spec

Values marked (tune) are best-known approximations of skribbl.io. Put them in `config.ts`.

### 4.1 Rooms and lobby

- Creating a room generates a short code and an invite link. The creator is the host (crown icon).
- Joining needs a display name and an avatar. Default max players: 6 (configurable up to 8).
- Host-only settings, changeable in the lobby and synced live to everyone:
  - Max players
  - Draw time: 15 to 240 s, default 80
  - Rounds: 2 to 10, default 3
  - Word choices offered to the drawer: 1 to 5, default 3
  - Hints: 0 to 5, default 2
  - Custom words: textarea (comma or newline separated), plus a "use custom words only" checkbox (requires at least 10 custom words (tune))
- Non-hosts see settings read-only. Only the host sees the Start button. A game needs at least 2 players.
- If the host leaves, the host role passes to the next player.
- Players may join mid-game. They see the current canvas and word hint, and draw from the next round on.

### 4.2 Game flow

A game is N rounds. In each round, every player draws once, in a fixed order.

Each turn:

1. Announce the drawer. Others see "[Name] is choosing a word".
2. The drawer gets the word choices and has 15 s (tune) to pick. If they do not pick, the server picks randomly.
3. Drawing phase starts. The drawer sees the full word. Everyone else sees blanks with the correct length. Spaces and hyphens in the word are shown literally, not as blanks.
4. The server-owned timer counts down. Hints reveal random letters at evenly spaced times, up to the hint limit. Never reveal so many letters that no blank remains. Do not give hints for very short words (tune).
5. The turn ends when the timer hits zero or all non-drawers have guessed.
6. Turn-end screen for about 5 s: the word is revealed and each player's score gain for the turn is shown.
7. Next drawer.

Other timing rules:

- When the first player guesses correctly, if more than 30 s remain, the timer drops to 30 s (tune).
- After the last turn of the last round: show a podium for the top 3 and the full ranked list, then return to the lobby after about 10 s or on host click, with scores reset.
- If the drawer disconnects, end the turn immediately with no drawer score. If fewer than 2 players remain, return to the lobby.
- A word never repeats within one game.

### 4.3 Scoring (tune)

- Guesser: points scale with the fraction of time remaining when they guess, about 500 for an instant guess, with a small minimum so late correct guesses still score.
- Drawer: roughly the average of the guessers' points for that turn. If nobody guesses, the drawer gets 0.
- Scores accumulate across rounds. Ties share rank.

### 4.4 Chat and guessing

- All text input goes through one chat box. A guess is just a chat message.
- Comparison is case-insensitive, trims whitespace, and normalizes Unicode and diacritics.
- Correct guess: the guess text is not shown. Everyone sees a green system line "[Name] guessed the word!" and that player's row in the player list turns green.
- Close guess (edit distance of 1 (tune)): only the guesser sees a yellow line "'[text]' is close!". The text is not broadcast.
- Players who already guessed, plus the drawer, chat in a private channel visible only to each other. Players who have not guessed cannot see those messages.
- System messages: player joined, player left, drawer chosen, word revealed, vote-kick results.
- Server-side rate limit on chat. Max message length 100 characters.
- The secret word is sent only to the drawer, and revealed to everyone at turn end. Hints go to guessers as a pattern string, never as the word.

### 4.5 Drawing

- Fixed logical canvas of 800x600, scaled with CSS to fit the screen. All coordinates are logical units.
- Tools: brush, eraser, fill bucket, clear, undo. Palette of about 20 colors in two rows, and 4 brush sizes.
- Only the current drawer can draw. Everyone else sees a read-only canvas.
- Use Pointer Events (not mouse events). Set `touch-action: none` on the canvas.
- The canvas clears at the start of each turn.
- The server keeps the ordered list of drawing commands for the current turn and replays it to anyone who joins or reconnects.

### 4.6 Players list, avatars, sounds, moderation

- Player list sorted by score: rank, name, score, avatar, pencil icon on the current drawer, crown on the host, green highlight for those who guessed this turn.
- Avatars are built from parts (color, eyes, mouth, optional accessory) with a Random button, drawn as original SVG components.
- Sounds (original or CC0): countdown tick in the last 10 s, correct guess, turn start, player join and leave, game over. Add a global mute toggle saved in localStorage.
- Vote kick: any player can vote against another player, and a majority kicks them. The host can kick directly.

### 4.7 Layout

- Desktop: players on the left; canvas in the center with a top bar (round, timer, word or blanks) and tools below; chat on the right.
- Mobile: canvas on top, tools below, then a tabbed panel switching between chat and players. The on-screen keyboard must not cover the canvas or the word display.

## 5. Architecture

### 5.1 Server modules

- `RoomManager`: creates rooms and short codes, removes empty rooms after a grace period.
- `Room`: settings, players, host, and the game state machine.
- Game states: LOBBY, CHOOSING_WORD, DRAWING, TURN_END, GAME_END. The server drives them with timers.
- `WordService`: loads the built-in word list (write an original list of at least 1,500 common drawable nouns, verbs and objects), merges custom words, picks choices without repeats.
- `GuessService`: normalization and close-guess check. `ScoreService`. `HintService`.
- `DrawingLog`: ordered command list for the current turn, used for replay and undo.
- Reconnection: each player has a session token stored in localStorage. If the socket drops, hold the seat for about 30 s so a refresh or reconnect keeps their place and score.

### 5.2 Drawing sync

- Send commands, never images: `stroke` (points, color, size), `fill` (x, y, color), `clear`, `undo`.
- Batch points and flush every 30 to 50 ms. Smooth with quadratic curves when rendering.
- The server validates (only the current drawer, coordinates clamped, point counts and message rates capped), appends to the log, and relays to the room.
- Undo removes the last command from the log, and all clients redraw from the log.
- Fill sends only the click point and color. Every client runs the same deterministic scanline flood fill, replaying commands in log order, with a small color tolerance, so all canvases match. Test this early and carefully.

### 5.3 Voice (LiveKit Cloud, audio only)

- One LiveKit room per game room code.
- `POST /api/voice-token` takes the room code and the player's session token, verifies the player is in that room, and returns a short-lived JWT built with `livekit-server-sdk`.
- Environment variables: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. These are read only on the server.
- Client uses `livekit-client`. A visible "Join voice" button triggers the mic permission prompt (needed for iOS Safari). Voice is opt-in per player and the game works fine without it.
- UI: mute and unmute, speaking-indicator ring on each avatar in the players list, per-player volume slider, leave voice.
- Room setting, off by default: auto-mute the drawer during their own turn.
- Put everything behind a `VoiceProvider` interface (`join`, `leave`, `setMuted`, `onSpeakingChanged`, and so on) so another implementation (for example a WebRTC mesh) could be swapped in later.
- Mic access needs HTTPS. Localhost works for development.

### 5.4 Hosting target

- A single Render free web service serving both client and server.
- Build command: `npm ci && npm run build`. Start command: `npm start`. Health check path: `/healthz`.
- Listen on `process.env.PORT`. Trust the proxy. Socket.IO runs same-origin.

## 6. Milestones

For each, do the work, run the tests, check the acceptance criteria, commit, update `PROGRESS.md`, then stop and report.

1. **Skeleton and rooms.** Monorepo setup, shared types and config, create and join a room by code or link, lobby with live player list, host crown, host settings synced, `.env.example`, `.gitignore`, `PROGRESS.md`. Check: three browser tabs see the same lobby and settings changes instantly.
2. **Canvas sync.** Brush, eraser, colors, sizes, undo, clear. Command log with replay for late joiners. Check: touch and mouse drawing appear identically on another client, and a refreshed tab shows the full picture.
3. **Fill bucket.** Deterministic flood fill in the command log. Add unit tests. Check: draw, fill, undo, fill again on two clients and compare the resulting pixels.
4. **Game loop.** Turn order, word choice, timer, hints, guessing, close guess, private guesser chat, scoring, turn-end and game-end screens. Include the original word list and custom words. Check: a scripted 3-player game (write a Socket.IO bot client) completes all rounds with correct scores, and the secret word never appears in any message sent to a non-drawer before turn end.
5. **Robustness.** Drawer disconnect, host handoff, reconnect with session token, mid-game join, vote kick, rate limiting, empty-room cleanup. Check: closing and refreshing tabs in every phase never crashes the server or stalls the game.
6. **Polish.** Avatar builder, sounds with mute toggle, mobile layout, on-screen keyboard handling, "waking up the server" connection screen. Check: a full game works on a phone and a laptop together.
7. **Voice.** Token endpoint, join, mute, speaking indicators, volume sliders, `VoiceProvider` interface. This needs the user's LiveKit credentials: before testing, tell the user to put `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in their local `.env`, and wait for confirmation. Check: with 2 or more devices in one room, everyone hears each other with no echo, and muting works.
8. **Deploy prep.** Add a `render.yaml` (free plan, build and start commands, health check path, the three LiveKit variables marked as not synced), a README section with the exact deploy steps, and confirm `npm ci && npm run build && npm start` works from a clean checkout. Then stop and tell the user the manual steps: push to GitHub, create the Render web service, set the environment variables, and playtest.

## 7. Testing

- Unit tests (Vitest): guess normalization, close-guess logic, scoring, hint selection, word picking, flood fill.
- A bot client script that plays full games against the server.
- Manual device matrix at the end: Chrome desktop, Safari iOS, Chrome Android.
- Security checklist: the secret word is never sent early, drawing commands are accepted only from the current drawer, all payloads are size-limited, voice tokens are issued only to members of that room.
