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
  const useEarnSelect = document.getElementById('use-earn');
  const useHoursHint = document.getElementById('use-hours-hint');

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

  document.querySelectorAll('.admin-nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.admin-nav a').forEach((l) => l.classList.remove('active'));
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
    greetingEl.textContent = 'Welcome back, ' + displayName(me);
    usernameInput.value = me.username;
    if (resetNicknameInput) nicknameInput.value = me.nickname || '';
    removePhotoBtn.hidden = !me.avatar;
  }

  async function refresh() {
    transactions = await Api.getTransactions();
    render();
  }

  const ICONS = {
    available: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 9.5h18"/><path d="M15.5 14.5h2.5"/></svg>',
    used: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v3M16 3v3M4 10h16"/></svg>',
    pending: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.5h6v1"/><circle cx="12" cy="12.5" r="3.3"/><path d="M12 10.7v1.9l1.3.8"/></svg>',
  };

  function donutStatHtml(label, value, max, variant, hint, icon) {
    const amount = Math.round(Number(value || 0) * 100) / 100;
    const fraction = max > 0 ? Math.max(0, Math.min(1, amount / max)) : 0;
    const radius = 48;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - fraction);
    const unit = Math.abs(amount) === 1 ? 'HR' : 'HRS';
    return '<div class="staff-stat">' +
      '<div class="staff-stat-top">' +
        '<span class="staff-stat-label">' + escapeHtml(label) + '</span>' +
        '<span class="staff-stat-icon">' + icon + '</span>' +
      '</div>' +
      '<div class="donut-wrap">' +
        '<svg class="donut" viewBox="0 0 120 120" role="img" aria-label="' + escapeHtml(label + ': ' + formatHours(amount)) + '">' +
          '<circle class="donut-track" cx="60" cy="60" r="48"></circle>' +
          '<circle class="donut-fill ' + escapeHtml(variant) + '" cx="60" cy="60" r="48" stroke-dasharray="' + circumference.toFixed(2) + '" stroke-dashoffset="' + dashOffset.toFixed(2) + '" transform="rotate(-90 60 60)"></circle>' +
        '</svg>' +
        '<div class="donut-center"><span class="donut-number">' + escapeHtml(String(amount)) + '</span><span class="donut-unit">' + unit + '</span></div>' +
      '</div>' +
      '<div class="donut-hint">' + escapeHtml(hint) + '</div>' +
    '</div>';
  }

  function pendingStatHtml(bal, pendingCount) {
    const totalPending = bal.pendingEarn + bal.pendingUse;
    const requestWord = pendingCount === 1 ? 'request' : 'requests';
    return '<div class="staff-stat">' +
      '<div class="staff-stat-top">' +
        '<span class="staff-stat-label">Pending approval</span>' +
        '<span class="staff-stat-icon">' + ICONS.pending + '</span>' +
      '</div>' +
      '<div class="staff-pending-value">' + escapeHtml(formatHours(totalPending)) + '</div>' +
      '<div class="staff-pending-hint">' + escapeHtml(pendingCount + ' ' + requestWord + ' awaiting admin review') + '</div>' +
      '<div class="staff-split">' +
        '<div><div class="split-label">Overtime</div><div class="split-value">' + escapeHtml(formatHours(bal.pendingEarn)) + '</div></div>' +
        '<div><div class="split-label">Offset</div><div class="split-value">' + escapeHtml(formatHours(bal.pendingUse)) + '</div></div>' +
      '</div>' +
    '</div>';
  }

  const CTO_WINDOW_MS = 5 * 60 * 1000;

  function ctoDeadline() {
    let latest = 0;
    transactions.forEach((t) => {
      if (t.userId === me.id && t.type === 'use' && t.status === 'approved') {
        const ts = new Date(t.reviewedAt || t.createdAt).getTime();
        if (ts > latest) latest = ts;
      }
    });
    return latest ? latest + CTO_WINDOW_MS : 0;
  }

  function hasActiveCtoAccess() {
    return ctoDeadline() > Date.now();
  }

  function render() {
    const bal = computeBalance(transactions, me.id);
    const pendingCount = transactions.filter((t) => t.userId === me.id && t.status === 'pending').length;
    const canViewCto = hasActiveCtoAccess();
    const ctoSection = document.getElementById('cto-form');
    const ctoLink = document.getElementById('view-cto-link');
    const ctoCountdown = document.getElementById('cto-countdown');
    if (ctoSection) ctoSection.hidden = !canViewCto;
    if (ctoLink) ctoLink.hidden = !canViewCto;
    if (useEarnSelect) useEarnSelect.disabled = canViewCto;
    if (useDateEl) useDateEl.disabled = canViewCto;
    if (useForm) {
      const useBtn = useForm.querySelector('button[type="submit"]');
      if (useBtn) useBtn.disabled = canViewCto;
    }
    if (ctoCountdown) {
      if (canViewCto) {
        const remaining = Math.max(0, ctoDeadline() - Date.now());
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        ctoCountdown.textContent = 'Available for ' + String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + ' — print or download the Word file before it expires.';
      } else {
        ctoCountdown.textContent = '';
      }
    }
    statsEl.innerHTML = [
      donutStatHtml('Available offset', bal.available, bal.earned, 'available', 'of ' + formatHours(bal.earned) + ' earned overtime', ICONS.available),
      donutStatHtml('Total used', bal.used, bal.earned, 'used', 'of ' + formatHours(bal.earned) + ' earned overtime', ICONS.used),
      pendingStatHtml(bal, pendingCount),
    ].join('');
    availableHint.innerHTML = 'Available to use: <strong>' + escapeHtml(formatHours(bal.available)) + '</strong> (requests are deducted once approved). Max 2 offset uses per week, every other day, and first 5 staff per date.';
    renderHistory();
    prefillEmployeeDetails();
    fillCtoForm();
    renderUseOvertimeOptions();
  }

  let lastUseEarnSig = '';

  function renderUseOvertimeOptions() {
    if (!useEarnSelect) return;
    const usedEarnIds = new Set();
    transactions.forEach((t) => {
      if (t.type === 'use' && (t.status === 'approved' || t.status === 'pending')) {
        if (t.earnId) usedEarnIds.add(t.earnId);
        if (Array.isArray(t.earnIds)) t.earnIds.forEach((id) => { if (id) usedEarnIds.add(id); });
      }
    });
    const available = transactions
      .filter((t) => t.userId === me.id && t.type === 'earn' && t.status === 'approved' && !usedEarnIds.has(t.id));

    const byDate = new Map();
    available.forEach((t) => {
      if (!byDate.has(t.date)) byDate.set(t.date, []);
      byDate.get(t.date).push(t);
    });
    const groups = Array.from(byDate.entries())
      .map(([date, list]) => {
        list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        return {
          date,
          ids: list.map((t) => t.id),
          hours: list.reduce((sum, t) => sum + Number(t.hours || 0), 0),
        };
      })
      .filter((g) => g.hours === 4 || g.hours === 8)
      .sort((a, b) => new Date(b.date) - new Date(a.date));

    const sig = groups.map((g) => g.date + ':' + g.ids.join('+') + ':' + g.hours).join(',');
    const current = useEarnSelect.value;
    if (sig !== lastUseEarnSig) {
      lastUseEarnSig = sig;
      useEarnSelect.innerHTML =
        '<option value="">' + (groups.length ? 'Select your approved overtime' : 'No unused approved overtime available') + '</option>' +
        groups
          .map((g) => '<option value="' + escapeHtml(g.ids.join(',')) + '">' + escapeHtml(formatDate(g.date)) + ' - ' + escapeHtml(formatHours(g.hours)) + '</option>')
          .join('');
      if (groups.some((g) => g.ids.join(',') === current)) useEarnSelect.value = current;
    }
    updateUseHoursHint();
  }

  function selectedUseEarnIds() {
    if (!useEarnSelect) return [];
    return useEarnSelect.value.split(',').map((s) => s.trim()).filter(Boolean);
  }

  function updateUseHoursHint() {
    if (!useEarnSelect || !useHoursHint) return;
    if (hasActiveCtoAccess()) {
      useHoursHint.textContent = 'You still have an active CTO form. You can use offset again once it disappears (5 minutes after approval).';
      return;
    }
    const ids = selectedUseEarnIds();
    const selectedTxns = transactions.filter((t) => ids.includes(t.id) && t.type === 'earn');
    if (selectedTxns.length) {
      const total = selectedTxns.reduce((sum, t) => sum + Number(t.hours || 0), 0);
      useHoursHint.textContent = 'Total Hours: ' + formatHours(total) + ' - this overtime must be used in full (cannot be split or portioned).';
    } else {
      useHoursHint.textContent = 'Choose an approved overtime to use in full - it cannot be split or portioned.';
    }
  }

  if (useEarnSelect) {
    useEarnSelect.addEventListener('change', updateUseHoursHint);
  }

  const ctoAutoValues = {};
  let ctoAutoRecommendation = '';

  function setCtoAutoValue(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!el.value || el.value === ctoAutoValues[id]) {
      el.value = value;
      ctoAutoValues[id] = value;
    }
  }

  function fillCtoForm() {
    if (!document.getElementById('cto-emp-name')) return;
    if (!hasActiveCtoAccess()) return;
    const mine = transactions
      .filter((t) => t.userId === me.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const pickField = (field) => {
      const found = mine.find((t) => t[field]);
      return found ? found[field] : '';
    };

    const useTxs = mine.filter((t) => t.type === 'use' && t.status === 'approved');
    const latestApprovedUse = useTxs.slice().sort((a, b) => new Date(b.reviewedAt || b.createdAt) - new Date(a.reviewedAt || a.createdAt))[0] || null;
    const linkedEarn = latestApprovedUse && latestApprovedUse.earnId ? mine.find((t) => t.id === latestApprovedUse.earnId) : null;
    const earnTx = linkedEarn || mine.find((t) => t.type === 'earn' && t.status === 'approved') || mine.find((t) => t.type === 'earn');

    const decidedUse = mine.find((t) => t.type === 'use' && (t.status === 'approved' || t.status === 'rejected'));
    const recommendation = decidedUse ? decidedUse.status : '';
    if (ctoApproved && ctoDisapproved && ctoAutoRecommendation !== recommendation) {
      ctoAutoRecommendation = recommendation;
      ctoApproved.checked = recommendation === 'approved';
      ctoDisapproved.checked = recommendation === 'rejected';
    }

    setCtoAutoValue('cto-emp-name', me.name);
    setCtoAutoValue('cto-office', pickField('officeDept'));
    setCtoAutoValue('cto-designation', pickField('designation'));

    if (earnTx) {
      setCtoAutoValue('cto-date-activity', formatDate(earnTx.date));
      setCtoAutoValue('cto-purpose', earnTx.purpose || pickField('purpose'));
      setCtoAutoValue('cto-place', earnTx.placeAssignment || pickField('placeAssignment'));
      setCtoAutoValue('cto-hours', formatHours(latestApprovedUse ? latestApprovedUse.hours : earnTx.hours));
    }

    if (latestApprovedUse) {
      setCtoAutoValue('cto-dates-use', formatDate(latestApprovedUse.date));
    }
  }

  const printCtoBtn = document.getElementById('print-cto-btn');
  if (printCtoBtn) {
    printCtoBtn.addEventListener('click', () => {
      if (!hasActiveCtoAccess()) {
        render();
        showToast('The CTO form has expired and is no longer available.', 'error');
        return;
      }
      document.body.classList.add('printing-cto');
      window.print();
    });
  }

  window.addEventListener('afterprint', () => {
    document.body.classList.remove('printing-cto');
  });

  const ctoApproved = document.getElementById('cto-chk-approved');
  const ctoDisapproved = document.getElementById('cto-chk-disapproved');
  if (ctoApproved && ctoDisapproved) {
    ctoApproved.addEventListener('change', () => {
      if (ctoApproved.checked) ctoDisapproved.checked = false;
    });
    ctoDisapproved.addEventListener('change', () => {
      if (ctoDisapproved.checked) ctoApproved.checked = false;
    });
  }

  const downloadCtoBtn = document.getElementById('download-cto-docx-btn');
  if (downloadCtoBtn) {
    downloadCtoBtn.addEventListener('click', async () => {
      const val = (id) => {
        const el = document.getElementById(id);
        return el ? el.value : '';
      };
      if (!hasActiveCtoAccess()) {
        render();
        showToast('The CTO form has expired and is no longer available.', 'error');
        return;
      }
      try {
        await CtoDocx.download(
          {
            name: val('cto-emp-name'),
            officeDept: val('cto-office'),
            designation: val('cto-designation'),
            dateActivity: val('cto-date-activity'),
            purpose: val('cto-purpose'),
            placeAssignment: val('cto-place'),
            hours: val('cto-hours'),
            datesToUse: val('cto-dates-use'),
            supervisorName: val('cto-supervisor-name'),
            supervisorPosition: val('cto-supervisor-position'),
            supervisorDate: val('cto-supervisor-date'),
            approved: ctoApproved ? ctoApproved.checked : false,
            disapproved: ctoDisapproved ? ctoDisapproved.checked : false,
            authorizedOfficial: 'DUDLEY S. ROMERO',
            authorizedPosition: 'CHRMO',
            authorizedDate: val('cto-official-date'),
          },
          'REQUEST-FOR-COMPENSATION-TIME-OFF.docx'
        );
        showToast('Word file downloaded.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function prefillEmployeeDetails() {
    const pick = (field) => {
      const tx = transactions.find((t) => t.userId === me.id && t[field]);
      return tx ? tx[field] : '';
    };
    const office = pick('officeDept');
    const designation = pick('designation');
    if (office) {
      ['earn-office', 'use-office'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && !el.value) el.value = office;
      });
    }
    if (designation) {
      ['earn-designation', 'use-designation'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && !el.value) el.value = designation;
      });
    }
  }

  function transactionReason(t) {
    if (t.type === 'use' && t.earnId) {
      const earn = transactions.find((x) => x.id === t.earnId);
      if (earn) return formatDate(earn.date);
    }
    return t.reason;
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
        '<td>' + escapeHtml(transactionReason(t)) + '</td>' +
        '<td>' + statusBadge(t.status) + '</td>' +
      '</tr>'
    ).join('');

    historyWrap.innerHTML =
      '<table>' +
        '<thead><tr><th>Date</th><th>Type</th><th>Hours</th><th>What I Do</th><th>Status</th></tr></thead>' +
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
        officeDept: document.getElementById('earn-office').value,
        designation: document.getElementById('earn-designation').value,
        purpose: document.getElementById('earn-purpose').value,
        placeAssignment: document.getElementById('earn-place').value,
        reason: 'Overtime',
      });
      transactions.push(tx);
      earnForm.reset();
      earnDateEl.value = todayStr();
      render();
      showToast('Overtime request submitted (' + formatHours(tx.hours) + '). Waiting for approval.', 'success');
      refresh().catch(() => {});
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err.message, 'error');
    }
  });

  useForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (hasActiveCtoAccess()) {
      showToast('You still have an active CTO form. Please wait for it to expire before using offset again.', 'error');
      return;
    }
    try {
      const earnIds = selectedUseEarnIds();
      const earnTxns = transactions.filter(
        (t) => earnIds.includes(t.id) && t.type === 'earn' && t.userId === me.id && t.status === 'approved'
      );
      if (!earnIds.length || earnTxns.length !== earnIds.length) {
        showToast('Please choose an approved overtime to use.', 'error');
        return;
      }
      const totalHours = earnTxns.reduce((sum, t) => sum + Number(t.hours || 0), 0);
      const tx = await Api.addTransaction({
        type: 'use',
        earnIds: earnIds,
        earnId: earnIds[0],
        hours: totalHours,
        date: useDateEl.value,
        officeDept: document.getElementById('use-office').value,
        designation: document.getElementById('use-designation').value,
        reason: 'Offset',
      });
      transactions.push(tx);
      useForm.reset();
      useDateEl.value = todayStr();
      render();
      showToast('Offset request submitted (' + formatHours(tx.hours) + '). Waiting for approval.', 'success');
      refresh().catch(() => {});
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
