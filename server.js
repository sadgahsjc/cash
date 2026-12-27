import express from 'express';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { openDatabase } from './src/db.js';
import { createReminders } from './src/reminders.js';
import { createApi } from './src/api.js';
import { ApiError } from './src/validation.js';

function application(db, reminders, production) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (production) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use('/api', createApi(db, reminders, production));
  app.use(express.static(join(import.meta.dirname, 'public'), { redirect: false }));
  app.use((req, res) => res.status(404).json({ error: 'Страница не найдена.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message });
    if (error.status === 413) return res.status(413).json({ error: 'Запрос слишком большой.' });
    if (error.status === 415) return res.status(415).json({ error: 'Неподдерживаемая кодировка.' });
    if (error.status === 400) return res.status(400).json({ error: 'Некорректный запрос.' });
    console.error('Внутренняя ошибка сервера:', error.code ?? error.name);
    res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
  });
  return app;
}

export async function startServer({
  host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT || 3001),
  dataDir = process.env.DATA_DIR || join(import.meta.dirname, 'data'),
  ownerPassword = process.env.OWNER_PASSWORD, production = process.env.NODE_ENV === 'production',
  schedule = true, subject, sendNotification,
} = {}) {
  const db = await openDatabase(dataDir, ownerPassword);
  try {
    const reminders = createReminders(db, { subject, sendNotification });
    const server = createServer(application(db, reminders, production));
    server.listen(port, host);
    await once(server, 'listening');
    const stop = schedule ? reminders.start() : null;
    async function close() {
      await Promise.all([stop?.(), new Promise(resolve => server.close(resolve))]);
      db.close();
    }
    return { server, reminders, close };
  } catch (error) {
    db.close();
    throw error;
  }
}

if (import.meta.main) {
  const { server, close } = await startServer();
  const { address, port } = server.address();
  console.log(`sanchocash: ${address}:${port}`);
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    close().catch(() => { process.exitCode = 1; });
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
