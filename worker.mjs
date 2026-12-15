const DATA_KEY = 'offset_db_v1';
const SECRET_KEY = 'offset_secret_v1';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return toHex(arr);
}

async function hashPassword(password) {
  const data = new TextEncoder().encode('offset:' + password);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

function b64urlEncode(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  return atob(padded);
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return toHex(sig);
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + randomHex(3);
}

function dateDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function isoDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

function formatHours(hours) {
  const n = Math.round(Number(hours || 0) * 100) / 100;
  return n + (Math.abs(n) === 1 ? ' hr' : ' hrs');
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJson(request, maxBytes) {
  const limit = Number(maxBytes) || 100000;
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > limit) throw new HttpError(413, 'Request too large');
  let raw = '';
  try {
    raw = await request.text();
  } catch (err) {
    throw new HttpError(400, 'Request failed');
  }
  if (raw.length > limit) throw new HttpError(413, 'Request too large');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

async function getSecret(env) {
  let secret = await env.OFFSET_KV.get(SECRET_KEY);
  if (!secret) {
    secret = randomHex(32);
    await env.OFFSET_KV.put(SECRET_KEY, secret);
  }
  return secret;
}

async function createToken(userId, env) {
  const secret = await getSecret(env);
  const payload = b64urlEncode(JSON.stringify({ uid: userId, exp: Date.now() + TOKEN_TTL_MS }));
  const sig = await hmac(secret, payload);
  return payload + '.' + sig;
}

async function verifyToken(token, env) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const secret = await getSecret(env);
  const expected = await hmac(secret, payload);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(b64urlDecode(payload));
    if (!data || !data.uid || !data.exp || data.exp < Date.now()) return null;
    return data.uid;
  } catch (err) {
    return null;
  }
}

async function seedIfNeeded(env) {
  const existing = await env.OFFSET_KV.get(DATA_KEY);
  if (existing) {
    try {
      const parsed = JSON.parse(existing);
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.transactions)) {
        return;
      }
    } catch (err) {
      // reseed below
    }
  }

  const users = [
    {
      id: 'u_admin',
      name: 'Admin',
      username: 'admin',
      nickname: '',
      avatar: null,
      password: await hashPassword('admin'),
      role: 'admin',
      createdAt: isoDaysAgo(30),
    },
    {
      id: 'u_staff',
      name: 'Juan Dela Cruz',
      username: 'staff',
      nickname: '',
      avatar: null,
      password: await hashPassword('staff123'),
      role: 'user',
      createdAt: isoDaysAgo(20),
    },
  ];

  const transactions = [
    {
      id: uid('tx'),
      userId: 'u_staff',
      type: 'earn',
      hours: 8,
      date: dateDaysAgo(12),
      reason: 'Weekend system migration support',
      status: 'approved',
      createdAt: isoDaysAgo(12),
      reviewedBy: 'u_admin',
      reviewedAt: isoDaysAgo(11),
    },
    {
      id: uid('tx'),
      userId: 'u_staff',
      type: 'use',
      hours: 4,
      date: dateDaysAgo(5),
      reason: 'Doctor appointment',
      status: 'approved',
      createdAt: isoDaysAgo(6),
      reviewedBy: 'u_admin',
      reviewedAt: isoDaysAgo(5),
    },
    {
      id: uid('tx'),
      userId: 'u_staff',
      type: 'earn',
      hours: 4,
      date: dateDaysAgo(1),
      reason: 'Extended shift for month-end reports',
      status: 'pending',
      createdAt: isoDaysAgo(1),
      reviewedBy: null,
      reviewedAt: null,
    },
  ];

  await env.OFFSET_KV.put(DATA_KEY, JSON.stringify({ users, transactions }));
}

async function loadDb(env) {
  const raw = await env.OFFSET_KV.get(DATA_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.transactions)) {
        return parsed;
      }
    } catch (err) {
      // fall through to seed
    }
  }
  await seedIfNeeded(env);
  const fresh = await env.OFFSET_KV.get(DATA_KEY);
  return JSON.parse(fresh);
}

