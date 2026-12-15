(function (global) {
  'use strict';

  const EYE_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/>' +
      '<circle cx="12" cy="12" r="3"/>' +
    '</svg>';

  const EYE_OFF_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 3l18 18"/>' +
      '<path d="M10.6 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2"/>' +
      '<path d="M6.3 6.3C3.6 8 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.2-1"/>' +
      '<path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>' +
    '</svg>';

  function setupPasswordToggles() {
    document.querySelectorAll('.password-toggle').forEach((btn) => {
      if (btn.dataset.ready) return;
      const wrap = btn.closest('.password-wrap');
      const input = wrap ? wrap.querySelector('input') : null;
      if (!input) return;
      btn.dataset.ready = '1';
      btn.innerHTML = EYE_SVG;
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.innerHTML = show ? EYE_OFF_SVG : EYE_SVG;
        btn.classList.toggle('active', show);
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupPasswordToggles);
  } else {
    setupPasswordToggles();
  }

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

  global.setupPasswordToggles = setupPasswordToggles;
  global.requireRole = requireRole;
  global.logout = logout;
  global.handleAuthError = handleAuthError;
  global.initials = initials;
})(window);
