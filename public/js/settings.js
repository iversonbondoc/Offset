(async function () {
  'use strict';

  const role = document.body.dataset.settingsRole === 'admin' ? 'admin' : 'user';
  let me = await requireRole(role);
  if (!me) return;

  const avatarEl = document.getElementById('user-avatar') || document.getElementById('admin-avatar');
  const nameEl = document.getElementById('user-name') || document.getElementById('admin-name');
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

  let cameraStream = null;

  document.getElementById('logout-btn').addEventListener('click', logout);

  document.querySelectorAll('.admin-nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.admin-nav a').forEach((l) => l.classList.remove('active'));
      link.classList.add('active');
    });
  });

  function displayName(u) {
    return (u.nickname || '').trim() || u.name;
  }

  function setAvatarElement(el, u) {
    if (!el) return;
    if (u.avatar) {
      el.innerHTML = '<img src="' + escapeHtml(u.avatar) + '" alt="Profile photo">';
    } else {
      el.textContent = initials(displayName(u));
    }
  }

  function updateIdentity(resetNicknameInput) {
    setAvatarElement(avatarEl, me);
    setAvatarElement(settingsAvatarEl, me);
    if (nameEl) nameEl.textContent = displayName(me);
    if (usernameInput) usernameInput.value = me.username;
    if (resetNicknameInput && nicknameInput) nicknameInput.value = me.nickname || '';
    if (removePhotoBtn) removePhotoBtn.hidden = !me.avatar;
  }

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

  updateIdentity(true);
})();
