const { createHash, createHmac, randomBytes } = require('node:crypto');

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_DATABASE_ID = 'a0d972f9-3fef-485e-8d0b-9a884f2838e6';
const CF_API_BASE = 'https://api.cloudflare.com/client/v4';

const AUTH_CACHE_TTL_MS = 15000;

let schemaReady = false;
let schemaInitializing = false;
let secretCache = null;
const authCache = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + randomBytes(3).toString('hex');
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

function hashPassword(password) {
  return createHash('sha256').update('offset:' + password).digest('hex');
}

function base64url(text) {
  return Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function hmacHex(secret, message) {
  return createHmac('sha256', secret).update(message).digest('hex');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function getDbConfig() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID || DEFAULT_DATABASE_ID;
  if (!token || !accountId) {
    throw new HttpError(500, 'Server is not configured: missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID');
  }
  return { token, accountId, databaseId };
}

async function d1Query(sql, params) {
  const { token, accountId, databaseId } = getDbConfig();
  const url = CF_API_BASE + '/accounts/' + encodeURIComponent(accountId) + '/d1/database/' + encodeURIComponent(databaseId) + '/query';
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params: params || [] }),
    });
  } catch (err) {
    throw new HttpError(502, 'Could not reach the database service');
  }

  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }

  if (!res.ok || !data || data.success === false) {
    const apiMessage =
      data && Array.isArray(data.errors) && data.errors[0] && data.errors[0].message
        ? data.errors[0].message
        : 'Database request failed (' + res.status + ')';
    if (/no such table/i.test(apiMessage) && !schemaInitializing) {
      await ensureSchema();
      return d1Query(sql, params);
    }
    throw new HttpError(500, 'Database error: ' + apiMessage);
  }

  const first = Array.isArray(data.result) ? data.result[0] : data.result;
  return {
    results: (first && first.results) || [],
    meta: (first && first.meta) || {},
  };
}

async function firstRow(sql, params) {
  const result = await d1Query(sql, params);
  return result.results[0] || null;
}

function rowToUser(row) {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    nickname: row.nickname || '',
    avatar: row.avatar || null,
    password: row.password,
    role: row.role,
    createdAt: row.created_at,
  };
}

function rowToTransaction(row) {
  let earnIds = [];
  if (row.earn_ids) {
    try {
      const parsed = JSON.parse(row.earn_ids);
      if (Array.isArray(parsed)) earnIds = parsed.filter(Boolean);
    } catch (err) {
      earnIds = [];
    }
  }
  const earnId = row.earn_id || earnIds[0] || null;
  if (earnId && !earnIds.length) earnIds = [earnId];
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    hours: row.hours,
    date: row.date,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    officeDept: row.office_dept || '',
    designation: row.designation || '',
    placeAssignment: row.place_assignment || '',
    purpose: row.purpose || '',
    earnId,
    earnIds,
    ctoClearedAt: row.cto_cleared_at || null,
  };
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

