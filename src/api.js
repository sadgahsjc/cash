import express from 'express';
import { hashPassword, verifyPassword, validPassword, sessions, rateLimit } from './auth.js';
import { atomic, stateFor, ticketsFor, userInfo } from './db.js';
import { check, text, nickname, idOf, goalFields, reminderValue } from './validation.js';

function adminOnly(req, res, next) {
  check(req.user.admin, 'Недостаточно прав.', 403);
  next();
}

function authRoutes(api, db, session) {
  const limit = rateLimit(20, 15 * 60000);
  const lookup = db.prepare('SELECT id,password_hash FROM users WHERE nick_key=?');
  const fallback = lookup.get('sanya').password_hash;
  let pending = 0;

  function credentials(register) {
    return async (req, res) => {
      const nick = nickname(req.body.nick);
      const key = nick.toLowerCase();
      const { password } = req.body;
      check(validPassword(password), 'Пароль должен содержать от 8 до 128 символов.');
      check(pending < 8, 'Сервер занят. Попробуйте позже.', 429);
      pending++;
      try {
        const user = lookup.get(key);
        let id;
        if (register) {
          check(key !== 'sanya' && !user, 'Ник уже занят.', 409);
          const hash = await hashPassword(password);
          const result = db.prepare(`INSERT INTO users(nick,nick_key,password_hash) VALUES(?,?,?)
            ON CONFLICT(nick_key) DO NOTHING`).run(nick, key, hash);
          check(result.changes, 'Ник уже занят.', 409);
          id = result.lastInsertRowid;
        } else {
          const matches = await verifyPassword(password, user?.password_hash ?? fallback);
          check(matches && user, 'Неверный ник или пароль.', 401);
          id = user.id;
        }
        session.start(req, res, id);
        res.json({});
      } finally {
        pending--;
      }
    };
  }
  api.post('/register', limit, credentials(true));
  api.post('/login', limit, credentials(false));
  api.post('/logout', (req, res) => {
    session.end(req, res);
    res.json({});
  });
}

function accountRoutes(api, db) {
  api.get('/admin', adminOnly, (req, res) => {
    const users = db.prepare('SELECT id,nick,admin,premium FROM users ORDER BY id').all().map(userInfo);
    res.json({ users, tickets: ticketsFor(db) });
  });

  api.post('/role', adminOnly, (req, res) => {
    const { id, role, value } = req.body;
    check(['admin', 'premium'].includes(role) && typeof value === 'boolean', 'Неверные параметры роли.');
    const user = db.prepare('SELECT nick_key FROM users WHERE id=?').get(idOf(id));
    check(user, 'Пользователь не найден.', 404);
    check(user.nick_key !== 'sanya', 'Роли владельца менять нельзя.', 403);
    if (role === 'admin') {
      db.prepare('UPDATE users SET admin=? WHERE id=?').run(Number(value), id);
    } else {
      db.prepare("UPDATE users SET premium=?, theme=CASE WHEN ?=0 THEN 'mint' ELSE theme END WHERE id=?")
        .run(Number(value), Number(value), id);
    }
    res.json({});
  });

  api.post('/theme', (req, res) => {
    const { theme } = req.body;
    check(['mint', 'lavender', 'peach'].includes(theme), 'Неизвестная тема.');
    check(theme === 'mint' || req.user.premium, 'Эта тема доступна только с Premium.', 403);
    db.prepare('UPDATE users SET theme=? WHERE id=?').run(theme, req.user.id);
    res.json({});
  });
}