async function saveDb(env, db) {
  const value = JSON.stringify(db);
  try {
    await env.OFFSET_KV.put(DATA_KEY, value);
  } catch (err) {
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await env.OFFSET_KV.put(DATA_KEY, value);
  }
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    nickname: user.nickname || '',
    avatar: user.avatar || null,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function findUserByUsername(db, username) {
  const target = String(username || '').trim().toLowerCase();
  return db.users.find((u) => String(u.username || '').toLowerCase() === target) || null;
}

function balanceFor(db, userId) {
  let earned = 0;
  let used = 0;
  let pendingEarn = 0;
  let pendingUse = 0;

  db.transactions.forEach((t) => {
    if (t.userId !== userId) return;
    if (t.status === 'approved') {
      if (t.type === 'earn') earned += t.hours;
      else used += t.hours;
    } else if (t.status === 'pending') {
      if (t.type === 'earn') pendingEarn += t.hours;
      else pendingUse += t.hours;
    }
  });

  return { earned, used, pendingEarn, pendingUse, available: earned - used };
}

function validateNewUser(db, body) {
  const name = String(body.name || '').trim();
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!name) throw new HttpError(400, 'Name is required');
  if (!/^[a-z]{3,20}$/.test(username)) throw new HttpError(400, 'Username must be 3-20 letters only');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  if (findUserByUsername(db, username)) throw new HttpError(409, 'Username is already taken');
  return { name, username, password };
}

async function makeUser({ name, username, password, role }) {
  return {
    id: uid('u'),
    name,
    username,
    nickname: '',
    avatar: null,
    password: await hashPassword(password),
    role,
    createdAt: new Date().toISOString(),
  };
}

async function getAuthUser(request, db, env) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const userId = await verifyToken(match[1], env);
  if (!userId) return null;
  return db.users.find((u) => u.id === userId) || null;
}

