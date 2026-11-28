// ===========================================
// Interns module
// ===========================================
let INT_CACHE = [];
let INT_MENTORS = [];
let BATCH_CACHE = [];

function renderInternsSection() {
  return `
    <div class="module-head">
      <div>
        <span class="section-kicker">People</span>
        <h2>Interns & Batches</h2>
        <p>Organise students into batches, import them in bulk, and track mentors and progress.</p>
      </div>
      <div class="d-flex gap-2 flex-wrap">
        <button class="btn-sm-ghost" id="int-import-btn"><i class="fa-solid fa-file-import"></i> Bulk import</button>
        <button class="btn-sm-ghost" id="int-new-batch-btn"><i class="fa-solid fa-layer-group"></i> New batch</button>
<<<<<<< HEAD
        <button class="btn-gradient" id="int-add-student-btn"><i class="fa-solid fa-user-plus"></i> Add student</button>
=======
<<<<<<< HEAD
        <button class="btn-gradient" id="int-add-student-btn"><i class="fa-solid fa-user-plus"></i> Add student</button>
=======
        <a class="btn-gradient" data-register-only href="register.html"><i class="fa-solid fa-user-plus"></i> Register intern</a>
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
      </div>
    </div>

    <div class="tm-tabs">
      <div class="tm-tab active" data-int-tab="list"><i class="fa-solid fa-user-graduate"></i> Interns <span class="tab-count" id="int-tab-count"></span></div>
      <div class="tm-tab" data-int-tab="batches"><i class="fa-solid fa-layer-group"></i> Batches <span class="tab-count" id="batch-tab-count"></span></div>
    </div>

    <div class="tm-tab-panel active" id="int-panel-list">
      <div class="filter-bar">
        <input type="text" class="form-control-tm search" id="int-filter-search" placeholder="Search by name, email, college, enrollment no..." />
        <select class="form-select-tm" id="int-filter-batch"><option value="">All batches</option></select>
        <select class="form-select-tm" id="int-filter-status"><option value="">All status</option><option>Active</option><option>Completed</option><option>Terminated</option></select>
        <span class="filter-count" id="int-filter-count"></span>
      </div>

      <div class="tm-table-wrap">
        <table class="tm-table">
          <thead><tr><th>Intern</th><th>Batch</th><th>College</th><th>Mentor</th><th>Duration</th><th>Status</th><th></th></tr></thead>
          <tbody id="int-table-body"></tbody>
        </table>
      </div>
    </div>

    <div class="tm-tab-panel" id="int-panel-batches">
      <div class="filter-bar">
        <input type="text" class="form-control-tm search" id="batch-filter-search" placeholder="Search batches..." />
        <select class="form-select-tm" id="batch-filter-status"><option value="">All status</option><option>Upcoming</option><option>Active</option><option>Completed</option><option>Archived</option></select>
        <span class="filter-count" id="batch-filter-count"></span>
      </div>
      <div class="batch-grid" id="batch-grid"></div>
    </div>
  `;
}

async function initInterns(profile) {
  ['int-filter-search', 'int-filter-status', 'int-filter-batch'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderInternTable);
    document.getElementById(id).addEventListener('change', renderInternTable);
  });
  ['batch-filter-search', 'batch-filter-status'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderBatchGrid);
    document.getElementById(id).addEventListener('change', renderBatchGrid);
  });
  document.querySelectorAll('[data-int-tab]').forEach((tab) => tab.addEventListener('click', () => switchInternTab(tab.dataset.intTab)));
  document.getElementById('int-new-batch-btn').addEventListener('click', () => openBatchEditor(null));
  document.getElementById('int-import-btn').addEventListener('click', () => openBulkImport(null));
<<<<<<< HEAD
  document.getElementById('int-add-student-btn').addEventListener('click', () => openAddStudent(null));
=======
<<<<<<< HEAD
  document.getElementById('int-add-student-btn').addEventListener('click', () => openAddStudent(null));
