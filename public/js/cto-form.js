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

  let hasActiveCto = false;

  document.getElementById('print-btn').addEventListener('click', () => {
    if (!hasActiveCto) {
      location.replace('user.html');
      return;
    }
    window.print();
  });

  const deleteBtn = document.getElementById('delete-cto-btn');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      if (!confirm('Delete this CTO form?')) return;
      try {
        await Api.deleteCto();
        location.replace('user.html');
      } catch (err) {
        if (err && err.status === 401) {
          Api.setToken(null);
          location.replace('index.html');
          return;
        }
        showToast(err.message, 'error');
      }
    });
  }

  try {
    const transactions = await Api.getTransactions();
    const mine = transactions
      .filter((t) => t.userId === user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const latestApprovedUse =
      mine
        .filter((t) => t.type === 'use' && t.status === 'approved')
        .sort((a, b) => new Date(b.reviewedAt || b.createdAt) - new Date(a.reviewedAt || a.createdAt))[0] || null;

    if (!latestApprovedUse || latestApprovedUse.ctoClearedAt) {
      location.replace('user.html');
      return;
    }
    hasActiveCto = true;

    const pickField = (field) => {
      const found = mine.find((t) => t[field]);
      return found ? found[field] : '';
    };

    const linkedEarn = latestApprovedUse.earnId ? mine.find((t) => t.id === latestApprovedUse.earnId) : null;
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
      setValue('cto-hours', formatHours(latestApprovedUse.hours));
    }

    setValue('cto-dates-use', formatDate(latestApprovedUse.date));
  } catch (err) {
    if (err && err.status === 401) {
      Api.setToken(null);
      location.replace('index.html');
    }
  }

  const downloadBtn = document.getElementById('download-cto-docx-btn');
  if (downloadBtn) {
    downloadBtn.addEventListener('click', async () => {
      if (!hasActiveCto) {
        location.replace('user.html');
        return;
      }
      const val = (id) => {
        const el = document.getElementById(id);
        return el ? el.value : '';
      };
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