function goalRoutes(api, db) {
  function requireGoal(found) {
    check(found, 'Цель не найдена.', 404);
  }

  api.post('/goal', (req, res) => {
    const fields = goalFields(req.body);
    const result = db.prepare(`INSERT INTO goals(user_id,name,emoji,target,initial,amount,frequency,deadline,balance)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(req.user.id, ...fields, req.body.initial);
    res.json({ id: result.lastInsertRowid });
  });

  api.post('/delete-goal', (req, res) => {
    requireGoal(db.prepare('DELETE FROM goals WHERE id=? AND user_id=?').run(idOf(req.body.id), req.user.id).changes);
    res.json({});
  });

  api.post('/transaction', (req, res) => {
    const goalId = idOf(req.body.goalId);
    const { amount } = req.body;
    check(Number.isSafeInteger(amount) && amount !== 0, 'Введите ненулевую сумму в целых копейках.');
    const id = atomic(db, () => {
      const goal = db.prepare('SELECT balance FROM goals WHERE id=? AND user_id=?').get(goalId, req.user.id);
      requireGoal(goal);
      const balance = goal.balance + amount;
      check(balance >= 0 && Number.isSafeInteger(balance), 'Недостаточно средств или превышен лимит суммы.');
      db.prepare('UPDATE goals SET balance=? WHERE id=?').run(balance, goalId);
      return db.prepare('INSERT INTO transactions(goal_id,amount,created_at) VALUES(?,?,?)')
        .run(goalId, amount, new Date().toISOString()).lastInsertRowid;
    });
    res.json({ id });
  });

  api.post('/reminder', (req, res) => {
    const { goalId, reminder } = req.body;
    requireGoal(db.prepare('UPDATE goals SET reminder=? WHERE id=? AND user_id=?')
      .run(reminderValue(reminder), idOf(goalId), req.user.id).changes);
    res.json({});
  });
}

function ticketRoutes(api, db) {
  const message = db.prepare('INSERT INTO messages(ticket_id,user_id,body,created_at,admin) VALUES(?,?,?,?,?)');
  function addMessage(id, user, body) {
    message.run(id, user.id, text(body, 4000, 'Сообщение'), new Date().toISOString(), user.admin);
  }
  function openTicket(req) {
    const id = idOf(req.body.id);
    const ticket = db.prepare('SELECT closed FROM tickets WHERE id=? AND (user_id=? OR ?=1)')
      .get(id, req.user.id, req.user.admin);
    check(ticket, 'Обращение не найдено.', 404);
    check(!ticket.closed, 'Обращение уже закрыто.', 409);
    return id;
  }

  api.post('/ticket', (req, res) => {
    const subject = text(req.body.subject, 150, 'Тема');
    const id = atomic(db, () => {
      const result = db.prepare('INSERT INTO tickets(user_id,subject) VALUES(?,?)').run(req.user.id, subject);
      addMessage(result.lastInsertRowid, req.user, req.body.body);
      return result.lastInsertRowid;
    });
    res.json({ id });
  });
  api.post('/reply', (req, res) => {
    atomic(db, () => addMessage(openTicket(req), req.user, req.body.body));
    res.json({});
  });
  api.post('/close', (req, res) => {
    atomic(db, () => db.prepare('UPDATE tickets SET closed=1 WHERE id=?').run(openTicket(req)));
    res.json({});
  });
}

export function createApi(db, reminders, production) {
  const api = express.Router();
  const session = sessions(db, production);
  const limitWrites = rateLimit(120, 60000);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    check(req.method === 'POST', 'Метод не поддерживается.', 405);
    const origin = req.get('Origin');
    const site = req.get('Sec-Fetch-Site');
    const expected = `${production ? 'https' : req.protocol}://${req.get('host')}`;
    check((origin === undefined || origin === expected) && (!site || site === 'same-origin' || site === 'none'),
      'Запрос с другого сайта запрещён.', 403);
    check(req.is('application/json'), 'Ожидается запрос в формате JSON.', 415);
    limitWrites(req, res, next);
  });
  api.use(express.json({ limit: '32kb', inflate: false }));
  api.use((req, res, next) => {
    if (req.method === 'POST') check(req.body && !Array.isArray(req.body), 'Ожидается объект JSON.');
    next();
  });
  api.use(session.load);
  api.get('/state', (req, res) => {
    res.json(req.user ? stateFor(db, req.user, reminders.publicKey) : { user: null });
  });
  authRoutes(api, db, session);
  api.use((req, res, next) => {
    check(req.user, 'Необходимо войти в аккаунт.', 401);
    next();
  });
  accountRoutes(api, db);
  goalRoutes(api, db);
  ticketRoutes(api, db);
  api.post('/subscribe', (req, res) => {
    reminders.subscribe(req.user.id, req.sessionHash, req.body);
    res.json({});
  });
  api.post('/test-push', rateLimit(5, 60000, req => req.user.id), async (req, res) => {
    await reminders.testPush(req.user.id);
    res.json({});
  });
  api.use((req, res) => res.status(404).json({ error: 'Метод API не найден.' }));
  return api;
}
