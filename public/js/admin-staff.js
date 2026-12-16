(async function () {
  'use strict';

  const admin = await requireRole('admin');
  if (!admin) return;

  const wrap = document.getElementById('staff-balances-wrap');
  const avatarEl = document.getElementById('admin-avatar');
  const nameEl = document.getElementById('admin-name');

  function displayNameOf(user) {
    return (user.nickname || '').trim() || user.name;
  }

  function setAvatarElement(el, user) {
    if (!el) return;
    if (user.avatar) {
      el.innerHTML = '<img src="' + escapeHtml(user.avatar) + '" alt="Profile photo">';
    } else {
      el.textContent = initials(displayNameOf(user));
    }
  }

  setAvatarElement(avatarEl, admin);
  nameEl.textContent = displayNameOf(admin);
  document.getElementById('logout-btn').addEventListener('click', logout);

  document.querySelectorAll('.admin-nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.admin-nav a').forEach((l) => l.classList.remove('active'));
      link.classList.add('active');
    });
  });

  let users = [];
  let transactions = [];

  function render() {
    const staff = users.filter((u) => u.role === 'user');
    if (!staff.length) {
      wrap.innerHTML = '<div class="empty">No staff accounts yet.</div>';
      return;
    }

    const rows = staff.map((u) => {
      const bal = computeBalance(transactions, u.id);
      const displayName = displayNameOf(u);
      const avatarInner = u.avatar
        ? '<img src="' + escapeHtml(u.avatar) + '" alt="">'
        : escapeHtml(initials(displayName));
      const pendingTotal = bal.pendingEarn + bal.pendingUse;
      return '<tr>' +
        '<td><div class="cell-user">' +
          '<span class="avatar avatar-sm">' + avatarInner + '</span>' +
          '<div>' +
            '<div class="cell-name">' + escapeHtml(displayName) + '</div>' +
            '<div class="cell-email">' + escapeHtml(u.username) + '</div>' +
          '</div>' +
        '</div></td>' +
        '<td><strong>' + escapeHtml(formatHours(bal.available)) + '</strong></td>' +
        '<td>' + escapeHtml(formatHours(bal.used)) + '</td>' +
        '<td>' + escapeHtml(formatHours(pendingTotal)) + '</td>' +
      '</tr>';
    }).join('');

    wrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Available Offset</th><th>Total Used</th><th>Pending</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  async function refresh() {
    const [userList, txList] = await Promise.all([Api.getUsers(), Api.getTransactions()]);
    users = userList;
    transactions = txList;
    render();
  }

  try {
    await refresh();
  } catch (err) {
    if (handleAuthError(err)) return;
    showToast(err.message, 'error');
  }

  let polling = false;
  setInterval(async () => {
    if (document.hidden || polling) return;
    polling = true;
    try {
      await refresh();
    } catch (err) {
      if (err && err.status === 401) handleAuthError(err);
    } finally {
      polling = false;
    }
  }, 1500);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refresh().catch((err) => {
        if (err && err.status === 401) handleAuthError(err);
      });
    }
  });
})();
