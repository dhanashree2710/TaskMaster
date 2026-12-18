// ===========================================
// Batch workspace — opens when a batch card is clicked.
// Tabs: Overview (details + mentor) · Students · Attendance (QR + register)
//       · Assignments & Quizzes (+ marks sheet)
// Also: add a single student, edit students.
// ===========================================
let BW = { batchId: null, tab: 'overview', month: null, view: 'month', staff: [] };

// Who may do what inside a batch.
function bwCan() {
  const me = getStoredUser() || {};
  const b = bwBatch() || {};
  const manage = isManagerRole(me);
  const mentor = !!b.mentor_id && b.mentor_id === me.user_id;
  return { manage, mentor, mark: manage || mentor, grade: manage || mentor };
}
function bwPageId() { return isManagerRole(getStoredUser()) ? 'page-interns' : 'page-my-batches'; }

// Batch register uses only P (present), A (absent) and H (holiday / Sunday).
// Late or half-day check-ins still count as Present here.
const isPresentStatus = (st) => !!st && st !== 'Absent';

function bwBatch() { return (BATCH_CACHE || []).find((b) => b.batch_id === BW.batchId); }
function bwStudents() {
  return batchMembers(BW.batchId).slice().sort((a, b) =>
    String(a.enrollment_no || '').localeCompare(String(b.enrollment_no || ''), undefined, { numeric: true }) || fullName(a).localeCompare(fullName(b)));
}

// Kept for older callers (editor, add-to-batch, remove member)
function openBatchDetail(batchId) { openBatchWorkspace(batchId, BW.batchId === batchId ? BW.tab : 'overview'); }

async function openBatchWorkspace(batchId, tab = 'overview', opts = {}) {
  BW.batchId = batchId;
  BW.tab = tab;
  BW.focusMentor = !!opts.focusMentor;
  if (!BW.month) BW.month = officeTodayStr().slice(0, 7);
  const b = bwBatch();
  if (!b) return showToast('Batch not found. Refresh and try again.', 'error');
  closeModal('modal-batch-detail');

  const pageId = bwPageId();
  const can = bwCan();
  document.querySelectorAll('[data-int-tab]').forEach((t) => t.classList.remove('active'));
  document.querySelectorAll(`#${pageId} .tm-tab-panel`).forEach((p) => p.classList.remove('active'));
  let panel = document.getElementById('int-panel-batch');
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'tm-tab-panel';
    panel.id = 'int-panel-batch';
    document.getElementById(pageId === 'page-interns' ? 'int-panel-batches' : 'mb-list').after(panel);
  }
  panel.classList.add('active');

  const members = bwStudents();
  panel.innerHTML = `
    <div class="bw-head">
      <button class="btn-sm-ghost" id="bw-back"><i class="fa-solid fa-arrow-left"></i> All batches</button>
      <div class="bw-title">
        <div class="batch-badge">${escapeHtml(batchInitials(b))}</div>
        <div>
          <h2>${escapeHtml(b.batch_name)}</h2>
          <p>${b.batch_code ? `<span class="chip-mini">${escapeHtml(b.batch_code)}</span> ` : ''}${escapeHtml(b.program || '')}
            · ${b.start_date ? fmtDate(b.start_date) : '—'} → ${b.end_date ? fmtDate(b.end_date) : '—'}
            · <span class="badge-soft ${b.status === 'Active' ? 'success' : 'info'}">${escapeHtml(b.status || 'Active')}</span></p>
        </div>
      </div>
      <div class="bw-actions">
        ${can.manage ? '<button class="btn-sm-ghost" id="bw-add-student"><i class="fa-solid fa-user-plus"></i> Add student</button>' : ''}
        ${!can.manage && can.mentor ? '<span class="chip-mini" style="padding:0.45rem 0.8rem;"><i class="fa-solid fa-chalkboard-user"></i> You mentor this batch</span>' : ''}
        <button class="btn-sm-gradient" id="bw-qr"><i class="fa-solid fa-qrcode"></i> Attendance QR</button>
      </div>
    </div>

    <div class="tm-tabs bw-tabs">
      ${[['overview', 'fa-solid fa-circle-info', 'Overview'], ['students', 'fa-solid fa-user-graduate', `Students <span class="tab-count">${members.length}</span>`],
         ['tasks', 'fa-solid fa-list-check', 'Tasks & Progress'], ['attendance', 'fa-solid fa-clipboard-user', 'Attendance'], ['learning', 'fa-solid fa-book-open-reader', 'Assignments & Quizzes']]
        .map(([k, i, l]) => `<div class="tm-tab ${BW.tab === k ? 'active' : ''}" data-bw-tab="${k}"><i class="${i}"></i> ${l}</div>`).join('')}
    </div>
    <div id="bw-body"><div class="text-secondary p-3">Loading…</div></div>`;

  document.getElementById('bw-back').addEventListener('click', () => {
    panel.classList.remove('active');
    if (pageId === 'page-interns') switchInternTab('batches');
    else document.getElementById('mb-list').classList.add('active');
  });
  document.getElementById('bw-add-student')?.addEventListener('click', () => openAddStudent(batchId));
  if (!can.mark) document.getElementById('bw-qr').style.display = 'none';
  document.getElementById('bw-qr').addEventListener('click', () => openQrPresenter(getStoredUser(), { batchId }));
  panel.querySelectorAll('[data-bw-tab]').forEach((t) => t.addEventListener('click', () => {
    BW.tab = t.dataset.bwTab;
    panel.querySelectorAll('[data-bw-tab]').forEach((x) => x.classList.toggle('active', x === t));
    renderBwTab();
  }));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  renderBwTab();
}

function renderBwTab() {
  const fn = { overview: renderBwOverview, students: renderBwStudents, tasks: typeof renderBwTasks === 'function' ? renderBwTasks : null, attendance: renderBwAttendance, learning: renderBwLearning }[BW.tab];
  fn && fn().catch((e) => { console.error(e); document.getElementById('bw-body').innerHTML = `<div class="glass-card p-3 text-danger">${escapeHtml(e.message || 'Something went wrong')}</div>`; });
}

async function fetchStaffUsers() {
  if (BW.staff.length) return BW.staff;
  const { data } = await sb.from('users').select('user_id, user_name, user_email, role, status').in('role', ['Super Admin', 'Admin', 'Manager', 'Employee']).order('user_name');
  BW.staff = (data || []).filter((u) => (u.status || 'Active') === 'Active');
  return BW.staff;
}

