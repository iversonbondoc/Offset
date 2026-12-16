(async function () {
  'use strict';

  const user = await requireRole();
  if (!user) return;

  document.getElementById('emp-name').value = user.name;

  const approved = document.getElementById('chk-approved');
  const disapproved = document.getElementById('chk-disapproved');

  approved.addEventListener('change', () => {
    if (approved.checked) disapproved.checked = false;
  });

  disapproved.addEventListener('change', () => {
    if (disapproved.checked) approved.checked = false;
  });

  function setValue(id, value) {
    const el = document.getElementById(id);
    if (el && value) el.value = value;
  }

  let expireGuard = () => false;

  document.getElementById('print-btn').addEventListener('click', () => {
    if (!expireGuard()) window.print();
  });

  try {
    const transactions = await Api.getTransactions();
    const mine = transactions
      .filter((t) => t.userId === user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const CTO_WINDOW_MS = 5 * 60 * 1000;
    let latestApproved = 0;
    mine.forEach((t) => {
      if (t.type === 'use' && t.status === 'approved') {
        const ts = new Date(t.reviewedAt || t.createdAt).getTime();
        if (ts > latestApproved) latestApproved = ts;
      }
    });
    const deadline = latestApproved ? latestApproved + CTO_WINDOW_MS : 0;
    if (!deadline || Date.now() > deadline) {
      location.replace('user.html');
      return;
    }

    expireGuard = () => {
      if (Date.now() > deadline) {
        location.replace('user.html');
        return true;
      }
      return false;
    };

    const tip = document.querySelector('.cto-tip');
    const updateTip = () => {
      const remaining = Math.max(0, deadline - Date.now());
      if (remaining <= 0) {
        location.replace('user.html');
        return;
      }
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      if (tip) {
        tip.textContent = 'Available for ' + String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + ' — print or download before it expires.';
      }
    };
    updateTip();
    setInterval(updateTip, 1000);

    const pickField = (field) => {
      const found = mine.find((t) => t[field]);
      return found ? found[field] : '';
    };

    const useTxs = mine.filter((t) => t.type === 'use' && t.status === 'approved');
    const latestApprovedUse = useTxs.slice().sort((a, b) => new Date(b.reviewedAt || b.createdAt) - new Date(a.reviewedAt || a.createdAt))[0] || null;
    const linkedEarn = latestApprovedUse && latestApprovedUse.earnId ? mine.find((t) => t.id === latestApprovedUse.earnId) : null;
    const earnTx = linkedEarn || mine.find((t) => t.type === 'earn' && t.status === 'approved') || mine.find((t) => t.type === 'earn');

    const decidedUse = mine.find((t) => t.type === 'use' && (t.status === 'approved' || t.status === 'rejected'));
    if (decidedUse) {
      approved.checked = decidedUse.status === 'approved';
      disapproved.checked = decidedUse.status === 'rejected';
    }

    setValue('cto-office', pickField('officeDept'));
    setValue('cto-designation', pickField('designation'));

    if (earnTx) {
      setValue('cto-date-activity', formatDate(earnTx.date));
      setValue('cto-purpose', earnTx.purpose || pickField('purpose'));
      setValue('cto-place', earnTx.placeAssignment || pickField('placeAssignment'));
      setValue('cto-hours', formatHours(latestApprovedUse ? latestApprovedUse.hours : earnTx.hours));
    }

    if (latestApprovedUse) {
      setValue('cto-dates-use', formatDate(latestApprovedUse.date));
    }
  } catch (err) {
    if (err && err.status === 401) {
      Api.setToken(null);
      location.replace('index.html');
    }
  }

  const downloadBtn = document.getElementById('download-cto-docx-btn');
  if (downloadBtn) {
    downloadBtn.addEventListener('click', async () => {
      const val = (id) => {
        const el = document.getElementById(id);
        return el ? el.value : '';
      };
      if (expireGuard()) return;
      try {
        await CtoDocx.download(
          {
            name: val('emp-name'),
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
            approved: approved.checked,
            disapproved: disapproved.checked,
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
})();
