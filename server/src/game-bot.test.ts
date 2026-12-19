import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  EVENTS,
  randomAvatar,
  type ChatMessage,
  type ClientToServerEvents,
  type JoinRoomSuccess,
  type RoomSnapshot,
  type SecretWordPayload,
  type ServerToClientEvents,
  type SocketAck,
  type WordChoicesPayload,
} from '@terivobatein/shared';
import { createServerApp } from './app.js';
import { normalizeGuess } from './GuessService.js';

type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface Bot {
  name: string;
  id: string;
  socket: BotSocket;
  latestState: RoomSnapshot | null;
  chatLog: ChatMessage[];
  wordChoices: WordChoicesPayload | null;
  secretWord: string | null;
  /** Raw JSON string of every non-TURN_END/GAME_END event received by this bot */
  receivedDuringSecretPhase: string[];
}

function connectBot(baseUrl: string): Promise<BotSocket> {
  return new Promise((resolve, reject) => {
    const socket: BotSocket = createClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 5000,
): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (predicate()) return resolve();
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`Timed out waiting for: ${label}`));
      }
      setTimeout(tick, 15);
    };
    tick();
  });
}

function makeCloseTypo(word: string): string {
  // Flip one letter at the end while preserving length / edit distance 1
  const last = word[word.length - 1] ?? 'a';
  const replacement = last === 'z' ? 'x' : 'z';
  return word.slice(0, -1) + replacement;
}