// ---------------- Overview + mentor ----------------
async function renderBwOverview() {
  const b = bwBatch();
  const members = bwStudents();
  const staff = await fetchStaffUsers();
  const mentor = staff.find((u) => u.user_id === b.mentor_id);
  const ids = members.map((m) => m.user_id).filter(Boolean);

  // quick stats: this month's attendance % and learning
  const monthStart = officeTodayStr().slice(0, 7) + '-01';
  const today = officeTodayStr();
  const days = bwWorkingDays(monthStart, today, b, []);
  const [{ data: att }, { data: asg }] = await Promise.all([
    ids.length ? sb.from('attendance').select('user_id, attendance_date, status').in('user_id', ids).gte('attendance_date', monthStart).lte('attendance_date', today) : { data: [] },
    sb.from('assignments').select('assignment_id, type, batch_id, audience, status').eq('batch_id', b.batch_id),
  ]);
  const presentUnits = (att || []).filter((a) => isPresentStatus(a.status)).length;
  const pct = ids.length && days.length ? Math.round((presentUnits / (ids.length * days.length)) * 100) : null;
  const todayCount = (att || []).filter((a) => a.attendance_date === today && a.status !== 'Absent').length;

  document.getElementById('bw-body').innerHTML = `
    <div class="bento-grid mb-3" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">
      <div class="glass-card mini-stat"><div class="stat-value">${members.length}${b.capacity ? `<small>/${b.capacity}</small>` : ''}</div><div class="stat-label">Students</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${todayCount}<small>/${ids.length}</small></div><div class="stat-label">Present today</div></div>
      <div class="glass-card mini-stat"><div class="stat-value ${pct !== null && pct < 75 ? 'text-danger' : ''}">${pct === null ? '—' : pct + '%'}</div><div class="stat-label">Attendance this month</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${(asg || []).filter((a) => a.type !== 'Quiz').length}<small> + ${(asg || []).filter((a) => a.type === 'Quiz').length} quiz</small></div><div class="stat-label">Assignments</div></div>
    </div>

    <div class="bw-grid">
      <div class="home-card">
        <div class="hc-head"><h3><i class="fa-solid fa-circle-info"></i> Batch details</h3><a id="bw-edit"><i class="fa-solid fa-pen"></i> Edit</a></div>
        <dl class="bw-dl">
          <dt>Batch name</dt><dd>${escapeHtml(b.batch_name)}</dd>
          <dt>Batch code</dt><dd>${escapeHtml(b.batch_code || '—')}</dd>
          <dt>Program / course</dt><dd>${escapeHtml(b.program || '—')}</dd>
          <dt>Duration</dt><dd>${b.start_date ? fmtDate(b.start_date) : '—'} → ${b.end_date ? fmtDate(b.end_date) : '—'}</dd>
          <dt>Capacity</dt><dd>${b.capacity || 'No limit'}</dd>
          <dt>Status</dt><dd><span class="badge-soft ${b.status === 'Active' ? 'success' : 'info'}">${escapeHtml(b.status || 'Active')}</span></dd>
          <dt>Description</dt><dd style="white-space:pre-wrap;">${escapeHtml(b.description || '—')}</dd>
        </dl>
      </div>

      <div class="home-card">
        <div class="hc-head"><h3><i class="fa-solid fa-chalkboard-user"></i> Mentor</h3></div>
        <div class="mentor-current">
          ${mentor ? `${avatarHtml(mentor.user_name, null, 46)}<div><strong>${escapeHtml(mentor.user_name)}</strong><small>${escapeHtml(mentor.role)} · ${escapeHtml(mentor.user_email || '')}</small></div>`
            : '<div class="mentor-empty"><i class="fa-solid fa-user-slash"></i><div><strong>No mentor assigned</strong><small>Pick someone to guide this batch.</small></div></div>'}
        </div>
        ${bwCan().manage ? `<div class="field mt-3"><label>Assign mentor</label>
          <select class="form-control-glass" id="bw-mentor">
            <option value="">— No mentor —</option>
            ${staff.map((u) => `<option value="${u.user_id}" ${u.user_id === b.mentor_id ? 'selected' : ''}>${escapeHtml(u.user_name)} (${escapeHtml(u.role)})</option>`).join('')}
          </select>
        </div>
        <label class="check-row mb-3"><input type="checkbox" id="bw-mentor-all" checked /> Also set as mentor on every student's profile</label>
        <button class="btn-sm-gradient" id="bw-mentor-save"><i class="fa-solid fa-check"></i> Save mentor</button>
        <p class="text-secondary mt-2 mb-0" style="font-size:0.76rem;">The mentor gets a notification and a <strong>My Batches</strong> page where they see this batch, take QR attendance, correct the register and grade submissions.</p>`
        : `<p class="text-secondary mt-3 mb-0" style="font-size:0.82rem;">${mentor && mentor.user_id === getStoredUser().user_id ? 'You are this batch\'s mentor: take QR attendance, correct the register and grade work from the tabs above.' : 'Only a Manager or Admin can change the mentor.'}</p>`}
      </div>
    </div>`;

  const editLink = document.getElementById('bw-edit');
  if (!bwCan().manage) editLink.remove();
  else editLink.addEventListener('click', () => openBatchEditor(b.batch_id));
  if (BW.focusMentor && document.getElementById('bw-mentor')) {
    BW.focusMentor = false;
    const sel = document.getElementById('bw-mentor');
    sel.closest('.home-card').classList.add('pulse-focus');
    sel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => sel.focus(), 300);
  }
  document.getElementById('bw-mentor-save')?.addEventListener('click', async () => {
    const mentorId = document.getElementById('bw-mentor').value || null;
    const btn = document.getElementById('bw-mentor-save');
    btn.disabled = true;
    const { error } = await sb.from('intern_batches').update({ mentor_id: mentorId }).eq('batch_id', b.batch_id);
    if (error) { btn.disabled = false; return showToast(error.message, 'error'); }
    let note = '';
    if (document.getElementById('bw-mentor-all').checked && members.length) {
      // interns.mentor points at employees.employee_id
      const emp = mentorId ? (INT_MENTORS || []).find((m) => m.user_id === mentorId) : null;
      if (mentorId && !emp) note = ' (no employee profile for this person, so student profiles were not changed)';
      else {
        const res = await sb.from('interns').update({ mentor: emp ? emp.employee_id : null }).in('intern_id', members.map((m) => m.intern_id));
        if (res.error) note = ' (student profiles not updated: ' + res.error.message + ')';
      }
    }
    if (mentorId && mentorId !== b.mentor_id) {
      const mu = staff.find((u) => u.user_id === mentorId);
      const link = mu && ['Super Admin', 'Admin', 'Manager'].includes(mu.role) ? 'page-interns' : 'page-my-batches';
      notifyUsers([mentorId], 'You are a batch mentor', `You now mentor ${b.batch_name} (${members.length} students). Open My Batches to see it.`, link);
    }
    await logActivity(getStoredUser().user_id, `Set mentor for batch "${b.batch_name}"`);
    showToast('Mentor saved' + note + '.', note ? 'error' : 'success');
    await loadInterns();
    openBatchWorkspace(b.batch_id, 'overview');
  });
}

