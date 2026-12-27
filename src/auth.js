import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export function validPassword(value) {
  return typeof value === 'string' && [...value].length >= 8 && [...value].length <= 128;
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64, params);
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, digest] = stored.split(':');
  const key = await derive(password, salt, 64, params);
  return timingSafeEqual(key, Buffer.from(digest, 'hex'));
}

const digestToken = token => createHash('sha256').update(token).digest('hex');
const maxAge = 30 * 86400 * 1000;

export function sessions(db, production) {
  const name = production ? '__Host-sanchocash' : 'sanchocash';
  const options = { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
  const find = db.prepare(`SELECT u.id, u.nick, u.admin, u.premium, u.theme
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?`);
  const remove = db.prepare('DELETE FROM sessions WHERE hash=?');
  const create = db.prepare('INSERT INTO sessions(hash,user_id,expires) VALUES (?,?,?)');
  const cleanup = db.prepare('DELETE FROM sessions WHERE expires<=?');
  cleanup.run(Date.now());

  return {
    load(req, res, next) {
      const cookie = req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
      const token = cookie?.slice(name.length + 1);
      if (token && /^[\w-]{43}$/.test(token)) {
        req.sessionHash = digestToken(token);
        req.user = find.get(req.sessionHash, Date.now());
      }
      next();
    },
    start(req, res, userId) {
      const token = randomBytes(32).toString('base64url');
      cleanup.run(Date.now());
      if (req.sessionHash) remove.run(req.sessionHash);
      create.run(digestToken(token), userId, Date.now() + maxAge);
      res.cookie(name, token, { ...options, maxAge });
    },
    end(req, res) {
      if (req.sessionHash) remove.run(req.sessionHash);
      res.clearCookie(name, options);
    },
  };
}

// Bound both the number of active buckets and their lifetime. Don't trust forwarded IPs.
export function rateLimit(limit, interval, key = req => req.ip) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    for (const [id, bucket] of buckets) {
      if (bucket.until > now) break;
      buckets.delete(id);
    }
    const id = key(req);
    if (!buckets.has(id) && buckets.size < 10000) buckets.set(id, { hits: 0, until: now + interval });
    const bucket = buckets.get(id);
    if (!bucket || ++bucket.hits > limit) {
      res.set('Retry-After', String(Math.ceil(((bucket?.until ?? now + interval) - now) / 1000)));
      return res.status(429).json({ error: 'Слишком много запросов. Попробуйте позже.' });
    }
    next();
  };
}