=======
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa

  const { data: mentors } = await sb.from('employees').select('employee_id, user_id, first_name, last_name');
  INT_MENTORS = mentors || [];

  await loadInterns();
}

function switchInternTab(name) {
  document.querySelectorAll('[data-int-tab]').forEach((t) => t.classList.toggle('active', t.dataset.intTab === name));
  document.querySelectorAll('#page-interns .tm-tab-panel').forEach((p) => p.classList.toggle('active', p.id === `int-panel-${name}`));
}

async function loadInterns() {
  const [res, batches] = await Promise.all([
    sb.from('interns').select('*, mentor_row:employees!interns_mentor_fkey(first_name,last_name)').order('created_at', { ascending: false }),
    fetchBatches(),
  ]);
  let { data, error } = res;
  if (error) {
    console.error(error);
    const fb = await sb.from('interns').select('*').order('created_at', { ascending: false });
    data = fb.data || [];
  }
  INT_CACHE = data || [];
  BATCH_CACHE = batches;
  if (typeof ASG_BATCHES !== 'undefined') ASG_BATCHES = batches;

  const sel = document.getElementById('int-filter-batch');
  if (sel) {
    const keep = sel.value;
    sel.innerHTML = '<option value="">All batches</option><option value="none">No batch</option>' +
      BATCH_CACHE.map((b) => `<option value="${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('');
    sel.value = keep;
  }
  renderInternTable();
  renderBatchGrid();
}

function batchName(batchId) {
  const b = (BATCH_CACHE || []).find((x) => x.batch_id === batchId);
  return b ? b.batch_name : '';
}

function renderInternTable() {
  const search = (document.getElementById('int-filter-search')?.value || '').toLowerCase();
  const status = document.getElementById('int-filter-status')?.value || '';
  const batch = document.getElementById('int-filter-batch')?.value || '';

  const rows = INT_CACHE.filter((i) => {
    const hay = [fullName(i), i.email, i.college, i.enrollment_no, batchName(i.batch_id)].join(' ').toLowerCase();
    if (search && !hay.includes(search)) return false;
    if (status && i.status !== status) return false;
    if (batch === 'none' && i.batch_id) return false;
    if (batch && batch !== 'none' && i.batch_id !== batch) return false;
    return true;
  });

  document.getElementById('int-filter-count').textContent = `${rows.length} intern${rows.length === 1 ? '' : 's'}`;
  const tc = document.getElementById('int-tab-count');
  if (tc) tc.textContent = INT_CACHE.length;
  const body = document.getElementById('int-table-body');
  if (!rows.length) {
<<<<<<< HEAD
    body.innerHTML = `<tr class="tm-empty-row"><td colspan="7">${INT_CACHE.length ? 'No interns match these filters.' : 'No interns yet. Use <strong>Add student</strong> for one person or <strong>Bulk import</strong> for a whole class.'}</td></tr>`;
=======
<<<<<<< HEAD
    body.innerHTML = `<tr class="tm-empty-row"><td colspan="7">${INT_CACHE.length ? 'No interns match these filters.' : 'No interns yet. Use <strong>Add student</strong> for one person or <strong>Bulk import</strong> for a whole class.'}</td></tr>`;
=======
    body.innerHTML = `<tr class="tm-empty-row"><td colspan="7">${INT_CACHE.length ? 'No interns match these filters.' : 'No interns yet. Use <strong>Bulk import</strong> to add a whole class from Excel/CSV.'}</td></tr>`;
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
    return;
  }
  body.innerHTML = rows
    .map(
      (i) => `
    <tr>
      <td><div class="person-cell">${avatarHtml(fullName(i), i.photo_url)}<div><div class="p-name">${escapeHtml(fullName(i))}</div><div class="p-sub">${escapeHtml(i.email || '')}${i.enrollment_no ? ' · ' + escapeHtml(i.enrollment_no) : ''}</div></div></div></td>
<<<<<<< HEAD
      <td>${i.batch_id ? `<span class="chip-mini batch-chip" data-int-batch="${i.batch_id}" style="cursor:pointer;" title="Open batch">${escapeHtml(batchName(i.batch_id) || 'Batch')}</span>` : '<span class="text-secondary">—</span>'}</td>
=======
<<<<<<< HEAD
      <td>${i.batch_id ? `<span class="chip-mini batch-chip" data-int-batch="${i.batch_id}" style="cursor:pointer;" title="Open batch">${escapeHtml(batchName(i.batch_id) || 'Batch')}</span>` : '<span class="text-secondary">—</span>'}</td>
=======
      <td>${i.batch_id ? `<span class="chip-mini batch-chip">${escapeHtml(batchName(i.batch_id) || 'Batch')}</span>` : '<span class="text-secondary">—</span>'}</td>
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
      <td>${escapeHtml(i.college || '-')}</td>
      <td>${i.mentor_row ? escapeHtml(fullName(i.mentor_row)) : '-'}</td>
      <td>${fmtDate(i.start_date)} &rarr; ${fmtDate(i.end_date)}</td>
      <td><span class="badge-soft ${statusBadgeClass(i.status)}">${escapeHtml(i.status)}</span></td>
<<<<<<< HEAD
      <td class="text-nowrap"><button class="icon-btn-sm" data-int-view="${i.intern_id}" title="Edit details"><i class="fa-solid fa-pen"></i></button></td>
=======
<<<<<<< HEAD
      <td class="text-nowrap"><button class="icon-btn-sm" data-int-view="${i.intern_id}" title="Edit details"><i class="fa-solid fa-pen"></i></button></td>
=======
      <td><button class="icon-btn-sm" data-int-view="${i.intern_id}" title="Open"><i class="fa-solid fa-eye"></i></button></td>
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
    </tr>`
    )
    .join('');
  body.querySelectorAll('[data-int-view]').forEach((btn) => btn.addEventListener('click', () => openInternDetail(btn.dataset.intView)));
  body.querySelectorAll('[data-int-batch]').forEach((chip) => chip.addEventListener('click', () => openBatchWorkspace(chip.dataset.intBatch)));
}

async function openInternDetail(id, onSaved) {
  const profile = getStoredUser();
  const roleMeta = ROLE_LABELS[profile.role] || ROLE_LABELS.Employee;
  const i = INT_CACHE.find((x) => x.intern_id === id);
  if (!i) return showToast('Intern not found in list. Refresh and try again.', 'error');
  const canEdit = roleMeta.canManageTeam;

  const html = `
    <div class="tm-modal-backdrop show" id="modal-int-detail">
      <div class="tm-modal wide">
        <div class="tm-modal-head"><div><h3>${canEdit ? 'Edit student' : 'Student'} · ${escapeHtml(fullName(i))}</h3><p class="mb-0" style="font-size:0.82rem;">${i.batch_id ? 'Batch: ' + escapeHtml(batchName(i.batch_id)) : 'No batch'}${i.enrollment_no ? ' · Roll ' + escapeHtml(i.enrollment_no) : ''}</p></div><button class="tm-modal-close" data-close-modal="modal-int-detail">&times;</button></div>

        ${renderPhotoField('id-photo', { label: 'Photo', url: i.photo_url || '' })}

        <div class="field-row">
          <div class="field"><label>First name</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-first" value="${escapeHtml(i.first_name || '')}" ${canEdit ? '' : 'disabled'} /></div>
          <div class="field"><label>Middle name</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-middle" value="${escapeHtml(i.middle_name || '')}" ${canEdit ? '' : 'disabled'} /></div>
          <div class="field"><label>Last name</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-last" value="${escapeHtml(i.last_name || '')}" ${canEdit ? '' : 'disabled'} /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Email</label><input type="email" class="form-control-glass" style="padding-left:1rem;" id="id-email" value="${escapeHtml(i.email || '')}" ${canEdit ? '' : 'disabled'} /></div>
          <div class="field"><label>Phone</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-phone" value="${escapeHtml(i.phone || '')}" ${canEdit ? '' : 'disabled'} /></div>
        </div>
        <div class="field-row">
<<<<<<< HEAD
=======
<<<<<<< HEAD
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
          <div class="field"><label>Gender</label><select class="form-control-glass" id="id-gender" ${canEdit ? '' : 'disabled'}>${['', 'Male', 'Female', 'Other'].map((g) => `<option value="${g}" ${(i.gender || '') === g ? 'selected' : ''}>${g || '—'}</option>`).join('')}</select></div>
          <div class="field"><label>Date of birth</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="id-dob" value="${i.dob || ''}" ${canEdit ? '' : 'disabled'} /></div>
        </div>
        <div class="field-row">
<<<<<<< HEAD
=======
=======
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
          <div class="field"><label>Batch</label>
            <select class="form-control-glass" id="id-batch" ${canEdit ? '' : 'disabled'}>
              <option value="">No batch</option>
              ${(BATCH_CACHE || []).map((b) => `<option value="${b.batch_id}" ${b.batch_id === i.batch_id ? 'selected' : ''}>${escapeHtml(b.batch_name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Enrollment / roll no.</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-enroll" value="${escapeHtml(i.enrollment_no || '')}" ${canEdit ? '' : 'disabled'} /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>College</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-college" value="${escapeHtml(i.college || '')}" ${canEdit ? '' : 'disabled'} /></div>
          <div class="field"><label>Duration</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="id-duration" value="${escapeHtml(i.duration || '')}" ${canEdit ? '' : 'disabled'} /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Start date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="id-start" value="${i.start_date || ''}" ${canEdit ? '' : 'disabled'} /></div>
          <div class="field"><label>End date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="id-end" value="${i.end_date || ''}" ${canEdit ? '' : 'disabled'} /></div>
        </div>
        <div class="field"><label>Project</label><textarea class="form-control-glass" id="id-project" ${canEdit ? '' : 'disabled'}>${escapeHtml(i.project || '')}</textarea></div>
        <div class="field"><label>Skills</label><textarea class="form-control-glass" id="id-skills" ${canEdit ? '' : 'disabled'}>${escapeHtml(i.skills || '')}</textarea></div>
        <div class="field-row">
          <div class="field"><label>Mentor</label>
            <select class="form-control-glass" id="id-mentor" ${canEdit ? '' : 'disabled'}>
              <option value="">None</option>
              ${(INT_MENTORS || []).map((m) => `<option value="${m.employee_id}" ${m.employee_id === i.mentor ? 'selected' : ''}>${escapeHtml(fullName(m))}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Status</label>
            <select class="form-control-glass" id="id-status" ${canEdit ? '' : 'disabled'}>
              ${['Active', 'Completed', 'Terminated'].map((s) => `<option ${i.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field"><label>Evaluation notes</label><textarea class="form-control-glass" id="id-eval" ${canEdit ? '' : 'disabled'}>${escapeHtml(i.evaluation || '')}</textarea></div>

        ${canEdit ? `<div class="tm-modal-actions">
          ${i.user_id ? '<button class="btn-sm-ghost me-auto" id="id-reset-pass"><i class="fa-solid fa-key"></i> Reset password</button>' : ''}
          <button class="btn-sm-ghost" data-close-modal="modal-int-detail">Close</button>
          <button class="btn-sm-gradient" id="id-save">Save changes</button>
        </div>` : `<div class="tm-modal-actions"><button class="btn-sm-ghost" data-close-modal="modal-int-detail">Close</button></div>
          <p class="text-secondary" style="font-size:0.82rem;">Only Manager / Admin can edit intern records.</p>`}
      </div>
    </div>`;
  document.getElementById('modal-root').innerHTML = html;
  if (typeof wirePhotoField === 'function') wirePhotoField('id-photo', STORAGE_BUCKETS.internPhotos);

  document.getElementById('id-reset-pass')?.addEventListener('click', async () => {
    const pass = prompt(`New password for ${fullName(i)} (leave empty to generate one):`, '');
    if (pass === null) return;
    const newPass = pass.trim() || randomPassword(8);
    if (newPass.length < 4) return showToast('Password must be at least 4 characters.', 'error');
    const { error } = await sb.from('users').update({ user_password: newPass }).eq('user_id', i.user_id);
    if (error) return showToast(error.message, 'error');
    await logActivity(profile.user_id, `Reset password for ${fullName(i)}`);
    prompt('Password changed. Share it with the student:', newPass);
  });

  document.getElementById('id-save')?.addEventListener('click', async () => {
    const btn = document.getElementById('id-save');
    btn.disabled = true;
    try {
      const newEmail = document.getElementById('id-email').value.trim().toLowerCase();
      if (newEmail && newEmail !== String(i.email || '').toLowerCase()) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) throw new Error('Enter a valid email.');
        const { data: taken } = await sb.from('users').select('user_id').eq('user_email', newEmail).limit(1);
        if (taken && taken.length && taken[0].user_id !== i.user_id) throw new Error('Another account already uses this email.');
      }
      const patch = {
        first_name: document.getElementById('id-first').value.trim() || null,
        middle_name: document.getElementById('id-middle').value.trim() || null,
        last_name: document.getElementById('id-last').value.trim() || null,
        email: document.getElementById('id-email').value.trim().toLowerCase() || null,
        gender: document.getElementById('id-gender').value || null,
        dob: document.getElementById('id-dob').value || null,
        phone: document.getElementById('id-phone').value.trim() || null,
        college: document.getElementById('id-college').value.trim() || null,
        duration: document.getElementById('id-duration').value.trim() || null,
        start_date: document.getElementById('id-start').value || null,
        end_date: document.getElementById('id-end').value || null,
        project: document.getElementById('id-project').value.trim() || null,
        skills: document.getElementById('id-skills').value.trim() || null,
        mentor: document.getElementById('id-mentor').value || null,
        status: document.getElementById('id-status').value,
        evaluation: document.getElementById('id-eval').value.trim() || null,
        photo_url: document.getElementById('id-photo')?.value?.trim() || null,
        batch_id: document.getElementById('id-batch').value || null,
        enrollment_no: document.getElementById('id-enroll').value.trim() || null,
      };
      let { error } = await sb.from('interns').update(patch).eq('intern_id', id);
      if (error && /batch_id|enrollment_no/.test(error.message || '')) {
        // Batches patch not installed yet — save everything else.
        const { batch_id, enrollment_no, ...rest } = patch;
        ({ error } = await sb.from('interns').update(rest).eq('intern_id', id));
        if (!error) showToast('Saved. Run the batches SQL patch to store batch info.', 'error');
      }
      if (error) {
        console.error('Intern update failed', error);
        return showToast(error.message || 'Could not save intern. Check permissions / RLS.', 'error');
      }
      if (i.user_id) {
        const userPatch = { status: patch.status === 'Active' ? 'Active' : 'Inactive' };
        if (patch.email) userPatch.user_email = patch.email;
        const name = [patch.first_name, patch.middle_name, patch.last_name].filter(Boolean).join(' ');
        if (name) userPatch.user_name = name;
        await sb.from('users').update(userPatch).eq('user_id', i.user_id);
      }
      if (typeof logActivity === 'function') await logActivity(profile.user_id, `Updated intern ${fullName({ ...i, ...patch })}`);
      showToast('Student details saved.', 'success');
      closeModal('modal-int-detail');
      await loadInterns();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Save failed', 'error');
    } finally {
      btn.disabled = false;
    }
  });
}