// ---------------- Students ----------------
async function renderBwStudents() {
  const members = bwStudents();
  document.getElementById('bw-body').innerHTML = `
    <div class="filter-bar">
      <input class="form-control-tm search" id="bws-search" placeholder="Search name, roll no, email…" />
      <select class="form-select-tm" id="bws-status"><option value="">All status</option><option>Active</option><option>Completed</option><option>Terminated</option></select>
      <button class="btn-sm-ghost" id="bws-add"><i class="fa-solid fa-user-plus"></i> Add student</button>
      <button class="btn-sm-ghost" id="bws-existing"><i class="fa-solid fa-users"></i> Add existing</button>
      <button class="btn-sm-ghost" id="bws-import"><i class="fa-solid fa-file-import"></i> Import</button>
      <button class="btn-sm-ghost" id="bws-export"><i class="fa-solid fa-download"></i> Export</button>
    </div>
    <div class="tm-table-wrap">
      <table class="tm-table">
        <thead><tr><th>#</th><th>Student</th><th>Roll / Enrollment</th><th>College</th><th>Phone</th><th>Status</th><th></th></tr></thead>
        <tbody id="bws-body"></tbody>
      </table>
    </div>`;
  if (!bwCan().manage) ['bws-add', 'bws-existing', 'bws-import'].forEach((id) => document.getElementById(id)?.remove());
  const draw = () => {
    const q = document.getElementById('bws-search').value.toLowerCase();
    const st = document.getElementById('bws-status').value;
    const rows = members.filter((m) => (!st || m.status === st) && (!q || [fullName(m), m.email, m.enrollment_no, m.college, m.phone].join(' ').toLowerCase().includes(q)));
    document.getElementById('bws-body').innerHTML = rows.length ? rows.map((m, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><div class="person-cell">${avatarHtml(fullName(m), m.photo_url)}<div><div class="p-name">${escapeHtml(fullName(m))}</div><div class="p-sub">${escapeHtml(m.email || '')}</div></div></div></td>
        <td>${escapeHtml(m.enrollment_no || '-')}</td>
        <td>${escapeHtml(m.college || '-')}</td>
        <td>${escapeHtml(m.phone || '-')}</td>
        <td><span class="badge-soft ${statusBadgeClass(m.status)}">${escapeHtml(m.status || '-')}</span></td>
        <td class="text-nowrap">
          <button class="icon-btn-sm" data-bws-edit="${m.intern_id}" title="${bwCan().manage ? 'Edit details' : 'View details'}"><i class="fa-solid ${bwCan().manage ? 'fa-pen' : 'fa-eye'}"></i></button>
          ${bwCan().manage ? `<button class="icon-btn-sm danger" data-bws-remove="${m.intern_id}" title="Remove from batch"><i class="fa-solid fa-user-minus"></i></button>` : ''}
        </td>
      </tr>`).join('') : `<tr class="tm-empty-row"><td colspan="7">${members.length ? 'No match.' : 'No students yet — add one, add existing interns, or import a list.'}</td></tr>`;
    document.querySelectorAll('[data-bws-edit]').forEach((b) => b.addEventListener('click', () =>
      openInternDetail(b.dataset.bwsEdit, () => openBatchWorkspace(BW.batchId, 'students'))));
    document.querySelectorAll('[data-bws-remove]').forEach((b) => b.addEventListener('click', async () => {
      const m = members.find((x) => x.intern_id === b.dataset.bwsRemove);
      if (!confirm(`Remove ${fullName(m)} from this batch? Their account stays.`)) return;
      const { error } = await sb.from('interns').update({ batch_id: null }).eq('intern_id', m.intern_id);
      if (error) return showToast(error.message, 'error');
      showToast('Removed from batch.', 'success');
      await loadInterns();
      openBatchWorkspace(BW.batchId, 'students');
    }));
  };
  draw();
  document.getElementById('bws-search').addEventListener('input', draw);
  document.getElementById('bws-status').addEventListener('change', draw);
  document.getElementById('bws-add')?.addEventListener('click', () => openAddStudent(BW.batchId));
  document.getElementById('bws-existing')?.addEventListener('click', () => openAddToBatch(BW.batchId));
  document.getElementById('bws-import')?.addEventListener('click', () => openBulkImport(BW.batchId));
  document.getElementById('bws-export').addEventListener('click', () => {
    const b = bwBatch();
    const rows = [['Sr No', 'Roll / Enrollment No', 'First Name', 'Middle Name', 'Last Name', 'Email', 'Phone', 'Gender', 'DOB', 'College', 'Status', 'Start Date', 'End Date']];
    members.forEach((m, i) => rows.push([i + 1, m.enrollment_no, m.first_name, m.middle_name, m.last_name, m.email, m.phone, m.gender, m.dob, m.college, m.status, m.start_date, m.end_date]));
    downloadTextFile(`${(b.batch_code || b.batch_name).replace(/[^a-z0-9]+/gi, '-')}-students.csv`, '﻿' + toCsv(rows));
  });
}

// ---------------- Attendance register ----------------
function bwDateRange(from, to) {
  const out = [];
  const d = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  while (d <= end) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
function bwIsSunday(ds) { return new Date(ds + 'T00:00:00Z').getUTCDay() === 0; }
// Working days = Mon–Sat inside the batch period, not a holiday, not in the future.
function bwWorkingDays(from, to, b, holidays) {
  const today = officeTodayStr();
  const hol = new Set((holidays || []).map((h) => h.holiday_date));
  return bwDateRange(from, to).filter((ds) => ds <= today && !bwIsSunday(ds) && !hol.has(ds)
    && (!b.start_date || ds >= b.start_date) && (!b.end_date || ds <= b.end_date));
}
function monthBounds(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

async function loadRegisterData(from, to) {
  const b = bwBatch();
  const students = bwStudents().filter((s) => s.user_id);
  const ids = students.map((s) => s.user_id);
  const [att, hol, lv] = await Promise.all([
    ids.length ? sb.from('attendance').select('attendance_id, user_id, attendance_date, status, check_in, check_out, marked_via').in('user_id', ids).gte('attendance_date', from).lte('attendance_date', to) : { data: [] },
    sb.from('holidays').select('holiday_date, title').gte('holiday_date', from).lte('holiday_date', to),
    ids.length ? sb.from('leave_applications').select('user_id, from_date, to_date, status').in('user_id', ids).eq('status', 'Approved') : { data: [] },
  ]);
  const map = {};
  (att.data || []).forEach((a) => (map[`${a.user_id}|${a.attendance_date}`] = a));
  const leaves = {};
  (lv.data || []).forEach((l) => bwDateRange(l.from_date, l.to_date || l.from_date).forEach((d) => (leaves[`${l.user_id}|${d}`] = true)));
  const holidays = hol.data || [];
  return { b, students, map, leaves, holidays, working: bwWorkingDays(from, to, b, holidays) };
}

function registerRows(data) {
  const { students, map, working } = data;
  return students.map((s, i) => {
    // Days before a student joined (or after they finished) don't count against them.
    const mine = working.filter((d) => (!s.start_date || d >= s.start_date) && (!s.end_date || d <= s.end_date));
    const present = mine.filter((d) => isPresentStatus(map[`${s.user_id}|${d}`]?.status)).length;
    const pct = mine.length ? Math.round((present / mine.length) * 1000) / 10 : null;
    return { sr: i + 1, s, present, days: mine.length, absent: mine.length - present, pct };
  });
}

async function renderBwAttendance() {
  const body = document.getElementById('bw-body');
  const today = officeTodayStr();
  body.innerHTML = `
    <div class="bw-att-top">
      <div class="home-card bw-today" id="bw-today"><span class="spinner-border spinner-border-sm"></span></div>
      <div class="home-card bw-qr-card">
        <div class="bq-ico"><i class="fa-solid fa-qrcode"></i></div>
        <div><strong>Take attendance by QR</strong><small>Show a QR that only students of this batch can scan. The code changes every 20 seconds.</small></div>
        ${bwCan().mark ? '<button class="btn-gradient" id="bw-qr2"><i class="fa-solid fa-play"></i> Start QR</button>' : ''}
      </div>
    </div>

    <div class="filter-bar">
      <div class="seg-control"><button data-bw-view="month" class="${BW.view === 'month' ? 'active' : ''}"><i class="fa-solid fa-table-cells"></i> Monthly register</button><button data-bw-view="summary" class="${BW.view === 'summary' ? 'active' : ''}"><i class="fa-solid fa-list-ol"></i> Batch summary</button></div>
      <input type="month" class="form-control-tm" id="bw-month" value="${BW.month}" ${BW.view === 'summary' ? 'style="display:none"' : ''} />
      <span class="filter-count" id="bw-att-info"></span>
      <button class="btn-sm-ghost" id="bw-att-csv"><i class="fa-solid fa-file-csv"></i> Excel/CSV</button>
      <button class="btn-sm-ghost" id="bw-att-print"><i class="fa-solid fa-print"></i> Print register</button>
    </div>
    <div id="bw-register" class="register-wrap"><div class="text-secondary p-3">Loading register…</div></div>
    <p class="register-legend"><b class="c-P">P</b> Present <b class="c-A">A</b> Absent <b class="c-H">H</b> Holiday / Sunday · <span class="qr-dot"></span> marked by QR · Below 75% is highlighted.
      ${bwCan().mark ? `<br/><i class="fa-solid fa-pen-to-square"></i> <strong>Edit:</strong> click a student's cell to set Present or Absent · click a date to mark the whole batch${bwCan().manage ? ' or make it a holiday' : ''}.` : ''}</p>`;

  document.getElementById('bw-qr2')?.addEventListener('click', () => openQrPresenter(getStoredUser(), { batchId: BW.batchId }));
  document.querySelectorAll('[data-bw-view]').forEach((btn) => btn.addEventListener('click', () => { BW.view = btn.dataset.bwView; renderBwAttendance(); }));
  document.getElementById('bw-month').addEventListener('change', (e) => { BW.month = e.target.value || today.slice(0, 7); drawRegister(); });

  // Today's snapshot
  (async () => {
    const students = bwStudents().filter((s) => s.user_id);
    const { data } = students.length ? await sb.from('attendance').select('user_id, status, check_in, marked_via').in('user_id', students.map((s) => s.user_id)).eq('attendance_date', today) : { data: [] };
    const here = new Map((data || []).filter((a) => a.status !== 'Absent').map((a) => [a.user_id, a]));
    const absent = students.filter((s) => !here.has(s.user_id));
    const el = document.getElementById('bw-today');
    if (!el) return;
    el.innerHTML = `
      <div class="hc-head"><h3><i class="fa-regular fa-calendar-check"></i> Today · ${fmtDate(today)}</h3><a id="bw-today-refresh"><i class="fa-solid fa-rotate"></i></a></div>
      <div class="bw-today-nums"><div><strong class="ok">${here.size}</strong><span>present</span></div><div><strong class="bad">${absent.length}</strong><span>not yet</span></div><div><strong>${students.length}</strong><span>total</span></div></div>
      ${absent.length ? `<div class="bw-absent">${absent.slice(0, 12).map((s) => `<span>${escapeHtml(fullName(s))}</span>`).join('')}${absent.length > 12 ? `<span>+${absent.length - 12} more</span>` : ''}</div>` : '<p class="mb-0 text-secondary" style="font-size:0.82rem;">Everyone is here 🎉</p>'}`;
    document.getElementById('bw-today-refresh').addEventListener('click', () => renderBwAttendance());
  })();

  async function drawRegister() {
    const wrap = document.getElementById('bw-register');
    const b = bwBatch();
    let from, to;
    if (BW.view === 'month') ({ from, to } = monthBounds(BW.month));
    else { from = b.start_date || (bwStudents().map((s) => s.start_date).filter(Boolean).sort()[0]) || today.slice(0, 7) + '-01'; to = b.end_date && b.end_date < today ? b.end_date : today; }
    const data = await loadRegisterData(from, to);
    const rows = registerRows(data);
    BW.lastRegister = { data, rows, from, to };
    const below = rows.filter((r) => r.pct !== null && r.pct < 75).length;
    document.getElementById('bw-att-info').textContent = `${data.working.length} working day${data.working.length === 1 ? '' : 's'} · ${below} below 75%`;

    if (!data.students.length) { wrap.innerHTML = '<div class="glass-card p-3 text-secondary">No students in this batch yet.</div>'; return; }

    if (BW.view === 'summary') {
      wrap.innerHTML = `<table class="register summary">
        <thead><tr><th>Sr.</th><th>Roll No.</th><th class="name">Student name</th><th>Working days<br/><small>(since joining)</small></th><th>Present</th><th>Absent</th><th>%</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="${r.pct !== null && r.pct < 75 ? 'defaulter' : ''}"><td>${r.sr}</td><td>${escapeHtml(r.s.enrollment_no || '-')}</td><td class="name">${escapeHtml(fullName(r.s))}</td>
          <td>${r.days}</td><td>${r.present}</td><td>${r.absent}</td><td class="pct">${r.pct === null ? '-' : r.pct + '%'}</td></tr>`).join('')}</tbody></table>`;
      return;
    }

    const days = bwDateRange(from, to);
    const hol = new Map(data.holidays.map((h) => [h.holiday_date, h.title]));
    const wd = new Set(data.working);
    const canFix = bwCan().mark;
    const cell = (s, d) => {
      if (d > today) return '<td class="fut"></td>';
      if (hol.has(d)) return `<td class="c-H" title="Holiday: ${escapeHtml(hol.get(d))}">H</td>`;
      if (bwIsSunday(d)) return '<td class="c-H" title="Sunday (weekly off)">H</td>';
      if (!wd.has(d) || (s.start_date && d < s.start_date) || (s.end_date && d > s.end_date)) return '<td class="fut" title="Not enrolled on this day"></td>';
      const a = data.map[`${s.user_id}|${d}`];
      const code = isPresentStatus(a?.status) ? 'P' : 'A';
      return `<td class="c-${code} ${canFix ? 'fix' : ''} ${a && a.marked_via === 'QR' ? 'qr' : ''}" data-u="${s.user_id}" data-d="${d}" title="${fullName(s)} · ${fmtDate(d)}${a && a.check_in ? ' · in ' + fmtDateTime(a.check_in) : ''}">${code}</td>`;
    };
    const dayTotals = days.map((d) => wd.has(d) ? data.students.filter((s) => isPresentStatus(data.map[`${s.user_id}|${d}`]?.status)).length : '');
    wrap.innerHTML = `<table class="register">
      <thead>
        <tr><th rowspan="2">Sr.</th><th rowspan="2">Roll No.</th><th rowspan="2" class="name">Student name</th>
          ${days.map((d) => `<th class="${bwIsSunday(d) || hol.has(d) ? 'off' : ''} ${d === today ? 'today' : ''} ${canFix && d <= today ? 'day-edit' : ''}" data-day="${d}" title="${hol.has(d) ? 'Holiday: ' + escapeHtml(hol.get(d)) : fmtDate(d)}${canFix && d <= today ? ' — click to edit this day' : ''}">${Number(d.slice(8))}</th>`).join('')}
          <th rowspan="2">Total<br/>present</th><th rowspan="2">Working<br/>days</th><th rowspan="2">%</th></tr>
        <tr>${days.map((d) => `<th class="wk ${bwIsSunday(d) || hol.has(d) ? 'off' : ''}">${'SMTWTFS'[new Date(d + 'T00:00:00Z').getUTCDay()]}</th>`).join('')}</tr>
      </thead>
      <tbody>${rows.map((r) => `<tr class="${r.pct !== null && r.pct < 75 ? 'defaulter' : ''}">
        <td>${r.sr}</td><td>${escapeHtml(r.s.enrollment_no || '-')}</td><td class="name">${escapeHtml(fullName(r.s))}</td>
        ${days.map((d) => cell(r.s, d)).join('')}
        <td class="tot">${r.present}</td><td class="tot">${r.days}</td><td class="pct">${r.pct === null ? '-' : r.pct + '%'}</td></tr>`).join('')}
      </tbody>
      <tfoot><tr><td colspan="3" class="name">Present (out of ${data.students.length})</td>${dayTotals.map((t) => `<td>${t}</td>`).join('')}<td colspan="3"></td></tr></tfoot>
    </table>`;

    if (canFix) {
      wrap.querySelectorAll('td.fix').forEach((td) => td.addEventListener('click', (e) => { e.stopPropagation(); openCellMenu(td); }));
      wrap.querySelectorAll('th.day-edit').forEach((th) => th.addEventListener('click', (e) => { e.stopPropagation(); openDayMenu(th, hol); }));
    }
  }

  document.getElementById('bw-att-csv').addEventListener('click', () => exportRegisterCsv());
  document.getElementById('bw-att-print').addEventListener('click', () => printRegister());
  drawRegister();
}

// ---------- Editing the register (admins, managers, batch mentor) ----------
function closeAttMenu() { document.getElementById('att-menu')?.remove(); }
function showAttMenu(anchor, html) {
  closeAttMenu();
  const m = document.createElement('div');
  m.id = 'att-menu';
  m.className = 'att-menu';
  m.innerHTML = html;
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  m.style.top = `${r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
  setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { closeAttMenu(); document.removeEventListener('click', off); } }), 0);
  return m;
}

// Writes one student's status for a day: 'P' creates/updates a Present row, 'A' removes it.
async function setStudentAttendance(userId, date, code) {
  const existing = BW.lastRegister?.data.map[`${userId}|${date}`];
  if (code === 'A') {
    if (!existing) return null;
    return (await sb.from('attendance').delete().eq('attendance_id', existing.attendance_id)).error;
  }
  if (existing) {
    if (isPresentStatus(existing.status) && existing.status === 'Present') return null;
    return (await sb.from('attendance').update({ status: 'Present', remarks: 'Updated by admin' }).eq('attendance_id', existing.attendance_id)).error;
  }
  const row = { user_id: userId, attendance_date: date, status: 'Present', remarks: 'Marked by admin', marked_via: 'Manual', check_in: `${date}T04:30:00.000Z` };
  let res = await sb.from('attendance').insert(row);
  if (res.error && /marked_via/.test(res.error.message || '')) { delete row.marked_via; res = await sb.from('attendance').insert(row); }
  return res.error;
}

function openCellMenu(td) {
  const userId = td.dataset.u, date = td.dataset.d;
  const s = bwStudents().find((x) => x.user_id === userId);
  const cur = td.textContent.trim();
  const m = showAttMenu(td, `
    <div class="am-head"><strong>${escapeHtml(s ? fullName(s) : '')}</strong><small>${fmtDate(date)}</small></div>
    <button data-set="P" class="${cur === 'P' ? 'on' : ''}"><b class="c-P">P</b> Present</button>
    <button data-set="A" class="${cur === 'A' ? 'on' : ''}"><b class="c-A">A</b> Absent</button>`);
  m.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', async () => {
    const code = b.dataset.set;
    closeAttMenu();
    if (code === cur) return;
    td.classList.add('saving');
    const error = await setStudentAttendance(userId, date, code);
    if (error) { td.classList.remove('saving'); return showToast(error.message, 'error'); }
    logActivity(getStoredUser().user_id, `Set ${s ? fullName(s) : 'student'} ${code === 'P' ? 'Present' : 'Absent'} on ${date} (${bwBatch()?.batch_name || 'batch'})`);
    showToast(`${s ? fullName(s).split(' ')[0] : 'Student'} marked ${code === 'P' ? 'Present' : 'Absent'} for ${fmtDate(date)}.`, 'success');
    renderBwAttendance();
  }));
}

function openDayMenu(th, hol) {
  const date = th.dataset.day;
  const holidayTitle = hol.get(date);
  const sunday = bwIsSunday(date);
  const canHoliday = bwCan().manage;
  const m = showAttMenu(th, `
    <div class="am-head"><strong>${new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })}</strong>
      <small>${holidayTitle ? 'Holiday: ' + escapeHtml(holidayTitle) : sunday ? 'Sunday (weekly off)' : 'Working day'}</small></div>
    ${!holidayTitle && !sunday ? `<button data-day-act="all-P"><b class="c-P">P</b> Mark whole batch present</button>
      <button data-day-act="all-A"><b class="c-A">A</b> Mark whole batch absent</button>` : ''}
    ${canHoliday ? (holidayTitle
      ? `<button data-day-act="rename"><i class="fa-solid fa-pen"></i> Rename holiday</button><button data-day-act="remove" class="danger"><i class="fa-solid fa-trash"></i> Remove holiday</button>`
      : !sunday ? '<button data-day-act="holiday"><b class="c-H">H</b> Make this a holiday…</button>' : '') : ''}
    ${canHoliday && (!holidayTitle && !sunday) ? '<small class="am-note">Holidays apply to everyone in the company.</small>' : ''}`);
  m.querySelectorAll('[data-day-act]').forEach((b) => b.addEventListener('click', async () => {
    const act = b.dataset.dayAct;
    closeAttMenu();
    const me = getStoredUser();
    if (act === 'all-P' || act === 'all-A') {
      const code = act === 'all-P' ? 'P' : 'A';
      const students = bwStudents().filter((x) => x.user_id && (!x.start_date || date >= x.start_date) && (!x.end_date || date <= x.end_date));
      if (!confirm(`Mark all ${students.length} students ${code === 'P' ? 'Present' : 'Absent'} on ${fmtDate(date)}?`)) return;
      let failed = 0;
      for (const st of students) { if (await setStudentAttendance(st.user_id, date, code)) failed++; }
      logActivity(me.user_id, `Marked whole batch ${code === 'P' ? 'Present' : 'Absent'} on ${date} (${bwBatch()?.batch_name})`);
      showToast(failed ? `${failed} could not be saved.` : `Everyone marked ${code === 'P' ? 'Present' : 'Absent'} for ${fmtDate(date)}.`, failed ? 'error' : 'success');
    } else if (act === 'holiday' || act === 'rename') {
      const title = prompt(act === 'holiday' ? `Holiday name for ${fmtDate(date)}:` : 'New holiday name:', holidayTitle || '');
      if (!title || !title.trim()) return;
      const res = act === 'holiday'
        ? await sb.from('holidays').insert({ title: title.trim(), holiday_date: date })
        : await sb.from('holidays').update({ title: title.trim() }).eq('holiday_date', date);
      if (res.error) return showToast(res.error.message, 'error');
      logActivity(me.user_id, `${act === 'holiday' ? 'Added' : 'Renamed'} holiday "${title.trim()}" on ${date}`);
      showToast(act === 'holiday' ? `${fmtDate(date)} is now a holiday.` : 'Holiday renamed.', 'success');
    } else if (act === 'remove') {
      if (!confirm(`Remove the holiday "${holidayTitle}" on ${fmtDate(date)}? It becomes a normal working day for everyone.`)) return;
      const { error } = await sb.from('holidays').delete().eq('holiday_date', date);
      if (error) return showToast(error.message, 'error');
      logActivity(me.user_id, `Removed holiday "${holidayTitle}" on ${date}`);
      showToast('Holiday removed.', 'success');
    }
    renderBwAttendance();
  }));
}

function registerTitle() {
  const { from, to } = BW.lastRegister;
  const b = bwBatch();
  return BW.view === 'month'
    ? `${new Date(from + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`
    : `${fmtDate(from)} to ${fmtDate(to)}`;
}

function exportRegisterCsv() {
  if (!BW.lastRegister) return;
  const { data, rows, from, to } = BW.lastRegister;
  const b = bwBatch();
  const out = [[`Attendance register — ${b.batch_name}${b.batch_code ? ' (' + b.batch_code + ')' : ''} — ${registerTitle()}`], []];
  if (BW.view === 'summary') {
    out.push(['Sr No', 'Roll No', 'Student Name', 'Working Days', 'Present', 'Absent', 'Percentage']);
    rows.forEach((r) => out.push([r.sr, r.s.enrollment_no || '', fullName(r.s), r.days, r.present, r.absent, r.pct === null ? '' : r.pct]));
  } else {
    const days = bwDateRange(from, to);
    const wd = new Set(data.working);
    const hol = new Set(data.holidays.map((h) => h.holiday_date));
    out.push(['Sr No', 'Roll No', 'Student Name', ...days.map((d) => d.slice(8)), 'Total Present', 'Working Days', 'Percentage']);
    rows.forEach((r) => out.push([r.sr, r.s.enrollment_no || '', fullName(r.s), ...days.map((d) => {
      if (bwIsSunday(d) || hol.has(d)) return 'H';
      if (!wd.has(d) || (r.s.start_date && d < r.s.start_date) || (r.s.end_date && d > r.s.end_date)) return '';
      const a = data.map[`${r.s.user_id}|${d}`];
      return isPresentStatus(a?.status) ? 'P' : 'A';
    }), r.present, r.days, r.pct === null ? '' : r.pct]));
  }
  downloadTextFile(`attendance-${(b.batch_code || b.batch_name).replace(/[^a-z0-9]+/gi, '-')}-${BW.view === 'month' ? BW.month : 'summary'}.csv`, '﻿' + toCsv(out));
}

// Opens a print-ready A4 landscape register (college muster format) in a new tab.
function printRegister() {
  if (!BW.lastRegister) return;
  const b = bwBatch();
  const { data, rows } = BW.lastRegister;
  const staff = BW.staff.find((u) => u.user_id === b.mentor_id);
  const table = document.querySelector('#bw-register table')?.outerHTML || '';
  const below = rows.filter((r) => r.pct !== null && r.pct < 75);
  const w = window.open('', '_blank');
  if (!w) return showToast('Allow pop-ups to print the register.', 'error');
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Attendance register — ${escapeHtml(b.batch_name)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: 'Times New Roman', serif; color: #000; margin: 0; }
    .hd { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
    .hd h1 { font-size: 18px; margin: 0; letter-spacing: 1px; } .hd h2 { font-size: 14px; margin: 3px 0 0; font-weight: normal; }
    .meta { display: flex; flex-wrap: wrap; gap: 4px 28px; font-size: 12px; margin-bottom: 8px; } .meta b { font-weight: bold; }
    table { border-collapse: collapse; width: 100%; font-size: 10px; } th, td { border: 1px solid #000; padding: 2px 3px; text-align: center; }
    th { background: #eee; } td.name, th.name { text-align: left; white-space: nowrap; }
    .c-A { font-weight: bold; } .c-S, .c-H, th.off { background: #ddd; } tr.defaulter td.pct { font-weight: bold; text-decoration: underline; }
    .foot { margin-top: 10px; font-size: 11px; } .sign { display: flex; justify-content: space-between; margin-top: 46px; font-size: 12px; } .sign div { border-top: 1px solid #000; padding-top: 3px; width: 26%; text-align: center; }
  </style></head><body>
  <div class="hd"><h1>ATTENDANCE REGISTER</h1><h2>${escapeHtml(b.program || b.batch_name)}</h2></div>
  <div class="meta"><span><b>Batch:</b> ${escapeHtml(b.batch_name)}${b.batch_code ? ' (' + escapeHtml(b.batch_code) + ')' : ''}</span>
    <span><b>Period:</b> ${escapeHtml(registerTitle())}</span><span><b>Batch duration:</b> ${b.start_date ? fmtDate(b.start_date) : '—'} to ${b.end_date ? fmtDate(b.end_date) : '—'}</span>
    <span><b>Mentor:</b> ${escapeHtml(staff?.user_name || '—')}</span><span><b>Students:</b> ${data.students.length}</span><span><b>Working days:</b> ${data.working.length}</span></div>
  ${table}
  <div class="foot">P = Present, A = Absent, H = Holiday / Sunday.
    Students below 75% attendance: <b>${below.length ? below.map((r) => escapeHtml((r.s.enrollment_no ? r.s.enrollment_no + ' ' : '') + fullName(r.s)) + ' (' + r.pct + '%)').join(', ') : 'None'}</b>.</div>
  <div class="sign"><div>Mentor / Class teacher</div><div>Coordinator</div><div>Head of Department</div></div>
  <script>window.onload = () => setTimeout(() => window.print(), 300);<\/script></body></html>`);
  w.document.close();
}

