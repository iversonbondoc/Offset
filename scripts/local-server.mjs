import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';

const root = resolve(process.cwd());
const publicRoot = join(root, 'public');
const port = Number(process.env.PORT) || 5173;
const host = '127.0.0.1';
const dataFile = join(root, 'data.json');

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const sessions = new Map();
let db = { users: [], transactions: [] };

function hashPassword(password) {
  return createHash('sha256').update('offset:' + password).digest('hex');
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

function seedData() {
  const users = [
    {
      id: 'u_admin',
      name: 'Admin',
      username: 'adminphilip',
      password: hashPassword('mamiadmin'),
      role: 'admin',
      createdAt: isoDaysAgo(30),
    },
    {
      id: 'u_staff',
      name: 'Juan Dela Cruz',
      username: 'staff',
      password: hashPassword('staff123'),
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
      hours: 3,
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
      hours: 2,
      date: dateDaysAgo(1),
      reason: 'Extended shift for month-end reports',
      status: 'pending',
      createdAt: isoDaysAgo(1),
      reviewedBy: null,
      reviewedAt: null,
    },
    {
      id: uid('tx'),
      userId: 'u_staff',
      type: 'use',
      hours: 1,
      date: dateDaysAgo(0),
      reason: 'Half-day absence for personal errand',
      status: 'pending',
      createdAt: isoDaysAgo(0),
      reviewedBy: null,
      reviewedAt: null,
    },
  ];

  return { users, transactions };
}

async function saveDb() {
  await writeFile(dataFile, JSON.stringify(db, null, 2), 'utf8');
}

function migrateDb() {
  let changed = false;
  db.users.forEach((u) => {
    if (!('nickname' in u)) {
      u.nickname = '';
      changed = true;
    }
    if (!('avatar' in u)) {
      u.avatar = null;
      changed = true;
    }
    if (u.username) {
      if ('email' in u) {
        delete u.email;
        changed = true;
      }
      return;
    }
    const source = String(u.email || u.name || 'user').trim().toLowerCase();
    const base = (source.includes('@') ? source.split('@')[0] : source).replace(/[^a-z0-9._-]/g, '') || 'user';
    let candidate = base;
    let n = 1;
    while (db.users.some((x) => x !== u && String(x.username || '').toLowerCase() === candidate)) {
      n += 1;
      candidate = base + n;
    }
    u.username = candidate;
    delete u.email;
    changed = true;
  });
  return changed;
}

async function loadDb() {
  if (existsSync(dataFile)) {
    try {
      const raw = await readFile(dataFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.transactions)) {
        db = parsed;
        if (migrateDb()) await saveDb();
        return;
      }
    } catch (err) {
      // fall through to reseed
    }
  }
  db = seedData();
  await saveDb();
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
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

function findUserByUsername(username) {
  const target = String(username || '').trim().toLowerCase();
  return db.users.find((u) => String(u.username || '').toLowerCase() === target) || null;
}

function balanceFor(userId) {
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

function formatHours(hours) {
  const n = Math.round(Number(hours || 0) * 100) / 100;
  return n + (Math.abs(n) === 1 ? ' hr' : ' hrs');
}

function weekKey(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return dateStr;
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

function daysApart(a, b) {
  return Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000;
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes) {
  const limit = Number(maxBytes) || 100000;
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > limit) {
        reject(new HttpError(413, 'Request too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', () => reject(new HttpError(400, 'Request failed')));
  });
}

function getAuthUser(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const userId = sessions.get(match[1]);
  if (!userId) return null;
  return db.users.find((u) => u.id === userId) || null;
}

function createSession(user) {
  const token = randomBytes(24).toString('hex');
  sessions.set(token, user.id);
  return token;
}

function validateNewUser(body) {
  const name = String(body.name || '').trim();
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!name) throw new HttpError(400, 'Name is required');
  if (!/^[a-z]{3,20}$/.test(username)) {
    throw new HttpError(400, 'Username must be 3-20 letters only');
  }
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  if (findUserByUsername(username)) throw new HttpError(409, 'Username is already taken');
  return { name, username, password };
}

function makeUser({ name, username, password, role }) {
  return {
    id: uid('u'),
    name,
    username,
    password: hashPassword(password),
    role,
    createdAt: new Date().toISOString(),
  };
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const path = url.pathname;

  try {
    if (method === 'POST' && path === '/api/login') {
      const body = await readJsonBody(req);
      const user = findUserByUsername(body.username);
      if (!user || user.password !== hashPassword(String(body.password || ''))) {
        throw new HttpError(401, 'Incorrect username or password');
      }
      const token = createSession(user);
      sendJson(res, 200, { user: publicUser(user), token });
      return;
    }

    if (method === 'POST' && path === '/api/logout') {
      const header = req.headers.authorization || '';
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (match) sessions.delete(match[1]);
      sendJson(res, 200, { ok: true });
      return;
    }

    const authUser = getAuthUser(req);
    if (!authUser) throw new HttpError(401, 'Please sign in again');

    if (method === 'GET' && path === '/api/me') {
      sendJson(res, 200, { user: publicUser(authUser) });
      return;
    }

    if (method === 'DELETE' && path === '/api/cto') {
      const now = new Date().toISOString();
      db.transactions.forEach((t) => {
        if (t.userId === authUser.id && t.type === 'use' && t.status === 'approved' && !t.ctoClearedAt) {
          t.ctoClearedAt = now;
        }
      });
      await saveDb();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'PATCH' && path === '/api/me') {
      const body = await readJsonBody(req);
      const nickname = String(body.nickname || '').trim();
      if (nickname.length > 30) throw new HttpError(400, 'Nickname must be 30 characters or fewer');
      authUser.nickname = nickname;
      await saveDb();
      sendJson(res, 200, { user: publicUser(authUser) });
      return;
    }

    if (method === 'PUT' && (path === '/api/me/password' || path === '/api/me-password')) {
      const body = await readJsonBody(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (authUser.password !== hashPassword(currentPassword)) {
        throw new HttpError(400, 'Current password is incorrect');
      }
      if (newPassword.length < 6) throw new HttpError(400, 'New password must be at least 6 characters');
      authUser.password = hashPassword(newPassword);
      await saveDb();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'PUT' && (path === '/api/me/avatar' || path === '/api/me-avatar')) {
      const body = await readJsonBody(req, 2000000);
      const avatar = body.avatar;
      if (avatar === null || avatar === '') {
        authUser.avatar = null;
      } else if (typeof avatar === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
        if (avatar.length > 1500000) throw new HttpError(400, 'Image is too large. Please choose a smaller photo.');
        authUser.avatar = avatar;
      } else {
        throw new HttpError(400, 'Invalid image format');
      }
      await saveDb();
      sendJson(res, 200, { user: publicUser(authUser) });
      return;
    }

    if (method === 'GET' && path === '/api/users') {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      sendJson(res, 200, { users: db.users.map(publicUser) });
      return;
    }

    if (method === 'POST' && path === '/api/users') {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const body = await readJsonBody(req);
      const { name, username, password } = validateNewUser(body);
      const user = makeUser({ name, username, password, role: 'user' });
      db.users.push(user);
      await saveDb();
      sendJson(res, 201, { user: publicUser(user) });
      return;
    }

    const userMatch = /^\/api\/users\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && (userMatch || path === '/api/users')) {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const targetId = userMatch ? decodeURIComponent(userMatch[1]) : url.searchParams.get('id') || '';
      if (!targetId) throw new HttpError(400, 'User id is required');
      const target = db.users.find((u) => u.id === targetId);
      if (!target) throw new HttpError(404, 'User not found');
      if (target.role === 'admin') throw new HttpError(400, 'Admin accounts cannot be removed');
      db.users = db.users.filter((u) => u.id !== targetId);
      db.transactions = db.transactions.filter((t) => t.userId !== targetId);
      await saveDb();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'GET' && path === '/api/transactions') {
      const list = authUser.role === 'admin'
        ? db.transactions
        : db.transactions.filter((t) => t.userId === authUser.id);
      sendJson(res, 200, { transactions: list });
      return;
    }

    if (method === 'POST' && path === '/api/transactions') {
      const body = await readJsonBody(req);
      const type = body.type;
      const hours = Number(body.hours);
      const date = String(body.date || '').trim();
      const reason = String(body.reason || '').trim() || (type === 'earn' ? 'Overtime' : 'Offset');

      if (type !== 'earn' && type !== 'use') throw new HttpError(400, 'Invalid request type');
      if (!date) throw new HttpError(400, 'Date is required');
      const purposeVal = String(body.purpose || '').trim();
      const placeVal = String(body.placeAssignment || '').trim();
      if (purposeVal && (purposeVal.length > 15 || !/^[A-Za-z ]+$/.test(purposeVal))) {
        throw new HttpError(400, 'Purpose of Activity must be letters only and up to 15 characters.');
      }
      if (placeVal && (placeVal.length > 15 || !/^[A-Za-z ]+$/.test(placeVal))) {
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
        const earnRows = [];
        for (const id of earnIds) {
          const earnTx = db.transactions.find(
            (t) => t.id === id && t.userId === authUser.id && t.type === 'earn' && t.status === 'approved'
          );
          if (!earnTx) throw new HttpError(400, 'Please choose an approved overtime to use.');
          earnRows.push(earnTx);
        }
        if (new Set(earnRows.map((r) => r.date)).size > 1) {
          throw new HttpError(400, 'Overtime credits from different dates cannot be combined.');
        }
        rounded = Math.round(earnRows.reduce((sum, r) => sum + Number(r.hours || 0), 0) * 100) / 100;
        if (rounded !== 4 && rounded !== 8) throw new HttpError(400, 'Hours must be 4 or 8');

        const usedEarnIds = new Set();
        db.transactions.forEach((t) => {
          if (t.type === 'use' && (t.status === 'approved' || t.status === 'pending')) {
            if (t.earnId) usedEarnIds.add(t.earnId);
            if (Array.isArray(t.earnIds)) t.earnIds.forEach((id) => usedEarnIds.add(id));
          }
        });
        if (earnIds.some((id) => usedEarnIds.has(id))) {
          throw new HttpError(400, 'That overtime has already been used or has a pending offset request.');
        }
        earnId = earnIds[0];

        const activeCto = db.transactions.find(
          (t) => t.userId === authUser.id && t.type === 'use' && t.status === 'approved' && !t.ctoClearedAt
        );
        if (activeCto) {
          throw new HttpError(400, 'You still have an active CTO form. Please delete it before using offset again.');
        }
        const activeUses = db.transactions.filter((t) => t.type === 'use' && (t.status === 'approved' || t.status === 'pending'));
        if (activeUses.filter((t) => t.date === date).length >= 5) {
          throw new HttpError(400, 'Only the first 5 staff can use offset on this date (first come, first serve).');
        }
        const myUses = activeUses.filter((t) => t.userId === authUser.id);
        if (myUses.filter((t) => weekKey(t.date) === weekKey(date)).length >= 2) {
          throw new HttpError(400, 'You can only use offset 2 times per week.');
        }
        if (myUses.some((t) => daysApart(t.date, date) < 2)) {
          throw new HttpError(400, 'You can only use offset every other day (no consecutive or same-day requests).');
        }
        const bal = balanceFor(authUser.id);
        if (rounded > bal.available) {
          throw new HttpError(400, 'You only have ' + formatHours(bal.available) + ' available');
        }
      } else {
        if (!Number.isFinite(hours) || hours <= 0) throw new HttpError(400, 'Hours must be greater than zero');
        rounded = Math.round(hours * 100) / 100;
        if (rounded !== 4 && rounded !== 8) throw new HttpError(400, 'Hours must be 4 or 8');
        const dayTotal = db.transactions
          .filter((t) => t.userId === authUser.id && t.type === 'earn' && t.date === date && (t.status === 'approved' || t.status === 'pending'))
          .reduce((sum, t) => sum + Number(t.hours || 0), 0);
        if (dayTotal + rounded > 8) {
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
        officeDept: String(body.officeDept || '').trim().slice(0, 150),
        designation: String(body.designation || '').trim().slice(0, 150),
        placeAssignment: placeVal,
        purpose: purposeVal,
        earnId,
        earnIds: earnIds.length ? earnIds : [],
      };
      db.transactions.push(tx);
      await saveDb();
      sendJson(res, 201, { transaction: tx });
      return;
    }

    const reviewMatch = /^\/api\/transactions\/([^/]+)\/review$/.exec(path);
    if (method === 'POST' && (reviewMatch || path === '/api/transactions-review')) {
      if (authUser.role !== 'admin') throw new HttpError(403, 'Admin access required');
      const txId = reviewMatch ? decodeURIComponent(reviewMatch[1]) : url.searchParams.get('id') || '';
      if (!txId) throw new HttpError(400, 'Request id is required');
      const body = await readJsonBody(req);
      const status = body.status;
      if (status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'Invalid review status');

      const tx = db.transactions.find((t) => t.id === txId);
      if (!tx) throw new HttpError(404, 'Request not found');
      if (tx.status !== 'pending') throw new HttpError(409, 'This request has already been reviewed');

      if (status === 'approved' && tx.type === 'earn') {
        const dayApproved = db.transactions
          .filter((t) => t.id !== tx.id && t.userId === tx.userId && t.type === 'earn' && t.date === tx.date && t.status === 'approved')
          .reduce((sum, t) => sum + Number(t.hours || 0), 0);
        if (dayApproved + Number(tx.hours) > 8) {
          throw new HttpError(400, 'Cannot approve: staff would exceed 8 hours of overtime for this date (max 1x 8 hours or 2x 4 hours).');
        }
      }

      if (status === 'approved' && tx.type === 'use') {
        const approvedUses = db.transactions.filter((t) => t.type === 'use' && t.status === 'approved' && t.id !== tx.id);
        if (approvedUses.filter((t) => t.date === tx.date).length >= 5) {
          throw new HttpError(400, 'Cannot approve: 5 staff are already approved for this date (first come, first serve).');
        }
        const userApproved = approvedUses.filter((t) => t.userId === tx.userId);
        if (userApproved.filter((t) => weekKey(t.date) === weekKey(tx.date)).length >= 2) {
          throw new HttpError(400, 'Cannot approve: staff already has 2 approved offset uses this week.');
        }
        if (userApproved.some((t) => daysApart(t.date, tx.date) < 2)) {
          throw new HttpError(400, 'Cannot approve: staff already has an approved offset on a consecutive or same day.');
        }
        const bal = balanceFor(tx.userId);
        if (tx.hours > bal.available) {
          throw new HttpError(400, 'Cannot approve: staff only has ' + formatHours(bal.available) + ' available');
        }
      }

      tx.status = status;
      tx.reviewedBy = authUser.id;
      tx.reviewedAt = new Date().toISOString();
      await saveDb();
      sendJson(res, 200, { transaction: tx });
      return;
    }

    throw new HttpError(404, 'API route not found');
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
    } else {
      console.error(err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${host}`);

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    await handleApi(req, res, url);
    return;
  }

  try {
    const urlPath = decodeURIComponent(url.pathname);
    const filePath = normalize(join(publicRoot, urlPath === '/' ? 'index.html' : urlPath));
    if (!filePath.startsWith(publicRoot) || filePath === dataFile) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch (err) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

await loadDb();
server.listen(port, host, () => {
  console.log(`Offset dev server running at http://${host}:${port}`);
});
