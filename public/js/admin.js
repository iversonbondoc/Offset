(async function () {
  'use strict';

  const admin = await requireRole('admin');
  if (!admin) return;

  const statsEl = document.getElementById('admin-stats');
  const pendingWrap = document.getElementById('pending-wrap');
  const staffWrap = document.getElementById('staff-wrap');
  const transactionsWrap = document.getElementById('transactions-wrap');
  const statusFilter = document.getElementById('status-filter');
  const addStaffForm = document.getElementById('add-staff-form');

  let users = [];
  let transactions = [];

  document.getElementById('admin-avatar').textContent = initials(admin.name);
  document.getElementById('admin-name').textContent = admin.name;
  document.getElementById('logout-btn').addEventListener('click', logout);

  document.querySelectorAll('.nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav a').forEach((l) => l.classList.remove('active'));
      link.classList.add('active');
    });
  });

  function displayNameOf(user) {
    return (user.nickname || '').trim() || user.name;
  }

  function userName(id) {
    const found = users.find((u) => u.id === id);
    return found ? displayNameOf(found) : 'Unknown';
  }

  function userCell(id) {
    const found = users.find((u) => u.id === id);
    if (!found) return '<strong>Unknown</strong>';
    const name = displayNameOf(found);
    const avatarInner = found.avatar
      ? '<img src="' + escapeHtml(found.avatar) + '" alt="">'
      : escapeHtml(initials(name));
    return '<div class="cell-user">' +
      '<span class="avatar avatar-sm">' + avatarInner + '</span>' +
      '<div>' +
        '<div class="cell-name">' + escapeHtml(name) + '</div>' +
        '<div class="cell-email">' + escapeHtml(found.username) + '</div>' +
      '</div>' +
    '</div>';
  }

  async function refresh() {
    const [userList, txList] = await Promise.all([Api.getUsers(), Api.getTransactions()]);
    users = userList;
    transactions = txList;
    render();
  }

  function render() {
    const staff = users.filter((u) => u.role === 'user');
    const pending = transactions
      .filter((t) => t.status === 'pending')
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    let totalEarned = 0;
    let totalUsed = 0;
    users.forEach((u) => {
      const bal = computeBalance(transactions, u.id);
      totalEarned += bal.earned;
      totalUsed += bal.used;
    });

    statsEl.innerHTML = [
      statCardHtml('Staff accounts', String(staff.length), '', 'Registered staff users'),
      statCardHtml(
        'Pending approvals',
        String(pending.length),
        pending.length ? 'warn' : '',
        pending.length ? 'Requests waiting for review' : 'All caught up'
      ),
      statCardHtml('Approved overtime', formatHours(totalEarned), 'primary', 'Across all staff'),
      statCardHtml('Approved offset used', formatHours(totalUsed), '', 'Across all staff'),
    ].join('');

    renderPending(pending);
    renderStaff(staff);
    renderTransactions();
  }

  function renderPending(pending) {
    if (!pending.length) {
      pendingWrap.innerHTML = '<div class="empty">No pending requests. Everything is reviewed.</div>';
      return;
    }

    const rows = pending.map((t) =>
      '<tr>' +
        '<td>' + userCell(t.userId) + '</td>' +
        '<td>' + typeBadge(t.type) + '</td>' +
        '<td><strong>' + escapeHtml(formatHours(t.hours)) + '</strong></td>' +
        '<td>' + escapeHtml(formatDate(t.date)) + '</td>' +
        '<td>' + escapeHtml(t.reason) + '</td>' +
        '<td><div class="actions">' +
          '<button class="btn btn-sm btn-approve" data-action="approve" data-id="' + escapeHtml(t.id) + '" type="button">Approve</button>' +
          '<button class="btn btn-sm btn-reject" data-action="reject" data-id="' + escapeHtml(t.id) + '" type="button">Reject</button>' +
        '</div></td>' +
      '</tr>'
    ).join('');

    pendingWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Type</th><th>Hours</th><th>Date</th><th>Reason</th><th>Action</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  function renderStaff(staff) {
    if (!staff.length) {
      staffWrap.innerHTML = '<div class="empty">No staff accounts yet. Add one above.</div>';
      return;
    }

    const rows = staff.map((u) => {
      const bal = computeBalance(transactions, u.id);
      const pendingTotal = bal.pendingEarn + bal.pendingUse;
      return '<tr>' +
        '<td>' + userCell(u.id) + '</td>' +
        '<td>' + escapeHtml(formatHours(bal.earned)) + '</td>' +
        '<td>' + escapeHtml(formatHours(bal.used)) + '</td>' +
        '<td><strong>' + escapeHtml(formatHours(bal.available)) + '</strong></td>' +
        '<td>' + escapeHtml(formatHours(pendingTotal)) + '</td>' +
        '<td><button class="btn btn-sm btn-reject" data-delete="' + escapeHtml(u.id) + '" type="button">Remove</button></td>' +
      '</tr>';
    }).join('');

    staffWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Earned</th><th>Used</th><th>Available</th><th>Pending</th><th></th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  function renderTransactions() {
    const filter = statusFilter.value;
    const list = transactions
      .filter((t) => filter === 'all' || t.status === filter)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    if (!list.length) {
      transactionsWrap.innerHTML = '<div class="empty">No transactions found.</div>';
      return;
    }

    const rows = list.map((t) =>
      '<tr>' +
        '<td>' + userCell(t.userId) + '</td>' +
        '<td>' + typeBadge(t.type) + '</td>' +
        '<td><strong>' + escapeHtml(formatHours(t.hours)) + '</strong></td>' +
        '<td>' + escapeHtml(formatDate(t.date)) + '</td>' +
        '<td>' + escapeHtml(t.reason) + '</td>' +
        '<td>' + statusBadge(t.status) + '</td>' +
        '<td>' + escapeHtml(t.reviewedBy ? userName(t.reviewedBy) : '-') + '</td>' +
      '</tr>'
    ).join('');

    transactionsWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Type</th><th>Hours</th><th>Date</th><th>Reason</th><th>Status</th><th>Reviewed by</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  pendingWrap.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const approve = btn.dataset.action === 'approve';
    btn.disabled = true;
    try {
      await Api.reviewTransaction(id, approve ? 'approved' : 'rejected');
      await refresh();
      showToast('Request ' + (approve ? 'approved' : 'rejected') + '.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
      btn.disabled = false;
    }
  });

  staffWrap.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-delete]');
    if (!btn) return;
    const id = btn.dataset.delete;
    const target = users.find((u) => u.id === id);
    if (!target) return;
    if (!confirm('Remove ' + target.name + ' and all their offset records?')) return;
    try {
      await Api.deleteUser(id);
      await refresh();
      showToast('Staff account removed.');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  statusFilter.addEventListener('change', () => {
    renderTransactions();
  });

  addStaffForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const user = await Api.createUser({
        name: document.getElementById('staff-name').value,
        username: document.getElementById('staff-username').value,
        password: document.getElementById('staff-password').value,
      });
      addStaffForm.reset();
      await refresh();
      showToast(user.name + ' added as staff.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  try {
    await refresh();
  } catch (err) {
    if (handleAuthError(err)) return;
    showToast(err.message, 'error');
  }

  setInterval(() => {
    refresh().catch((err) => {
      if (err && err.status === 401) handleAuthError(err);
    });
  }, 2000);
})();