// ---------------- Assignments & quizzes ----------------
async function renderBwLearning() {
  const b = bwBatch();
  const students = bwStudents().filter((s) => s.user_id);
  const ids = students.map((s) => s.user_id);
  const { data: all, error } = await sb.from('assignments').select('*').order('created_at', { ascending: false });
  if (error) {
    document.getElementById('bw-body').innerHTML = '<div class="glass-card p-3 text-secondary">Assignments need the learning SQL patch (supabase/patch_batches_assignments_qr.sql).</div>';
    return;
  }
  const related = (all || []).filter((a) => a.batch_id === b.batch_id || a.audience === 'All Interns' || a.audience === 'Everyone');
  const aIds = related.map((a) => a.assignment_id);
  const { data: subs } = aIds.length && ids.length
    ? await sb.from('assignment_submissions').select('assignment_id, user_id, score, max_score, status, answers, submitted_at').in('assignment_id', aIds).in('user_id', ids)
    : { data: [] };
  const done = (subs || []).filter((s) => { const a = related.find((x) => x.assignment_id === s.assignment_id); return !(a && a.type === 'Quiz' && !s.answers); });
  const byKey = {};
  done.forEach((s) => (byKey[`${s.assignment_id}|${s.user_id}`] = s));
  // Make sure the shared assignment screens can open these.
  related.forEach((a) => { if (typeof ASG_CACHE !== 'undefined' && !ASG_CACHE.find((x) => x.assignment_id === a.assignment_id)) ASG_CACHE.push(a); });

  const rowsHtml = related.map((a) => {
    const mine = done.filter((s) => s.assignment_id === a.assignment_id);
    const graded = mine.filter((s) => s.score != null);
    const toGrade = mine.filter((s) => s.score == null).length;
    const avg = graded.length ? Math.round((graded.reduce((t, s) => t + (s.max_score ? s.score / s.max_score : 0), 0) / graded.length) * 100) : null;
    const pct = students.length ? Math.round((mine.length / students.length) * 100) : 0;
    const overdue = a.due_date && new Date(a.due_date) < new Date();
    return `<tr data-bwl-open="${a.assignment_id}" class="clickable">
      <td><div class="person-cell"><div class="ha-icon ${a.type === 'Quiz' ? 'quiz' : ''}"><i class="fa-solid ${a.type === 'Quiz' ? 'fa-circle-question' : 'fa-file-pen'}"></i></div>
        <div><div class="p-name">${escapeHtml(a.title)}</div><div class="p-sub">${escapeHtml(a.type)} · ${a.batch_id === b.batch_id ? 'This batch' : escapeHtml(a.audience)}</div></div></div></td>
      <td>${a.due_date ? `<span class="${overdue ? 'text-danger' : ''}">${fmtDateTime(a.due_date)}</span>` : '—'}</td>
      <td style="min-width:140px;"><div class="d-flex align-items-center gap-2"><div class="mini-progress" style="flex:1;"><span style="width:${pct}%"></span></div><small>${mine.length}/${students.length}</small></div></td>
      <td>${toGrade ? `<span class="badge-soft warning">${toGrade} to grade</span>` : graded.length ? '<span class="badge-soft success">Done</span>' : '—'}</td>
      <td>${avg === null ? '—' : avg + '%'}</td>
      <td><span class="badge-soft ${a.status === 'Published' ? 'success' : 'info'}">${escapeHtml(a.status)}</span></td>
    </tr>`;
  }).join('');

  // Marks sheet
  const scored = related.filter((a) => a.status !== 'Draft');
  const sheetRows = students.map((s, i) => {
    let got = 0, max = 0;
    const cells = scored.map((a) => {
      const sub = byKey[`${a.assignment_id}|${s.user_id}`];
      const m = Number(a.total_marks) || Number(sub?.max_score) || 0;
      max += m;
      if (!sub) return `<td class="c-A" title="Not submitted">—</td>`;
      if (sub.score == null) return `<td class="pend" title="Submitted, not graded">✓</td>`;
      got += Number(sub.score) || 0;
      return `<td>${sub.score}</td>`;
    }).join('');
    const pct = max ? Math.round((got / max) * 100) : null;
    return { html: `<tr><td>${i + 1}</td><td>${escapeHtml(s.enrollment_no || '-')}</td><td class="name">${escapeHtml(fullName(s))}</td>${cells}<td class="tot">${got}/${max}</td><td class="pct">${pct === null ? '-' : pct + '%'}</td></tr>`, s, got, max, pct };
  });
  BW.lastMarks = { scored, sheetRows, byKey, students };

  document.getElementById('bw-body').innerHTML = `
    <div class="filter-bar">
      <strong style="font-size:0.9rem;">${related.length} assignment${related.length === 1 ? '' : 's'} & quiz${related.length === 1 ? '' : 'zes'} for this batch</strong>
      <span class="ms-auto"></span>
      <button class="btn-sm-ghost" id="bwl-quiz"><i class="fa-solid fa-circle-question"></i> New quiz</button>
      <button class="btn-sm-gradient" id="bwl-new"><i class="fa-solid fa-plus"></i> New assignment</button>
    </div>
    <div class="tm-table-wrap mb-4">
      <table class="tm-table">
        <thead><tr><th>Title</th><th>Due</th><th>Submitted</th><th>Grading</th><th>Average</th><th>Status</th></tr></thead>
        <tbody>${rowsHtml || '<tr class="tm-empty-row"><td colspan="6">Nothing yet. Create an assignment or upload a quiz for this batch.</td></tr>'}</tbody>
      </table>
    </div>

    ${scored.length && students.length ? `
    <div class="hc-head"><h3><i class="fa-solid fa-table"></i> Marks sheet</h3>
      <div class="d-flex gap-2"><button class="btn-sm-ghost" id="bwl-csv"><i class="fa-solid fa-file-csv"></i> Excel/CSV</button></div></div>
    <div class="register-wrap">
      <table class="register marks">
        <thead><tr><th>Sr.</th><th>Roll No.</th><th class="name">Student name</th>${scored.map((a) => `<th title="${escapeHtml(a.title)}"><div class="mk-h">${escapeHtml(a.title.length > 18 ? a.title.slice(0, 17) + '…' : a.title)}</div><small>${a.type === 'Quiz' ? 'Quiz' : 'Asg'} /${Number(a.total_marks) || 0}</small></th>`).join('')}<th>Total</th><th>%</th></tr></thead>
        <tbody>${sheetRows.map((r) => r.html).join('')}</tbody>
      </table>
    </div>
    <p class="register-legend">— not submitted · ✓ submitted, waiting for grading</p>` : ''}`;

  document.querySelectorAll('[data-bwl-open]').forEach((tr) => tr.addEventListener('click', () => openAssignmentManager(tr.dataset.bwlOpen)));
  const newAsg = (type) => {
    if (typeof ASG_BATCHES !== 'undefined') ASG_BATCHES = BATCH_CACHE;
    openAssignmentEditor(null, type);
    const aud = document.getElementById('ae-audience');
    if (aud) { aud.value = 'Batch'; aud.dispatchEvent(new Event('change')); }
    const sel = document.getElementById('ae-batch');
    if (sel) sel.value = b.batch_id;
  };
  if (!bwCan().manage) { document.getElementById('bwl-new').remove(); document.getElementById('bwl-quiz').remove(); }
  document.getElementById('bwl-new')?.addEventListener('click', () => newAsg('Assignment'));
  document.getElementById('bwl-quiz')?.addEventListener('click', () => newAsg('Quiz'));
  document.getElementById('bwl-csv')?.addEventListener('click', () => {
    const out = [[`Marks sheet — ${b.batch_name}`], [], ['Sr No', 'Roll No', 'Student Name', ...scored.map((a) => `${a.title} (/${Number(a.total_marks) || 0})`), 'Total', 'Max', 'Percentage']];
    sheetRows.forEach((r, i) => out.push([i + 1, r.s.enrollment_no || '', fullName(r.s), ...scored.map((a) => {
      const sub = byKey[`${a.assignment_id}|${r.s.user_id}`];
      return !sub ? 'NS' : sub.score == null ? 'Pending' : sub.score;
    }), r.got, r.max, r.pct === null ? '' : r.pct]));
    downloadTextFile(`marks-${(b.batch_code || b.batch_name).replace(/[^a-z0-9]+/gi, '-')}.csv`, '﻿' + toCsv(out));
  });
}

