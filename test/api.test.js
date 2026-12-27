import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createECDH, randomBytes } from 'node:crypto';
import webPush from 'web-push';
import { startServer } from '../server.js';

const password = 'test-only-password';
const owner = { nick: 'SaNyA', password };
const goal = { name: 'Поездка', emoji: '🚆', target: 100000, initial: 1200, amount: 1000, frequency: 'week', deadline: '' };
const reminder = { mode: 'days', days: [29, 30, 31], count: 2, time: '01:15', zone: 'Europe/Minsk' };
const subject = 'mailto:test@example.org';

async function fixture(t, options = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'sanchocash-test-'));
  let app, base;
  const deliveries = [];
  const opts = {
    dataDir, host: '127.0.0.1', port: 0, production: false, schedule: false, ownerPassword: password, subject,
    async sendNotification(subscription, payload, config) {
      // Exercise encryption and signing, replacing only the network transport.
      const request = webPush.generateRequestDetails(subscription, payload, config);
      assert.ok(request.body.length && request.headers.Authorization);
      deliveries.push({ endpoint: subscription.endpoint, message: JSON.parse(payload), subject: config.vapidDetails.subject });
    },
    ...options,
  };
  t.after(async () => {
    if (app) await app.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  async function restart(overrides = {}) {
    if (app) await app.close();
    app = null;
    app = await startServer({ ...opts, ...overrides });
    base = `http://127.0.0.1:${app.server.address().port}`;
  }
  await restart();

  function client() {
    let cookie;
    const client = {
      async request(path, body, expected = 200, headers = {}) {
        const post = body !== undefined;
        const response = await fetch(`${base}/api/${path}`, {
          method: post ? 'POST' : 'GET',
          headers: { ...(cookie && { cookie }), ...(post && { 'content-type': 'application/json' }), ...headers },
          body: post ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
        });
        client.headers = response.headers;
        const set = response.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        const data = await response.json();
        assert.equal(response.status, expected, `${path}: ${response.status} ${data.error ?? ''}`);
        if (expected >= 400) {
          assert.deepEqual(Object.keys(data), ['error']);
          assert.match(data.error, /[а-яё]/i);
        } else if (post) {
          assert.deepEqual(data, data.id ? { id: data.id } : {});
        }
        return data;
      },
      get: (path, status) => client.request(path, undefined, status),
      post: (path, body = {}, status, headers) => client.request(path, body, status, headers),
      state: () => client.get('state'),
      register: nick => client.post('register', { nick, password }),
    };
    return client;
  }
  return { client, dataDir, restart, deliveries, tick: iso => app.reminders.tick(new Date(iso)), get base() { return base; } };
}

function subscription(endpoint = 'https://fcm.googleapis.com/fcm/send/test') {
  const p256dh = createECDH('prime256v1').generateKeys().toString('base64url');
  const auth = randomBytes(16).toString('base64url');
  return { endpoint, expirationTime: null, keys: { p256dh, auth } };
}

test('Регистрация, регистр ников, сессии, выход и валидация JSON', async t => {
  const f = await fixture(t);
  const c = f.client();
  assert.deepEqual(await c.state(), { user: null });
  assert.equal(c.headers.get('cache-control'), 'no-store');
  assert.match(c.headers.get('content-security-policy'), /script-src 'self';/);
  await c.get('admin', 401);
  await c.post('goal', goal, 401);
  await c.post('register', '{', 400);
  await c.post('register', [], 400);
  await c.post('register', {}, 415, { 'content-type': 'text/plain' });
  await c.post('register', { nick: 'x'.repeat(33000), password }, 413);
  for (const nick of ['аб', 'abc!', 'Я'.repeat(25)]) await c.post('register', { nick, password }, 400);
  for (const pw of ['1234567', 'a'.repeat(129)]) await c.post('register', { nick: 'Тест', password: pw }, 400);
  await c.post('register', owner, 409);
  await c.register('Ёж_14');
  const set = c.headers.get('set-cookie');
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  const state = await c.state();
  assert.deepEqual(state, { user: { id: state.user.id, nick: 'Ёж_14', admin: false, premium: false, theme: 'mint' },
    goals: [], transactions: [], tickets: [], vapidKey: state.vapidKey });
  assert.equal(Buffer.from(state.vapidKey, 'base64url').length, 65);
  await c.post('register', { nick: 'ёж_14', password }, 409);
  await c.post('logout');
  assert.deepEqual(await c.request('state', undefined, 200, { cookie: set.split(';')[0] }), { user: null });
  await c.post('login', { nick: 'ёж_14', password: 'неверный' }, 401);
  await c.post('login', { nick: 'ёж_14', password });
  assert.deepEqual(await c.state(), state);
});

test('Владелец создаётся один раз, пароль не перезаписывается, ключ VAPID сохраняется', async t => {
  const f = await fixture(t, { ownerPassword: '' });
  const file = join(f.dataDir, 'owner-password.txt');
  const secret = readFileSync(file, 'utf8').trim();
  assert.ok(secret.length >= 24);
  const c = f.client();
  await c.post('login', { nick: 'SANYA', password: secret });
  const before = await c.state();
  assert.equal(before.user.admin && before.user.premium, true);
  await f.restart({ ownerPassword: password });
  assert.ok(readFileSync(file, 'utf8').trim() === secret);
  assert.deepEqual(await c.state(), before);
  await c.post('login', owner, 401);
  await c.post('login', { nick: 'sanya', password: secret });
});

test('Production: HTTPS-cookie, проверка Origin и ограничение частоты', async t => {
  const f = await fixture(t, { production: true });
  const c = f.client();
  assert.equal(existsSync(join(f.dataDir, 'owner-password.txt')), false);
  await c.post('login', owner, 403, { origin: 'https://other.example' });
  await c.post('login', owner, 403, { origin: f.base });
  await c.post('login', owner, 403, { 'sec-fetch-site': 'cross-site' });
  await c.post('login', owner, 200, { origin: f.base.replace('http:', 'https:') });
  assert.match(c.headers.get('set-cookie'), /^__Host-.*; Secure;/);
  for (let i = 0; i < 19; i++) await c.post('login', {}, 400);
  await c.post('login', {}, 429);
  assert.ok(Number(c.headers.get('retry-after')) > 0);
});

test('Роли, защита владельца, Premium и отзыв прав в действующей сессии', async t => {
  const f = await fixture(t);
  const root = f.client(), c = f.client();
  await root.post('login', owner);
  const rootId = (await root.state()).user.id;
  await c.register('Юзер');
  const { id } = (await c.state()).user;
  const grant = { id, role: 'admin', value: true };
  await c.get('admin', 403);
  await c.post('role', grant, 403);
  await c.post('theme', { theme: 'mint' });
  for (const theme of ['peach', 'lavender']) await c.post('theme', { theme }, 403);
  await root.post('role', { ...grant, value: 1 }, 400);
  await root.post('role', grant);
  await c.get('admin');
  for (const role of ['admin', 'premium']) await c.post('role', { id: rootId, role, value: false }, 403);
  await root.post('role', { ...grant, role: 'premium' });
  for (const theme of ['peach', 'lavender']) {
    await c.post('theme', { theme });
    assert.equal((await c.state()).user.theme, theme);
  }
  await root.post('role', { id, role: 'premium', value: false });
  assert.equal((await c.state()).user.theme, 'mint');
  await root.post('role', { ...grant, value: false });
  await c.get('admin', 403);
  assert.deepEqual((await root.get('admin')).users.at(-1), { id, nick: 'Юзер', admin: false, premium: false });
});

test('Цели и операции: границы копеек, даты, изоляция и удаление истории', async t => {
  const f = await fixture(t);
  const a = f.client(), b = f.client();
  await a.register('Первый');
  await b.post('login', owner);
  for (const patch of [{ target: 1.5 }, { initial: -1 }, { amount: 0 }, { frequency: 'year' },
    { deadline: '2028-02-29' }, { deadline: '2027-02-29', amount: 0 }]) {
    await a.post('goal', { ...goal, ...patch }, 400);
  }
  const { id } = await a.post('goal', goal, 200, { origin: f.base });
  assert.deepEqual((await a.state()).goals, [{ ...goal, id, balance: goal.initial, reminder: null }]);
  for (const amount of [0, -1201, 1.1, '1', Number.MAX_SAFE_INTEGER]) await a.post('transaction', { goalId: id, amount }, 400);
  await a.post('transaction', { goalId: id, amount: 500 });
  await a.post('transaction', { goalId: id, amount: -400 });
  const state = await a.state();
  assert.equal(state.goals[0].balance, 1300);
  assert.deepEqual(state.transactions.map(x => x.amount), [-400, 500]);
  for (const tx of state.transactions) {
    assert.equal(tx.goalId, id);
    assert.equal(tx.createdAt, new Date(tx.createdAt).toISOString());
  }
  assert.deepEqual((await b.state()).goals, []);
  assert.deepEqual((await b.state()).transactions, []);
  await b.post('transaction', { goalId: id, amount: 100 }, 404);
  await b.post('reminder', { goalId: id, reminder }, 404);
  await b.post('delete-goal', { id }, 404);
  assert.deepEqual(await a.state(), state);
  await a.post('delete-goal', { id });
  assert.deepEqual((await a.state()).transactions, []);
  await a.post('goal', { ...goal, amount: 0, deadline: '2032-02-29' });
});

test('Тикеты: участники, администратор, хронология сообщений и закрытие', async t => {
  const f = await fixture(t);
  const a = f.client(), b = f.client(), staff = f.client();
  await a.register('Клиент');
  await b.register('Другой');
  await staff.post('login', owner);
  await a.post('ticket', { subject: 'Вопрос', body: '  ' }, 400);
  const { id } = await a.post('ticket', { subject: 'Вопрос', body: 'Как копить?' });
  assert.deepEqual((await b.state()).tickets, []);
  assert.deepEqual((await staff.state()).tickets, []);
  await b.post('reply', { id, body: 'Ответ' }, 404);
  await b.post('close', { id }, 404);
  await staff.post('reply', { id, body: 'Создайте цель.' });
  await a.post('reply', { id, body: 'Спасибо!' });
  await staff.post('close', { id });
  await a.post('reply', { id, body: 'Ещё' }, 409);
  const { tickets } = await staff.get('admin');
  assert.deepEqual((await a.state()).tickets, tickets);
  assert.equal(tickets.length, 1);
  const { messages, ...ticket } = tickets[0];
  assert.deepEqual(ticket, { id, subject: 'Вопрос', nick: 'Клиент', closed: true });
  assert.deepEqual(messages.map(({ nick, admin, body }) => [nick, admin, body]), [
    ['Клиент', false, 'Как копить?'], ['sanya', true, 'Создайте цель.'], ['Клиент', false, 'Спасибо!'],
  ]);
  for (const m of messages) assert.equal(new Date(m.createdAt).toISOString(), m.createdAt);
  const second = await a.post('ticket', { subject: 'Второй', body: 'Текст' });
  await a.post('close', second);
});

test('Web Push: разрешённые хосты, подпись, тестовая отправка и удаление истёкшей подписки', async t => {
  const f = await fixture(t);
  const c = f.client();
  await c.register('Push_1');
  await c.post('test-push', {}, 409);
  for (const endpoint of ['https://example.org/push', 'http://fcm.googleapis.com/test', 'https://web.push.apple.com:8443/push']) {
    await c.post('subscribe', subscription(endpoint), 400);
  }
  await c.post('subscribe', { ...subscription(), keys: {} }, 400);
  for (const host of ['web.push.apple.com', 'updates.push.services.mozilla.com', 'fcm.googleapis.com']) {
    const sub = subscription(`https://${host}/push/test`);
    await c.post('subscribe', sub);
    await c.post('subscribe', sub);
  }
  await c.post('test-push');
  assert.equal(f.deliveries.length, 3);
  assert.ok(f.deliveries.every(d => d.subject === subject && d.message.title && d.message.body));
  await f.restart({ async sendNotification() { throw Object.assign(new Error(), { statusCode: 410 }); } });
  await c.post('test-push', {}, 502);
  await c.post('test-push', {}, 409);
});

test('Выход отключает push только на текущем устройстве', async t => {
  const f = await fixture(t, { schedule: true });
  const a = f.client(), b = f.client();
  await a.post('login', owner);
  await b.post('login', owner);
  const second = subscription('https://web.push.apple.com/push/second');
  await a.post('subscribe', subscription());
  await b.post('subscribe', second);
  await a.post('logout');
  await b.post('test-push');
  assert.deepEqual(f.deliveries.map(d => d.endpoint), [second.endpoint]);
});

test('Напоминания: часовой пояс, короткий месяц, параллельные тики и перезапуск', async t => {
  const f = await fixture(t);
  const c = f.client();
  await c.register('Время');
  const { id: goalId } = await c.post('goal', goal);
  await c.post('subscribe', subscription());
  for (const patch of [{ days: [] }, { days: [32] }, { count: 0 }, { zone: 'wrong' }, { time: '24:00' }]) {
    await c.post('reminder', { goalId, reminder: { ...reminder, ...patch } }, 400);
  }
  await c.post('reminder', { goalId, reminder });
  assert.deepEqual((await c.state()).goals[0].reminder, reminder);
  assert.equal(await f.tick('2027-02-27T22:14:00Z'), 0);
  const iso = '2027-02-27T22:15:00Z'; // 28 февраля, 01:15 в Минске
  await Promise.all([f.tick(iso), f.tick(iso)]);
  assert.equal(f.deliveries.length, 1);
  await f.restart();
  assert.equal(await f.tick(iso), 0);
  assert.equal(await f.tick('2028-02-27T22:15:00Z'), 0);
  assert.equal(await f.tick('2028-02-28T22:15:00Z'), 1);
  await c.post('reminder', { goalId, reminder: { ...reminder, mode: 'count', days: [] } });
  assert.equal(await f.tick('2028-02-29T22:15:00Z'), 1);
  await c.post('transaction', { goalId, amount: goal.target });
  assert.equal(await f.tick('2028-03-15T22:15:00Z'), 0);
  await c.post('reminder', { goalId, reminder: null });
  assert.equal((await c.state()).goals[0].reminder, null);
  assert.equal(f.deliveries.length, 3);
});