function balanceFromRows(rows) {
  let earned = 0;
  let used = 0;
  let pendingEarn = 0;
  let pendingUse = 0;

  rows.forEach((t) => {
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

async function getBalance(userId) {
  const result = await d1Query('SELECT type, status, hours FROM transactions WHERE user_id = ?', [userId]);
  return balanceFromRows(result.results);
}

function validateNewUser(body) {
  const name = String(body.name || '').trim();
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!name) throw new HttpError(400, 'Name is required');
  if (!/^[a-z]{3,20}$/.test(username)) throw new HttpError(400, 'Username must be 3-20 letters only');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  return { name, username, password };
}

async function seedData() {
  const adminHash = hashPassword('mamiadmin');
  const staffHash = hashPassword('staff123');
  await d1Query(
    'INSERT OR IGNORE INTO users (id, name, username, nickname, avatar, password, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ['u_admin', 'Admin', 'adminphilip', '', null, adminHash, 'admin', isoDaysAgo(30)]
  );
  await d1Query(
    'INSERT OR IGNORE INTO users (id, name, username, nickname, avatar, password, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ['u_staff', 'Juan Dela Cruz', 'staff', '', null, staffHash, 'user', isoDaysAgo(20)]
  );
  await d1Query(
    'INSERT OR IGNORE INTO transactions (id, user_id, type, hours, date, reason, status, created_at, reviewed_by, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [uid('tx'), 'u_staff', 'earn', 8, dateDaysAgo(12), 'Weekend system migration support', 'approved', isoDaysAgo(12), 'u_admin', isoDaysAgo(11)]
  );
  await d1Query(
    'INSERT OR IGNORE INTO transactions (id, user_id, type, hours, date, reason, status, created_at, reviewed_by, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [uid('tx'), 'u_staff', 'use', 4, dateDaysAgo(5), 'Doctor appointment', 'approved', isoDaysAgo(6), 'u_admin', isoDaysAgo(5)]
  );
  await d1Query(
    'INSERT OR IGNORE INTO transactions (id, user_id, type, hours, date, reason, status, created_at, reviewed_by, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [uid('tx'), 'u_staff', 'earn', 4, dateDaysAgo(1), 'Extended shift for month-end reports', 'pending', isoDaysAgo(1), null, null]
  );
}

async function ensureSchema() {
  if (schemaReady || schemaInitializing) return;
  schemaInitializing = true;
  try {
    const tablesResult = await d1Query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'transactions', 'meta')"
    );
    const names = new Set(tablesResult.results.map((r) => r.name));

    if (!names.has('users')) {
      await d1Query(
        'CREATE TABLE IF NOT EXISTS users (' +
          'id TEXT PRIMARY KEY, ' +
          'name TEXT NOT NULL, ' +
          'username TEXT NOT NULL UNIQUE, ' +
          "nickname TEXT NOT NULL DEFAULT '', " +
          'avatar TEXT, ' +
          'password TEXT NOT NULL, ' +
          "role TEXT NOT NULL DEFAULT 'user', " +
          'created_at TEXT NOT NULL)'
      );
    }
    if (!names.has('transactions')) {
      await d1Query(
        'CREATE TABLE IF NOT EXISTS transactions (' +
          'id TEXT PRIMARY KEY, ' +
          'user_id TEXT NOT NULL, ' +
          'type TEXT NOT NULL, ' +
          'hours REAL NOT NULL, ' +
          'date TEXT NOT NULL, ' +
          'reason TEXT NOT NULL, ' +
          "status TEXT NOT NULL DEFAULT 'pending', " +
          'created_at TEXT NOT NULL, ' +
          'reviewed_by TEXT, ' +
          'reviewed_at TEXT, ' +
          'office_dept TEXT, ' +
          'designation TEXT, ' +
          'place_assignment TEXT, ' +
          'purpose TEXT, ' +
          'earn_id TEXT, ' +
          'earn_ids TEXT, ' +
          'cto_cleared_at TEXT)'
      );
      await d1Query('CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id)');
    }
    if (!names.has('meta')) {
      await d1Query('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    }

    const countRow = await firstRow('SELECT COUNT(*) AS c FROM users');
    if (!countRow || Number(countRow.c) === 0) {
      await seedData();
    }

    schemaReady = true;
  } finally {
    schemaInitializing = false;
  }
}

async function getSecret() {
  if (secretCache) return secretCache;
  let row = await firstRow("SELECT value FROM meta WHERE key = 'token_secret'");
  if (!row) {
    await d1Query("INSERT OR IGNORE INTO meta (key, value) VALUES ('token_secret', ?)", [randomBytes(32).toString('hex')]);
    row = await firstRow("SELECT value FROM meta WHERE key = 'token_secret'");
  }
  secretCache = row.value;
  return secretCache;
}

async function createToken(userId) {
  const secret = await getSecret();
  const payload = base64url(JSON.stringify({ uid: userId, exp: Date.now() + TOKEN_TTL_MS }));
  const sig = hmacHex(secret, payload);
  return payload + '.' + sig;
}

function parseTokenPayload(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  try {
    const data = JSON.parse(base64urlDecode(parts[0]));
    if (!data || !data.uid || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (err) {
    return null;
  }
}

async function getAuthUser(headers) {
  const header = (headers && (headers.authorization || headers.Authorization)) || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const token = match[1];

  const cached = authCache.get(token);
  if (cached && cached.expiresAt > Date.now()) return cached.user;
  if (cached) authCache.delete(token);

  const payload = parseTokenPayload(token);
  if (!payload) return null;

  const parts = token.split('.');
  const sig = parts[1];

  let row;
  let secret;
  if (secretCache) {
    secret = secretCache;
    row = await firstRow('SELECT * FROM users WHERE id = ?', [payload.uid]);
  } else {
    row = await firstRow(
      "SELECT u.*, (SELECT value FROM meta WHERE key = 'token_secret') AS token_secret FROM users u WHERE u.id = ?",
      [payload.uid]
    );
    if (!row) return null;
    secret = row.token_secret || '';
    if (secret) secretCache = secret;
  }
  if (!row || !secret) return null;

  const expected = hmacHex(secret, parts[0]);
  if (!timingSafeEqualStr(sig, expected)) return null;

  const user = rowToUser(row);
  if (authCache.size > 300) authCache.clear();
  authCache.set(token, {
    user,
    expiresAt: Math.min(payload.exp, Date.now() + AUTH_CACHE_TTL_MS),
  });
  return user;
}

async function readJson(req, maxBytes) {
  const limit = Number(maxBytes) || 100000;
  let raw = '';

  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') raw = req.body;
    else if (Buffer.isBuffer(req.body)) raw = req.body.toString('utf8');
    else raw = JSON.stringify(req.body);
  } else {
    raw = await new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
        if (data.length > limit) {
          reject(new HttpError(413, 'Request too large'));
          req.destroy();
        }
      });
      req.on('end', () => resolve(data));
      req.on('error', () => reject(new HttpError(400, 'Request failed')));
    });
  }

  if (raw.length > limit) throw new HttpError(413, 'Request too large');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const path = url.pathname;

  try {
    if (method !== 'GET' && (path.startsWith('/api/me') || path === '/api/users' || /^\/api\/users\//.test(path))) {
      authCache.clear();
    }

    if (method === 'POST' && path === '/api/login') {
      const body = await readJson(req);
      const username = String(body.username || '').trim().toLowerCase();
      const row = await firstRow(
        "SELECT u.*, (SELECT value FROM meta WHERE key = 'token_secret') AS token_secret FROM users u WHERE lower(u.username) = ?",
        [username]
      );
      const hash = hashPassword(String(body.password || ''));
      if (!row || row.password !== hash) throw new HttpError(401, 'Incorrect username or password');
      if (row.token_secret) secretCache = row.token_secret;
      const user = rowToUser(row);
      const token = await createToken(user.id);
      return json(res, 200, { user: publicUser(user), token });
    }

    if (method === 'POST' && path === '/api/logout') {
      return json(res, 200, { ok: true });
    }

    const authUser = await getAuthUser(req.headers);
    if (!authUser) throw new HttpError(401, 'Please sign in again');

    if (method === 'GET' && path === '/api/me') {
      return json(res, 200, { user: publicUser(authUser) });
    }

    if (method === 'DELETE' && path === '/api/cto') {
      await d1Query(
        "UPDATE transactions SET cto_cleared_at = ? WHERE user_id = ? AND type = 'use' AND status = 'approved' AND cto_cleared_at IS NULL",
        [new Date().toISOString(), authUser.id]
      );
      return json(res, 200, { ok: true });
    }

    if (method === 'PATCH' && path === '/api/me') {
      const body = await readJson(req);
      const nickname = String(body.nickname || '').trim();
      if (nickname.length > 30) throw new HttpError(400, 'Nickname must be 30 characters or fewer');
      await d1Query('UPDATE users SET nickname = ? WHERE id = ?', [nickname, authUser.id]);
      authUser.nickname = nickname;
      return json(res, 200, { user: publicUser(authUser) });
    }

    if (method === 'PUT' && (path === '/api/me/password' || path === '/api/me-password')) {
      const body = await readJson(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (authUser.password !== hashPassword(currentPassword)) {
        throw new HttpError(400, 'Current password is incorrect');
      }
      if (newPassword.length < 6) throw new HttpError(400, 'New password must be at least 6 characters');
      await d1Query('UPDATE users SET password = ? WHERE id = ?', [hashPassword(newPassword), authUser.id]);
      return json(res, 200, { ok: true });
    }

    if (method === 'PUT' && (path === '/api/me/avatar' || path === '/api/me-avatar')) {
      const body = await readJson(req, 2000000);
      const avatar = body.avatar;
      let value;
      if (avatar === null || avatar === '') {
        value = null;
      } else if (typeof avatar === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
        if (avatar.length > 1500000) throw new HttpError(400, 'Image is too large. Please choose a smaller photo.');
        value = avatar;
      } else {
        throw new HttpError(400, 'Invalid image format');
      }
      await d1Query('UPDATE users SET avatar = ? WHERE id = ?', [value, authUser.id]);
      authUser.avatar = value;
      return json(res, 200, { user: publicUser(authUser) });
    }

    if (method === 'GET' && path === '/api/users') {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const result = await d1Query('SELECT * FROM users ORDER BY created_at ASC');
      const users = result.results.map(rowToUser).map(publicUser);
      return json(res, 200, { users });
    }

    if (method === 'POST' && path === '/api/users') {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const body = await readJson(req);
      const { name, username, password } = validateNewUser(body);
      const existing = await firstRow('SELECT id FROM users WHERE lower(username) = ?', [username]);
      if (existing) throw new HttpError(409, 'Username is already taken');
      const user = {
        id: uid('u'),
        name,
        username,
        nickname: '',
        avatar: null,
        password: hashPassword(password),
        role: 'user',
        createdAt: new Date().toISOString(),
      };
      await d1Query(
        'INSERT INTO users (id, name, username, nickname, avatar, password, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [user.id, user.name, user.username, user.nickname, user.avatar, user.password, user.role, user.createdAt]
      );
      return json(res, 201, { user: publicUser(user) });
    }

    const userMatch = /^\/api\/users\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && (userMatch || path === '/api/users')) {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const targetId = userMatch ? decodeURIComponent(userMatch[1]) : url.searchParams.get('id') || '';
      if (!targetId) throw new HttpError(400, 'User id is required');
      const targetRow = await firstRow('SELECT * FROM users WHERE id = ?', [targetId]);
      if (!targetRow) throw new HttpError(404, 'User not found');
      if (targetRow.role === 'admin') throw new HttpError(400, 'Admin accounts cannot be removed');
      await d1Query('DELETE FROM transactions WHERE user_id = ?', [targetId]);
      await d1Query('DELETE FROM users WHERE id = ?', [targetId]);
      return json(res, 200, { ok: true });
    }

    if (method === 'GET' && path === '/api/transactions') {
      const result = authUser.role === 'admin'
        ? await d1Query('SELECT * FROM transactions ORDER BY created_at DESC')
        : await d1Query('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC', [authUser.id]);
      const transactions = result.results.map(rowToTransaction);
      return json(res, 200, { transactions });
    }

    if (method === 'POST' && path === '/api/transactions') {
      const body = await readJson(req);
      const type = body.type;
      const hours = Number(body.hours);
      const date = String(body.date || '').trim();
      const reason = String(body.reason || '').trim() || (type === 'earn' ? 'Overtime' : 'Offset');
      const officeDept = String(body.officeDept || '').trim().slice(0, 150);
      const designation = String(body.designation || '').trim().slice(0, 150);
      const placeAssignment = String(body.placeAssignment || '').trim();
      const purpose = String(body.purpose || '').trim();

      if (type !== 'earn' && type !== 'use') throw new HttpError(400, 'Invalid request type');
      if (!date) throw new HttpError(400, 'Date is required');
      if (purpose && (purpose.length > 15 || !/^[A-Za-z ]+$/.test(purpose))) {
        throw new HttpError(400, 'Purpose of Activity must be letters only and up to 15 characters.');
      }
      if (placeAssignment && (placeAssignment.length > 15 || !/^[A-Za-z ]+$/.test(placeAssignment))) {
        throw new HttpError(400, 'Place of Assignment must be letters only and up to 15 characters.');
      }

      let rounded;
      let earnId = null;
      let earnIds = [];
      if (type === 'use') {
        if (Array.isArray(body.earnIds)) {
          earnIds = body.earnIds.map((v) => String(v || '').trim()).filter(Boolean);
        } else if (body.earnId) {
          earnIds = [String(body.earnId).trim()];
        }
        earnIds = Array.from(new Set(earnIds));
        if (!earnIds.length) throw new HttpError(400, 'Please choose an approved overtime to use.');
        const placeholders = earnIds.map(() => '?').join(', ');
        const earnRes = await d1Query(
          "SELECT * FROM transactions WHERE user_id = ? AND type = 'earn' AND status = 'approved' AND id IN (" + placeholders + ')',
          [authUser.id, ...earnIds]
        );
        const earnRows = earnRes.results;
        if (earnRows.length !== earnIds.length) {
          throw new HttpError(400, 'Please choose an approved overtime to use.');
        }
        const earnDates = new Set(earnRows.map((r) => r.date));
        if (earnDates.size > 1) {
          throw new HttpError(400, 'Overtime credits from different dates cannot be combined.');
        }
        rounded = Math.round(earnRows.reduce((sum, r) => sum + Number(r.hours || 0), 0) * 100) / 100;
        if (rounded !== 4 && rounded !== 8) throw new HttpError(400, 'Hours must be 4 or 8');

        const usedRes = await d1Query(
          "SELECT earn_id, earn_ids FROM transactions WHERE status IN ('approved', 'pending') AND (earn_id IS NOT NULL OR earn_ids IS NOT NULL)"
        );
        const usedEarnIds = new Set();
        usedRes.results.forEach((r) => {
          if (r.earn_id) usedEarnIds.add(r.earn_id);
          if (r.earn_ids) {
            try {
              const arr = JSON.parse(r.earn_ids);
              if (Array.isArray(arr)) arr.forEach((x) => { if (x) usedEarnIds.add(x); });
            } catch (err) {
              // ignore malformed
            }
          }
        });
        if (earnIds.some((id) => usedEarnIds.has(id))) {
          throw new HttpError(400, 'That overtime has already been used or has a pending offset request.');
        }
        earnId = earnIds[0];

        const activeCto = await firstRow(
          "SELECT id FROM transactions WHERE user_id = ? AND type = 'use' AND status = 'approved' AND cto_cleared_at IS NULL ORDER BY reviewed_at DESC LIMIT 1",
          [authUser.id]
        );
        if (activeCto) {
          throw new HttpError(400, 'You still have an active CTO form. Please delete it before using offset again.');
        }
        const rules = await firstRow(
          'SELECT ' +
            "(SELECT COUNT(*) FROM transactions WHERE type = 'use' AND date = ? AND status IN ('approved', 'pending')) AS slots, " +
            "(SELECT COUNT(*) FROM transactions WHERE user_id = ? AND type = 'use' AND status IN ('approved', 'pending') AND strftime('%Y-%W', date) = strftime('%Y-%W', ?)) AS week_count, " +
            "(SELECT COUNT(*) FROM transactions WHERE user_id = ? AND type = 'use' AND status IN ('approved', 'pending') AND ABS(julianday(date) - julianday(?)) < 2) AS near_count",
          [date, authUser.id, date, authUser.id, date]
        );
        if (rules && Number(rules.slots) >= 5) {
          throw new HttpError(400, 'Only the first 5 staff can use offset on this date (first come, first serve).');
        }
        if (rules && Number(rules.week_count) >= 2) {
          throw new HttpError(400, 'You can only use offset 2 times per week.');
        }
        if (rules && Number(rules.near_count) >= 1) {
          throw new HttpError(400, 'You can only use offset every other day (no consecutive or same-day requests).');
        }
        const bal = await getBalance(authUser.id);
        if (rounded > bal.available) {
          throw new HttpError(400, 'You only have ' + formatHours(bal.available) + ' available');
        }
      } else {
        if (!Number.isFinite(hours) || hours <= 0) throw new HttpError(400, 'Hours must be greater than zero');
        rounded = Math.round(hours * 100) / 100;
        if (rounded !== 4 && rounded !== 8) throw new HttpError(400, 'Hours must be 4 or 8');
        const dayTotal = await firstRow(
          "SELECT COALESCE(SUM(hours), 0) AS total FROM transactions WHERE user_id = ? AND type = 'earn' AND date = ? AND status IN ('approved', 'pending')",
          [authUser.id, date]
        );
        if (Number(dayTotal ? dayTotal.total : 0) + rounded > 8) {
          throw new HttpError(400, 'You can only log up to 8 hours of overtime per day (1x 8 hours or 2x 4 hours).');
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
        officeDept,
        designation,
        placeAssignment,
        purpose,
        earnId,
        earnIds: earnIds.length ? earnIds : [],
      };
      await d1Query(
        'INSERT INTO transactions (id, user_id, type, hours, date, reason, status, created_at, reviewed_by, reviewed_at, office_dept, designation, place_assignment, purpose, earn_id, earn_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          tx.id, tx.userId, tx.type, tx.hours, tx.date, tx.reason, tx.status, tx.createdAt, tx.reviewedBy, tx.reviewedAt,
          tx.officeDept, tx.designation, tx.placeAssignment, tx.purpose, tx.earnId, earnIds.length ? JSON.stringify(earnIds) : null,
        ]
      );
      return json(res, 201, { transaction: tx });
    }

    const reviewMatch = /^\/api\/transactions\/([^/]+)\/review$/.exec(path);
    if (method === 'POST' && (reviewMatch || path === '/api/transactions-review')) {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const txId = reviewMatch ? decodeURIComponent(reviewMatch[1]) : url.searchParams.get('id') || '';
      if (!txId) throw new HttpError(400, 'Request id is required');
      const body = await readJson(req);
      const status = body.status;
      if (status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'Invalid review status');

      const txRow = await firstRow(
        "SELECT t.*, " +
          "(SELECT COALESCE(SUM(CASE WHEN x.type = 'earn' THEN x.hours ELSE -x.hours END), 0) FROM transactions x WHERE x.user_id = t.user_id AND x.status = 'approved') AS available, " +
          "(SELECT COUNT(*) FROM transactions s WHERE s.type = 'use' AND s.date = t.date AND s.status = 'approved' AND s.id <> t.id) AS day_approved, " +
          "(SELECT COUNT(*) FROM transactions w WHERE w.user_id = t.user_id AND w.type = 'use' AND w.status = 'approved' AND w.id <> t.id AND strftime('%Y-%W', w.date) = strftime('%Y-%W', t.date)) AS week_approved, " +
          "(SELECT COUNT(*) FROM transactions n WHERE n.user_id = t.user_id AND n.type = 'use' AND n.status = 'approved' AND n.id <> t.id AND ABS(julianday(n.date) - julianday(t.date)) < 2) AS near_approved, " +
          "(SELECT COALESCE(SUM(e.hours), 0) FROM transactions e WHERE e.user_id = t.user_id AND e.type = 'earn' AND e.date = t.date AND e.status = 'approved' AND e.id <> t.id) AS day_earn_approved " +
          "FROM transactions t WHERE t.id = ?",
        [txId]
      );
      if (!txRow) throw new HttpError(404, 'Request not found');
      if (txRow.status !== 'pending') throw new HttpError(409, 'This request has already been reviewed');

      if (status === 'approved' && txRow.type === 'earn') {
        if (Number(txRow.day_earn_approved || 0) + txRow.hours > 8) {
          throw new HttpError(400, 'Cannot approve: staff would exceed 8 hours of overtime for this date (max 1x 8 hours or 2x 4 hours).');
        }
      }

      if (status === 'approved' && txRow.type === 'use') {
        if (Number(txRow.day_approved) >= 5) {
          throw new HttpError(400, 'Cannot approve: 5 staff are already approved for this date (first come, first serve).');
        }
        if (Number(txRow.week_approved) >= 2) {
          throw new HttpError(400, 'Cannot approve: staff already has 2 approved offset uses this week.');
        }
        if (Number(txRow.near_approved) >= 1) {
          throw new HttpError(400, 'Cannot approve: staff already has an approved offset on a consecutive or same day.');
        }
        const available = Number(txRow.available || 0);
        if (txRow.hours > available) {
          throw new HttpError(400, 'Cannot approve: staff only has ' + formatHours(available) + ' available');
        }
      }

      const reviewedAt = new Date().toISOString();
      await d1Query('UPDATE transactions SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?', [
        status,
        authUser.id,
        reviewedAt,
        txId,
      ]);
      const tx = rowToTransaction(txRow);
      tx.status = status;
      tx.reviewedBy = authUser.id;
      tx.reviewedAt = reviewedAt;
      return json(res, 200, { transaction: tx });
    }

    throw new HttpError(404, 'API route not found');
  } catch (err) {
    if (err instanceof HttpError) {
      return json(res, err.status, { error: err.message });
    }
    console.error(err);
    return json(res, 500, { error: 'Internal server error' });
  }
}

async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (!url.pathname.startsWith('/api')) {
      return json(res, 404, { error: 'Not found' });
    }
    await handleApi(req, res, url);
  } catch (err) {
    console.error(err);
    return json(res, 500, { error: 'Internal server error' });
  }
}

module.exports = handler;
