import { ECDH } from 'node:crypto';
import webPush from 'web-push';
import { monthDays, localTime } from './savings.js';
import { atomic } from './db.js';
import { check } from './validation.js';

const pushHosts = new Set([
  'web.push.apple.com',
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
]);

function trustedEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 4096 || !URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  return url.protocol === 'https:' && pushHosts.has(url.hostname) && !url.port &&
    !url.username && !url.password && !url.hash && url.pathname.length > 1 && endpoint === url.href;
}

function validKeys(keys) {
  if (typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string' ||
      !/^[\w-]{87}$/.test(keys.p256dh) || !/^[\w-]{22}$/.test(keys.auth)) return false;
  try {
    const point = Buffer.from(keys.p256dh, 'base64url');
    return point[0] === 4 && ECDH.convertKey(point, 'prime256v1').equals(point);
  } catch {
    return false;
  }
}

function vapidDetails(db, subject) {
  check(URL.canParse(subject) && ['mailto:', 'https:'].includes(new URL(subject).protocol),
    'VAPID_SUBJECT должен быть адресом mailto: или https:.');
  return atomic(db, () => {
    const stored = db.prepare('SELECT public_key AS publicKey, private_key AS privateKey FROM vapid WHERE id=1').get();
    if (stored) return { subject, ...stored };
    const keys = webPush.generateVAPIDKeys();
    db.prepare('INSERT INTO vapid VALUES(1,?,?)').run(keys.publicKey, keys.privateKey);
    return { subject, ...keys };
  });
}

export function createReminders(db, {
  subject = process.env.VAPID_SUBJECT || 'mailto:admin@sanchocash.local',
  sendNotification = webPush.sendNotification.bind(webPush),
} = {}) {
  const vapid = vapidDetails(db, subject);
  const devices = db.prepare('SELECT endpoint, p256dh, auth FROM subscriptions WHERE user_id=?');
  const remove = db.prepare('DELETE FROM subscriptions WHERE user_id=? AND endpoint=? AND auth=?');
  const goals = db.prepare(`SELECT id,user_id,name,reminder FROM goals g
    WHERE reminder IS NOT NULL AND balance<target
      AND EXISTS (SELECT 1 FROM subscriptions WHERE user_id=g.user_id)`);
  const claim = db.prepare('INSERT OR IGNORE INTO deliveries(goal_id,local_date) VALUES(?,?)');

  const expireSessions = db.prepare('DELETE FROM sessions WHERE expires<=?');
  function subscribe(userId, sessionHash, { endpoint, keys }) {
    check(trustedEndpoint(endpoint), 'Адрес сервиса уведомлений не поддерживается.');
    check(validKeys(keys), 'Неверные ключи подписки.');
    atomic(db, () => {
      const existing = db.prepare('SELECT * FROM subscriptions WHERE endpoint=?').get(endpoint);
      if (existing?.user_id !== userId) {
        check(!existing || (existing.auth === keys.auth && existing.p256dh === keys.p256dh),
          'Не удалось привязать подписку.', 409);
        check(devices.all(userId).length < 10, 'Достигнут лимит устройств.', 409);
      }
      // The session FK removes only this browser's subscription on logout or account switch.
      db.prepare(`INSERT INTO subscriptions(endpoint,user_id,session_hash,p256dh,auth) VALUES(?,?,?,?,?)
        ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,session_hash=excluded.session_hash,
          p256dh=excluded.p256dh,auth=excluded.auth`)
        .run(endpoint, userId, sessionHash, keys.p256dh, keys.auth);
    });
  }

  async function notify(userId, message) {
    const subscriptions = devices.all(userId);
    const results = await Promise.all(subscriptions.map(async ({ endpoint, p256dh, auth }) => {
      if (!trustedEndpoint(endpoint)) return false;
      try {
        await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), {
          vapidDetails: vapid, TTL: 3600, timeout: 10000,
        });
        return true;
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) remove.run(userId, endpoint, auth);
        return false;
      }
    }));
    return { total: results.length, sent: results.filter(Boolean).length };
  }

  async function testPush(userId) {
    const { total, sent } = await notify(userId, {
      title: 'sanchocash', body: 'Проверка уведомлений: всё работает!', url: '/',
    });
    check(total, 'Сначала включите уведомления на устройстве.', 409);
    check(sent, 'Не удалось доставить уведомление. Проверьте подписку.', 502);
  }

  async function tick(now = new Date()) {
    expireSessions.run(Date.now());
    const clocks = new Map();
    const due = [];
    for (const goal of goals.all()) {
      const { mode, days, count, time, zone } = JSON.parse(goal.reminder);
      if (!clocks.has(zone)) clocks.set(zone, localTime(now, zone));
      const local = clocks.get(zone);
      if (local.time !== time) continue;
      const [year, month, day] = local.date.split('-').map(Number);
      if (!monthDays(year, month, mode, days, count).includes(day)) continue;
      // Claim before I/O: repeated minutes, concurrent ticks and restarts must not resend.
      if (claim.run(goal.id, local.date).changes) due.push(goal);
    }
    for (const goal of due) {
      await notify(goal.user_id, { title: 'sanchocash', body: `Пора пополнить цель «${goal.name}».`, url: '/' });
    }
    return due.length;
  }

  function start() {
    const running = new Set();
    function run() {
      const task = tick().catch(() => console.error('Ошибка планировщика напоминаний.'))
        .finally(() => running.delete(task));
      running.add(task);
    }
    run();
    const timer = setInterval(run, 30000);
    timer.unref();
    return async () => {
      clearInterval(timer);
      await Promise.all(running);
    };
  }

  return { publicKey: vapid.publicKey, subscribe, testPush, tick, start };
}
