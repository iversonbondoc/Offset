(async function () {
  'use strict';

  let me = await requireRole('user');
  if (!me) return;

  const avatarEl = document.getElementById('user-avatar');
  const nameEl = document.getElementById('user-name');
  const greetingEl = document.getElementById('greeting');
  const todayEl = document.getElementById('today');
  const statsEl = document.getElementById('stats');
  const historyWrap = document.getElementById('history-wrap');
  const earnForm = document.getElementById('earn-form');
  const useForm = document.getElementById('use-form');
  const availableHint = document.getElementById('available-hint');
  const earnDateEl = document.getElementById('earn-date');
  const useDateEl = document.getElementById('use-date');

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

  let transactions = [];
  let cameraStream = null;

  document.getElementById('logout-btn').addEventListener('click', logout);

  document.querySelectorAll('.nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav a').forEach((l) => l.classList.remove('active'));
      link.classList.add('active');
    });
  });

  function todayStr() {
    const d = new Date();
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 10);
  }

  function displayName(u) {
    return (u.nickname || '').trim() || u.name;
  }

  function setAvatarElement(el, u) {
    if (u.avatar) {
      el.innerHTML = '<img src="' + escapeHtml(u.avatar) + '" alt="Profile photo">';
    } else {
      el.textContent = initials(displayName(u));
    }
  }

  function updateIdentity(resetNicknameInput) {
    setAvatarElement(avatarEl, me);
    setAvatarElement(settingsAvatarEl, me);
    nameEl.textContent = displayName(me);
    greetingEl.textContent = 'Welcome back, ' + displayName(me).split(' ')[0];
    usernameInput.value = me.username;
    if (resetNicknameInput) nicknameInput.value = me.nickname || '';
    removePhotoBtn.hidden = !me.avatar;
  }

  async function refresh() {
    transactions = await Api.getTransactions();
    render();
  }

  function render() {
    const bal = computeBalance(transactions, me.id);
    statsEl.innerHTML = [
      statCardHtml('Available offset', formatHours(bal.available), 'primary', 'Approved overtime minus approved offset used'),
      statCardHtml('Total used', formatHours(bal.used), '', 'Approved offset absences'),
      statCardHtml(
        'Pending approval',
        formatHours(bal.pendingEarn + bal.pendingUse),
        'warn',
        formatHours(bal.pendingEarn) + ' overtime / ' + formatHours(bal.pendingUse) + ' offset'
      ),
    ].join('');
    availableHint.innerHTML = 'Available to use: <strong>' + escapeHtml(formatHours(bal.available)) + '</strong> (requests are deducted once approved)';
    renderHistory();
  }

  function renderHistory() {
    const list = transactions
      .filter((t) => t.userId === me.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    if (!list.length) {
      historyWrap.innerHTML = '<div class="empty">No requests yet. Log overtime or request an offset above.</div>';
      return;
    }

    const rows = list.map((t) =>
      '<tr>' +
        '<td>' + escapeHtml(formatDate(t.date)) + '</td>' +
        '<td>' + typeBadge(t.type) + '</td>' +
        '<td><strong>' + escapeHtml(formatHours(t.hours)) + '</strong></td>' +
        '<td>' + escapeHtml(t.reason) + '</td>' +
        '<td>' + statusBadge(t.status) + '</td>' +
      '</tr>'
    ).join('');

    historyWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Date</th><th>Type</th><th>Hours</th><th>Reason</th><th>Status</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  earnForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const tx = await Api.addTransaction({
        type: 'earn',
        hours: document.getElementById('earn-hours').value,
        date: earnDateEl.value,
        reason: document.getElementById('earn-reason').value,
      });
      earnForm.reset();
      earnDateEl.value = todayStr();
      await refresh();
      showToast('Overtime request submitted (' + formatHours(tx.hours) + '). Waiting for approval.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  useForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const tx = await Api.addTransaction({
        type: 'use',
        hours: document.getElementById('use-hours').value,
        date: useDateEl.value,
        reason: document.getElementById('use-reason').value,
      });
      useForm.reset();
      useDateEl.value = todayStr();
      await refresh();
      showToast('Offset request submitted (' + formatHours(tx.hours) + '). Waiting for approval.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  /* Settings: nickname */
  nicknameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      me = await Api.updateProfile({ nickname: nicknameInput.value });
      updateIdentity(true);
      showToast('Nickname saved.', 'success');
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  /* Settings: password */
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

  /* Settings: profile photo */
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
      me = await Api.updateAvatar(dataUrl);
      updateIdentity(false);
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

  /* Settings: camera capture */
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

  async function init() {
    todayEl.textContent = new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    earnDateEl.value = todayStr();
    earnDateEl.max = todayStr();
    useDateEl.value = todayStr();
    updateIdentity(true);
    try {
      await refresh();
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  }

  init();

  setInterval(() => {
    refresh().catch((err) => {
      if (err && err.status === 401) handleAuthError(err);
    });
  }, 3000);
})();
