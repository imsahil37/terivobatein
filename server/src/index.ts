import 'dotenv/config';
import { createServerApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

const rawCorsOrigin = process.env.CORS_ORIGIN?.trim();
const corsOrigin = isProduction
  ? false
  : rawCorsOrigin
    ? rawCorsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean)
    : ['http://localhost:5173', 'http://127.0.0.1:5173'];

const { httpServer, close } = createServerApp({ corsOrigin });

httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Terivobatein server listening on http://localhost:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`Received ${signal}, shutting down...`);
    void close().then(() => process.exit(0));
  });
}