// ===========================================
// Add ONE student (login + intern profile)
// ===========================================
async function openAddStudent(presetBatchId, onDone) {
  const batches = BATCH_CACHE || [];
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-add-student" style="z-index:1600;">
      <div class="tm-modal wide" style="max-width:760px;">
        <div class="tm-modal-head"><div><h3><i class="fa-solid fa-user-plus"></i> Add student</h3><p class="mb-0" style="font-size:0.82rem;">Creates the student's login and intern profile in one step.</p></div>
          <button class="tm-modal-close" data-close-modal="modal-add-student">&times;</button></div>
        <div id="as-form">
          <div class="field-row">
            <div class="field"><label>First name *</label><input class="form-control-glass" style="padding-left:1rem;" id="as-first" /></div>
            <div class="field"><label>Middle name</label><input class="form-control-glass" style="padding-left:1rem;" id="as-middle" /></div>
            <div class="field"><label>Last name</label><input class="form-control-glass" style="padding-left:1rem;" id="as-last" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label>Email (login) *</label><input type="email" class="form-control-glass" style="padding-left:1rem;" id="as-email" placeholder="student@example.com" /></div>
            <div class="field"><label>Phone</label><input class="form-control-glass" style="padding-left:1rem;" id="as-phone" inputmode="tel" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label>Gender</label><select class="form-control-glass" id="as-gender"><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></select></div>
            <div class="field"><label>Date of birth</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="as-dob" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label>Batch</label><select class="form-control-glass" id="as-batch"><option value="">No batch</option>
              ${batches.map((b) => `<option value="${b.batch_id}" ${b.batch_id === presetBatchId ? 'selected' : ''}>${escapeHtml(b.batch_name)}</option>`).join('')}</select></div>
            <div class="field"><label>Roll / enrollment no.</label><input class="form-control-glass" style="padding-left:1rem;" id="as-enroll" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label>College</label><input class="form-control-glass" style="padding-left:1rem;" id="as-college" /></div>
            <div class="field"><label>Mentor</label><select class="form-control-glass" id="as-mentor"><option value="">Same as batch / none</option>
              ${(INT_MENTORS || []).map((m) => `<option value="${m.employee_id}">${escapeHtml(fullName(m))}</option>`).join('')}</select></div>
          </div>
          <div class="field-row">
            <div class="field"><label>Start date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="as-start" /></div>
            <div class="field"><label>End date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="as-end" /></div>
            <div class="field"><label>Duration</label><input class="form-control-glass" style="padding-left:1rem;" id="as-duration" placeholder="e.g. 6 months" /></div>
          </div>
          <div class="field"><label>Password</label>
            <div class="d-flex gap-2"><input class="form-control-glass" style="padding-left:1rem;flex:1;" id="as-pass" placeholder="Leave empty to generate one" />
              <button class="btn-sm-ghost" type="button" id="as-gen"><i class="fa-solid fa-wand-magic-sparkles"></i> Generate</button></div></div>
          <div class="tm-modal-actions">
            <button class="btn-sm-ghost" data-close-modal="modal-add-student">Cancel</button>
            <button class="btn-sm-gradient" id="as-save"><i class="fa-solid fa-check"></i> Add student</button>
          </div>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-add-student')?.remove();
  document.getElementById('modal-root').appendChild(wrap.firstElementChild);

  // Prefill dates and mentor from the batch
  const fillFromBatch = () => {
    const b = batches.find((x) => x.batch_id === document.getElementById('as-batch').value);
    if (!b) return;
    if (!document.getElementById('as-start').value && b.start_date) document.getElementById('as-start').value = b.start_date;
    if (!document.getElementById('as-end').value && b.end_date) document.getElementById('as-end').value = b.end_date;
    const emp = (INT_MENTORS || []).find((m) => m.user_id === b.mentor_id);
    if (emp) document.getElementById('as-mentor').value = emp.employee_id;
  };
  fillFromBatch();
  document.getElementById('as-batch').addEventListener('change', fillFromBatch);
  document.getElementById('as-gen').addEventListener('click', () => (document.getElementById('as-pass').value = randomPassword(8)));
  document.getElementById('as-first').focus();

  document.getElementById('as-save').addEventListener('click', async () => {
    const v = (id) => document.getElementById(id).value.trim();
    const first = v('as-first');
    const email = v('as-email').toLowerCase();
    if (!first) return showToast('First name is required.', 'error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast('Enter a valid email — it is the student\'s login.', 'error');
    const btn = document.getElementById('as-save');
    btn.disabled = true;
    try {
      const { data: exists } = await sb.from('users').select('user_id').eq('user_email', email).limit(1);
      if (exists && exists.length) throw new Error('An account with this email already exists. Use "Add existing" to put them in a batch.');
      const password = v('as-pass') || randomPassword(8);
      const name = [first, v('as-middle'), v('as-last')].filter(Boolean).join(' ');
      const { data: user, error: uErr } = await sb.from('users').insert({ user_name: name, user_email: email, user_password: password, role: 'Intern', status: 'Active' }).select('user_id').single();
      if (uErr) throw uErr;
      const row = {
        user_id: user.user_id, first_name: first, middle_name: v('as-middle') || null, last_name: v('as-last') || null, email,
        phone: v('as-phone') || null, gender: v('as-gender') || null, dob: v('as-dob') || null, college: v('as-college') || null,
        mentor: v('as-mentor') || null, start_date: v('as-start') || null, end_date: v('as-end') || null, duration: v('as-duration') || null,
        status: 'Active', batch_id: v('as-batch') || null, enrollment_no: v('as-enroll') || null,
      };
      let res = await sb.from('interns').insert(row);
      if (res.error && /batch_id|enrollment_no/.test(res.error.message || '')) {
        const { batch_id, enrollment_no, ...rest } = row;
        res = await sb.from('interns').insert(rest);
      }
      if (res.error) throw new Error('Login created but profile failed: ' + res.error.message);
      await logActivity(getStoredUser().user_id, `Added student ${name}`);
      notifyUsers([user.user_id], 'Welcome to TaskMaster', 'Your student account is ready. Check Assignments for your work.', 'page-assignments');

      document.getElementById('as-form').innerHTML = `
        <div class="import-done">
          <div class="done-badge"><i class="fa-solid fa-check"></i></div>
          <h3>${escapeHtml(name)} added</h3>
          <p>Share these login details with the student:</p>
          <div class="cred-box"><div><small>Email</small><strong>${escapeHtml(email)}</strong></div><div><small>Password</small><strong>${escapeHtml(password)}</strong></div>
            <button class="btn-sm-ghost" id="as-copy"><i class="fa-regular fa-copy"></i> Copy</button></div>
          <div class="d-flex gap-2 justify-content-center mt-3">
            <button class="btn-sm-ghost" id="as-another"><i class="fa-solid fa-user-plus"></i> Add another</button>
            <button class="btn-sm-gradient" data-close-modal="modal-add-student">Done</button>
          </div>
        </div>`;
      document.getElementById('as-copy').addEventListener('click', () => {
        navigator.clipboard?.writeText(`TaskMaster login\nEmail: ${email}\nPassword: ${password}\n${qrAppBaseUrl()}index.html`).then(() => showToast('Copied.', 'success'));
      });
      document.getElementById('as-another').addEventListener('click', () => openAddStudent(row.batch_id, onDone));
      await loadInterns();
      if (typeof onDone === 'function') onDone();
      else if (BW.batchId && document.getElementById('int-panel-batch')?.classList.contains('active')) openBatchWorkspace(BW.batchId, BW.tab === 'overview' ? 'students' : BW.tab);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Could not add student.', 'error');
      btn.disabled = false;
    }
  });
}


