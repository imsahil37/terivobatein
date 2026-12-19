# Terivobatein

Private-room multiplayer drawing, guessing, and voice chat game built for friends (up to 6 players default, configurable up to 8). No database, no public matchmaking — runs completely on free services.

## Features
- Private rooms joined via 5-character code or invite link (`/?room=CODE`)
- Host-controlled lobby settings synced live (max players, draw time, rounds, word choices, hints, custom words / custom-only mode, auto-mute drawer in voice)
- Real-time `800×600` HTML Canvas sync with quadratic smoothing, Pointer Events (desktop mouse + mobile touch), brush, eraser, deterministic scanline flood fill, undo, clear, and replay for late joiners/refreshes
- Original 1,500+ drawable word list + custom words (no repeats within a game)
- Guessing via single chat box with Unicode/diacritic normalization, close-guess warnings, private drawer + guessed-players chat channel, time-scaled scoring, and tie-friendly ranking
- 30-second seat hold reconnection via `localStorage` session token, mid-game join, majority vote kick, direct host kick, and automatic host handoff
- Original SVG avatar builder, synthesized Web Audio sound effects with persisted mute toggle, mobile tabbed layout (Chat / Players) with on-screen keyboard handling, and a friendly "waking up the server" reconnect screen
- Opt-in audio-only voice chat powered by LiveKit Cloud behind a swappable `VoiceProvider` interface

## Local Development

Requirements: **Node 20+** and **npm**.

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Copy the example env file and fill in your LiveKit Cloud credentials (optional — the game works without voice):
   ```bash
   cp .env.example .env
   ```
   *(The server also automatically loads `terivobatein.env` if present. Never commit `.env` or `*.env` files.)*
3. Build and run in production mode (single origin):
   ```bash
   npm run build
   npm start
   ```
   Then open `http://localhost:3000`.
4. Run unit & integration tests:
   ```bash
   npm test
   ```
5. Tunable numbers (timers, scoring, hints, palette, rate limits, room sizes) all live in `shared/src/config.ts`.

## Deploying to Render (Free Tier)

This repo includes a `render.yaml` Blueprint configured as a single Render free web service serving both the client and server from the same origin, with health checks at `/healthz`.

1. **Push your repository to GitHub** (verify `git status` shows no `.env` or `*.env` files):
   ```bash
   git push origin master
   ```
2. **Create the Render web service**:
   - Sign in at [render.com](https://render.com) → **New +** → **Blueprint**.
   - Connect your GitHub repository `terivobatein`.
   - Render will detect `render.yaml` automatically with:
     - **Plan**: Free
     - **Build command**: `npm ci --include=dev && npm run build` *(needed because `NODE_ENV=production` skips `devDependencies` like TypeScript, Vite, and `@types/*` otherwise)*
     - **Start command**: `npm start`
     - **Health check path**: `/healthz`
3. **Set the three LiveKit environment variables** (marked `sync: false` in `render.yaml`, so Render will prompt for them):
   - `LIVEKIT_URL` — your LiveKit Cloud `wss://...` URL
   - `LIVEKIT_API_KEY` — your LiveKit API key
   - `LIVEKIT_API_SECRET` — your LiveKit API secret
   - *(All three are read only on the server and never exposed to clients.)*
4. **Deploy & verify**:
   - Wait for the build to finish and visit `https://<your-app>.onrender.com/healthz` — confirm it returns `{ "status": "ok", "voiceConfigured": true, ... }`.
   - Remember: Render free services sleep when idle. The first visitor after a nap will see the **"Waking up the server..."** message while Render boots (usually 30–60 s).
5. **Playtest matrix**:
   - Test across **Chrome desktop**, **Safari iOS**, and **Chrome Android**:
     - Create a room, join via invite link, sync settings
     - Draw with mouse & touch, use fill bucket, undo, clear, refresh mid-game
     - Play a full game including close guesses, private chat, vote kick / host kick
     - Tap **Join voice** on 2+ devices, confirm clear audio with no echo, mute/unmute, volume slider, and `autoMuteDrawer`
