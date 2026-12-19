import { existsSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServerApp } from './app.js';

// Load standard .env first, then optional terivobatein.env (both gitignored)
dotenv.config();
for (const candidate of [
  path.resolve(process.cwd(), 'terivobatein.env'),
  path.resolve(process.cwd(), '../terivobatein.env'),
]) {
  if (existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
    break;
  }
}

const port = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

const rawCorsOrigin = process.env.CORS_ORIGIN?.trim();
const corsOrigin = isProduction
  ? false
  : rawCorsOrigin
    ? rawCorsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean)
    : ['http://localhost:5173', 'http://127.0.0.1:5173'];

const voiceConfigured = Boolean(
  process.env.LIVEKIT_URL?.trim() &&
    process.env.LIVEKIT_API_KEY?.trim() &&
    process.env.LIVEKIT_API_SECRET?.trim(),
);

const { httpServer, close } = createServerApp({ corsOrigin });

httpServer.listen(port, '0.0.0.0', () => {
  console.log(
    `Terivobatein server listening on http://localhost:${port} (voice: ${voiceConfigured ? 'configured' : 'not configured'})`,
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`Received ${signal}, shutting down...`);
    void close().then(() => process.exit(0));
  });
}
