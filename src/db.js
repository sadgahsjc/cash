import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashPassword, validPassword } from './auth.js';

const schema = `
  PRAGMA foreign_keys=ON;
  PRAGMA busy_timeout=5000;
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, nick TEXT NOT NULL, nick_key TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, premium INTEGER NOT NULL DEFAULT 0,
    theme TEXT NOT NULL DEFAULT 'mint', CHECK(nick_key <> 'sanya' OR (admin=1 AND premium=1))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
  CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL, emoji TEXT NOT NULL, target INTEGER NOT NULL CHECK(target>0),
    initial INTEGER NOT NULL CHECK(initial>=0), amount INTEGER NOT NULL CHECK(amount>=0),
    frequency TEXT NOT NULL, deadline TEXT NOT NULL, balance INTEGER NOT NULL CHECK(balance>=0), reminder TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS user_goals ON goals(user_id);
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount<>0), created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS goal_transactions ON transactions(goal_id);
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    subject TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX IF NOT EXISTS user_tickets ON tickets(user_id);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users, body TEXT NOT NULL, created_at TEXT NOT NULL, admin INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS ticket_messages ON messages(ticket_id);
  CREATE TABLE IF NOT EXISTS vapid (
    id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL, private_key TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS subscriptions (
    endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    session_hash TEXT NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS user_subscriptions ON subscriptions(user_id);
  CREATE TABLE IF NOT EXISTS deliveries (
    goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE, local_date TEXT NOT NULL,
    PRIMARY KEY(goal_id, local_date)
  ) STRICT;
`;

// Only synchronous operations inside a transaction: never share one across requests.
export function atomic(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

async function ensureOwner(db, dir, password) {
  const owner = db.prepare("SELECT id FROM users WHERE nick_key='sanya'");
  if (owner.get()) return;
  const generated = !password;
  if (generated) password = randomBytes(24).toString('base64url');
  if (!validPassword(password)) throw new Error('OWNER_PASSWORD должен содержать от 8 до 128 символов.');
  const hash = await hashPassword(password);
  atomic(db, () => {
    if (owner.get()) return;
    db.prepare(`INSERT INTO users(nick,nick_key,password_hash,admin,premium)
                VALUES ('sanya','sanya',?,1,1)`).run(hash);
    if (generated) {
      writeFileSync(join(dir, 'owner-password.txt'), password + '\n', { mode: 0o600, flag: 'wx' });
    }
  });
}

export async function openDatabase(dir, ownerPassword) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'sanchocash.sqlite'));
  try {
    db.exec(schema);
    await ensureOwner(db, dir, ownerPassword);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function userInfo({ id, nick, admin, premium }) {
  return { id, nick, admin: Boolean(admin), premium: Boolean(premium) };
}

export function ticketsFor(db, userId = null) {
  const rows = db.prepare(`SELECT t.id, t.subject, owner.nick, t.closed, author.nick AS sender,
      m.body, m.created_at AS createdAt, m.admin
    FROM tickets t JOIN users owner ON owner.id=t.user_id
    JOIN messages m ON m.ticket_id=t.id JOIN users author ON author.id=m.user_id
    ${userId === null ? '' : 'WHERE t.user_id=?'} ORDER BY t.id DESC, m.id`).iterate(...(userId === null ? [] : [userId]));
  const tickets = [];
  for (const { id, subject, nick, closed, sender, body, createdAt, admin } of rows) {
    if (tickets.at(-1)?.id !== id) tickets.push({ id, subject, nick, closed: Boolean(closed), messages: [] });
    tickets.at(-1).messages.push({ nick: sender, body, createdAt, admin: Boolean(admin) });
  }
  return tickets;
}

export function stateFor(db, user, vapidKey) {
  const goals = db.prepare(`SELECT id,name,emoji,target,initial,amount,frequency,deadline,balance,reminder
    FROM goals WHERE user_id=? ORDER BY id DESC`).all(user.id);
  for (const goal of goals) if (goal.reminder !== null) goal.reminder = JSON.parse(goal.reminder);
  const transactions = db.prepare(`SELECT t.id, t.goal_id AS goalId, t.amount, t.created_at AS createdAt
    FROM transactions t JOIN goals g ON g.id=t.goal_id WHERE g.user_id=? ORDER BY t.id DESC`).all(user.id);
  return {
    user: { ...userInfo(user), theme: user.theme }, goals, transactions,
    tickets: ticketsFor(db, user.id), vapidKey,
  };
}
