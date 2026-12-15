(async function () {
  'use strict';

  try {
    const existing = await Api.me();
    if (existing) {
      location.replace(existing.role === 'admin' ? 'admin.html' : 'user.html');
      return;
    }
  } catch (err) {
    Api.setToken(null);
  }

  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');

  function showError(el, message) {
    el.textContent = message;
    el.hidden = false;
  }

  function goHome(user) {
    location.replace(user.role === 'admin' ? 'admin.html' : 'user.html');
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    loginError.hidden = true;
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    try {
      const user = await Api.login(username, password);
      goHome(user);
    } catch (err) {
      showError(loginError, err.message);
    }
  });

  document.querySelectorAll('.cred').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('login-username').value = btn.dataset.username;
      document.getElementById('login-password').value = btn.dataset.password;
      showToast('Demo credentials filled. Click Sign in to continue.');
    });
  });

  if (new URLSearchParams(location.search).get('signedout') === '1') {
    showToast('You have been signed out.', 'success');
    history.replaceState(null, '', location.pathname);
  }
})();
