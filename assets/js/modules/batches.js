// ===========================================
// Intern batches + bulk student import
// Lives inside the "Interns & Batches" page (interns.js renders the shell).
// ===========================================

const BATCH_STATUSES = ['Upcoming', 'Active', 'Completed', 'Archived'];

// Short label for the coloured batch tile: "WD-JAN27" → "WD", "Data Analytics" → "DA".
function batchInitials(b) {
  const code = String(b.batch_code || '').split(/[^A-Za-z0-9]+/).filter(Boolean)[0];
  if (code) return code.slice(0, 3).toUpperCase();
  return String(b.batch_name || 'B').split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'B';
}

function batchMembers(batchId) {
  return (INT_CACHE || []).filter((i) => i.batch_id === batchId);
}

function mentorUserName(userId) {
  const m = (INT_MENTORS || []).find((x) => x.user_id === userId);
  return m ? fullName(m) : '';
}

function renderBatchGrid() {
  const grid = document.getElementById('batch-grid');
  if (!grid) return;
  const q = (document.getElementById('batch-filter-search')?.value || '').toLowerCase();
  const st = document.getElementById('batch-filter-status')?.value || '';
  const rows = (BATCH_CACHE || []).filter((b) => {
    if (st && b.status !== st) return false;
    if (q && ![b.batch_name, b.batch_code, b.program, b.description].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
  const tc = document.getElementById('batch-tab-count');
  if (tc) tc.textContent = (BATCH_CACHE || []).length;
  const cnt = document.getElementById('batch-filter-count');
  if (cnt) cnt.textContent = `${rows.length} batch${rows.length === 1 ? '' : 'es'}`;

  if (!rows.length) {
    grid.innerHTML = `<div class="empty-state glass-card">
      <div class="icon-badge"><i class="fa-solid fa-layer-group"></i></div>
      <h3>${(BATCH_CACHE || []).length ? 'No batches match' : 'Create your first batch'}</h3>
      <p class="mt-1">Group interns by course, semester or intake — then share assignments and run QR attendance per batch.</p>
      <button class="btn-gradient mt-3" data-batch-new><i class="fa-solid fa-plus"></i> New batch</button>
    </div>`;
    grid.querySelector('[data-batch-new]')?.addEventListener('click', () => openBatchEditor(null));
    return;
  }

  grid.innerHTML = rows.map((b) => {
    const members = batchMembers(b.batch_id);
    const active = members.filter((m) => m.status === 'Active').length;
    const cap = Number(b.capacity) || 0;
    const pct = cap ? Math.min(100, Math.round((members.length / cap) * 100)) : 0;
    const statusCls = b.status === 'Active' ? 'success' : b.status === 'Upcoming' ? 'info' : b.status === 'Completed' ? 'warning' : 'danger';
    const initials = members.slice(0, 4).map((m) => avatarHtml(fullName(m), m.photo_url, 28)).join('');
    return `
      <div class="glass-card batch-card" data-batch-open="${b.batch_id}">
        <div class="batch-card-top">
          <div class="batch-badge">${escapeHtml(batchInitials(b))}</div>
          <span class="badge-soft ${statusCls}">${escapeHtml(b.status || 'Active')}</span>
        </div>
        <h3 class="batch-name">${escapeHtml(b.batch_name)}</h3>
        <p class="batch-prog">${escapeHtml(b.program || b.description || 'No program set')}</p>
        <div class="batch-meta">
          <span><i class="fa-regular fa-calendar"></i> ${b.start_date ? fmtDate(b.start_date) : 'No start'} → ${b.end_date ? fmtDate(b.end_date) : '…'}</span>
          ${b.mentor_id ? `<span><i class="fa-solid fa-chalkboard-user"></i> ${escapeHtml(mentorUserName(b.mentor_id) || 'Mentor')}</span>` : ''}
        </div>
        <div class="batch-foot">
          <div class="avatar-stack">${initials}${members.length > 4 ? `<span class="more">+${members.length - 4}</span>` : ''}</div>
          <div class="batch-count"><strong>${members.length}</strong>${cap ? ` / ${cap}` : ''} students<small>${active} active</small></div>
        </div>
        ${cap ? `<div class="mini-progress" style="width:100%;margin-top:0.6rem;"><span style="width:${pct}%"></span></div>` : ''}
      </div>`;
  }).join('');

<<<<<<< HEAD
  grid.querySelectorAll('[data-batch-open]').forEach((c) => c.addEventListener('click', () => openBatchWorkspace(c.dataset.batchOpen)));
=======
<<<<<<< HEAD
  grid.querySelectorAll('[data-batch-open]').forEach((c) => c.addEventListener('click', () => openBatchWorkspace(c.dataset.batchOpen)));
=======
  grid.querySelectorAll('[data-batch-open]').forEach((c) => c.addEventListener('click', () => openBatchDetail(c.dataset.batchOpen)));
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
}

// ---------- Create / edit ----------
function openBatchEditor(batchId, onSaved) {
  const b = (BATCH_CACHE || []).find((x) => x.batch_id === batchId) || { status: 'Active' };
  const isEdit = !!b.batch_id;
  const mentorOpts = (INT_MENTORS || []).filter((m) => m.user_id)
    .map((m) => `<option value="${m.user_id}" ${m.user_id === b.mentor_id ? 'selected' : ''}>${escapeHtml(fullName(m))}</option>`).join('');

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-batch-edit" style="z-index:1600;">
      <div class="tm-modal">
        <div class="tm-modal-head"><h3>${isEdit ? 'Edit batch' : 'New batch'}</h3><button class="tm-modal-close" data-close-modal="modal-batch-edit">&times;</button></div>
        <div class="field-row">
          <div class="field"><label>Batch name *</label><input class="form-control-glass" style="padding-left:1rem;" id="be-name" value="${escapeHtml(b.batch_name || '')}" placeholder="e.g. Web Dev — Jan 2027" /></div>
          <div class="field"><label>Batch code</label><input class="form-control-glass" style="padding-left:1rem;" id="be-code" value="${escapeHtml(b.batch_code || '')}" placeholder="e.g. WD-JAN27" /></div>
        </div>
        <div class="field"><label>Program / course</label><input class="form-control-glass" style="padding-left:1rem;" id="be-program" value="${escapeHtml(b.program || '')}" placeholder="e.g. Full-stack web development" /></div>
        <div class="field-row">
          <div class="field"><label>Start date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="be-start" value="${b.start_date || ''}" /></div>
          <div class="field"><label>End date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="be-end" value="${b.end_date || ''}" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Mentor</label><select class="form-control-glass" id="be-mentor"><option value="">None</option>${mentorOpts}</select></div>
          <div class="field"><label>Capacity</label><input type="number" min="0" class="form-control-glass" style="padding-left:1rem;" id="be-cap" value="${b.capacity ?? ''}" placeholder="Optional" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Status</label><select class="form-control-glass" id="be-status">${BATCH_STATUSES.map((s) => `<option ${b.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <div class="field"><label>Department</label><select class="form-control-glass" id="be-dept"><option value="">—</option></select></div>
        </div>
        <div class="field"><label>Description</label><textarea class="form-control-glass" id="be-desc" placeholder="Timings, classroom, notes…">${escapeHtml(b.description || '')}</textarea></div>
        <div class="tm-modal-actions">
          ${isEdit ? '<button class="btn-sm-ghost text-danger me-auto" id="be-delete"><i class="fa-solid fa-trash"></i> Delete</button>' : ''}
          <button class="btn-sm-ghost" data-close-modal="modal-batch-edit">Cancel</button>
          <button class="btn-sm-gradient" id="be-save"><i class="fa-solid fa-check"></i> ${isEdit ? 'Save' : 'Create batch'}</button>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-batch-edit')?.remove();
  document.getElementById('modal-root').appendChild(wrap.firstElementChild);

  fetchDepartments().then((ds) => {
    const sel = document.getElementById('be-dept');
    if (!sel) return;
    sel.innerHTML = '<option value="">—</option>' + ds.map((d) => `<option value="${d.department_id}" ${d.department_id === b.department_id ? 'selected' : ''}>${escapeHtml(d.department_name)}</option>`).join('');
  }).catch(() => {});

  document.getElementById('be-delete')?.addEventListener('click', async () => {
    const n = batchMembers(b.batch_id).length;
    if (!confirm(`Delete batch "${b.batch_name}"?${n ? ` Its ${n} student(s) stay registered but will have no batch.` : ''}`)) return;
    const { error } = await sb.from('intern_batches').delete().eq('batch_id', b.batch_id);
    if (error) return showToast(error.message, 'error');
    showToast('Batch deleted.', 'success');
    document.getElementById('modal-batch-edit')?.remove();
<<<<<<< HEAD
    await loadInterns();
    switchInternTab('batches');
=======
<<<<<<< HEAD
    await loadInterns();
    switchInternTab('batches');
=======
    closeModal('modal-batch-detail');
    loadInterns();
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
  });

  document.getElementById('be-save').addEventListener('click', async () => {
    const profile = getStoredUser();
    const name = document.getElementById('be-name').value.trim();
    if (!name) return showToast('Batch name is required.', 'error');
    const payload = {
      batch_name: name,
      batch_code: document.getElementById('be-code').value.trim() || null,
      program: document.getElementById('be-program').value.trim() || null,
      start_date: document.getElementById('be-start').value || null,
      end_date: document.getElementById('be-end').value || null,
      mentor_id: document.getElementById('be-mentor').value || null,
      capacity: document.getElementById('be-cap').value ? Number(document.getElementById('be-cap').value) : null,
      status: document.getElementById('be-status').value,
      department_id: document.getElementById('be-dept').value || null,
      description: document.getElementById('be-desc').value.trim() || null,
    };
    const btn = document.getElementById('be-save');
    btn.disabled = true;
    const res = isEdit
      ? await sb.from('intern_batches').update(payload).eq('batch_id', b.batch_id).select().single()
      : await sb.from('intern_batches').insert({ ...payload, created_by: profile.user_id }).select().single();
    btn.disabled = false;
    if (res.error) {
      const msg = /intern_batches/.test(res.error.message || '') ? 'Batches table is missing — run supabase/patch_batches_assignments_qr.sql.' : res.error.message;
      return showToast(/duplicate/i.test(msg) ? 'That batch code is already used.' : msg, 'error');
    }
    await logActivity(profile.user_id, `${isEdit ? 'Updated' : 'Created'} batch "${name}"`);
    showToast(isEdit ? 'Batch saved.' : 'Batch created.', 'success');
    document.getElementById('modal-batch-edit')?.remove();
    await loadInterns();
    if (typeof onSaved === 'function') onSaved(res.data);
    else if (isEdit) openBatchDetail(b.batch_id);
  });
}

<<<<<<< HEAD
=======
<<<<<<< HEAD
=======
// ---------- Batch detail: members, add/remove, export ----------
function openBatchDetail(batchId) {
  const b = (BATCH_CACHE || []).find((x) => x.batch_id === batchId);
  if (!b) return;
  const members = batchMembers(batchId);

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-batch-detail">
      <div class="tm-modal wide" style="max-width:900px;">
        <div class="tm-modal-head">
          <div>
            <h3>${escapeHtml(b.batch_name)} ${b.batch_code ? `<span class="chip-mini">${escapeHtml(b.batch_code)}</span>` : ''}</h3>
            <p class="mb-0" style="font-size:0.82rem;">${escapeHtml(b.program || '')}${b.program ? ' · ' : ''}${b.start_date ? fmtDate(b.start_date) : '—'} → ${b.end_date ? fmtDate(b.end_date) : '—'}${b.mentor_id ? ' · Mentor ' + escapeHtml(mentorUserName(b.mentor_id)) : ''}</p>
          </div>
          <button class="tm-modal-close" data-close-modal="modal-batch-detail">&times;</button>
        </div>

        <div class="bento-grid mb-3" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));">
          <div class="glass-card mini-stat"><div class="stat-value">${members.length}${b.capacity ? `<small>/${b.capacity}</small>` : ''}</div><div class="stat-label">Students</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${members.filter((m) => m.status === 'Active').length}</div><div class="stat-label">Active</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${members.filter((m) => m.status === 'Completed').length}</div><div class="stat-label">Completed</div></div>
          <div class="glass-card mini-stat"><div class="stat-value" style="font-size:1rem;"><span class="badge-soft ${b.status === 'Active' ? 'success' : 'info'}">${escapeHtml(b.status)}</span></div><div class="stat-label">Status</div></div>
        </div>
        ${b.description ? `<p class="mb-3" style="white-space:pre-wrap;">${escapeHtml(b.description)}</p>` : ''}

        <div class="d-flex gap-2 flex-wrap mb-2">
          <input class="form-control-tm" id="bd-search" placeholder="Search students…" style="flex:1;min-width:160px;" />
          <button class="btn-sm-ghost" id="bd-add"><i class="fa-solid fa-user-plus"></i> Add existing interns</button>
          <button class="btn-sm-ghost" id="bd-import"><i class="fa-solid fa-file-import"></i> Import students</button>
        </div>

        <div class="tm-table-wrap" style="max-height:380px;overflow:auto;">
          <table class="tm-table">
            <thead><tr><th>Student</th><th>Enrollment</th><th>College</th><th>Phone</th><th>Status</th><th></th></tr></thead>
            <tbody id="bd-body"></tbody>
          </table>
        </div>

        <div class="tm-modal-actions">
          <button class="btn-sm-ghost me-auto" id="bd-export"><i class="fa-solid fa-download"></i> Export list</button>
          <button class="btn-sm-ghost" id="bd-assign"><i class="fa-solid fa-book-open-reader"></i> New assignment</button>
          <button class="btn-sm-ghost" id="bd-edit"><i class="fa-solid fa-pen"></i> Edit batch</button>
          <button class="btn-sm-ghost" data-close-modal="modal-batch-detail">Close</button>
        </div>
      </div>
    </div>`;

  const draw = () => {
    const q = (document.getElementById('bd-search').value || '').toLowerCase();
    const rows = members.filter((m) => !q || [fullName(m), m.email, m.enrollment_no, m.college].join(' ').toLowerCase().includes(q));
    document.getElementById('bd-body').innerHTML = rows.length ? rows.map((m) => `
      <tr>
        <td><div class="person-cell">${avatarHtml(fullName(m), m.photo_url)}<div><div class="p-name">${escapeHtml(fullName(m))}</div><div class="p-sub">${escapeHtml(m.email || '')}</div></div></div></td>
        <td>${escapeHtml(m.enrollment_no || '-')}</td>
        <td>${escapeHtml(m.college || '-')}</td>
        <td>${escapeHtml(m.phone || '-')}</td>
        <td><span class="badge-soft ${statusBadgeClass(m.status)}">${escapeHtml(m.status || '-')}</span></td>
        <td><button class="icon-btn-sm danger" data-bd-remove="${m.intern_id}" title="Remove from batch"><i class="fa-solid fa-user-minus"></i></button></td>
      </tr>`).join('') : `<tr class="tm-empty-row"><td colspan="6">${members.length ? 'No match.' : 'No students yet — add existing interns or import a list.'}</td></tr>`;
    document.querySelectorAll('[data-bd-remove]').forEach((btn) => btn.addEventListener('click', async () => {
      const m = members.find((x) => x.intern_id === btn.dataset.bdRemove);
      if (!confirm(`Remove ${fullName(m)} from this batch?`)) return;
      const { error } = await sb.from('interns').update({ batch_id: null }).eq('intern_id', m.intern_id);
      if (error) return showToast(error.message, 'error');
      showToast('Removed from batch.', 'success');
      await loadInterns();
      openBatchDetail(batchId);
    }));
  };
  draw();
  document.getElementById('bd-search').addEventListener('input', draw);
  document.getElementById('bd-edit').addEventListener('click', () => openBatchEditor(batchId));
  document.getElementById('bd-import').addEventListener('click', () => openBulkImport(batchId));
  document.getElementById('bd-add').addEventListener('click', () => openAddToBatch(batchId));
  document.getElementById('bd-assign').addEventListener('click', () => {
    closeModal('modal-batch-detail');
    if (typeof navigateTo === 'function') navigateTo('page-assignments');
    if (typeof openAssignmentEditor === 'function') {
      openAssignmentEditor(null, 'Assignment');
      const sel = document.getElementById('ae-batch');
      if (sel) sel.value = batchId;
    }
  });
  document.getElementById('bd-export').addEventListener('click', () => {
    const rows = [['First Name', 'Middle Name', 'Last Name', 'Email', 'Phone', 'Enrollment No', 'College', 'Status', 'Start Date', 'End Date']];
    members.forEach((m) => rows.push([m.first_name, m.middle_name, m.last_name, m.email, m.phone, m.enrollment_no, m.college, m.status, m.start_date, m.end_date]));
    downloadTextFile(`${(b.batch_code || b.batch_name).replace(/[^a-z0-9]+/gi, '-')}-students.csv`, '﻿' + toCsv(rows));
  });
}

>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
function openAddToBatch(batchId) {
  const b = (BATCH_CACHE || []).find((x) => x.batch_id === batchId);
  const pool = (INT_CACHE || []).filter((i) => i.batch_id !== batchId);
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-batch-add" style="z-index:1600;">
      <div class="tm-modal">
        <div class="tm-modal-head"><h3>Add to ${escapeHtml(b.batch_name)}</h3><button class="tm-modal-close" data-close-modal="modal-batch-add">&times;</button></div>
        <div class="d-flex gap-2 mb-2">
          <input class="form-control-tm" id="ba-search" placeholder="Search interns…" style="flex:1;" />
          <label class="check-row mb-0"><input type="checkbox" id="ba-unassigned" checked /> Only without a batch</label>
        </div>
        <div class="pick-list" id="ba-list" style="max-height:360px;"></div>
        <div class="tm-modal-actions">
          <span class="text-secondary me-auto" id="ba-count" style="font-size:0.82rem;">0 selected</span>
          <button class="btn-sm-ghost" data-close-modal="modal-batch-add">Cancel</button>
          <button class="btn-sm-gradient" id="ba-save"><i class="fa-solid fa-user-plus"></i> Add selected</button>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-root').appendChild(wrap.firstElementChild);
  const picked = new Set();
  const draw = () => {
    const q = document.getElementById('ba-search').value.toLowerCase();
    const onlyFree = document.getElementById('ba-unassigned').checked;
    const rows = pool.filter((i) => (!onlyFree || !i.batch_id) && (!q || [fullName(i), i.email, i.college].join(' ').toLowerCase().includes(q)));
    document.getElementById('ba-list').innerHTML = rows.length ? rows.map((i) => `
      <label class="pick-row"><input type="checkbox" value="${i.intern_id}" ${picked.has(i.intern_id) ? 'checked' : ''} />
        ${avatarHtml(fullName(i), i.photo_url, 30)}<span><strong>${escapeHtml(fullName(i))}</strong><small>${escapeHtml(i.email || '')}${i.batch_id ? ' · now in ' + escapeHtml(batchName(i.batch_id)) : ''}</small></span></label>`).join('')
      : '<p class="text-secondary p-3 mb-0">No interns to add. Untick the filter to move interns from other batches.</p>';
    document.querySelectorAll('#ba-list input').forEach((cb) => cb.addEventListener('change', () => {
      cb.checked ? picked.add(cb.value) : picked.delete(cb.value);
      document.getElementById('ba-count').textContent = `${picked.size} selected`;
    }));
  };
  draw();
  document.getElementById('ba-search').addEventListener('input', draw);
  document.getElementById('ba-unassigned').addEventListener('change', draw);
  document.getElementById('ba-save').addEventListener('click', async () => {
    if (!picked.size) return showToast('Select at least one intern.', 'error');
    const { error } = await sb.from('interns').update({ batch_id: batchId }).in('intern_id', [...picked]);
    if (error) return showToast(error.message, 'error');
    showToast(`${picked.size} added to ${b.batch_name}.`, 'success');
    const userIds = (INT_CACHE || []).filter((i) => picked.has(i.intern_id)).map((i) => i.user_id);
    notifyUsers(userIds, 'You were added to a batch', `You are now in ${b.batch_name}.`, 'page-assignments');
    document.getElementById('modal-batch-add')?.remove();
    await loadInterns();
    openBatchDetail(batchId);
  });
}

// ===========================================
// Bulk import students from CSV / Excel
// Creates a login (public.users, role Intern) + an interns profile row
// for every new student, and puts them into the chosen batch.
// ===========================================
const IMPORT_COLUMNS = ['First Name', 'Middle Name', 'Last Name', 'Email', 'Phone', 'Gender', 'DOB', 'College', 'Enrollment No', 'Skills', 'Start Date', 'End Date', 'Duration', 'Password'];

function parseStudentRows(rows) {
  const out = [];
  const seen = new Set();
  rows.forEach((r, idx) => {
    let first = pickCol(r, 'First Name', 'Firstname', 'First', 'Given Name');
    let middle = pickCol(r, 'Middle Name', 'Middle');
    let last = pickCol(r, 'Last Name', 'Lastname', 'Surname', 'Last', 'Family Name');
    const full = pickCol(r, 'Name', 'Full Name', 'Student Name', 'Student');
    if (!first && full) {
      const parts = full.split(/\s+/);
      first = parts.shift() || '';
      last = parts.pop() || '';
      middle = parts.join(' ');
    }
    const email = pickCol(r, 'Email', 'Email Address', 'E-mail', 'Mail', 'Email ID').toLowerCase();
    const rec = {
      row: idx + 2,
      first_name: first,
      middle_name: middle || null,
      last_name: last || null,
      email,
      phone: pickCol(r, 'Phone', 'Mobile', 'Mobile No', 'Phone Number', 'Contact', 'Contact No') || null,
      gender: pickCol(r, 'Gender', 'Sex') || null,
      dob: normalizeDateInput(pickCol(r, 'DOB', 'Date of Birth', 'Birth Date')),
      college: pickCol(r, 'College', 'Institute', 'University', 'School') || null,
      enrollment_no: pickCol(r, 'Enrollment No', 'Enrollment', 'Roll No', 'Roll Number', 'Student ID', 'PRN', 'ID') || null,
      skills: pickCol(r, 'Skills', 'Skill') || null,
      start_date: normalizeDateInput(pickCol(r, 'Start Date', 'Start', 'Joining Date')),
      end_date: normalizeDateInput(pickCol(r, 'End Date', 'End')),
      duration: pickCol(r, 'Duration') || null,
      password: pickCol(r, 'Password', 'Pass'),
      state: 'new',
      note: '',
    };
    if (!rec.first_name && !rec.email) return; // blank row
    if (!rec.first_name) { rec.state = 'error'; rec.note = 'Name missing'; }
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rec.email)) { rec.state = 'error'; rec.note = rec.email ? 'Invalid email' : 'Email missing'; }
    else if (seen.has(rec.email)) { rec.state = 'error'; rec.note = 'Duplicate email in file'; }
    seen.add(rec.email);
    out.push(rec);
  });
  return out;
}

function openBulkImport(presetBatchId) {
  let records = [];
  let batches = BATCH_CACHE || [];

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-import">
      <div class="tm-modal wide" style="max-width:980px;">
        <div class="tm-modal-head">
          <div><h3>Bulk import students</h3><p class="mb-0" style="font-size:0.82rem;">Upload an Excel or CSV list — each student gets a login and an intern profile.</p></div>
          <button class="tm-modal-close" data-close-modal="modal-import">&times;</button>
        </div>

        <ol class="import-steps">
          <li class="on" data-step="1"><span>1</span> Batch & file</li>
          <li data-step="2"><span>2</span> Review</li>
          <li data-step="3"><span>3</span> Done</li>
        </ol>

        <div id="imp-step-1">
          <div class="field-row">
            <div class="field"><label>Put students in batch</label>
              <div class="d-flex gap-2">
                <select class="form-control-glass" id="imp-batch" style="flex:1;"></select>
                <button class="btn-sm-ghost" id="imp-new-batch" type="button" title="New batch"><i class="fa-solid fa-plus"></i></button>
              </div>
            </div>
            <div class="field"><label>Login password for new students</label>
              <select class="form-control-glass" id="imp-pass-mode">
                <option value="column">Use “Password” column, else generate</option>
                <option value="random">Generate a random password for each</option>
                <option value="common">Same password for everyone</option>
              </select>
              <input class="form-control-glass mt-2" style="padding-left:1rem;display:none;" id="imp-pass-common" placeholder="e.g. Welcome@123" />
            </div>
          </div>

          <label class="drop-zone big" id="imp-drop">
            <input type="file" id="imp-file" accept=".csv,.xlsx,.xls" hidden />
            <i class="fa-solid fa-file-excel"></i>
            <strong id="imp-file-label">Drop your Excel / CSV here or click to choose</strong>
            <small>Columns: ${IMPORT_COLUMNS.join(', ')} — only Name and Email are required. A single “Name” column also works.</small>
          </label>
          <div class="d-flex justify-content-between align-items-center mt-2 flex-wrap gap-2">
            <button class="btn-sm-ghost" id="imp-template" type="button"><i class="fa-solid fa-download"></i> Download template</button>
            <span class="text-secondary" style="font-size:0.78rem;">Dates can be YYYY-MM-DD or DD/MM/YYYY.</span>
          </div>
        </div>

        <div id="imp-step-2" style="display:none;">
          <div class="import-summary" id="imp-summary"></div>
          <div class="tm-table-wrap" style="max-height:360px;overflow:auto;">
            <table class="tm-table">
              <thead><tr><th>Row</th><th>Name</th><th>Email</th><th>Enrollment</th><th>College</th><th>Result</th></tr></thead>
              <tbody id="imp-preview"></tbody>
            </table>
          </div>
          <div class="import-progress" id="imp-progress" style="display:none;"><div class="mini-progress" style="width:100%;height:10px;"><span id="imp-bar" style="width:0%"></span></div><small id="imp-progress-text"></small></div>
        </div>

        <div id="imp-step-3" style="display:none;"></div>

        <div class="tm-modal-actions" id="imp-actions">
          <button class="btn-sm-ghost me-auto" id="imp-back" style="display:none;"><i class="fa-solid fa-arrow-left"></i> Choose another file</button>
          <button class="btn-sm-ghost" data-close-modal="modal-import">Cancel</button>
          <button class="btn-sm-gradient" id="imp-run" style="display:none;"><i class="fa-solid fa-file-import"></i> Import</button>
        </div>
      </div>
    </div>`;

  const batchSel = document.getElementById('imp-batch');
  const fillBatches = (selected) => {
    batchSel.innerHTML = '<option value="">No batch (just register)</option>' +
      batches.map((b) => `<option value="${b.batch_id}" ${b.batch_id === selected ? 'selected' : ''}>${escapeHtml(b.batch_name)}</option>`).join('');
  };
  fillBatches(presetBatchId);
  document.getElementById('imp-new-batch').addEventListener('click', () => openBatchEditor(null, (nb) => {
    batches = BATCH_CACHE;
    fillBatches(nb?.batch_id);
  }));
  const passMode = document.getElementById('imp-pass-mode');
  passMode.addEventListener('change', () => {
    document.getElementById('imp-pass-common').style.display = passMode.value === 'common' ? '' : 'none';
  });
  document.getElementById('imp-template').addEventListener('click', () => {
    downloadTextFile('students-import-template.csv', '﻿' + toCsv([
      IMPORT_COLUMNS,
      ['Aarav', '', 'Sharma', 'aarav.sharma@example.com', '9876543210', 'Male', '2004-05-14', 'Govt. Polytechnic Amravati', 'GP2026-001', 'HTML, CSS', '2027-01-05', '2027-06-30', '6 months', ''],
      ['Priya', 'S', 'Deshmukh', 'priya.d@example.com', '9123456780', 'Female', '12/09/2003', 'Sant Gadge Baba Amravati University', 'SGBAU-1142', 'Python', '2027-01-05', '2027-06-30', '6 months', 'Priya@2027'],
    ]));
  });

  const setStep = (n) => {
    document.querySelectorAll('.import-steps li').forEach((li) => li.classList.toggle('on', Number(li.dataset.step) <= n));
    [1, 2, 3].forEach((i) => (document.getElementById(`imp-step-${i}`).style.display = i === n ? '' : 'none'));
    document.getElementById('imp-back').style.display = n === 2 ? '' : 'none';
    document.getElementById('imp-run').style.display = n === 2 ? '' : 'none';
  };

  const drawPreview = () => {
    const counts = { new: 0, existing: 0, error: 0 };
    records.forEach((r) => (counts[r.state] = (counts[r.state] || 0) + 1));
    const target = batchSel.value ? batchName(batchSel.value) || batches.find((b) => b.batch_id === batchSel.value)?.batch_name : '';
    document.getElementById('imp-summary').innerHTML = `
      <div class="imp-pill ok"><strong>${counts.new}</strong> new students</div>
      <div class="imp-pill info"><strong>${counts.existing}</strong> already registered${target ? ' → moved to batch' : ' (skipped)'}</div>
      <div class="imp-pill bad"><strong>${counts.error}</strong> with problems (skipped)</div>
      ${target ? `<div class="imp-target"><i class="fa-solid fa-layer-group"></i> ${escapeHtml(target)}</div>` : ''}`;
    document.getElementById('imp-preview').innerHTML = records.map((r) => `
      <tr class="imp-${r.state}">
        <td>${r.row}</td>
        <td>${escapeHtml([r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' ') || '—')}</td>
        <td>${escapeHtml(r.email || '—')}</td>
        <td>${escapeHtml(r.enrollment_no || '-')}</td>
        <td>${escapeHtml(r.college || '-')}</td>
        <td>${r.state === 'new' ? '<span class="badge-soft success">New</span>' : r.state === 'existing' ? `<span class="badge-soft info">${escapeHtml(r.note)}</span>` : r.state === 'done' ? '<span class="badge-soft success"><i class="fa-solid fa-check"></i> Imported</span>' : `<span class="badge-soft danger">${escapeHtml(r.note)}</span>`}</td>
      </tr>`).join('');
    document.getElementById('imp-run').disabled = !(counts.new || (counts.existing && batchSel.value));
  };
  batchSel.addEventListener('change', () => { if (records.length) drawPreview(); });

  const handleFile = async (file) => {
    const label = document.getElementById('imp-file-label');
    label.textContent = `Reading ${file.name}…`;
    try {
      const rows = await readSpreadsheetFile(file);
      records = parseStudentRows(rows);
      if (!records.length) throw new Error('No student rows found. Check the first row has column headings like Name and Email.');
      // Which emails already have accounts?
      const emails = records.filter((r) => r.state === 'new').map((r) => r.email);
      const existing = {};
      for (let i = 0; i < emails.length; i += 200) {
        const { data } = await sb.from('users').select('user_id, user_email, role').in('user_email', emails.slice(i, i + 200));
        (data || []).forEach((u) => (existing[(u.user_email || '').toLowerCase()] = u));
      }
      records.forEach((r) => {
        const u = existing[r.email];
        if (r.state === 'new' && u) {
          r.state = 'existing';
          r.user_id = u.user_id;
          r.note = u.role === 'Intern' ? 'Already registered' : `Exists as ${u.role}`;
          if (u.role !== 'Intern') r.state = 'error';
        }
      });
      label.textContent = file.name;
      setStep(2);
      drawPreview();
    } catch (err) {
      console.error(err);
      label.textContent = 'Drop your Excel / CSV here or click to choose';
      showToast(err.message || 'Could not read the file.', 'error');
    }
  };
  const input = document.getElementById('imp-file');
  const drop = document.getElementById('imp-drop');
  input.addEventListener('change', () => input.files[0] && handleFile(input.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && handleFile(e.dataTransfer.files[0]));
  document.getElementById('imp-back').addEventListener('click', () => { input.value = ''; records = []; setStep(1); });

  document.getElementById('imp-run').addEventListener('click', async () => {
    const profile = getStoredUser();
    const batchId = batchSel.value || null;
    const mode = passMode.value;
    const common = document.getElementById('imp-pass-common').value.trim();
    if (mode === 'common' && common.length < 4) return showToast('Enter a common password (at least 4 characters).', 'error');

    const fresh = records.filter((r) => r.state === 'new');
    const moving = records.filter((r) => r.state === 'existing' && r.user_id);
    const runBtn = document.getElementById('imp-run');
    runBtn.disabled = true;
    document.getElementById('imp-back').style.display = 'none';
    document.getElementById('imp-progress').style.display = '';
    const total = fresh.length + (batchId ? moving.length : 0);
    let doneCount = 0;
    const bump = (n) => {
      doneCount += n;
      document.getElementById('imp-bar').style.width = `${Math.round((doneCount / Math.max(total, 1)) * 100)}%`;
      document.getElementById('imp-progress-text').textContent = `${doneCount} of ${total}…`;
    };

    const credentials = [];
    const failed = [];
    const CHUNK = 50;
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const part = fresh.slice(i, i + CHUNK);
      part.forEach((r) => {
        r.finalPassword = mode === 'common' ? common : mode === 'column' && r.password ? r.password : randomPassword(8);
      });
      const userRows = part.map((r) => ({
        user_name: [r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' '),
        user_email: r.email,
        user_password: r.finalPassword,
        role: 'Intern',
        status: 'Active',
      }));
      const { data: users, error } = await sb.from('users').insert(userRows).select('user_id, user_email');
      if (error) {
        part.forEach((r) => { r.state = 'error'; r.note = error.message.slice(0, 60); failed.push(r); });
        bump(part.length);
        continue;
      }
      const idByEmail = {};
      (users || []).forEach((u) => (idByEmail[u.user_email.toLowerCase()] = u.user_id));
      const internRows = part.map((r) => ({
        user_id: idByEmail[r.email],
        first_name: r.first_name,
        middle_name: r.middle_name,
        last_name: r.last_name,
        email: r.email,
        phone: r.phone,
        gender: r.gender,
        dob: r.dob,
        college: r.college,
        skills: r.skills,
        start_date: r.start_date,
        end_date: r.end_date,
        duration: r.duration,
        enrollment_no: r.enrollment_no,
        batch_id: batchId,
        status: 'Active',
      }));
      let res = await sb.from('interns').insert(internRows);
      if (res.error && /batch_id|enrollment_no/.test(res.error.message || '')) {
        // Patch not run yet: store the profile without the batch columns.
        res = await sb.from('interns').insert(internRows.map(({ batch_id, enrollment_no, ...rest }) => rest));
      }
      if (res.error) {
        part.forEach((r) => { r.state = 'error'; r.note = 'Login made, profile failed: ' + res.error.message.slice(0, 40); failed.push(r); });
      } else {
        part.forEach((r) => {
          r.state = 'done';
          credentials.push([[r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' '), r.email, r.finalPassword, r.enrollment_no || '']);
        });
      }
      bump(part.length);
      drawPreview();
    }

    let moved = 0;
    if (batchId && moving.length) {
      const ids = moving.map((r) => r.user_id);
      const { data: existingInterns } = await sb.from('interns').select('intern_id, user_id').in('user_id', ids);
      const have = new Set((existingInterns || []).map((x) => x.user_id));
      if (have.size) {
        const { error } = await sb.from('interns').update({ batch_id: batchId }).in('user_id', [...have]);
        if (!error) moved = have.size;
      }
      moving.forEach((r) => { if (have.has(r.user_id)) { r.state = 'done'; } else { r.state = 'error'; r.note = 'No intern profile to move'; } });
      bump(moving.length);
    }

    await logActivity(profile.user_id, `Bulk imported ${credentials.length} students${batchId ? ' into ' + batchName(batchId) : ''}`);
    if (credentials.length) {
      const ids = (await sb.from('users').select('user_id').in('user_email', credentials.map((c) => c[1]))).data || [];
      notifyUsers(ids.map((u) => u.user_id), 'Welcome to TaskMaster', 'Your student account is ready. Check Assignments for your work.', 'page-assignments');
    }

    setStep(3);
    document.getElementById('imp-run').style.display = 'none';
    document.getElementById('imp-step-3').innerHTML = `
      <div class="import-done">
        <div class="done-badge"><i class="fa-solid fa-check"></i></div>
        <h3>${credentials.length} student${credentials.length === 1 ? '' : 's'} imported${moved ? `, ${moved} moved` : ''}</h3>
        <p>${failed.length ? `${failed.length} row(s) could not be imported — see the list below.` : 'Everyone is set up and can sign in now.'}</p>
        ${credentials.length ? `<button class="btn-gradient mt-3" id="imp-creds"><i class="fa-solid fa-key"></i> Download login details (CSV)</button>
          <p class="text-secondary mt-2" style="font-size:0.78rem;">Share each student's email and password with them. This file is only available now.</p>` : ''}
        ${failed.length ? `<div class="tm-table-wrap mt-3" style="text-align:left;"><table class="tm-table"><thead><tr><th>Row</th><th>Email</th><th>Problem</th></tr></thead><tbody>
          ${failed.map((r) => `<tr><td>${r.row}</td><td>${escapeHtml(r.email)}</td><td>${escapeHtml(r.note)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>`;
    document.getElementById('imp-creds')?.addEventListener('click', () => {
      downloadTextFile(`student-logins-${officeTodayStr()}.csv`, '﻿' + toCsv([['Name', 'Email', 'Password', 'Enrollment No'], ...credentials]));
    });
    await loadInterns();
  });
}
