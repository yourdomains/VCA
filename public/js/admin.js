document.addEventListener('DOMContentLoaded', () => {
  const CLASS_LIST = [
    'Nursery', 'LKG', 'UKG',
    'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5',
    'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12',
  ];

  const state = {
    user: null,
    parents: [],
    templates: [],
    selectedParentIds: new Set(),
    apiStatus: null,
  };

  // DOM Shortcuts
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const loginForm = document.getElementById('loginForm');
  const loginError = document.getElementById('loginError');
  const sidebar = document.getElementById('admSidebar');
  const pageHeading = document.getElementById('pageHeading');

  const esc = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showLogin();
      throw new Error(data.error || 'Session expired. Please sign in again.');
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.code = data.code;
      throw err;
    }
    return data;
  }

  function showLogin() {
    loginView.classList.remove('d-none');
    dashboardView.classList.add('d-none');
  }

  function showDashboard(user) {
    state.user = user;
    loginView.classList.add('d-none');
    dashboardView.classList.remove('d-none');
    document.getElementById('currentUserBadge').textContent = `${user.fullName} (${user.role})`;
    initComposerControls();
    switchTab('overview');
  }

  // Initial Session Check
  (async () => {
    try {
      const data = await fetch('/api/auth/me');
      if (data.ok) {
        const json = await data.json();
        showDashboard(json.user);
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  })();

  // Login Handler
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('d-none');
    const btn = document.getElementById('loginSubmitBtn');
    btn.disabled = true;
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('loginUsername').value.trim(),
          password: document.getElementById('loginPassword').value,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed.');
      showDashboard(data.user);
    } catch (err) {
      loginError.textContent = err.message;
      loginError.classList.remove('d-none');
    } finally {
      btn.disabled = false;
    }
  });

  // Logout Handler
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    showLogin();
  });

  // Sidebar & Tab Navigation
  document.getElementById('mobileSidebarToggle').addEventListener('click', () => {
    sidebar.classList.toggle('open');
  });

  const TAB_TITLES = {
    overview: 'Dashboard Overview',
    'send-notice': 'Send Bulk WhatsApp Notice',
    parents: 'Parent & Student Database',
    students: 'Student Management',
    'bulk-results': 'Bulk Result & Marksheet Management',
    'result-reports': 'Exams, History & Download Reports',
    templates: 'Notice Templates',
    history: 'Message History & Delivery',
    enquiries: 'Admission Enquiries',
    'whatsapp-config': 'WhatsApp Cloud API Configuration',
    security: 'Audit Log & Backup',
  };

  function switchTab(tabName) {
    document.querySelectorAll('.adm-tab').forEach((sec) => sec.classList.add('d-none'));
    const target = document.getElementById(`tab-${tabName}`);
    if (target) target.classList.remove('d-none');

    document.querySelectorAll('.adm-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    pageHeading.textContent = TAB_TITLES[tabName] || 'Dashboard';
    sidebar.classList.remove('open');

    if (tabName === 'overview') loadOverview();
    if (tabName === 'send-notice') loadSendNoticeContext();
    if (tabName === 'parents') loadParents();
    if (tabName === 'students') loadStudents();
    if (tabName === 'bulk-results') loadBulkResultsTab();
    if (tabName === 'result-reports') loadResultReports();
    if (tabName === 'templates') loadTemplates();
    if (tabName === 'history') loadHistory();
    if (tabName === 'enquiries') loadEnquiries();
    if (tabName === 'whatsapp-config') loadWaConfig();
    if (tabName === 'security') loadSecurity();
  }

  document.querySelectorAll('.adm-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jumpTab));
  });

  // Prominent One-Click Button: SEND MESSAGE TO ALL PARENTS
  document.getElementById('quickSendAllBtn').addEventListener('click', () => {
    document.getElementById('audAll').checked = true;
    toggleAudienceBoxes();
    switchTab('send-notice');
  });

  // Render Top API Status Badge
  function renderApiStatusBadge(apiStatus) {
    state.apiStatus = apiStatus;
    const badge = document.getElementById('topApiStatusBadge');
    const overviewAlert = document.getElementById('overviewApiAlert');
    if (!apiStatus) return;

    if (apiStatus.status === 'connected') {
      const phone = apiStatus.phoneInfo?.displayPhoneNumber || apiStatus.phoneInfo?.verifiedName || 'Connected';
      badge.className = 'badge bg-success-subtle text-success px-3 py-2';
      badge.innerHTML = `<i class="bi bi-check-circle-fill me-1"></i>WhatsApp Cloud API: Connected (${esc(phone)})`;
      overviewAlert.classList.add('d-none');
    } else if (apiStatus.status === 'not_configured') {
      badge.className = 'badge bg-warning-subtle text-warning-emphasis px-3 py-2';
      badge.innerHTML = '<i class="bi bi-exclamation-circle-fill me-1"></i>WhatsApp API: Not Configured';
      overviewAlert.className = 'alert alert-warning mb-4';
      overviewAlert.innerHTML = `<strong>WhatsApp Cloud API Not Configured:</strong> ${esc(apiStatus.message)} <button class="btn btn-sm btn-warning ms-2" id="goConfigFromAlert">Configure API</button>`;
      overviewAlert.classList.remove('d-none');
      document.getElementById('goConfigFromAlert')?.addEventListener('click', () => switchTab('whatsapp-config'));
    } else {
      badge.className = 'badge bg-danger-subtle text-danger px-3 py-2';
      badge.innerHTML = '<i class="bi bi-x-circle-fill me-1"></i>WhatsApp API: Error';
      overviewAlert.className = 'alert alert-danger mb-4';
      overviewAlert.innerHTML = `<strong>WhatsApp Cloud API Connection Error:</strong> ${esc(apiStatus.message)}`;
      overviewAlert.classList.remove('d-none');
    }
  }

  // ---------------- TAB 1: OVERVIEW ----------------
  async function loadOverview() {
    try {
      const data = await apiFetch('/api/dashboard/summary');
      const s = data.stats;
      document.getElementById('kpiStudents').textContent = s.totalStudents;
      document.getElementById('kpiParents').textContent = s.totalParents;
      document.getElementById('kpiOptedIn').textContent = `${s.optedInParents} opted-in`;
      document.getElementById('kpiSent').textContent = s.totalMessagesSent;
      document.getElementById('kpiDelivered').textContent = s.totalDeliveredMessages;
      document.getElementById('kpiPending').textContent = s.pendingMessages;
      document.getElementById('kpiFailed').textContent = s.failedMessages;

      renderApiStatusBadge(data.apiStatus);

      const clsBox = document.getElementById('overviewClassList');
      if (!data.classBreakdown.length) {
        clsBox.innerHTML = '<p class="text-secondary small mb-0">No parent contacts added yet. Go to Parent Contacts to add or import Excel/CSV.</p>';
      } else {
        clsBox.innerHTML = `
          <table class="table table-sm mb-0">
            <thead><tr><th>Class</th><th class="text-end">Total</th><th class="text-end">Opted-In</th></tr></thead>
            <tbody>
              ${data.classBreakdown
                .map((c) => `<tr><td class="fw-semibold">${esc(c.class_name)}</td><td class="text-end">${c.total}</td><td class="text-end text-success fw-semibold">${c.opted_in_count}</td></tr>`)
                .join('')}
            </tbody>
          </table>`;
      }

      const recBox = document.getElementById('overviewRecentNotices');
      if (!data.recentNotices.length) {
        recBox.innerHTML = '<p class="text-secondary small mb-0">No bulk notices dispatched yet.</p>';
      } else {
        recBox.innerHTML = `
          <table class="table table-sm align-middle mb-0">
            <thead><tr><th>Title</th><th>Audience</th><th>Status</th><th class="text-end">Sent / Failed</th></tr></thead>
            <tbody>
              ${data.recentNotices
                .map(
                  (n) => `<tr>
                    <td class="fw-semibold">${esc(n.title)}</td>
                    <td class="small text-secondary">${esc(n.audience_filter || n.audience_type)}</td>
                    <td>${statusBadge(n.status)}</td>
                    <td class="text-end small"><span class="text-success fw-bold">${n.total_sent}</span> / <span class="text-danger">${n.total_failed}</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }
    } catch (err) {
      console.error(err);
    }
  }

  function statusBadge(status) {
    const map = {
      completed: 'bg-success-subtle text-success',
      delivered: 'bg-success-subtle text-success',
      read: 'bg-primary-subtle text-primary',
      sent: 'bg-info-subtle text-info-emphasis',
      scheduled: 'bg-warning-subtle text-warning-emphasis',
      sending: 'bg-warning-subtle text-warning-emphasis',
      queued: 'bg-secondary-subtle text-secondary',
      partial: 'bg-warning-subtle text-warning-emphasis',
      failed: 'bg-danger-subtle text-danger',
      cancelled: 'bg-secondary-subtle text-secondary',
    };
    return `<span class="badge ${map[status] || 'bg-secondary-subtle text-secondary'}">${esc(status)}</span>`;
  }

  // ---------------- TAB 2: SEND BULK NOTICE ----------------
  function initComposerControls() {
    const classBox = document.getElementById('classCheckboxes');
    classBox.innerHTML = CLASS_LIST.map(
      (cls) => `
      <div class="form-check form-check-inline">
        <input class="form-check-input class-aud-chk" type="checkbox" id="chk-${esc(cls)}" value="${esc(cls)}">
        <label class="form-check-label small fw-semibold" for="chk-${esc(cls)}">${esc(cls)}</label>
      </div>`
    ).join('');

    document.querySelectorAll('input[name="audienceType"]').forEach((r) => {
      r.addEventListener('change', toggleAudienceBoxes);
    });

    document.querySelectorAll('.insert-var-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ta = document.getElementById('noticeBody');
        const start = ta.selectionStart || ta.value.length;
        const end = ta.selectionEnd || ta.value.length;
        ta.value = ta.value.slice(0, start) + btn.dataset.var + ta.value.slice(end);
        ta.focus();
        updateLocalPreview();
      });
    });

    document.getElementById('noticeBody').addEventListener('input', updateLocalPreview);
    document.getElementById('individualSearchInput').addEventListener('input', renderIndividualCheckboxes);
  }

  function toggleAudienceBoxes() {
    const mode = document.querySelector('input[name="audienceType"]:checked')?.value || 'all';
    document.getElementById('classSelectorBox').classList.toggle('d-none', mode !== 'class');
    document.getElementById('individualSelectorBox').classList.toggle('d-none', mode !== 'individual');
  }

  async function loadSendNoticeContext() {
    const [tplRes, parRes, statusRes] = await Promise.all([
      apiFetch('/api/templates'),
      apiFetch('/api/parents?limit=1000'),
      apiFetch('/api/whatsapp/status'),
    ]);
    state.templates = tplRes.templates;
    state.parents = parRes.parents;
    renderApiStatusBadge(statusRes);

    const sel = document.getElementById('noticeTemplateSelect');
    sel.innerHTML = '<option value="">-- Custom Message (No Template) --</option>' +
      state.templates.map((t) => `<option value="${t.id}">${esc(t.title)} (${esc(t.category)})</option>`).join('');

    sel.onchange = () => {
      const found = state.templates.find((t) => Number(t.id) === Number(sel.value));
      if (found) {
        document.getElementById('noticeTitle').value = found.title;
        document.getElementById('noticeBody').value = found.body;
        document.getElementById('metaTemplateNameInput').value = found.meta_template_name || '';
        updateLocalPreview();
      }
    };

    renderIndividualCheckboxes();
    updateLocalPreview();
  }

  function renderIndividualCheckboxes() {
    const query = (document.getElementById('individualSearchInput').value || '').toLowerCase();
    const box = document.getElementById('individualCheckboxes');
    const optedIn = state.parents.filter((p) => p.opted_in);
    const filtered = optedIn.filter(
      (p) =>
        p.parent_name.toLowerCase().includes(query) ||
        p.student_name.toLowerCase().includes(query) ||
        p.whatsapp_number.includes(query) ||
        p.class_name.toLowerCase().includes(query)
    );
    if (!filtered.length) {
      box.innerHTML = '<div class="small text-secondary">No opted-in parents match your search.</div>';
      return;
    }
    box.innerHTML = filtered
      .map(
        (p) => `
      <div class="form-check">
        <input class="form-check-input ind-aud-chk" type="checkbox" value="${p.id}" id="ind-${p.id}" ${state.selectedParentIds.has(p.id) ? 'checked' : ''}>
        <label class="form-check-label small" for="ind-${p.id}">
          <strong>${esc(p.parent_name)}</strong> (${esc(p.student_name)} - ${esc(p.class_name)}) &bull; ${esc(p.whatsapp_number)}
        </label>
      </div>`
      )
      .join('');

    box.querySelectorAll('.ind-aud-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = Number(chk.value);
        if (chk.checked) state.selectedParentIds.add(id);
        else state.selectedParentIds.delete(id);
      });
    });
  }

  function getComposerAudience() {
    const audienceType = document.querySelector('input[name="audienceType"]:checked')?.value || 'all';
    const classes = Array.from(document.querySelectorAll('.class-aud-chk:checked')).map((c) => c.value);
    const parentIds = Array.from(state.selectedParentIds);
    return { audienceType, classes, parentIds };
  }

  function updateLocalPreview() {
    const body = document.getElementById('noticeBody').value;
    const sample = state.parents.find((p) => p.opted_in) || {
      parent_name: 'Rajesh Sharma',
      student_name: 'Aarav Sharma',
      class_name: 'Class 5',
    };
    const rendered = body
      .replace(/\{\{\s*parent_name\s*\}\}/gi, sample.parent_name)
      .replace(/\{\{\s*student_name\s*\}\}/gi, sample.student_name)
      .replace(/\{\{\s*class_name\s*\}\}/gi, sample.class_name);
    document.getElementById('livePreviewBubble').textContent = rendered || 'Message preview appears here...';
  }

  async function runServerPreview() {
    const aud = getComposerAudience();
    const messageBody = document.getElementById('noticeBody').value;
    const data = await apiFetch('/api/notices/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...aud, messageBody }),
    });
    document.getElementById('previewRecipientMeta').textContent = `Sample for ${data.sampleRecipient.parent_name} (${data.sampleRecipient.student_name}, ${data.sampleRecipient.class_name})`;
    document.getElementById('livePreviewBubble').textContent = data.personalizedPreview || '(empty)';
    document.getElementById('previewCountsBox').innerHTML = `
      <div><strong>Eligible (Opted-In):</strong> <span class="text-success fw-bold">${data.eligibleCount}</span> parents</div>
      <div><strong>Skipped (Opted-Out):</strong> ${data.skippedOptedOut} parents</div>
      <div><strong>Cloud API Ready:</strong> ${data.cloudApiConfigured ? '<span class="text-success fw-bold">Yes</span>' : '<span class="text-danger fw-bold">Not Configured</span>'}</div>`;
    return data;
  }

  document.getElementById('previewNoticeBtn').addEventListener('click', async () => {
    try {
      await runServerPreview();
    } catch (err) {
      alert(err.message);
    }
  });

  // Confirmation Modal before Bulk Sending
  document.getElementById('openConfirmSendBtn').addEventListener('click', async () => {
    const title = document.getElementById('noticeTitle').value.trim();
    const body = document.getElementById('noticeBody').value.trim();
    if (!title || !body) {
      alert('Please enter both Notice Title and Message Body.');
      return;
    }
    try {
      const preview = await runServerPreview();
      const scheduledAt = document.getElementById('noticeScheduledAt').value;
      const sendMode = document.getElementById('noticeSendMode').value;
      const metaTpl = document.getElementById('metaTemplateNameInput').value.trim();
      const file = document.getElementById('noticeAttachment').files[0];

      document.getElementById('confirmSummaryBody').innerHTML = `
        <div class="alert ${preview.cloudApiConfigured || scheduledAt ? 'alert-info' : 'alert-danger'}">
          ${
            preview.cloudApiConfigured
              ? 'WhatsApp Cloud API credentials are configured on the server.'
              : scheduledAt
              ? 'Note: Notice will be scheduled, but Cloud API credentials must be configured before scheduled time.'
              : '<strong>Cannot send immediately:</strong> WhatsApp Cloud API is not configured. Configure API credentials first or use Manual wa.me Links.'
          }
        </div>
        <ul class="list-group mb-3">
          <li class="list-group-item d-flex justify-content-between"><span>Notice Title</span><strong>${esc(title)}</strong></li>
          <li class="list-group-item d-flex justify-content-between"><span>Eligible Opted-In Recipients</span><strong class="text-success">${preview.eligibleCount}</strong></li>
          <li class="list-group-item d-flex justify-content-between"><span>Skipped Opted-Out</span><span>${preview.skippedOptedOut}</span></li>
          <li class="list-group-item d-flex justify-content-between"><span>Delivery Mode</span><span>${esc(sendMode)} ${metaTpl ? `(${esc(metaTpl)})` : ''}</span></li>
          <li class="list-group-item d-flex justify-content-between"><span>Attachment</span><span>${file ? esc(file.name) : 'None'}</span></li>
          <li class="list-group-item d-flex justify-content-between"><span>Schedule</span><span>${scheduledAt ? esc(scheduledAt) : 'Send Immediately'}</span></li>
        </ul>
        <div class="small fw-bold mb-1">Sample Personalized Message:</div>
        <div class="p-3 bg-light border rounded small" style="white-space: pre-wrap;">${esc(preview.personalizedPreview)}</div>`;

      const execBtn = document.getElementById('executeBulkSendBtn');
      execBtn.disabled = preview.eligibleCount === 0 || (!preview.cloudApiConfigured && !scheduledAt);
      const modal = new bootstrap.Modal(document.getElementById('confirmBulkSendModal'));
      modal.show();
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('executeBulkSendBtn').addEventListener('click', async () => {
    const btn = document.getElementById('executeBulkSendBtn');
    const resultAlert = document.getElementById('sendResultAlert');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Dispatching...';

    try {
      const aud = getComposerAudience();
      const fd = new FormData();
      fd.append('title', document.getElementById('noticeTitle').value.trim());
      fd.append('messageBody', document.getElementById('noticeBody').value);
      fd.append('templateId', document.getElementById('noticeTemplateSelect').value || '');
      fd.append('metaTemplateName', document.getElementById('metaTemplateNameInput').value.trim());
      fd.append('sendMode', document.getElementById('noticeSendMode').value);
      fd.append('audienceType', aud.audienceType);
      fd.append('classes', JSON.stringify(aud.classes));
      fd.append('parentIds', JSON.stringify(aud.parentIds));
      const sched = document.getElementById('noticeScheduledAt').value;
      if (sched) fd.append('scheduledAt', new Date(sched).toISOString());
      const file = document.getElementById('noticeAttachment').files[0];
      if (file) fd.append('attachment', file);

      const res = await fetch('/api/notices/send', { method: 'POST', body: fd });
      const data = await res.json();
      bootstrap.Modal.getInstance(document.getElementById('confirmBulkSendModal')).hide();

      if (!res.ok) throw new Error(data.error || 'Dispatch failed.');

      if (data.scheduled) {
        resultAlert.className = 'alert alert-info mt-3';
        resultAlert.innerHTML = `<i class="bi bi-calendar-check me-2"></i>${esc(data.message)}`;
      } else {
        resultAlert.className = data.summary.total_failed > 0 ? 'alert alert-warning mt-3' : 'alert alert-success mt-3';
        resultAlert.innerHTML = `
          <div class="fw-bold mb-1">Bulk Notice Dispatched (Notice #${data.notice.id})</div>
          <div class="small">Targeted: <strong>${data.summary.total_targeted}</strong> | Sent: <strong class="text-success">${data.summary.total_sent}</strong> | Failed: <strong class="text-danger">${data.summary.total_failed}</strong></div>`;
      }
      resultAlert.classList.remove('d-none');
    } catch (err) {
      resultAlert.className = 'alert alert-danger mt-3';
      resultAlert.textContent = err.message;
      resultAlert.classList.remove('d-none');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-send-fill me-2"></i>Confirm &amp; Send Now';
    }
  });

  // Manual wa.me Links Fallback
  document.getElementById('manualShareBtn').addEventListener('click', async () => {
    const messageBody = document.getElementById('noticeBody').value.trim();
    if (!messageBody) {
      alert('Please write a message first.');
      return;
    }
    try {
      const aud = getComposerAudience();
      const data = await apiFetch('/api/notices/manual-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...aud, messageBody }),
      });
      const panel = document.getElementById('manualLinksPanel');
      const list = document.getElementById('manualLinksList');
      panel.classList.remove('d-none');
      if (!data.links.length) {
        list.innerHTML = '<div class="small text-secondary">No opted-in parents found for selection.</div>';
        return;
      }
      list.innerHTML = data.links
        .map(
          (l) => `
          <div class="d-flex justify-content-between align-items-center py-2 border-bottom">
            <div class="small">
              <div class="fw-bold">${esc(l.parentName)} (${esc(l.studentName)})</div>
              <div class="text-secondary">${esc(l.className)} &bull; ${esc(l.whatsappNumber)}</div>
            </div>
            <a href="${esc(l.waMeUrl)}" target="_blank" rel="noopener" class="btn btn-sm btn-success">
              <i class="bi bi-whatsapp me-1"></i>Send
            </a>
          </div>`
        )
        .join('');
    } catch (err) {
      alert(err.message);
    }
  });

  // ---------------- TAB 3: PARENT CONTACTS ----------------
  async function loadParents() {
    const search = document.getElementById('parentSearchInput').value.trim();
    const className = document.getElementById('parentClassFilter').value;
    const consent = document.getElementById('parentConsentFilter').value;

    const data = await apiFetch(`/api/parents?search=${encodeURIComponent(search)}&className=${encodeURIComponent(className)}&consent=${encodeURIComponent(consent)}`);
    state.parents = data.parents;

    const filterSel = document.getElementById('parentClassFilter');
    const prevVal = filterSel.value;
    filterSel.innerHTML = '<option value="ALL">All Classes</option>' +
      CLASS_LIST.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    filterSel.value = prevVal || 'ALL';

    const tbody = document.getElementById('parentsTableBody');
    if (!data.parents.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-secondary py-4">No parent contacts found. Add a contact or import from Excel/CSV.</td></tr>';
      return;
    }

    tbody.innerHTML = data.parents
      .map(
        (p) => `
      <tr>
        <td><input type="checkbox" class="form-check-input parent-row-chk" value="${p.id}" ${state.selectedParentIds.has(p.id) ? 'checked' : ''}></td>
        <td class="fw-semibold">${esc(p.parent_name)}</td>
        <td>${esc(p.student_name)}</td>
        <td><span class="badge bg-primary-subtle text-primary">${esc(p.class_name)}${p.section ? ' - ' + esc(p.section) : ''}</span></td>
        <td><code>+${esc(p.whatsapp_number)}</code></td>
        <td>
          <button class="btn btn-sm ${p.opted_in ? 'btn-outline-success' : 'btn-outline-secondary'} toggle-consent-btn" data-id="${p.id}" data-next="${p.opted_in ? 0 : 1}">
            ${p.opted_in ? '<i class="bi bi-check-circle-fill me-1"></i>Opted In' : '<i class="bi bi-slash-circle me-1"></i>Opted Out'}
          </button>
        </td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-primary edit-parent-btn me-1" data-id="${p.id}"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-danger delete-parent-btn" data-id="${p.id}"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('.parent-row-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = Number(chk.value);
        if (chk.checked) state.selectedParentIds.add(id);
        else state.selectedParentIds.delete(id);
        updateSelectedParentsButton();
      });
    });

    tbody.querySelectorAll('.toggle-consent-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await apiFetch(`/api/parents/${btn.dataset.id}/consent`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ optedIn: btn.dataset.next === '1' }),
        });
        loadParents();
      });
    });

    tbody.querySelectorAll('.edit-parent-btn').forEach((btn) => {
      btn.addEventListener('click', () => openParentModal(Number(btn.dataset.id)));
    });

    tbody.querySelectorAll('.delete-parent-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this parent contact?')) return;
        await apiFetch(`/api/parents/${btn.dataset.id}`, { method: 'DELETE' });
        loadParents();
      });
    });
  }

  function updateSelectedParentsButton() {
    const count = state.selectedParentIds.size;
    const btn = document.getElementById('messageSelectedParentsBtn');
    document.getElementById('selectedParentsCount').textContent = count;
    btn.classList.toggle('d-none', count === 0);
  }

  document.getElementById('selectAllParentsChk').addEventListener('change', (e) => {
    const checked = e.target.checked;
    document.querySelectorAll('.parent-row-chk').forEach((chk) => {
      chk.checked = checked;
      const id = Number(chk.value);
      if (checked) state.selectedParentIds.add(id);
      else state.selectedParentIds.delete(id);
    });
    updateSelectedParentsButton();
  });

  document.getElementById('messageSelectedParentsBtn').addEventListener('click', () => {
    document.getElementById('audIndividual').checked = true;
    toggleAudienceBoxes();
    switchTab('send-notice');
  });

  document.getElementById('parentSearchInput').addEventListener('input', loadParents);
  document.getElementById('parentClassFilter').addEventListener('change', loadParents);
  document.getElementById('parentConsentFilter').addEventListener('change', loadParents);
  document.getElementById('refreshParentsBtn').addEventListener('click', loadParents);

  function openParentModal(parentId = null) {
    document.getElementById('parentFormError').classList.add('d-none');
    if (parentId) {
      const p = state.parents.find((x) => Number(x.id) === parentId);
      if (!p) return;
      document.getElementById('parentModalTitle').textContent = 'Edit Parent Contact';
      document.getElementById('editParentId').value = p.id;
      document.getElementById('formParentName').value = p.parent_name;
      document.getElementById('formStudentName').value = p.student_name;
      document.getElementById('formClassName').value = p.class_name;
      document.getElementById('formSection').value = p.section || '';
      document.getElementById('formWhatsappNumber').value = p.whatsapp_number;
      document.getElementById('formOptedIn').checked = Boolean(p.opted_in);
    } else {
      document.getElementById('parentModalTitle').textContent = 'Add Parent Contact';
      document.getElementById('parentForm').reset();
      document.getElementById('editParentId').value = '';
      document.getElementById('formOptedIn').checked = true;
    }
    new bootstrap.Modal(document.getElementById('parentModal')).show();
  }

  document.getElementById('addParentModalBtn').addEventListener('click', () => openParentModal(null));

  document.getElementById('parentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('parentFormError');
    errBox.classList.add('d-none');
    const id = document.getElementById('editParentId').value;
    const payload = {
      parentName: document.getElementById('formParentName').value.trim(),
      studentName: document.getElementById('formStudentName').value.trim(),
      className: document.getElementById('formClassName').value,
      section: document.getElementById('formSection').value.trim(),
      whatsappNumber: document.getElementById('formWhatsappNumber').value.trim(),
      optedIn: document.getElementById('formOptedIn').checked,
    };
    try {
      await apiFetch(id ? `/api/parents/${id}` : '/api/parents', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      bootstrap.Modal.getInstance(document.getElementById('parentModal')).hide();
      loadParents();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('d-none');
    }
  });

  // Excel / CSV Import
  document.getElementById('importModalBtn').addEventListener('click', () => {
    document.getElementById('importResultBox').classList.add('d-none');
    document.getElementById('importForm').reset();
    new bootstrap.Modal(document.getElementById('importModal')).show();
  });

  document.getElementById('importForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('importFileInput').files[0];
    if (!file) return;
    const btn = document.getElementById('importSubmitBtn');
    const resBox = document.getElementById('importResultBox');
    btn.disabled = true;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/parents/import', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      resBox.className = 'alert alert-success small';
      resBox.innerHTML = `Imported: <strong>${data.imported}</strong> | Duplicates Skipped: <strong>${data.duplicatesSkipped}</strong> | Invalid Rows: <strong>${data.invalidCount}</strong>`;
      resBox.classList.remove('d-none');
      loadParents();
    } catch (err) {
      resBox.className = 'alert alert-danger small';
      resBox.textContent = err.message;
      resBox.classList.remove('d-none');
    } finally {
      btn.disabled = false;
    }
  });

  // ---------------- TAB 4: TEMPLATES ----------------
  async function loadTemplates() {
    const data = await apiFetch('/api/templates');
    state.templates = data.templates;
    const grid = document.getElementById('templatesGrid');
    grid.innerHTML = data.templates
      .map(
        (t) => `
      <div class="col-md-6">
        <div class="border rounded-4 p-3 h-100 d-flex flex-column justify-content-between bg-light">
          <div>
            <div class="d-flex justify-content-between align-items-start mb-2">
              <div>
                <span class="badge bg-primary-subtle text-primary mb-1">${esc(t.category)}</span>
                <h4 class="h6 fw-bold mb-0">${esc(t.title)}</h4>
              </div>
              <small class="text-secondary"><code>${esc(t.meta_template_name || 'custom')}</code></small>
            </div>
            <pre class="small bg-white p-2 rounded border mb-3" style="white-space: pre-wrap; font-family: inherit;">${esc(t.body)}</pre>
          </div>
          <div class="d-flex gap-2">
            <button class="btn btn-sm btn-success use-tpl-btn" data-id="${t.id}"><i class="bi bi-send me-1"></i>Use in Bulk Notice</button>
            <button class="btn btn-sm btn-outline-primary edit-tpl-btn" data-id="${t.id}"><i class="bi bi-pencil me-1"></i>Edit</button>
          </div>
        </div>
      </div>`
      )
      .join('');

    grid.querySelectorAll('.use-tpl-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = state.templates.find((x) => Number(x.id) === Number(btn.dataset.id));
        switchTab('send-notice');
        setTimeout(() => {
          if (!t) return;
          document.getElementById('noticeTemplateSelect').value = t.id;
          document.getElementById('noticeTitle').value = t.title;
          document.getElementById('noticeBody').value = t.body;
          document.getElementById('metaTemplateNameInput').value = t.meta_template_name || '';
          updateLocalPreview();
        }, 150);
      });
    });

    grid.querySelectorAll('.edit-tpl-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = state.templates.find((x) => Number(x.id) === Number(btn.dataset.id));
        if (!t) return;
        document.getElementById('templateModalTitle').textContent = 'Edit Notice Template';
        document.getElementById('editTemplateId').value = t.id;
        document.getElementById('tplTitle').value = t.title;
        document.getElementById('tplCategory').value = t.category;
        document.getElementById('tplMetaLang').value = t.meta_language || 'en';
        document.getElementById('tplMetaName').value = t.meta_template_name || '';
        document.getElementById('tplBody').value = t.body;
        new bootstrap.Modal(document.getElementById('templateModal')).show();
      });
    });
  }

  document.getElementById('newTemplateBtn').addEventListener('click', () => {
    document.getElementById('templateModalTitle').textContent = 'Create Custom Notice Template';
    document.getElementById('templateForm').reset();
    document.getElementById('editTemplateId').value = '';
    document.getElementById('tplMetaLang').value = 'en';
    new bootstrap.Modal(document.getElementById('templateModal')).show();
  });

  document.getElementById('templateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editTemplateId').value;
    const payload = {
      title: document.getElementById('tplTitle').value.trim(),
      category: document.getElementById('tplCategory').value.trim(),
      metaLanguage: document.getElementById('tplMetaLang').value.trim(),
      metaTemplateName: document.getElementById('tplMetaName').value.trim(),
      body: document.getElementById('tplBody').value,
    };
    await apiFetch(id ? `/api/templates/${id}` : '/api/templates', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    bootstrap.Modal.getInstance(document.getElementById('templateModal')).hide();
    loadTemplates();
  });

  // ---------------- TAB 5: MESSAGE HISTORY ----------------
  async function loadHistory() {
    const data = await apiFetch('/api/notices');
    const tbody = document.getElementById('historyTableBody');
    if (!data.notices.length) {
      tbody.innerHTML = '<tr><td colspan="11" class="text-center text-secondary py-4">No notices dispatched yet.</td></tr>';
      return;
    }
    tbody.innerHTML = data.notices
      .map(
        (n) => `
      <tr>
        <td>#${n.id}</td>
        <td class="fw-semibold">${esc(n.title)}</td>
        <td class="small">${esc(n.audience_filter || n.audience_type)}</td>
        <td>${statusBadge(n.status)}</td>
        <td>${n.total_targeted}</td>
        <td class="text-primary fw-bold">${n.total_sent}</td>
        <td class="text-success fw-bold">${n.total_delivered}</td>
        <td>${n.total_read}</td>
        <td class="text-danger fw-bold">${n.total_failed}</td>
        <td class="small text-secondary">${esc(n.scheduled_at || n.created_at)}</td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-primary view-logs-btn me-1" data-id="${n.id}">Logs</button>
          ${n.total_failed > 0 ? `<button class="btn btn-sm btn-warning retry-notice-btn me-1" data-id="${n.id}">Retry Failed</button>` : ''}
          ${n.status === 'scheduled' ? `<button class="btn btn-sm btn-outline-danger cancel-notice-btn" data-id="${n.id}">Cancel</button>` : ''}
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('.view-logs-btn').forEach((btn) => {
      btn.addEventListener('click', () => openNoticeLogs(Number(btn.dataset.id)));
    });
    tbody.querySelectorAll('.retry-notice-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await apiFetch(`/api/notices/${btn.dataset.id}/retry`, { method: 'POST' });
          alert(`Retried ${res.retried} failed message(s).`);
          loadHistory();
        } catch (err) {
          alert(err.message);
        }
      });
    });
    tbody.querySelectorAll('.cancel-notice-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await apiFetch(`/api/notices/${btn.dataset.id}/cancel`, { method: 'POST' });
        loadHistory();
      });
    });
  }

  async function openNoticeLogs(noticeId) {
    const data = await apiFetch(`/api/notices/${noticeId}`);
    document.getElementById('noticeLogsModalTitle').textContent = `Delivery Report: ${data.notice.title} (#${data.notice.id})`;
    document.getElementById('noticeLogsSummary').innerHTML = `
      <span class="me-3">Targeted: <strong>${data.notice.total_targeted}</strong></span>
      <span class="me-3 text-primary">Sent: <strong>${data.notice.total_sent}</strong></span>
      <span class="me-3 text-success">Delivered: <strong>${data.notice.total_delivered}</strong></span>
      <span class="me-3">Read: <strong>${data.notice.total_read}</strong></span>
      <span class="text-danger">Failed: <strong>${data.notice.total_failed}</strong></span>`;
    document.getElementById('noticeLogsTableBody').innerHTML = data.logs
      .map(
        (l) => `
      <tr>
        <td>${esc(l.parent_name)}</td>
        <td>${esc(l.student_name)}</td>
        <td>${esc(l.class_name)}</td>
        <td><code>+${esc(l.whatsapp_number)}</code></td>
        <td>${statusBadge(l.status)}</td>
        <td class="small text-secondary">${esc(l.wa_message_id || '-')}</td>
        <td class="small text-danger">${esc(l.error_message ? `[${l.error_code}] ${l.error_message}` : '-')}</td>
      </tr>`
      )
      .join('');
    new bootstrap.Modal(document.getElementById('noticeLogsModal')).show();
  }

  document.getElementById('refreshHistoryBtn').addEventListener('click', loadHistory);

  // ---------------- TAB 6: ADMISSION ENQUIRIES ----------------
  async function loadEnquiries() {
    const data = await apiFetch('/api/enquiries');
    const tbody = document.getElementById('enquiriesTableBody');
    if (!data.enquiries.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-secondary py-4">No admission enquiries yet.</td></tr>';
      return;
    }
    tbody.innerHTML = data.enquiries
      .map(
        (e) => `
      <tr>
        <td class="small text-secondary">${esc(e.created_at)}</td>
        <td class="fw-semibold">${esc(e.student_name)}</td>
        <td>${esc(e.parent_name)}</td>
        <td><a href="tel:+${esc(e.mobile_number)}">+${esc(e.mobile_number)}</a></td>
        <td><span class="badge bg-info-subtle text-primary">${esc(e.class_applying)}</span></td>
        <td class="small">${esc(e.message || '-')}</td>
        <td>
          <select class="form-select form-select-sm enq-status-sel" data-id="${e.id}">
            ${['new', 'contacted', 'admitted', 'closed']
              .map((st) => `<option value="${st}" ${e.status === st ? 'selected' : ''}>${st}</option>`)
              .join('')}
          </select>
        </td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-success convert-enq-btn" data-id="${e.id}" title="Add to Parent Contacts">
            <i class="bi bi-person-plus"></i> Add Parent
          </button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('.enq-status-sel').forEach((sel) => {
      sel.addEventListener('change', async () => {
        await apiFetch(`/api/enquiries/${sel.dataset.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: sel.value }),
        });
      });
    });

    tbody.querySelectorAll('.convert-enq-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/enquiries/${btn.dataset.id}/convert-to-parent`, { method: 'POST' });
          alert('Added to Parent Contacts database!');
          loadEnquiries();
        } catch (err) {
          alert(err.message);
        }
      });
    });
  }

  document.getElementById('refreshEnquiriesBtn').addEventListener('click', loadEnquiries);

  // ---------------- TAB 7: WHATSAPP CLOUD API CONFIG ----------------
  async function loadWaConfig() {
    document.getElementById('webhookCallbackUrl').textContent = `${window.location.origin}/api/whatsapp/webhook`;
    const [cfgRes, statusRes] = await Promise.all([apiFetch('/api/whatsapp/config'), apiFetch('/api/whatsapp/status')]);
    const c = cfgRes.config;
    document.getElementById('waPhoneNumberId').value = c.phoneNumberId || '';
    document.getElementById('waBusinessAccountId').value = c.businessAccountId || '';
    document.getElementById('waGraphVersion').value = c.graphVersion || 'v21.0';
    document.getElementById('waWebhookVerifyToken').value = c.webhookVerifyToken || '';
    document.getElementById('waAccessToken').value = '';
    document.getElementById('waAppSecret').value = '';
    document.getElementById('waTokenMaskNote').textContent = c.hasAccessToken
      ? `Current server token: ${c.maskedAccessToken} (stored encrypted on server)`
      : 'No access token configured yet.';

    renderWaStatusBox(statusRes);
    renderApiStatusBadge(statusRes);
  }

  function renderWaStatusBox(status) {
    const box = document.getElementById('waLiveStatusBox');
    if (status.status === 'connected') {
      box.className = 'p-3 rounded-3 bg-success-subtle border border-success small';
      box.innerHTML = `
        <div class="fw-bold text-success mb-1"><i class="bi bi-check-circle-fill me-1"></i>Connected to Meta WhatsApp Cloud API</div>
        <div>Verified Name: <strong>${esc(status.phoneInfo.verifiedName || '-')}</strong></div>
        <div>Phone Number: <strong>${esc(status.phoneInfo.displayPhoneNumber || '-')}</strong></div>
        <div>Quality Rating: <strong>${esc(status.phoneInfo.qualityRating || '-')}</strong></div>`;
    } else if (status.status === 'not_configured') {
      box.className = 'p-3 rounded-3 bg-warning-subtle border border-warning small';
      box.innerHTML = `<div class="fw-bold text-warning-emphasis mb-1">Not Configured</div><div>${esc(status.message)}</div>`;
    } else {
      box.className = 'p-3 rounded-3 bg-danger-subtle border border-danger small';
      box.innerHTML = `<div class="fw-bold text-danger mb-1">Connection Error (${esc(status.errorCode)})</div><div>${esc(status.message)}</div>`;
    }
  }

  document.getElementById('waConfigForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertBox = document.getElementById('waConfigAlert');
    try {
      const payload = {
        phoneNumberId: document.getElementById('waPhoneNumberId').value.trim(),
        businessAccountId: document.getElementById('waBusinessAccountId').value.trim(),
        graphVersion: document.getElementById('waGraphVersion').value.trim(),
        webhookVerifyToken: document.getElementById('waWebhookVerifyToken').value.trim(),
      };
      const tok = document.getElementById('waAccessToken').value.trim();
      const sec = document.getElementById('waAppSecret').value.trim();
      if (tok) payload.accessToken = tok;
      if (sec) payload.appSecret = sec;

      const data = await apiFetch('/api/whatsapp/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      renderWaStatusBox(data.status);
      renderApiStatusBadge(data.status);
      alertBox.className = 'alert alert-success mt-3 small';
      alertBox.textContent = 'WhatsApp API configuration saved securely on server.';
      alertBox.classList.remove('d-none');
    } catch (err) {
      alertBox.className = 'alert alert-danger mt-3 small';
      alertBox.textContent = err.message;
      alertBox.classList.remove('d-none');
    }
  });

  document.getElementById('testWaConnectionBtn').addEventListener('click', async () => {
    const status = await apiFetch('/api/whatsapp/status');
    renderWaStatusBox(status);
    renderApiStatusBadge(status);
  });

  document.getElementById('fetchMetaTemplatesBtn').addEventListener('click', async () => {
    const box = document.getElementById('metaTemplatesList');
    box.innerHTML = 'Loading templates from Meta Graph API...';
    try {
      const data = await apiFetch('/api/whatsapp/meta-templates');
      if (!data.templates.length) {
        box.innerHTML = esc(data.message || 'No templates found in this WABA.');
        return;
      }
      box.innerHTML = data.templates
        .map(
          (t) => `<div class="d-flex justify-content-between py-1 border-bottom">
            <span><code>${esc(t.name)}</code> (${esc(t.language)})</span>
            <span class="badge ${t.status === 'APPROVED' ? 'bg-success' : 'bg-secondary'}">${esc(t.status)}</span>
          </div>`
        )
        .join('');
    } catch (err) {
      box.innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
    }
  });

  // ---------------- TAB 8: SECURITY & AUDIT LOG ----------------
  async function loadSecurity() {
    const [auditData, userData] = await Promise.all([
      apiFetch('/api/dashboard/audit-logs?limit=100'),
      apiFetch('/api/auth/users').catch(() => ({ users: [] })),
    ]);

    document.getElementById('auditTableBody').innerHTML = auditData.logs
      .map(
        (l) => `
      <tr>
        <td class="small text-secondary">${esc(l.created_at)}</td>
        <td class="small fw-semibold">${esc(l.actor_username)}</td>
        <td><span class="badge bg-light text-dark border">${esc(l.action)}</span></td>
        <td class="small">${esc(l.details)}</td>
      </tr>`
      )
      .join('');

    document.getElementById('usersListBox').innerHTML = userData.users.length
      ? userData.users
          .map(
            (u) => `<div class="d-flex justify-content-between py-1 border-bottom">
              <span><strong>${esc(u.username)}</strong> (${esc(u.full_name)})</span>
              <span class="badge bg-primary-subtle text-primary">${esc(u.role)}</span>
            </div>`
          )
          .join('')
      : '<span class="text-secondary">Restricted to Admin/Super Admin.</span>';
  }

  document.getElementById('refreshAuditBtn').addEventListener('click', loadSecurity);

  document.getElementById('createUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = document.getElementById('createUserAlert');
    box.classList.add('d-none');
    try {
      await apiFetch('/api/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('newUserUsername').value.trim(),
          fullName: document.getElementById('newUserFullName').value.trim(),
          password: document.getElementById('newUserPassword').value,
          role: document.getElementById('newUserRole').value,
        }),
      });
      e.target.reset();
      box.className = 'alert alert-success small mt-2';
      box.textContent = 'User account created.';
      box.classList.remove('d-none');
      loadSecurity();
    } catch (err) {
      box.className = 'alert alert-danger small mt-2';
      box.textContent = err.message;
      box.classList.remove('d-none');
    }
  });

  // ---------------- TAB 9: STUDENT MANAGEMENT ----------------
  let studentsCache = [];
  let currentBatchId = null;

  function populateClassOptions() {
    const allOpts = '<option value="ALL">All Classes</option>' + CLASS_LIST.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    const reqOpts = CLASS_LIST.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    ['studentClassFilter', 'exClassScope', 'pdfClassScope', 'msClassFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (el && el.options.length <= 1) el.innerHTML = allOpts;
    });
    const stuCls = document.getElementById('stuClass');
    if (stuCls && !stuCls.options.length) stuCls.innerHTML = reqOpts;
  }
  populateClassOptions();

  async function loadStudents() {
    populateClassOptions();
    const search = document.getElementById('studentSearchInput').value.trim();
    const className = document.getElementById('studentClassFilter').value;
    const session = document.getElementById('studentSessionFilter').value;
    const data = await apiFetch(`/api/students?search=${encodeURIComponent(search)}&className=${encodeURIComponent(className)}&session=${encodeURIComponent(session)}`);
    studentsCache = data.students;
    const tbody = document.getElementById('studentsTableBody');
    if (!studentsCache.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-secondary py-4">No students registered yet. Add students or import via Excel/CSV.</td></tr>';
      return;
    }
    tbody.innerHTML = studentsCache
      .map(
        (s) => `
      <tr>
        <td class="fw-bold">${esc(s.roll_number)}</td>
        <td class="fw-semibold">${esc(s.student_name)}</td>
        <td>${esc(s.father_name || '-')}</td>
        <td><span class="badge bg-primary-subtle text-primary">${esc(s.class_name)}${s.section ? ' - ' + esc(s.section) : ''}</span></td>
        <td>${esc(s.academic_session)}</td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-primary edit-stu-btn me-1" data-id="${s.id}"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-danger del-stu-btn" data-id="${s.id}"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('.edit-stu-btn').forEach((b) => b.addEventListener('click', () => openStudentModal(Number(b.dataset.id))));
    tbody.querySelectorAll('.del-stu-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Delete this student record?')) return;
        await apiFetch(`/api/students/${b.dataset.id}`, { method: 'DELETE' });
        loadStudents();
      })
    );
  }

  function openStudentModal(stuId = null) {
    populateClassOptions();
    document.getElementById('studentFormError').classList.add('d-none');
    if (stuId) {
      const s = studentsCache.find((x) => Number(x.id) === stuId);
      if (!s) return;
      document.getElementById('studentModalTitle').textContent = 'Edit Student';
      document.getElementById('editStudentId').value = s.id;
      document.getElementById('stuRoll').value = s.roll_number;
      document.getElementById('stuName').value = s.student_name;
      document.getElementById('stuFather').value = s.father_name || '';
      document.getElementById('stuMother').value = s.mother_name || '';
      document.getElementById('stuClass').value = s.class_name;
      document.getElementById('stuSection').value = s.section || '';
      document.getElementById('stuSession').value = s.academic_session;
    } else {
      document.getElementById('studentModalTitle').textContent = 'Add Student';
      document.getElementById('studentForm').reset();
      document.getElementById('editStudentId').value = '';
      document.getElementById('stuSession').value = '2025-26';
    }
    new bootstrap.Modal(document.getElementById('studentModal')).show();
  }

  document.getElementById('addStudentBtn').addEventListener('click', () => openStudentModal(null));
  document.getElementById('studentSearchInput').addEventListener('input', loadStudents);
  document.getElementById('studentClassFilter').addEventListener('change', loadStudents);
  document.getElementById('studentSessionFilter').addEventListener('change', loadStudents);
  document.getElementById('refreshStudentsBtn').addEventListener('click', loadStudents);

  document.getElementById('studentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('studentFormError');
    errBox.classList.add('d-none');
    const id = document.getElementById('editStudentId').value;
    try {
      await apiFetch(id ? `/api/students/${id}` : '/api/students', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rollNumber: document.getElementById('stuRoll').value.trim(),
          studentName: document.getElementById('stuName').value.trim(),
          fatherName: document.getElementById('stuFather').value.trim(),
          motherName: document.getElementById('stuMother').value.trim(),
          className: document.getElementById('stuClass').value,
          section: document.getElementById('stuSection').value.trim(),
          academicSession: document.getElementById('stuSession').value.trim(),
        }),
      });
      bootstrap.Modal.getInstance(document.getElementById('studentModal')).hide();
      loadStudents();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('d-none');
    }
  });

  document.getElementById('importStudentsBtn').addEventListener('click', () => {
    document.getElementById('stuImportResult').classList.add('d-none');
    document.getElementById('studentImportForm').reset();
    document.getElementById('stuImportSession').value = '2025-26';
    new bootstrap.Modal(document.getElementById('studentImportModal')).show();
  });

  document.getElementById('studentImportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('stuImportFile').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('academicSession', document.getElementById('stuImportSession').value.trim());
    const box = document.getElementById('stuImportResult');
    try {
      const res = await fetch('/api/students/import', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      box.className = 'alert alert-success small';
      box.innerHTML = `Imported: <strong>${data.imported}</strong> | Duplicates Skipped: <strong>${data.duplicatesSkipped}</strong> | Invalid: <strong>${data.invalidCount}</strong>`;
      box.classList.remove('d-none');
      loadStudents();
    } catch (err) {
      box.className = 'alert alert-danger small';
      box.textContent = err.message;
      box.classList.remove('d-none');
    }
  });

  // ---------------- TAB 10: BULK RESULT & MARKSHEET MANAGEMENT ----------------
  let marksheetsCache = [];

  async function loadBulkResultsTab() {
    populateClassOptions();
    await loadMarksheets();
  }

  document.getElementById('pdfMappingMode').addEventListener('change', (e) => {
    document.getElementById('pdfMappingFileWrap').classList.toggle('d-none', e.target.value !== 'CSV_MAPPING');
  });

  function renderUploadSummary(summary) {
    currentBatchId = summary.batchId;
    const card = document.getElementById('uploadSummaryCard');
    card.classList.remove('d-none');
    const items = [
      ['Total in File', summary.totalStudentsInFile, 'bg-light text-dark'],
      ['Matched Students', summary.matchedStudents, 'bg-info-subtle text-primary'],
      ['Uploaded Marksheets', summary.uploadedMarksheets, 'bg-success-subtle text-success'],
      ['Duplicates', summary.duplicateRecords, 'bg-warning-subtle text-warning-emphasis'],
      ['Missing Students', summary.missingStudents, 'bg-warning-subtle text-warning-emphasis'],
      ['Invalid Records', summary.invalidRecords, 'bg-danger-subtle text-danger'],
      ['Failed Uploads', summary.failedUploads, 'bg-danger-subtle text-danger'],
    ];
    document.getElementById('uploadSummaryMetrics').innerHTML = items
      .map(
        ([label, val, cls]) => `<div class="col-6 col-md">
          <div class="p-2 rounded-3 border text-center ${cls}">
            <div class="h5 fw-bold mb-0">${val}</div>
            <div style="font-size: 0.72rem;" class="fw-semibold">${label}</div>
          </div>
        </div>`
      )
      .join('');

    const issuesBox = document.getElementById('uploadIssuesBox');
    if (summary.issues && summary.issues.length > 0) {
      issuesBox.classList.remove('d-none');
      issuesBox.innerHTML = `<div class="alert alert-warning small mb-0">
        <strong>Validation Notes (${summary.issues.length}):</strong>
        <ul class="mb-0 mt-1" style="max-height: 130px; overflow-y: auto;">
          ${summary.issues.map((i) => `<li>${i.row ? 'Row ' + i.row : esc(i.file || '')} [${esc(i.type)}]: ${esc(i.reason)}</li>`).join('')}
        </ul>
      </div>`;
    } else {
      issuesBox.classList.add('d-none');
    }
  }

  let excelSubmitMode = 'draft';
  document.querySelectorAll('.excel-upload-submit').forEach((b) =>
    b.addEventListener('click', () => {
      excelSubmitMode = b.dataset.mode || 'draft';
    })
  );

  document.getElementById('excelResultUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('exFileInput').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('academicSession', document.getElementById('exSession').value);
    fd.append('examType', document.getElementById('exType').value);
    fd.append('classScope', document.getElementById('exClassScope').value);
    fd.append('autoRegisterStudents', document.getElementById('exAutoRegister').checked ? 'true' : 'false');
    fd.append('publishMode', excelSubmitMode);

    const btns = document.querySelectorAll('.excel-upload-submit');
    btns.forEach((b) => (b.disabled = true));
    try {
      const res = await fetch('/api/results-admin/upload-excel', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Excel upload failed.');
      renderUploadSummary(data);
      loadMarksheets();
    } catch (err) {
      alert(err.message);
    } finally {
      btns.forEach((b) => (b.disabled = false));
    }
  });

  let pdfSubmitMode = 'draft';
  document.querySelectorAll('.pdf-upload-submit').forEach((b) =>
    b.addEventListener('click', () => {
      pdfSubmitMode = b.dataset.mode || 'draft';
    })
  );

  document.getElementById('pdfResultUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const files = document.getElementById('pdfFilesInput').files;
    if (!files.length) return;
    const fd = new FormData();
    for (const f of files) fd.append('pdfs', f);
    const mapFile = document.getElementById('pdfMappingFileInput').files[0];
    if (mapFile) fd.append('mappingFile', mapFile);
    fd.append('academicSession', document.getElementById('pdfSession').value);
    fd.append('examType', document.getElementById('pdfType').value);
    fd.append('classScope', document.getElementById('pdfClassScope').value);
    fd.append('mappingMode', document.getElementById('pdfMappingMode').value);
    fd.append('publishMode', pdfSubmitMode);

    const btns = document.querySelectorAll('.pdf-upload-submit');
    btns.forEach((b) => (b.disabled = true));
    try {
      const res = await fetch('/api/results-admin/upload-pdfs', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'PDF upload failed.');
      renderUploadSummary(data);
      loadMarksheets();
    } catch (err) {
      alert(err.message);
    } finally {
      btns.forEach((b) => (b.disabled = false));
    }
  });

  document.getElementById('publishCurrentBatchBtn').addEventListener('click', async () => {
    if (!currentBatchId) return;
    const res = await apiFetch(`/api/results-admin/batches/${currentBatchId}/publish`, { method: 'POST' });
    alert(`Published ${res.updatedCount} marksheet(s)! Students can now download them in the Results Portal.`);
    loadMarksheets();
  });

  document.getElementById('unpublishCurrentBatchBtn').addEventListener('click', async () => {
    if (!currentBatchId) return;
    const res = await apiFetch(`/api/results-admin/batches/${currentBatchId}/unpublish`, { method: 'POST' });
    alert(`Unpublished ${res.updatedCount} marksheet(s).`);
    loadMarksheets();
  });

  async function loadMarksheets() {
    const params = new URLSearchParams({
      search: document.getElementById('msSearchInput').value.trim(),
      className: document.getElementById('msClassFilter').value,
      session: document.getElementById('msSessionFilter').value,
      examType: document.getElementById('msExamFilter').value,
      status: document.getElementById('msStatusFilter').value,
    });
    const data = await apiFetch(`/api/results-admin/marksheets?${params.toString()}`);
    marksheetsCache = data.marksheets;
    const tbody = document.getElementById('marksheetsTableBody');
    if (!marksheetsCache.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-secondary py-4">No marksheets uploaded for the selected filters.</td></tr>';
      return;
    }
    tbody.innerHTML = marksheetsCache
      .map(
        (m) => `
      <tr>
        <td class="fw-bold">${esc(m.roll_number)}</td>
        <td>${esc(m.student_name)}</td>
        <td><span class="badge bg-primary-subtle text-primary">${esc(m.class_name)}</span></td>
        <td class="small">${esc(m.exam_type)} (${esc(m.academic_session)})</td>
        <td class="small">${m.max_marks > 0 ? `${m.total_marks}/${m.max_marks} (${m.percentage}%)` : 'Uploaded PDF'}</td>
        <td>${statusBadge(m.status === 'published' ? 'completed' : m.status)}</td>
        <td><span class="badge bg-light text-dark border">${m.download_count || 0}</span></td>
        <td class="text-end text-nowrap">
          <a href="/api/results-admin/marksheets/${m.id}/pdf" target="_blank" class="btn btn-sm btn-outline-secondary me-1" title="Preview PDF"><i class="bi bi-file-pdf"></i></a>
          <button class="btn btn-sm btn-outline-primary edit-ms-btn me-1" data-id="${m.id}" title="Edit Marks/Details"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-info replace-ms-btn me-1" data-id="${m.id}" title="Replace PDF"><i class="bi bi-arrow-repeat"></i></button>
          <button class="btn btn-sm ${m.status === 'published' ? 'btn-outline-warning' : 'btn-outline-success'} toggle-ms-pub-btn me-1" data-id="${m.id}" data-next="${m.status === 'published' ? 'unpublished' : 'published'}">
            ${m.status === 'published' ? 'Unpublish' : 'Publish'}
          </button>
          <button class="btn btn-sm btn-outline-danger del-ms-btn" data-id="${m.id}" title="Delete"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('.toggle-ms-pub-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        await apiFetch(`/api/results-admin/marksheets/${b.dataset.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: b.dataset.next }),
        });
        loadMarksheets();
      })
    );

    tbody.querySelectorAll('.del-ms-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Delete this marksheet permanently?')) return;
        await apiFetch(`/api/results-admin/marksheets/${b.dataset.id}`, { method: 'DELETE' });
        loadMarksheets();
      })
    );

    tbody.querySelectorAll('.edit-ms-btn').forEach((b) =>
      b.addEventListener('click', () => openEditMarksheetModal(Number(b.dataset.id)))
    );

    tbody.querySelectorAll('.replace-ms-btn').forEach((b) =>
      b.addEventListener('click', () => {
        const m = marksheetsCache.find((x) => Number(x.id) === Number(b.dataset.id));
        if (!m) return;
        document.getElementById('replacePdfMsId').value = m.id;
        document.getElementById('replacePdfLabel').textContent = `Replacing PDF for ${m.student_name} (Roll ${m.roll_number}, ${m.class_name} - ${m.exam_type})`;
        document.getElementById('replacePdfForm').reset();
        new bootstrap.Modal(document.getElementById('replacePdfModal')).show();
      })
    );
  }

  ['msSearchInput', 'msClassFilter', 'msSessionFilter', 'msExamFilter', 'msStatusFilter'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(id === 'msSearchInput' ? 'input' : 'change', loadMarksheets);
  });
  document.getElementById('refreshMarksheetsBtn').addEventListener('click', loadMarksheets);

  async function bulkScopePublish(status) {
    const session = document.getElementById('msSessionFilter').value;
    const examType = document.getElementById('msExamFilter').value;
    const className = document.getElementById('msClassFilter').value;
    if (session === 'ALL' || examType === 'ALL') {
      alert('Please select a specific Academic Session and Exam Type in the filters first.');
      return;
    }
    const res = await apiFetch('/api/results-admin/publish-scope', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ academicSession: session, examType, className, status }),
    });
    alert(`Updated ${res.updatedCount} marksheet(s) to ${status}.`);
    loadMarksheets();
  }

  document.getElementById('bulkPublishScopeBtn').addEventListener('click', () => bulkScopePublish('published'));
  document.getElementById('bulkUnpublishScopeBtn').addEventListener('click', () => bulkScopePublish('unpublished'));

  function openEditMarksheetModal(msId) {
    const m = marksheetsCache.find((x) => Number(x.id) === msId);
    if (!m) return;
    document.getElementById('editMsId').value = m.id;
    document.getElementById('editMsStudentName').value = m.student_name;
    document.getElementById('editMsFatherName').value = m.father_name || '';
    document.getElementById('editMsStatus').value = m.status;
    document.getElementById('editMsResultStatus').value = m.result_status || 'PASS';
    document.getElementById('editMsRemarks').value = m.remarks || '';

    let subjects = [];
    try {
      subjects = JSON.parse(m.subjects_json || '[]');
    } catch {
      subjects = [];
    }
    const wrap = document.getElementById('editMsSubjectsWrap');
    if (subjects.length) {
      wrap.innerHTML = `<div class="small fw-bold mb-2">Edit Subject Marks (Regenerates A4 PDF):</div>` +
        subjects
          .map(
            (s, i) => `<div class="row g-2 mb-1 align-items-center edit-sub-row">
              <div class="col-6"><input type="text" class="form-control form-control-sm sub-name" value="${esc(s.subject)}"></div>
              <div class="col-3"><input type="number" class="form-control form-control-sm sub-obt" value="${s.obtainedMarks}" min="0"></div>
              <div class="col-3"><input type="number" class="form-control form-control-sm sub-max" value="${s.maxMarks}" min="1"></div>
            </div>`
          )
          .join('');
    } else {
      wrap.innerHTML = '<div class="small text-secondary">This marksheet was uploaded as a pre-generated PDF. Use "Replace PDF" to change its document.</div>';
    }
    new bootstrap.Modal(document.getElementById('editMarksheetModal')).show();
  }

  document.getElementById('editMarksheetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editMsId').value;
    const subjects = Array.from(document.querySelectorAll('.edit-sub-row')).map((row) => ({
      subject: row.querySelector('.sub-name').value.trim(),
      obtainedMarks: Number(row.querySelector('.sub-obt').value),
      maxMarks: Number(row.querySelector('.sub-max').value),
    }));
    await apiFetch(`/api/results-admin/marksheets/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentName: document.getElementById('editMsStudentName').value.trim(),
        fatherName: document.getElementById('editMsFatherName').value.trim(),
        status: document.getElementById('editMsStatus').value,
        resultStatus: document.getElementById('editMsResultStatus').value.trim(),
        remarks: document.getElementById('editMsRemarks').value.trim(),
        subjects: subjects.length ? subjects : undefined,
      }),
    });
    bootstrap.Modal.getInstance(document.getElementById('editMarksheetModal')).hide();
    loadMarksheets();
  });

  document.getElementById('replacePdfForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('replacePdfMsId').value;
    const file = document.getElementById('replacePdfFile').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('pdf', file);
    const res = await fetch(`/api/results-admin/marksheets/${id}/replace-pdf`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) return alert(data.error || 'Failed to replace PDF.');
    bootstrap.Modal.getInstance(document.getElementById('replacePdfModal')).hide();
    loadMarksheets();
  });

  // NOTIFY ALL PARENTS ON WHATSAPP (Connects Results -> Bulk WhatsApp Portal)
  document.getElementById('notifyParentsResultBtn').addEventListener('click', async () => {
    document.getElementById('audAll').checked = true;
    toggleAudienceBoxes();
    switchTab('send-notice');
    setTimeout(async () => {
      if (!state.templates.length) {
        const res = await apiFetch('/api/templates');
        state.templates = res.templates;
      }
      const resTpl = state.templates.find((t) => t.slug === 'result-portal-announcement') || state.templates.find((t) => t.category === 'Results');
      if (resTpl) {
        document.getElementById('noticeTemplateSelect').value = resTpl.id;
        document.getElementById('noticeTitle').value = resTpl.title;
        document.getElementById('noticeBody').value = resTpl.body;
        document.getElementById('metaTemplateNameInput').value = resTpl.meta_template_name || '';
        updateLocalPreview();
      }
    }, 200);
  });

  // ---------------- TAB 11: EXAMS & RESULT DOWNLOAD REPORTS ----------------
  async function loadResultReports() {
    const [exData, batchData, logData] = await Promise.all([
      apiFetch('/api/results-admin/exams'),
      apiFetch('/api/results-admin/batches'),
      apiFetch('/api/results-admin/access-logs'),
    ]);

    document.getElementById('examsTableBody').innerHTML = exData.exams.length
      ? exData.exams
          .map(
            (ex) => `<tr>
              <td class="fw-semibold">${esc(ex.title)}</td>
              <td>${esc(ex.academic_session)}</td>
              <td>${esc(ex.class_scope)}</td>
              <td>${statusBadge(ex.status === 'published' ? 'completed' : ex.status)}</td>
              <td class="text-end">
                <button class="btn btn-sm ${ex.status === 'published' ? 'btn-outline-warning' : 'btn-outline-success'} ex-pub-btn" data-ses="${esc(ex.academic_session)}" data-type="${esc(ex.exam_type)}" data-cls="${esc(ex.class_scope)}" data-next="${ex.status === 'published' ? 'unpublished' : 'published'}">
                  ${ex.status === 'published' ? 'Unpublish' : 'Publish'}
                </button>
              </td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="text-center text-secondary py-3">No examinations created yet.</td></tr>';

    document.querySelectorAll('.ex-pub-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        await apiFetch('/api/results-admin/publish-scope', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            academicSession: b.dataset.ses,
            examType: b.dataset.type,
            className: b.dataset.cls,
            status: b.dataset.next,
          }),
        });
        loadResultReports();
      })
    );

    document.getElementById('batchesTableBody').innerHTML = batchData.batches.length
      ? batchData.batches
          .map(
            (b) => `<tr>
              <td>#${b.id}</td>
              <td><span class="badge bg-light text-dark border">${esc(b.upload_method)}</span></td>
              <td class="small">${esc(b.exam_type)} (${esc(b.academic_session)})</td>
              <td>${statusBadge(b.status === 'published' ? 'completed' : b.status)}</td>
              <td class="text-end">
                <button class="btn btn-sm ${b.status === 'published' ? 'btn-outline-warning' : 'btn-outline-success'} batch-pub-btn" data-id="${b.id}" data-act="${b.status === 'published' ? 'unpublish' : 'publish'}">
                  ${b.status === 'published' ? 'Unpublish' : 'Publish'}
                </button>
              </td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="text-center text-secondary py-3">No bulk result batches uploaded yet.</td></tr>';

    document.querySelectorAll('.batch-pub-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        await apiFetch(`/api/results-admin/batches/${b.dataset.id}/${b.dataset.act}`, { method: 'POST' });
        loadResultReports();
      })
    );

    document.getElementById('resultAccessLogsBody').innerHTML = logData.logs.length
      ? logData.logs
          .map(
            (l) => `<tr>
              <td class="small text-secondary">${esc(l.created_at)}</td>
              <td class="fw-bold">${esc(l.roll_number)}</td>
              <td>${esc(l.class_name)}</td>
              <td class="small">${esc(l.academic_session)} / ${esc(l.exam_type)}</td>
              <td><span class="badge ${l.action === 'pdf_download' ? 'bg-success-subtle text-success' : l.action === 'lookup_success' ? 'bg-info-subtle text-primary' : 'bg-danger-subtle text-danger'}">${esc(l.action)}</span></td>
              <td class="small text-secondary">${esc(l.ip_address || '-')}</td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="text-center text-secondary py-3">No result lookup or download logs yet.</td></tr>';
  }
});
