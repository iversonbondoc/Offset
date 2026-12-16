(function (global) {
  'use strict';

  const TOKEN_KEY = 'offset_token_v1';

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY);
  }

  function setToken(token) {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  }

  async function api(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    let res;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        res = await fetch(path, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        break;
      } catch (err) {
        if (attempt === 0 && method === 'GET') {
          await new Promise((resolve) => setTimeout(resolve, 700));
          continue;
        }
        const networkErr = new Error('Cannot reach the server. Please check your internet connection and try again.');
        networkErr.status = 0;
        throw networkErr;
      }
    }

    let data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }

    if (!res.ok) {
      const err = new Error(data && data.error ? data.error : 'Request failed (' + res.status + ')');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const Api = {
    getToken,
    setToken,

    async login(username, password) {
      const data = await api('POST', '/api/login', { username, password });
      setToken(data.token);
      return data.user;
    },

    async logout() {
      try {
        await api('POST', '/api/logout', {});
      } catch (err) {
        // ignore network/auth errors on logout
      }
      setToken(null);
    },

    async me() {
      const data = await api('GET', '/api/me');
      return data.user;
    },

    async updateProfile(input) {
      const data = await api('PATCH', '/api/me', input);
      return data.user;
    },

    async updatePassword(currentPassword, newPassword) {
      await api('PUT', '/api/me-password', { currentPassword, newPassword });
    },

    async updateAvatar(avatar) {
      const data = await api('PUT', '/api/me-avatar', { avatar });
      return data.user;
    },

    async getUsers() {
      const data = await api('GET', '/api/users');
      return data.users;
    },

    async createUser(input) {
      const data = await api('POST', '/api/users', input);
      return data.user;
    },

    async deleteUser(id) {
      await api('DELETE', '/api/users?id=' + encodeURIComponent(id));
    },

    async getTransactions() {
      const data = await api('GET', '/api/transactions');
      return data.transactions;
    },

    async addTransaction(input) {
      const data = await api('POST', '/api/transactions', input);
      return data.transaction;
    },

    async deleteCto() {
      await api('DELETE', '/api/cto');
    },

    async reviewTransaction(id, status) {
      const data = await api('POST', '/api/transactions-review?id=' + encodeURIComponent(id), { status });
      return data.transaction;
    },
  };

  function computeBalance(transactions, userId) {
    let earned = 0;
    let used = 0;
    let pendingEarn = 0;
    let pendingUse = 0;

    transactions.forEach((t) => {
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

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatHours(hours) {
    const n = Math.round(Number(hours || 0) * 100) / 100;
    return n + (Math.abs(n) === 1 ? ' hr' : ' hrs');
  }

  function formatDate(dateStr) {
    if (!dateStr) return '-';
    const d = new Date(dateStr.length <= 10 ? dateStr + 'T00:00:00' : dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function statusBadge(status) {
    const label = status.charAt(0).toUpperCase() + status.slice(1);
    return '<span class="badge ' + escapeHtml(status) + '">' + escapeHtml(label) + '</span>';
  }

  function typeBadge(type) {
    const label = type === 'earn' ? 'Overtime' : 'Offset used';
    return '<span class="badge ' + escapeHtml(type) + '">' + label + '</span>';
  }

  function statCardHtml(label, value, tone, hint) {
    return '<div class="stat">' +
      '<div class="stat-label">' + escapeHtml(label) + '</div>' +
      '<div class="stat-value ' + escapeHtml(tone || '') + '">' + escapeHtml(value) + '</div>' +
      (hint ? '<div class="stat-hint">' + escapeHtml(hint) + '</div>' : '') +
      '</div>';
  }

  let toastTimer = null;
  function showToast(message, type) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.className = 'toast' + (type ? ' ' + type : '');
    }, 3200);
  }

  global.Api = Api;
  global.computeBalance = computeBalance;
  global.escapeHtml = escapeHtml;
  global.formatHours = formatHours;
  global.formatDate = formatDate;
  global.statusBadge = statusBadge;
  global.typeBadge = typeBadge;
  global.statCardHtml = statCardHtml;
  global.showToast = showToast;
})(window);
