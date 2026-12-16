(async function () {
  'use strict';

  let admin = await requireRole('admin');
  if (!admin) return;

  const ICONS = {
    staff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5"/><circle cx="17" cy="9" r="2.3"/><path d="M16 13.5c2.8.2 5 2.2 5 5.5"/></svg>',
    pending: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.5h6v1"/><circle cx="12" cy="12.5" r="3.3"/><path d="M12 10.7v1.9l1.3.8"/></svg>',
    overtime: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    used: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M8 3.5v3M16 3.5v3M4 10h16"/><path d="M9.5 14.5l2 2 3.5-3.5"/></svg>',
  };

  function adminStatCard(label, value, tone, hint, icon) {
    return '<div class="admin-stat">' +
      '<div class="admin-stat-top">' +
        '<span class="admin-stat-label">' + escapeHtml(label) + '</span>' +
        '<span class="admin-stat-icon">' + icon + '</span>' +
      '</div>' +
      '<div class="admin-stat-value ' + escapeHtml(tone || '') + '">' + escapeHtml(value) + '</div>' +
      '<div class="admin-stat-hint">' + escapeHtml(hint) + '</div>' +
    '</div>';
  }

  const statsEl = document.getElementById('admin-stats');
  const pendingWrap = document.getElementById('pending-wrap');
  const staffWrap = document.getElementById('staff-wrap');
  const transactionsWrap = document.getElementById('transactions-wrap');
  const statusFilter = document.getElementById('status-filter');
  const addStaffForm = document.getElementById('add-staff-form');

  const avatarEl = document.getElementById('admin-avatar');
  const nameEl = document.getElementById('admin-name');
  const settingsAvatarEl = document.getElementById('settings-avatar');
  const uploadPhotoBtn = document.getElementById('upload-photo-btn');
  const cameraPhotoBtn = document.getElementById('camera-photo-btn');
  const removePhotoBtn = document.getElementById('remove-photo-btn');
  const photoInput = document.getElementById('photo-input');
  const nicknameForm = document.getElementById('nickname-form');
  const nicknameInput = document.getElementById('nickname-input');
  const usernameInput = document.getElementById('settings-username');
  const passwordForm = document.getElementById('password-form');
  const cameraModal = document.getElementById('camera-modal');
  const cameraVideo = document.getElementById('camera-video');
  const cameraHint = document.getElementById('camera-hint');
  const cameraCancelBtn = document.getElementById('camera-cancel');
  const cameraCaptureBtn = document.getElementById('camera-capture');

  let users = [];
  let transactions = [];
  let cameraStream = null;

  function displayName(user) {
    return (user.nickname || '').trim() || user.name;
  }

  function setAvatarElement(el, user) {
    if (user.avatar) {
      el.innerHTML = '<img src="' + escapeHtml(user.avatar) + '" alt="Profile photo">';
    } else {
      el.textContent = initials(displayName(user));
    }
  }

  function updateIdentity(resetNicknameInput) {
    setAvatarElement(avatarEl, admin);
    setAvatarElement(settingsAvatarEl, admin);
    nameEl.textContent = displayName(admin);
    usernameInput.value = admin.username;
    if (resetNicknameInput) nicknameInput.value = admin.nickname || '';
    removePhotoBtn.hidden = !admin.avatar;
  }

  updateIdentity(true);
  document.getElementById('logout-btn').addEventListener('click', logout);

  document.querySelectorAll('.admin-nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.admin-nav a').forEach((l) => l.classList.remove('active'));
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

  function linkedEarnsFor(t) {
    const ids = [];
    if (t.earnId) ids.push(t.earnId);
    if (Array.isArray(t.earnIds)) {
      t.earnIds.forEach((id) => {
        if (id && !ids.includes(id)) ids.push(id);
      });
    }
    return ids.map((id) => transactions.find((x) => x.id === id)).filter(Boolean);
  }

  function overtimeDateLabel(t) {
    if (t.type === 'use') {
      const dates = [];
      linkedEarnsFor(t).forEach((earn) => {
        const d = formatDate(earn.date);
        if (!dates.includes(d)) dates.push(d);
      });
      if (dates.length) return dates.join(', ');
      return '-';
    }
    return formatDate(t.date);
  }

  function purposeLabel(t) {
    if (t.type === 'use') {
      const values = [];
      linkedEarnsFor(t).forEach((earn) => {
        const v = String(earn.purpose || '').trim();
        if (v && !values.includes(v)) values.push(v);
      });
      return values.length ? values.join(', ') : '-';
    }
    return String(t.purpose || '').trim() || '-';
  }

  function placeLabel(t) {
    if (t.type === 'use') {
      const values = [];
      linkedEarnsFor(t).forEach((earn) => {
        const v = String(earn.placeAssignment || '').trim();
        if (v && !values.includes(v)) values.push(v);
      });
      return values.length ? values.join(', ') : '-';
    }
    return String(t.placeAssignment || '').trim() || '-';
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
      adminStatCard('Staff accounts', String(staff.length), '', 'Registered ICT staff', ICONS.staff),
      adminStatCard(
        'Pending approvals',
        String(pending.length),
        pending.length ? 'amber' : '',
        pending.length ? 'Requests waiting for review' : 'All caught up',
        ICONS.pending
      ),
      adminStatCard('Approved overtime', formatHours(totalEarned), 'green', 'Across all ICT staff', ICONS.overtime),
      adminStatCard('Approved offset used', formatHours(totalUsed), '', 'Across all ICT staff', ICONS.used),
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
        '<td>' + escapeHtml(overtimeDateLabel(t)) + '</td>' +
        '<td>' + escapeHtml(purposeLabel(t)) + '</td>' +
        '<td>' + escapeHtml(placeLabel(t)) + '</td>' +
        '<td><div class="actions">' +
          '<button class="btn btn-sm btn-approve" data-action="approve" data-id="' + escapeHtml(t.id) + '" type="button">Approve</button>' +
          '<button class="btn btn-sm btn-reject" data-action="reject" data-id="' + escapeHtml(t.id) + '" type="button">Reject</button>' +
        '</div></td>' +
      '</tr>'
    ).join('');

    pendingWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Type</th><th>Hours</th><th>Date Offset</th><th>Overtime Date</th><th>Purpose of Activity</th><th>Place of Assignment</th><th>Action</th></tr></thead>' +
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
        '<td><span class="pending-hours' + (pendingTotal > 0 ? ' amber' : '') + '">' + escapeHtml(formatHours(pendingTotal)) + '</span></td>' +
        '<td><button class="btn btn-sm btn-reject" data-delete="' + escapeHtml(u.id) + '" type="button">Remove</button></td>' +
      '</tr>';
    }).join('');

    staffWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Earned</th><th>Used</th><th>Available</th><th>Pending</th><th>Action</th></tr></thead>' +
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
        '<td>' + escapeHtml(overtimeDateLabel(t)) + '</td>' +
        '<td>' + escapeHtml(purposeLabel(t)) + '</td>' +
        '<td>' + escapeHtml(placeLabel(t)) + '</td>' +
        '<td>' + statusBadge(t.status) + '</td>' +
        '<td>' + escapeHtml(t.reviewedBy ? userName(t.reviewedBy) : '-') + '</td>' +
      '</tr>'
    ).join('');

    transactionsWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Staff</th><th>Type</th><th>Hours</th><th>Date Offset</th><th>Overtime Date</th><th>Purpose of Activity</th><th>Place of Assignment</th><th>Status</th><th>Reviewed by</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  async function handleReviewClick(btn) {
    const id = btn.dataset.id;
    const approve = btn.dataset.action === 'approve';
    btn.disabled = true;
    try {
      const updated = await Api.reviewTransaction(id, approve ? 'approved' : 'rejected');
      const index = transactions.findIndex((t) => t.id === id);
      if (index !== -1) transactions[index] = Object.assign({}, transactions[index], updated);
      render();
      showToast('Request ' + (approve ? 'approved' : 'rejected') + '.', 'success');
      refresh().catch(() => {});
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
      btn.disabled = false;
    }
  }

  pendingWrap.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    handleReviewClick(btn);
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

  /* Settings */
  nicknameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      admin = await Api.updateProfile({ nickname: nicknameInput.value });
      updateIdentity(true);
      await refresh();
      showToast('Nickname saved.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  passwordForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;
    if (newPassword !== confirmPassword) {
      showToast('New passwords do not match.', 'error');
      return;
    }
    try {
      await Api.updatePassword(currentPassword, newPassword);
      passwordForm.reset();
      showToast('Password updated.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  function drawSquare(source, width, height) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const side = Math.min(width, height);
    const sx = (width - side) / 2;
    const sy = (height - side) / 2;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  function fileToAvatar(file) {
    return new Promise((resolve, reject) => {
      if (!file.type || !file.type.startsWith('image/')) {
        reject(new Error('Please choose an image file.'));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const dataUrl = drawSquare(img, img.naturalWidth, img.naturalHeight);
          URL.revokeObjectURL(url);
          resolve(dataUrl);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not process that image.'));
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read that image.'));
      };
      img.src = url;
    });
  }

  async function saveAvatar(dataUrl) {
    try {
      admin = await Api.updateAvatar(dataUrl);
      updateIdentity(false);
      await refresh();
      showToast(dataUrl ? 'Profile photo updated.' : 'Profile photo removed.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  }

  uploadPhotoBtn.addEventListener('click', () => photoInput.click());

  photoInput.addEventListener('change', async () => {
    const file = photoInput.files && photoInput.files[0];
    if (!file) return;
    try {
      const dataUrl = await fileToAvatar(file);
      await saveAvatar(dataUrl);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      photoInput.value = '';
    }
  });

  removePhotoBtn.addEventListener('click', () => saveAvatar(null));

  function closeCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }
    cameraVideo.srcObject = null;
    cameraModal.hidden = true;
  }

  async function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('Camera is not available here. Use Upload image instead.', 'error');
      return;
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      cameraVideo.srcObject = cameraStream;
      cameraModal.hidden = false;
      cameraHint.textContent = 'Center yourself in the frame, then click Capture.';
      try {
        await cameraVideo.play();
      } catch (err) {
        // autoplay attribute handles playback in most browsers
      }
    } catch (err) {
      closeCamera();
      showToast('Camera access was blocked or unavailable. Try Upload image instead.', 'error');
    }
  }

  cameraPhotoBtn.addEventListener('click', openCamera);
  cameraCancelBtn.addEventListener('click', closeCamera);

  cameraCaptureBtn.addEventListener('click', async () => {
    if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) {
      showToast('Camera is still starting. Try again in a second.', 'error');
      return;
    }
    const dataUrl = drawSquare(cameraVideo, cameraVideo.videoWidth, cameraVideo.videoHeight);
    closeCamera();
    await saveAvatar(dataUrl);
  });

  try {
    await refresh();
  } catch (err) {
    if (handleAuthError(err)) return;
    showToast(err.message, 'error');
  }

  setInterval(() => {
    if (document.hidden) return;
    refresh().catch((err) => {
      if (err && err.status === 401) handleAuthError(err);
    });
  }, 1500);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refresh().catch((err) => {
        if (err && err.status === 401) handleAuthError(err);
      });
    }
  });
})();