async function handleApi(request, env, url) {
  const method = request.method || 'GET';
  const path = url.pathname;

  try {
    const db = await loadDb(env);

    if (method === 'POST' && path === '/api/login') {
      const body = await readJson(request);
      const user = findUserByUsername(db, body.username);
      const hash = await hashPassword(String(body.password || ''));
      if (!user || user.password !== hash) throw new HttpError(401, 'Incorrect username or password');
      const token = await createToken(user.id, env);
      return json(200, { user: publicUser(user), token });
    }

    if (method === 'POST' && path === '/api/logout') {
      return json(200, { ok: true });
    }

    const authUser = await getAuthUser(request, db, env);
    if (!authUser) throw new HttpError(401, 'Please sign in again');

    if (method === 'GET' && path === '/api/me') {
      return json(200, { user: publicUser(authUser) });
    }

    if (method === 'PATCH' && path === '/api/me') {
      const body = await readJson(request);
      const nickname = String(body.nickname || '').trim();
      if (nickname.length > 30) throw new HttpError(400, 'Nickname must be 30 characters or fewer');
      authUser.nickname = nickname;
      await saveDb(env, db);
      return json(200, { user: publicUser(authUser) });
    }

    if (method === 'PUT' && path === '/api/me/password') {
      const body = await readJson(request);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (authUser.password !== (await hashPassword(currentPassword))) {
        throw new HttpError(400, 'Current password is incorrect');
      }
      if (newPassword.length < 6) throw new HttpError(400, 'New password must be at least 6 characters');
      authUser.password = await hashPassword(newPassword);
      await saveDb(env, db);
      return json(200, { ok: true });
    }

    if (method === 'PUT' && path === '/api/me/avatar') {
      const body = await readJson(request, 2000000);
      const avatar = body.avatar;
      if (avatar === null || avatar === '') {
        authUser.avatar = null;
      } else if (typeof avatar === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
        if (avatar.length > 1500000) throw new HttpError(400, 'Image is too large. Please choose a smaller photo.');
        authUser.avatar = avatar;
      } else {
        throw new HttpError(400, 'Invalid image format');
      }
      await saveDb(env, db);
      return json(200, { user: publicUser(authUser) });
    }

    if (method === 'GET' && path === '/api/users') {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      return json(200, { users: db.users.map(publicUser) });
    }

    if (method === 'POST' && path === '/api/users') {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const body = await readJson(request);
      const { name, username, password } = validateNewUser(db, body);
      const user = await makeUser({ name, username, password, role: 'user' });
      db.users.push(user);
      await saveDb(env, db);
      return json(201, { user: publicUser(user) });
    }

    const userMatch = /^\/api\/users\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && userMatch) {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const targetId = decodeURIComponent(userMatch[1]);
      const target = db.users.find((u) => u.id === targetId);
      if (!target) throw new HttpError(404, 'User not found');
      if (target.role === 'admin') throw new HttpError(400, 'Admin accounts cannot be removed');
      db.users = db.users.filter((u) => u.id !== targetId);
      db.transactions = db.transactions.filter((t) => t.userId !== targetId);
      await saveDb(env, db);
      return json(200, { ok: true });
    }

    if (method === 'GET' && path === '/api/transactions') {
      const list = authUser.role === 'admin'
        ? db.transactions
        : db.transactions.filter((t) => t.userId === authUser.id);
      return json(200, { transactions: list });
    }

    if (method === 'POST' && path === '/api/transactions') {
      const body = await readJson(request);
      const type = body.type;
      const hours = Number(body.hours);
      const date = String(body.date || '').trim();
      const reason = String(body.reason || '').trim();

      if (type !== 'earn' && type !== 'use') throw new HttpError(400, 'Invalid request type');
      if (!Number.isFinite(hours) || hours <= 0) throw new HttpError(400, 'Hours must be greater than zero');
      if (!date) throw new HttpError(400, 'Date is required');
      if (!reason) throw new HttpError(400, 'Reason is required');

      const rounded = Math.round(hours * 100) / 100;
      if (rounded !== 4 && rounded !== 8) throw new HttpError(400, 'Hours must be 4 or 8');
      if (type === 'use') {
        const bal = balanceFor(db, authUser.id);
        if (rounded > bal.available) {
          throw new HttpError(400, 'You only have ' + formatHours(bal.available) + ' available');
        }
      }

      const tx = {
        id: uid('tx'),
        userId: authUser.id,
        type,
        hours: rounded,
        date,
        reason,
        status: 'pending',
        createdAt: new Date().toISOString(),
        reviewedBy: null,
        reviewedAt: null,
      };
      db.transactions.push(tx);
      await saveDb(env, db);
      return json(201, { transaction: tx });
    }

    const reviewMatch = /^\/api\/transactions\/([^/]+)\/review$/.exec(path);
    if (method === 'POST' && reviewMatch) {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const txId = decodeURIComponent(reviewMatch[1]);
      const body = await readJson(request);
      const status = body.status;
      if (status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'Invalid review status');

      const tx = db.transactions.find((t) => t.id === txId);
      if (!tx) throw new HttpError(404, 'Request not found');
      if (tx.status !== 'pending') throw new HttpError(409, 'This request has already been reviewed');

      if (status === 'approved' && tx.type === 'use') {
        const bal = balanceFor(db, tx.userId);
        if (tx.hours > bal.available) {
          throw new HttpError(400, 'Cannot approve: staff only has ' + formatHours(bal.available) + ' available');
        }
      }

      tx.status = status;
      tx.reviewedBy = authUser.id;
      tx.reviewedAt = new Date().toISOString();
      await saveDb(env, db);
      return json(200, { transaction: tx });
    }

    throw new HttpError(404, 'API route not found');
  } catch (err) {
    if (err instanceof HttpError) {
      return json(err.status, { error: err.message });
    }
    console.error(err);
    return json(500, { error: 'Internal server error' });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    if (!env.ASSETS) {
      return new Response('Not found', { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
};
