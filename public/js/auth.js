(function (global) {
  'use strict';

  async function requireRole(role) {
    let user;
    try {
      user = await Api.me();
    } catch (err) {
      Api.setToken(null);
      location.replace('index.html');
      return null;
    }
    if (role && user.role !== role) {
      location.replace(user.role === 'admin' ? 'admin.html' : 'user.html');
      return null;
    }
    return user;
  }

  async function logout() {
    await Api.logout();
    location.replace('index.html?signedout=1');
  }

  function handleAuthError(err) {
    if (err && err.status === 401) {
      Api.setToken(null);
      location.replace('index.html');
      return true;
    }
    return false;
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    if (!parts.length) return '?';
    return parts.map((p) => p.charAt(0).toUpperCase()).join('');
  }

  global.requireRole = requireRole;
  global.logout = logout;
  global.handleAuthError = handleAuthError;
  global.initials = initials;
})(window);