describe('3-player scripted bot game (Milestone 4)', () => {
  let closeServer: (() => Promise<void>) | null = null;
  const sockets: BotSocket[] = [];

  afterEach(async () => {
    while (sockets.length > 0) sockets.pop()!.disconnect();
    if (closeServer) {
      await closeServer();
      closeServer = null;
    }
  });

  it('plays all rounds with accurate scoring, private chat, no word repeats, and zero secret-word leaks', async () => {
    const server = createServerApp({
      corsOrigin: true,
      clientDistPath: '/nonexistent',
      roomTimings: {
        wordChoiceMs: 250,
        drawTimeOverrideMs: 1200,
        firstGuessCapMs: 500,
        turnEndMs: 120,
        gameEndMs: 300,
      },
    });
    closeServer = server.close;
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', () => resolve()),
    );
    const addr = server.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Distinctive custom words unlikely to collide with UI/system words
    const customWords = [
      'platypus',
      'xylophone',
      'avocado',
      'lighthouse',
      't-shirt',
      'submariner',
      'ice cream',
      'kangaroo',
      'cinnamon',
      'chameleon',
    ];

    const bots: Bot[] = [];
    let currentSecretWord: string | null = null;
    let currentDrawerId: string | null = null;

    const recordPayload = (bot: Bot, eventName: string, payload: unknown) => {
      const phase = bot.latestState?.phase;
      if (
        currentSecretWord &&
        bot.id !== currentDrawerId &&
        (phase === 'CHOOSING_WORD' || phase === 'DRAWING')
      ) {
        const serialized = JSON.stringify(payload).toLowerCase();
        // Exclude only the bot's own close-guess echo (it literally quotes what the bot typed)
        const isOwnCloseEcho =
          eventName === EVENTS.CHAT_MESSAGE &&
          (payload as ChatMessage)?.kind === 'close';
        if (!isOwnCloseEcho) {
          bot.receivedDuringSecretPhase.push(`${eventName}:${serialized}`);
        }
      }
    };

    for (const name of ['Alice', 'Bob', 'Cara']) {
      const socket = await connectBot(baseUrl);
      sockets.push(socket);
      const bot: Bot = {
        name,
        id: '',
        socket,
        latestState: null,
        chatLog: [],
        wordChoices: null,
        secretWord: null,
        receivedDuringSecretPhase: [],
      };
      socket.on(EVENTS.ROOM_STATE, (snap) => {
        bot.latestState = snap;
        recordPayload(bot, EVENTS.ROOM_STATE, snap);
      });
      socket.on(EVENTS.GAME_WORD_CHOICES, (payload) => {
        bot.wordChoices = payload;
        recordPayload(bot, EVENTS.GAME_WORD_CHOICES, payload);
      });
      socket.on(EVENTS.GAME_SECRET_WORD, (payload) => {
        bot.secretWord = payload.word;
        recordPayload(bot, EVENTS.GAME_SECRET_WORD, payload);
      });
      socket.on(EVENTS.CHAT_MESSAGE, (msg) => {
        bot.chatLog.push(msg);
        recordPayload(bot, EVENTS.CHAT_MESSAGE, msg);
      });
      bots.push(bot);
    }

    const [alice, bob, cara] = bots as [Bot, Bot, Bot];

    const created = await new Promise<SocketAck<JoinRoomSuccess>>((res) =>
      alice.socket.emit(EVENTS.ROOM_CREATE, { name: 'Alice', avatar: randomAvatar() }, res),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    alice.id = created.data.playerId;
    const code = created.data.room.code;

    for (const guest of [bob, cara]) {
      const joined = await new Promise<SocketAck<JoinRoomSuccess>>((res) =>
        guest.socket.emit(
          EVENTS.ROOM_JOIN,
          { code, name: guest.name, avatar: randomAvatar() },
          res,
        ),
      );
      expect(joined.ok).toBe(true);
      if (!joined.ok) return;
      guest.id = joined.data.playerId;
    }

    // Configure 2 rounds, custom words only (10 unique distinctive words), 2 hints
    await new Promise<SocketAck>((res) =>
      alice.socket.emit(
        EVENTS.ROOM_UPDATE_SETTINGS,
        {
          rounds: 2,
          wordChoices: 3,
          hints: 2,
          customWordsRaw: customWords.join(', '),
          customWordsOnly: true,
        },
        res,
      ),
    );

    const startRes = await new Promise<SocketAck>((res) =>
      alice.socket.emit(EVENTS.GAME_START, res),
    );
    expect(startRes.ok).toBe(true);

    const usedWords = new Set<string>();
    const totalExpectedTurns = 6; // 2 rounds * 3 players

    for (let turn = 1; turn <= totalExpectedTurns; turn += 1) {
      await waitFor(
        () => alice.latestState?.phase === 'CHOOSING_WORD',
        `turn ${turn} CHOOSING_WORD`,
      );
      const drawerId = alice.latestState!.turnDrawerId!;
      const drawer = bots.find((b) => b.id === drawerId)!;
      const guessers = bots.filter((b) => b.id !== drawerId);

      // Reset per-turn capture buffers
      currentDrawerId = drawerId;
      currentSecretWord = null;
      for (const b of bots) {
        b.receivedDuringSecretPhase = [];
        b.wordChoices = null;
        b.secretWord = null;
      }

      await waitFor(() => Boolean(drawer.wordChoices) || alice.latestState?.phase === 'DRAWING', `turn ${turn} wordChoices`);
      // Non-drawers must NEVER receive word choices
      for (const g of guessers) {
        expect(g.wordChoices).toBeNull();
      }

      if (turn === 2) {
        // Test auto-pick when drawer does not choose within wordChoiceMs
        await waitFor(
          () => alice.latestState?.phase === 'DRAWING',
          `turn ${turn} auto-picked DRAWING`,
        );
      } else if (drawer.wordChoices) {
        drawer.socket.emit(EVENTS.GAME_CHOOSE_WORD, { index: 0 });
        await waitFor(
          () => alice.latestState?.phase === 'DRAWING' && Boolean(drawer.secretWord),
          `turn ${turn} DRAWING`,
        );
      }

      const word = drawer.secretWord!;
      expect(word).toBeTruthy();
      currentSecretWord = word;
      expect(usedWords.has(normalizeGuess(word))).toBe(false);
      usedWords.add(normalizeGuess(word));

      // Non-drawers must have blanks only (no full word)
      for (const g of guessers) {
        expect(g.secretWord).toBeNull();
        expect(g.latestState?.wordHint).not.toBeNull();
        expect(g.latestState?.wordHint?.includes('_')).toBe(true);
      }

      // Check close guess + private chat on turn 1
      if (turn === 1) {
        const [g1, g2] = guessers as [Bot, Bot];
        const typo = makeCloseTypo(word);
        const closeCountBefore = g1.chatLog.filter((m) => m.kind === 'close').length;
        const g2CloseBefore = g2.chatLog.filter((m) => m.kind === 'close').length;

        g1.socket.emit(EVENTS.CHAT_SEND, { text: typo });
        await waitFor(
          () => g1.chatLog.filter((m) => m.kind === 'close').length > closeCountBefore,
          'close guess feedback to g1',
        );
        expect(g2.chatLog.filter((m) => m.kind === 'close').length).toBe(g2CloseBefore);

        // g1 guesses correctly (uppercase + extra spaces!)
        const correctBefore = g2.chatLog.filter((m) => m.kind === 'correct').length;
        g1.socket.emit(EVENTS.CHAT_SEND, { text: `  ${word.toUpperCase()}  ` });
        await waitFor(
          () => g2.chatLog.filter((m) => m.kind === 'correct').length > correctBefore,
          'correct guess announcement',
        );

        // Private chat between drawer and g1 (who already guessed) must NOT reach g2
        const privText = 'secret-buddy-chat-42';
        g1.socket.emit(EVENTS.CHAT_SEND, { text: privText });
        await waitFor(
          () => drawer.chatLog.some((m) => m.kind === 'private_chat' && m.text === privText),
          'drawer receives private chat',
        );
        expect(g2.chatLog.some((m) => m.text.includes(privText))).toBe(false);

        // g2 guesses correctly -> turn ends immediately
        g2.socket.emit(EVENTS.CHAT_SEND, { text: word });
      } else if (turn === 3) {
        // Nobody guesses on turn 3 -> drawer must score 0!
        // Just wait for draw timer timeout
      } else {
        // Everyone guesses on turns 2, 4, 5, 6
        for (const g of guessers) {
          g.socket.emit(EVENTS.CHAT_SEND, { text: word });
        }
      }

      await waitFor(
        () => alice.latestState?.phase === 'TURN_END',
        `turn ${turn} TURN_END`,
      );

      // Verify ZERO secret-word leaks to non-drawers during CHOOSING_WORD/DRAWING
      const lowerWord = word.toLowerCase();
      for (const g of guessers) {
        for (const entry of g.receivedDuringSecretPhase) {
          expect(entry, `Secret word "${word}" leaked to ${g.name} in ${entry}`).not.toContain(
            lowerWord,
          );
        }
      }

      // Verify scoring invariants on TURN_END
      const scores = alice.latestState!.turnScores!;
      expect(scores).toHaveLength(3);
      const drawerScore = scores.find((s) => s.isDrawer)!;
      const guesserGains = scores.filter((s) => !s.isDrawer).map((s) => s.gained);

      if (turn === 3) {
        expect(guesserGains).toEqual([0, 0]);
        expect(drawerScore.gained).toBe(0);
      } else {
        const expectedDrawer = Math.round(
          guesserGains.reduce((a, b) => a + b, 0) / guesserGains.length,
        );
        expect(drawerScore.gained).toBe(expectedDrawer);
        expect(drawerScore.gained).toBeGreaterThan(0);
      }
      expect(alice.latestState!.revealedWord).toBe(word);

      // Wait for next turn or GAME_END
      if (turn < totalExpectedTurns) {
        await waitFor(
          () => alice.latestState?.phase === 'CHOOSING_WORD',
          `advance past turn ${turn}`,
        );
      }
    }

    // All 6 turns completed -> GAME_END with 6 unique words used
    expect(usedWords.size).toBe(6);
    await waitFor(
      () => alice.latestState?.phase === 'GAME_END',
      'GAME_END phase',
    );
    expect(alice.latestState!.players.every((p) => p.score > 0)).toBe(true);

    // Wait for automatic return to LOBBY with scores reset
    await waitFor(
      () => alice.latestState?.phase === 'LOBBY',
      'auto return to LOBBY',
    );
    expect(alice.latestState!.players.every((p) => p.score === 0)).toBe(true);
  }, 15_000);
});