// ===========================================
// "My Batches" page — for staff who mentor a batch but aren't managers.
// Same workspace, without add/remove/edit-batch/assign-mentor rights.
// ===========================================
function renderMyBatchesSection() {
  return `
    <div class="module-head">
      <div>
        <span class="section-kicker">Learning</span>
        <h2>My Batches</h2>
        <p>Batches you mentor: details, students, QR attendance register, and assignments to grade.</p>
      </div>
    </div>
    <div class="tm-tab-panel active" id="mb-list"><div class="batch-grid" id="mb-grid"><div class="text-secondary p-3">Loading…</div></div></div>`;
}

async function loadMentorData(profile) {
  const batches = await fetchMentoredBatches(profile.user_id);
  if (typeof currentProfile !== 'undefined' && currentProfile) currentProfile.mentorOf = batches;
  BATCH_CACHE = batches;
  const ids = batches.map((b) => b.batch_id);
  const [{ data: interns }, { data: emps }] = await Promise.all([
    ids.length ? sb.from('interns').select('*').in('batch_id', ids) : { data: [] },
    sb.from('employees').select('employee_id, user_id, first_name, last_name'),
  ]);
  INT_CACHE = interns || [];
  INT_MENTORS = emps || [];
  await fetchStaffUsers().catch(() => {});
}

async function initMyBatches(profile) {
  await loadMentorData(profile);
  const grid = document.getElementById('mb-grid');
  if (!BATCH_CACHE.length) {
    grid.innerHTML = '<div class="empty-state glass-card"><div class="icon-badge"><i class="fa-solid fa-chalkboard-user"></i></div><h3>No batches yet</h3><p class="mt-1">When a manager makes you a mentor, the batch appears here.</p></div>';
    return;
  }
  grid.innerHTML = BATCH_CACHE.map((b) => batchCardHtml(b)).join('');
  wireBatchCards(grid, openBatchWorkspace);
}

async function openMyBatch(batchId) {
  if (!(BATCH_CACHE || []).find((b) => b.batch_id === batchId)) await loadMentorData(getStoredUser());
  openBatchWorkspace(batchId, 'overview');
}
