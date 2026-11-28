// ===========================================
// Assignments & Quizzes module
// Managers/Admins create assignments (with an attached file) or quizzes
// (questions uploaded from an Excel/CSV file). Students (interns) and
// employees see what is meant for them, download files, submit work,
// and take quizzes that are graded instantly.
// ===========================================
const ASG_BUCKET = 'assignments';
let ASG_CACHE = [];
let ASG_MY_SUBS = {};          // assignment_id -> my submission row
let ASG_SUB_COUNTS = {};       // assignment_id -> number of submissions
let ASG_BATCHES = [];
let ASG_AUDIENCE_SIZE = {};    // key -> number of people expected
let ASG_ME_INTERN = null;
let ASG_FILTER = 'all';
let ASG_QUIZ_TIMER = null;

function renderAssignmentsSection() {
  return `
    <div class="module-head">
      <div>
        <span class="section-kicker">Learning</span>
        <h2 id="asg-title">Assignments & Quizzes</h2>
        <p id="asg-subtitle">Share work, collect submissions and run quizzes.</p>
      </div>
      <div class="d-flex gap-2 flex-wrap" id="asg-manager-actions" style="display:none !important;">
        <button class="btn-sm-ghost" id="asg-new-quiz"><i class="fa-solid fa-circle-question"></i> New quiz</button>
        <button class="btn-gradient" id="asg-new"><i class="fa-solid fa-plus"></i> New assignment</button>
      </div>
    </div>

    <div class="bento-grid mb-3" id="asg-stats"></div>

    <div class="filter-bar">
      <div class="seg-control" id="asg-seg">
        <button data-asg-filter="all" class="active">All</button>
        <button data-asg-filter="pending">Pending</button>
        <button data-asg-filter="submitted">Submitted</button>
        <button data-asg-filter="graded">Graded</button>
      </div>
      <select class="form-select-tm" id="asg-filter-type"><option value="">All types</option><option>Assignment</option><option>Quiz</option></select>
      <select class="form-select-tm" id="asg-filter-batch" style="display:none;"><option value="">All audiences</option></select>
      <input type="text" class="form-control-tm search" id="asg-filter-search" placeholder="Search..." />
      <span class="filter-count" id="asg-count"></span>
    </div>

    <div class="asg-grid" id="asg-grid"></div>
  `;
}

async function initAssignments(profile) {
  const manager = isManagerRole(profile);
  if (manager) {
    const actions = document.getElementById('asg-manager-actions');
    actions.style.removeProperty('display');
    actions.style.display = 'flex';
    document.getElementById('asg-new').addEventListener('click', () => openAssignmentEditor(null, 'Assignment'));
    document.getElementById('asg-new-quiz').addEventListener('click', () => openAssignmentEditor(null, 'Quiz'));
    document.getElementById('asg-filter-batch').style.display = '';
    document.getElementById('asg-seg').innerHTML = `
      <button data-asg-filter="all" class="active">All</button>
      <button data-asg-filter="Published">Published</button>
      <button data-asg-filter="Draft">Drafts</button>
      <button data-asg-filter="Closed">Closed</button>`;
  } else {
    document.getElementById('asg-title').textContent = 'My Assignments';
    document.getElementById('asg-subtitle').textContent = 'Assignments and quizzes shared with you. Download, submit and see your marks.';
  }

  document.getElementById('asg-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-asg-filter]');
    if (!b) return;
    document.querySelectorAll('#asg-seg button').forEach((x) => x.classList.toggle('active', x === b));
    ASG_FILTER = b.dataset.asgFilter;
    renderAssignmentGrid();
  });
  ['asg-filter-type', 'asg-filter-batch', 'asg-filter-search'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderAssignmentGrid);
    document.getElementById(id).addEventListener('change', renderAssignmentGrid);
  });

  ASG_BATCHES = await fetchBatches();
  if (manager) {
    document.getElementById('asg-filter-batch').innerHTML = `<option value="">All audiences</option>
      <option value="Everyone">Everyone</option><option value="All Interns">All interns</option><option value="All Employees">All employees</option>
      ${ASG_BATCHES.map((b) => `<option value="${b.batch_id}">Batch: ${escapeHtml(b.batch_name)}</option>`).join('')}`;
  } else if (profile.role === 'Intern') {
    ASG_ME_INTERN = await fetchMyInternRow(profile.user_id);
  }
  await loadAssignments(profile);
}

function asgAudienceLabel(a) {
  if (a.audience === 'Batch') {
    const b = ASG_BATCHES.find((x) => x.batch_id === a.batch_id);
    return b ? b.batch_name : 'Batch';
  }
  return a.audience;
}

function asgVisibleTo(a, profile) {
  if (isManagerRole(profile)) return true;
  if (a.status !== 'Published' && a.status !== 'Closed') return false;
  if (a.audience === 'Everyone') return true;
  if (profile.role === 'Intern') {
    if (a.audience === 'All Interns') return true;
    if (a.audience === 'Batch') return !!ASG_ME_INTERN && ASG_ME_INTERN.batch_id === a.batch_id;
    return false;
  }
  return a.audience === 'All Employees';
}

async function loadAssignments(profile) {
  const manager = isManagerRole(profile);
  const { data, error } = await sb.from('assignments').select('*').order('created_at', { ascending: false });
  if (error) {
    document.getElementById('asg-grid').innerHTML = `<div class="empty-state glass-card"><div class="icon-badge"><i class="fa-solid fa-database"></i></div>
      <h3>Assignments are not set up yet</h3><p class="mt-1">Ask an admin to run <code>supabase/patch_batches_assignments_qr.sql</code> in Supabase.</p></div>`;
    console.warn(error);
    return;
  }
  ASG_CACHE = (data || []).filter((a) => asgVisibleTo(a, profile));

  if (manager) {
    const ids = ASG_CACHE.map((a) => a.assignment_id);
    ASG_SUB_COUNTS = {};
    if (ids.length) {
      const { data: subs } = await sb.from('assignment_submissions').select('assignment_id, answers, status, score').in('assignment_id', ids);
      (subs || []).forEach((s) => {
        const a = ASG_CACHE.find((x) => x.assignment_id === s.assignment_id);
        if (a?.type === 'Quiz' && !s.answers) return; // quiz still in progress
        ASG_SUB_COUNTS[s.assignment_id] = (ASG_SUB_COUNTS[s.assignment_id] || 0) + 1;
      });
    }
    await computeAudienceSizes();
  } else {
    const { data: mine } = await sb.from('assignment_submissions').select('*').eq('user_id', profile.user_id);
    ASG_MY_SUBS = {};
    (mine || []).forEach((s) => (ASG_MY_SUBS[s.assignment_id] = s));
  }
  renderAssignmentStats(profile);
  renderAssignmentGrid();
}

async function computeAudienceSizes() {
  const [{ data: users }, { data: interns }] = await Promise.all([
    sb.from('users').select('user_id, role').eq('status', 'Active').in('role', ['Employee', 'Intern']),
    sb.from('interns').select('batch_id, status'),
  ]);
  const internCount = (users || []).filter((u) => u.role === 'Intern').length;
  const empCount = (users || []).filter((u) => u.role === 'Employee').length;
  ASG_AUDIENCE_SIZE = { 'All Interns': internCount, 'All Employees': empCount, Everyone: internCount + empCount };
  (interns || []).forEach((i) => {
    if (i.batch_id && i.status !== 'Terminated') ASG_AUDIENCE_SIZE[i.batch_id] = (ASG_AUDIENCE_SIZE[i.batch_id] || 0) + 1;
  });
}

function asgExpected(a) {
  return a.audience === 'Batch' ? ASG_AUDIENCE_SIZE[a.batch_id] || 0 : ASG_AUDIENCE_SIZE[a.audience] || 0;
}

function asgMyState(a) {
  const s = ASG_MY_SUBS[a.assignment_id];
  if (!s) return 'pending';
  if (a.type === 'Quiz' && !s.answers) return 'inprogress';
  if (s.status === 'Graded' || s.status === 'Returned') return 'graded';
  return 'submitted';
}

function isPastDue(a) {
  return a.due_date && new Date(a.due_date).getTime() < Date.now();
}

function renderAssignmentStats(profile) {
  const el = document.getElementById('asg-stats');
  const tile = (icon, grad, value, label) => `
    <div class="glass-card glass-card--hover"><div class="stat-icon" style="background:${grad};"><i class="fa-solid ${icon}"></i></div>
    <div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>`;
  if (isManagerRole(profile)) {
    const published = ASG_CACHE.filter((a) => a.status === 'Published').length;
    const quizzes = ASG_CACHE.filter((a) => a.type === 'Quiz').length;
    const subs = Object.values(ASG_SUB_COUNTS).reduce((s, n) => s + n, 0);
    const dueSoon = ASG_CACHE.filter((a) => a.status === 'Published' && a.due_date && !isPastDue(a) && new Date(a.due_date) - Date.now() < 3 * 86400000).length;
    el.innerHTML = tile('fa-book-open', 'var(--gradient-brand)', published, 'Published') +
      tile('fa-circle-question', 'linear-gradient(135deg,#a78bfa,#6e78ff)', quizzes, 'Quizzes') +
      tile('fa-inbox', 'linear-gradient(135deg,#2fd889,#61f4de)', subs, 'Submissions received') +
      tile('fa-hourglass-half', 'linear-gradient(135deg,#ffb648,#ff7a59)', dueSoon, 'Due in 3 days');
  } else {
    const states = ASG_CACHE.map(asgMyState);
    const pending = ASG_CACHE.filter((a, i) => (states[i] === 'pending' || states[i] === 'inprogress') && a.status !== 'Closed').length;
    const graded = ASG_CACHE.filter((a, i) => states[i] === 'graded');
    const scores = graded.map((a) => ASG_MY_SUBS[a.assignment_id]).filter((s) => s.max_score > 0 && s.score != null);
    const avg = scores.length ? Math.round((scores.reduce((t, s) => t + s.score / s.max_score, 0) / scores.length) * 100) + '%' : '-';
    el.innerHTML = tile('fa-list-check', 'linear-gradient(135deg,#ffb648,#ff7a59)', pending, 'To do') +
      tile('fa-paper-plane', 'var(--gradient-brand)', states.filter((s) => s === 'submitted').length, 'Awaiting marks') +
      tile('fa-award', 'linear-gradient(135deg,#2fd889,#61f4de)', graded.length, 'Graded') +
      tile('fa-chart-line', 'linear-gradient(135deg,#a78bfa,#6e78ff)', avg, 'Average score');
  }
}

function renderAssignmentGrid() {
  const profile = getStoredUser();
  const manager = isManagerRole(profile);
  const type = document.getElementById('asg-filter-type').value;
  const aud = document.getElementById('asg-filter-batch').value;
  const q = document.getElementById('asg-filter-search').value.toLowerCase();

  const rows = ASG_CACHE.filter((a) => {
    if (type && a.type !== type) return false;
    if (q && ![a.title, a.description].join(' ').toLowerCase().includes(q)) return false;
    if (manager) {
      if (aud && !(a.audience === aud || a.batch_id === aud)) return false;
      if (ASG_FILTER !== 'all' && a.status !== ASG_FILTER) return false;
    } else if (ASG_FILTER !== 'all') {
      const st = asgMyState(a);
      if (ASG_FILTER === 'pending' && !(st === 'pending' || st === 'inprogress')) return false;
      if (ASG_FILTER !== 'pending' && st !== ASG_FILTER) return false;
    }
    return true;
  });
  document.getElementById('asg-count').textContent = `${rows.length} item${rows.length === 1 ? '' : 's'}`;

  const grid = document.getElementById('asg-grid');
  if (!rows.length) {
    grid.innerHTML = `<div class="empty-state glass-card"><div class="icon-badge"><i class="fa-solid fa-book-open"></i></div>
      <h3>${manager ? 'No assignments yet' : 'Nothing here right now'}</h3>
      <p class="mt-1">${manager ? 'Create an assignment with a file, or upload an Excel/CSV to make a quiz.' : 'New assignments and quizzes from your mentors will appear here.'}</p></div>`;
    return;
  }

  grid.innerHTML = rows.map((a) => {
    const due = a.due_date ? fmtDateTime(a.due_date) : 'No due date';
    const late = isPastDue(a);
    const icon = a.type === 'Quiz' ? 'fa-circle-question' : 'fa-file-pen';
    let footer = '';
    if (manager) {
      const got = ASG_SUB_COUNTS[a.assignment_id] || 0;
      const exp = asgExpected(a);
      const pct = exp ? Math.min(100, Math.round((got / exp) * 100)) : 0;
      footer = `<div class="asg-progress"><div class="mini-progress" style="width:100%;"><span style="width:${pct}%"></span></div>
        <small>${got}${exp ? ' / ' + exp : ''} submitted</small></div>
        <span class="badge-soft ${a.status === 'Published' ? 'success' : a.status === 'Draft' ? 'warning' : 'danger'}">${escapeHtml(a.status)}</span>`;
    } else {
      const st = asgMyState(a);
      const s = ASG_MY_SUBS[a.assignment_id];
      const map = {
        pending: a.status === 'Closed' ? ['danger', 'Closed'] : late ? ['danger', 'Overdue'] : ['warning', 'To do'],
        inprogress: ['info', 'In progress'],
        submitted: ['info', s?.status === 'Late' ? 'Submitted late' : 'Submitted'],
        graded: ['success', s?.max_score ? `${fmtScore(s.score)} / ${fmtScore(s.max_score)}` : 'Graded'],
      };
      const [cls, label] = map[st];
      footer = `<span class="badge-soft ${cls}">${escapeHtml(label)}</span>
        <span class="asg-cta">${st === 'pending' ? (a.type === 'Quiz' ? 'Start quiz' : 'Open & submit') : st === 'inprogress' ? 'Resume' : 'View'} <i class="fa-solid fa-arrow-right"></i></span>`;
    }
    return `
      <div class="glass-card asg-card ${a.type === 'Quiz' ? 'is-quiz' : ''}" data-asg-open="${a.assignment_id}">
        <div class="asg-card-top">
          <div class="asg-icon"><i class="fa-solid ${icon}"></i></div>
          <div class="asg-tags">
            <span class="chip-mini">${escapeHtml(a.type)}</span>
            <span class="chip-mini"><i class="fa-solid fa-users"></i> ${escapeHtml(asgAudienceLabel(a))}</span>
          </div>
        </div>
        <h3 class="asg-name">${escapeHtml(a.title)}</h3>
        <p class="asg-desc">${escapeHtml((a.description || '').slice(0, 140))}</p>
        <div class="asg-meta">
          <span class="${late && a.status !== 'Closed' ? 'text-danger' : ''}"><i class="fa-regular fa-clock"></i> ${escapeHtml(due)}</span>
          ${a.type === 'Quiz' ? `<span><i class="fa-solid fa-list-ol"></i> ${(a.questions || []).length} Qs${a.time_limit_minutes ? ` · ${a.time_limit_minutes} min` : ''}</span>` : ''}
          ${a.total_marks ? `<span><i class="fa-solid fa-star"></i> ${fmtScore(a.total_marks)} marks</span>` : ''}
          ${a.file_url ? '<span><i class="fa-solid fa-paperclip"></i> File</span>' : ''}
        </div>
        <div class="asg-foot">${footer}</div>
      </div>`;
  }).join('');

  grid.querySelectorAll('[data-asg-open]').forEach((card) =>
    card.addEventListener('click', () => (manager ? openAssignmentManager(card.dataset.asgOpen) : openAssignmentForStudent(card.dataset.asgOpen)))
  );
}

function fmtScore(n) {
  if (n === null || n === undefined || n === '') return '-';
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function toLocalInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// =================== Create / edit (managers) ===================
let ASG_EDIT_QUESTIONS = null;

function openAssignmentEditor(id, defaultType) {
  const a = ASG_CACHE.find((x) => x.assignment_id === id) || { type: defaultType || 'Assignment', audience: 'Batch', status: 'Published', allow_late: true, show_answers: true };
  const isEdit = !!a.assignment_id;
  ASG_EDIT_QUESTIONS = a.questions || null;

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-asg-edit">
      <div class="tm-modal wide">
        <div class="tm-modal-head"><h3>${isEdit ? 'Edit' : 'New'} <span id="ae-type-label">${escapeHtml(a.type)}</span></h3><button class="tm-modal-close" data-close-modal="modal-asg-edit">&times;</button></div>

        <div class="seg-control mb-3" id="ae-type">
          <button data-type="Assignment" class="${a.type === 'Assignment' ? 'active' : ''}"><i class="fa-solid fa-file-pen"></i> Assignment</button>
          <button data-type="Quiz" class="${a.type === 'Quiz' ? 'active' : ''}"><i class="fa-solid fa-circle-question"></i> Quiz</button>
        </div>

        <div class="field"><label>Title *</label><input class="form-control-glass" style="padding-left:1rem;" id="ae-title" value="${escapeHtml(a.title || '')}" placeholder="e.g. Build a responsive landing page" /></div>
        <div class="field"><label>Instructions</label><textarea class="form-control-glass" id="ae-desc" placeholder="What should students do?">${escapeHtml(a.description || '')}</textarea></div>

        <div class="field-row">
          <div class="field"><label>Who should see it</label>
            <select class="form-control-glass" id="ae-audience">
              ${['Batch', 'All Interns', 'All Employees', 'Everyone'].map((x) => `<option value="${x}" ${a.audience === x ? 'selected' : ''}>${x === 'Batch' ? 'A specific batch' : x}</option>`).join('')}
            </select></div>
          <div class="field" id="ae-batch-wrap"><label>Batch</label>
            <select class="form-control-glass" id="ae-batch">
              ${ASG_BATCHES.length ? ASG_BATCHES.map((b) => `<option value="${b.batch_id}" ${b.batch_id === a.batch_id ? 'selected' : ''}>${escapeHtml(b.batch_name)}</option>`).join('') : '<option value="">Create a batch in Interns first</option>'}
            </select></div>
        </div>

        <div class="field-row">
          <div class="field"><label>Due date & time</label><input type="datetime-local" class="form-control-glass" style="padding-left:1rem;" id="ae-due" value="${toLocalInputValue(a.due_date)}" /></div>
          <div class="field ae-assign-only"><label>Total marks</label><input type="number" min="0" class="form-control-glass" style="padding-left:1rem;" id="ae-marks" value="${a.type === 'Assignment' ? a.total_marks ?? 10 : 10}" /></div>
          <div class="field ae-quiz-only"><label>Time limit (minutes)</label><input type="number" min="0" class="form-control-glass" style="padding-left:1rem;" id="ae-time" value="${a.time_limit_minutes ?? ''}" placeholder="No limit" /></div>
        </div>

        <!-- Assignment file -->
        <div class="field">
          <label><span class="ae-assign-only">Assignment file (PDF, Word, PPT, ZIP, image…)</span><span class="ae-quiz-only">Reference file (optional)</span></label>
          <div class="file-pick">
            <input type="file" id="ae-file" hidden />
            <button type="button" class="btn-sm-ghost" id="ae-file-btn"><i class="fa-solid fa-paperclip"></i> Choose file</button>
            <span id="ae-file-name" class="text-secondary">${a.file_name ? escapeHtml(a.file_name) : 'No file attached'}</span>
            ${a.file_url ? `<button type="button" class="icon-btn-sm" id="ae-file-clear" title="Remove"><i class="fa-solid fa-xmark"></i></button>` : ''}
          </div>
        </div>

        <!-- Quiz questions -->
        <div class="ae-quiz-only">
          <div class="quiz-upload glass-card">
            <div class="d-flex justify-content-between align-items-start gap-2 flex-wrap">
              <div>
                <strong><i class="fa-solid fa-table"></i> Questions file</strong>
                <p class="mb-0" style="font-size:0.82rem;">Upload Excel or CSV with columns <code>Question, Option A, Option B, Option C, Option D, Answer, Marks</code>. Answer can be A/B/C/D or the exact option text.</p>
              </div>
              <button type="button" class="btn-sm-ghost" id="ae-quiz-template"><i class="fa-solid fa-download"></i> Template</button>
            </div>
            <label class="drop-zone mt-2" id="ae-quiz-drop">
              <input type="file" id="ae-quiz-file" accept=".csv,.xlsx,.xls" hidden />
              <i class="fa-solid fa-cloud-arrow-up"></i><span id="ae-quiz-label">${ASG_EDIT_QUESTIONS ? `${ASG_EDIT_QUESTIONS.length} questions loaded — upload again to replace` : 'Drop questions file or click to choose'}</span>
            </label>
            <div id="ae-quiz-preview"></div>
          </div>
          <label class="check-row mt-2"><input type="checkbox" id="ae-show" ${a.show_answers !== false ? 'checked' : ''} /> Show correct answers to students after they submit</label>
        </div>

        <div class="field-row mt-2">
          <label class="check-row"><input type="checkbox" id="ae-late" ${a.allow_late !== false ? 'checked' : ''} /> Accept late submissions</label>
          <div class="field mb-0"><label>Status</label>
            <select class="form-control-glass" id="ae-status">${['Published', 'Draft', 'Closed'].map((s) => `<option ${a.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        </div>

        <div class="tm-modal-actions">
          ${isEdit ? '<button class="btn-sm-ghost text-danger me-auto" id="ae-delete"><i class="fa-solid fa-trash"></i> Delete</button>' : ''}
          <button class="btn-sm-ghost" data-close-modal="modal-asg-edit">Cancel</button>
          <button class="btn-sm-gradient" id="ae-save"><i class="fa-solid fa-paper-plane"></i> ${isEdit ? 'Save' : 'Publish'}</button>
        </div>
      </div>
    </div>`;

  let type = a.type;
  let fileUrl = a.file_url || null;
  let fileName = a.file_name || null;
  let pendingFile = null;

  const applyType = () => {
    document.getElementById('ae-type-label').textContent = type;
    document.querySelectorAll('#modal-asg-edit .ae-quiz-only').forEach((el) => (el.style.display = type === 'Quiz' ? '' : 'none'));
    document.querySelectorAll('#modal-asg-edit .ae-assign-only').forEach((el) => (el.style.display = type === 'Assignment' ? '' : 'none'));
  };
  const applyAudience = () => {
    document.getElementById('ae-batch-wrap').style.display = document.getElementById('ae-audience').value === 'Batch' ? '' : 'none';
  };
  applyType();
  applyAudience();
  renderQuizPreview();

  document.getElementById('ae-type').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    type = b.dataset.type;
    document.querySelectorAll('#ae-type button').forEach((x) => x.classList.toggle('active', x === b));
    applyType();
  });
  document.getElementById('ae-audience').addEventListener('change', applyAudience);
  document.getElementById('ae-file-btn').addEventListener('click', () => document.getElementById('ae-file').click());
  document.getElementById('ae-file').addEventListener('change', (e) => {
    pendingFile = e.target.files[0] || null;
    if (pendingFile) document.getElementById('ae-file-name').textContent = `${pendingFile.name} (${Math.round(pendingFile.size / 1024)} KB)`;
  });
  document.getElementById('ae-file-clear')?.addEventListener('click', () => {
    fileUrl = null; fileName = null; pendingFile = null;
    document.getElementById('ae-file-name').textContent = 'No file attached';
  });

  document.getElementById('ae-quiz-template').addEventListener('click', () => {
    downloadTextFile('quiz-template.csv', '﻿' + toCsv([
      ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Marks', 'Explanation'],
      ['What does HTML stand for?', 'Hyper Text Markup Language', 'High Text Machine Language', 'Hyperlink Text Mark Language', 'None of these', 'A', '1', 'HTML = HyperText Markup Language'],
      ['Which tag makes a line break?', '<lb>', '<br>', '<break>', '<line>', 'B', '1', ''],
      ['CSS is used for…', 'Database', 'Styling web pages', 'Server code', 'Networking', 'Styling web pages', '2', ''],
    ]));
  });
  const qInput = document.getElementById('ae-quiz-file');
  const qDrop = document.getElementById('ae-quiz-drop');
  qInput.addEventListener('change', () => qInput.files[0] && loadQuizFile(qInput.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => qDrop.addEventListener(ev, (e) => { e.preventDefault(); qDrop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => qDrop.addEventListener(ev, (e) => { e.preventDefault(); qDrop.classList.remove('over'); }));
  qDrop.addEventListener('drop', (e) => e.dataTransfer.files[0] && loadQuizFile(e.dataTransfer.files[0]));

  document.getElementById('ae-delete')?.addEventListener('click', async () => {
    if (!confirm(`Delete "${a.title}" and all its submissions?`)) return;
    const { error } = await sb.from('assignments').delete().eq('assignment_id', a.assignment_id);
    if (error) return showToast(error.message, 'error');
    showToast('Deleted.', 'success');
    closeModal('modal-asg-edit');
    loadAssignments(getStoredUser());
  });

  document.getElementById('ae-save').addEventListener('click', async () => {
    const profile = getStoredUser();
    const title = document.getElementById('ae-title').value.trim();
    const audience = document.getElementById('ae-audience').value;
    const batch_id = audience === 'Batch' ? document.getElementById('ae-batch').value || null : null;
    if (!title) return showToast('Title is required.', 'error');
    if (audience === 'Batch' && !batch_id) return showToast('Choose a batch (or pick another audience).', 'error');
    if (type === 'Quiz' && !(ASG_EDIT_QUESTIONS || []).length) return showToast('Upload a questions file for the quiz.', 'error');

    const btn = document.getElementById('ae-save');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Saving…';
    try {
      if (pendingFile) {
        const up = await uploadFileToBucket(ASG_BUCKET, pendingFile, 'material');
        fileUrl = up.url; fileName = up.name;
      }
      const due = document.getElementById('ae-due').value;
      const payload = {
        title,
        description: document.getElementById('ae-desc').value.trim() || null,
        type,
        audience,
        batch_id,
        due_date: due ? new Date(due).toISOString() : null,
        file_url: fileUrl,
        file_name: fileName,
        allow_late: document.getElementById('ae-late').checked,
        status: document.getElementById('ae-status').value,
      };
      if (type === 'Quiz') {
        payload.questions = ASG_EDIT_QUESTIONS;
        payload.total_marks = ASG_EDIT_QUESTIONS.reduce((s, q) => s + (Number(q.marks) || 1), 0);
        const t = document.getElementById('ae-time').value;
        payload.time_limit_minutes = t ? Number(t) : null;
        payload.show_answers = document.getElementById('ae-show').checked;
      } else {
        payload.questions = null;
        payload.total_marks = Number(document.getElementById('ae-marks').value) || 0;
        payload.time_limit_minutes = null;
      }

      const res = isEdit
        ? await sb.from('assignments').update(payload).eq('assignment_id', a.assignment_id)
        : await sb.from('assignments').insert({ ...payload, created_by: profile.user_id });
      if (res.error) throw res.error;

      const becamePublished = payload.status === 'Published' && (!isEdit || a.status !== 'Published');
      if (becamePublished) {
        const ids = await audienceUserIds(audience, batch_id);
        notifyUsers(ids, `New ${type.toLowerCase()}: ${title}`, payload.due_date ? `Due ${fmtDateTime(payload.due_date)}` : 'Open it from Assignments.', 'page-assignments');
      }
      await logActivity(profile.user_id, `${isEdit ? 'Updated' : 'Created'} ${type.toLowerCase()} "${title}"`);
      showToast(isEdit ? 'Saved.' : `${type} published.`, 'success');
      closeModal('modal-asg-edit');
      loadAssignments(profile);
    } catch (err) {
      console.error(err);
      const msg = /bucket/i.test(err.message || '') ? 'File storage bucket "assignments" is missing. Run the SQL patch.' : err.message;
      showToast(msg || 'Could not save.', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-paper-plane"></i> ${isEdit ? 'Save' : 'Publish'}`;
    }
  });
}

async function audienceUserIds(audience, batchId) {
  if (audience === 'Batch') {
    const { data } = await sb.from('interns').select('user_id').eq('batch_id', batchId);
    return (data || []).map((r) => r.user_id).filter(Boolean);
  }
  const roles = audience === 'All Interns' ? ['Intern'] : audience === 'All Employees' ? ['Employee'] : ['Intern', 'Employee'];
  const { data } = await sb.from('users').select('user_id').eq('status', 'Active').in('role', roles);
  return (data || []).map((r) => r.user_id);
}

async function loadQuizFile(file) {
  const label = document.getElementById('ae-quiz-label');
  label.textContent = `Reading ${file.name}…`;
  try {
    const rows = await readSpreadsheetFile(file);
    const { questions, errors } = parseQuizRows(rows);
    if (!questions.length) {
      label.textContent = 'Drop questions file or click to choose';
      return showToast(errors[0] || 'No valid questions found in that file.', 'error');
    }
    ASG_EDIT_QUESTIONS = questions;
    label.textContent = `${file.name} · ${questions.length} question${questions.length === 1 ? '' : 's'} loaded`;
    renderQuizPreview(errors);
  } catch (err) {
    console.error(err);
    label.textContent = 'Drop questions file or click to choose';
    showToast(err.message || 'Could not read that file.', 'error');
  }
}

function parseQuizRows(rows) {
  const questions = [];
  const errors = [];
  rows.forEach((r, idx) => {
    const q = pickCol(r, 'Question', 'Questions', 'Q', 'Question Text');
    if (!q) return;
    const options = [];
    'ABCDEFGH'.split('').forEach((L, i) => {
      const v = pickCol(r, `Option ${L}`, `Option${L}`, `Opt ${L}`, L, `Option ${i + 1}`, `Choice ${L}`, `Choice ${i + 1}`);
      if (v) options.push(v);
    });
    const rawAns = pickCol(r, 'Answer', 'Correct Answer', 'Correct', 'Key', 'Answer Key');
    let answer = -1;
    if (/^[A-Ha-h]$/.test(rawAns)) answer = rawAns.toUpperCase().charCodeAt(0) - 65;
    else if (/^(option\s*)?[A-Ha-h]$/i.test(rawAns)) answer = rawAns.slice(-1).toUpperCase().charCodeAt(0) - 65;
    else if (/^\d+$/.test(rawAns)) answer = Number(rawAns) - 1;
    else answer = options.findIndex((o) => o.toLowerCase() === rawAns.toLowerCase());

    if (options.length < 2) return errors.push(`Row ${idx + 2}: needs at least 2 options.`);
    if (answer < 0 || answer >= options.length) return errors.push(`Row ${idx + 2}: answer "${rawAns}" doesn't match an option.`);
    questions.push({
      q,
      options,
      answer,
      marks: Number(pickCol(r, 'Marks', 'Points', 'Score')) || 1,
      explanation: pickCol(r, 'Explanation', 'Reason', 'Solution') || '',
    });
  });
  return { questions, errors };
}

function renderQuizPreview(errors = []) {
  const box = document.getElementById('ae-quiz-preview');
  if (!box) return;
  const qs = ASG_EDIT_QUESTIONS || [];
  if (!qs.length) { box.innerHTML = ''; return; }
  const total = qs.reduce((s, q) => s + (Number(q.marks) || 1), 0);
  box.innerHTML = `
    <div class="d-flex justify-content-between mt-2 mb-1"><strong style="font-size:0.85rem;">${qs.length} questions · ${fmtScore(total)} marks</strong>
    ${errors.length ? `<span class="badge-soft warning">${errors.length} row(s) skipped</span>` : ''}</div>
    ${errors.length ? `<div class="text-secondary" style="font-size:0.75rem;">${errors.slice(0, 4).map(escapeHtml).join('<br>')}</div>` : ''}
    <ol class="quiz-preview-list">
      ${qs.slice(0, 5).map((q) => `<li><strong>${escapeHtml(q.q)}</strong>
        <div>${q.options.map((o, i) => `<span class="${i === q.answer ? 'ok' : ''}">${String.fromCharCode(65 + i)}. ${escapeHtml(o)}</span>`).join('')}</div></li>`).join('')}
    </ol>
    ${qs.length > 5 ? `<div class="text-secondary" style="font-size:0.78rem;">…and ${qs.length - 5} more</div>` : ''}`;
}

// =================== Manager: submissions & grading ===================
async function openAssignmentManager(id) {
  const a = ASG_CACHE.find((x) => x.assignment_id === id);
  if (!a) return;
  const [{ data: subs }, expectedIds] = await Promise.all([
    sb.from('assignment_submissions').select('*').eq('assignment_id', id).order('submitted_at', { ascending: false }),
    audienceUserIds(a.audience, a.batch_id),
  ]);
  const allIds = [...new Set([...(expectedIds || []), ...(subs || []).map((s) => s.user_id)])];
  const { data: people } = allIds.length ? await sb.from('users').select('user_id, user_name, user_email, role').in('user_id', allIds) : { data: [] };
  const pmap = {};
  (people || []).forEach((p) => (pmap[p.user_id] = p));
  const done = (subs || []).filter((s) => !(a.type === 'Quiz' && !s.answers));
  const doneIds = new Set(done.map((s) => s.user_id));
  const missing = (expectedIds || []).filter((uid) => !doneIds.has(uid));
  const avg = done.filter((s) => s.score != null && s.max_score).length
    ? Math.round((done.filter((s) => s.score != null && s.max_score).reduce((t, s) => t + s.score / s.max_score, 0) / done.filter((s) => s.score != null && s.max_score).length) * 100) + '%'
    : '-';

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-asg-man">
      <div class="tm-modal wide" style="max-width:960px;">
        <div class="tm-modal-head">
          <div>
            <h3>${escapeHtml(a.title)}</h3>
            <p class="mb-0" style="font-size:0.82rem;">${escapeHtml(a.type)} · ${escapeHtml(asgAudienceLabel(a))} · ${a.due_date ? 'Due ' + fmtDateTime(a.due_date) : 'No due date'} · ${fmtScore(a.total_marks)} marks</p>
          </div>
          <button class="tm-modal-close" data-close-modal="modal-asg-man">&times;</button>
        </div>
        <div class="bento-grid mb-3" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));">
          <div class="glass-card" style="padding:0.9rem;"><div class="stat-value" style="font-size:1.4rem;">${done.length}</div><div class="stat-label">Submitted</div></div>
          <div class="glass-card" style="padding:0.9rem;"><div class="stat-value" style="font-size:1.4rem;">${missing.length}</div><div class="stat-label">Not submitted</div></div>
          <div class="glass-card" style="padding:0.9rem;"><div class="stat-value" style="font-size:1.4rem;">${done.filter((s) => s.status === 'Graded').length}</div><div class="stat-label">Graded</div></div>
          <div class="glass-card" style="padding:0.9rem;"><div class="stat-value" style="font-size:1.4rem;">${avg}</div><div class="stat-label">Average</div></div>
        </div>
        ${a.description ? `<p class="mb-2" style="white-space:pre-wrap;">${escapeHtml(a.description)}</p>` : ''}
        ${a.file_url ? `<a class="file-chip mb-3" href="${escapeHtml(a.file_url)}" target="_blank" rel="noopener"><i class="fa-solid fa-paperclip"></i> ${escapeHtml(a.file_name || 'Attachment')}</a>` : ''}

        <div class="tm-tabs">
          <div class="tm-tab active" data-am-tab="subs">Submissions (${done.length})</div>
          <div class="tm-tab" data-am-tab="missing">Not submitted (${missing.length})</div>
          ${a.type === 'Quiz' ? `<div class="tm-tab" data-am-tab="questions">Questions (${(a.questions || []).length})</div>` : ''}
        </div>

        <div class="tm-tab-panel active" id="am-panel-subs">
          <div class="tm-table-wrap"><table class="tm-table">
            <thead><tr><th>Student</th><th>Submitted</th><th>Work</th><th>Status</th><th>Score</th><th></th></tr></thead>
            <tbody>${done.length ? done.map((s) => {
              const p = pmap[s.user_id] || {};
              return `<tr>
                <td><div class="person-cell">${avatarHtml(p.user_name)}<div><div class="p-name">${escapeHtml(p.user_name || '—')}</div><div class="p-sub">${escapeHtml(p.user_email || '')}</div></div></div></td>
                <td>${fmtDateTime(s.submitted_at)}</td>
                <td>${s.file_url ? `<a href="${escapeHtml(s.file_url)}" target="_blank" rel="noopener"><i class="fa-solid fa-paperclip"></i> ${escapeHtml((s.file_name || 'File').slice(0, 24))}</a>` : ''}
                    ${s.submission_text ? `<div class="text-secondary" style="font-size:0.78rem;max-width:220px;">${escapeHtml(s.submission_text.slice(0, 90))}</div>` : ''}
                    ${a.type === 'Quiz' ? '<span class="text-secondary">Auto-graded quiz</span>' : ''}</td>
                <td><span class="badge-soft ${s.status === 'Graded' ? 'success' : s.status === 'Late' ? 'danger' : 'info'}">${escapeHtml(s.status)}</span></td>
                <td><strong>${fmtScore(s.score)}</strong> / ${fmtScore(s.max_score ?? a.total_marks)}</td>
                <td><button class="btn-sm-ghost" data-grade="${s.submission_id}">${a.type === 'Quiz' ? 'Review' : s.status === 'Graded' ? 'Edit grade' : 'Grade'}</button></td>
              </tr>`;
            }).join('') : '<tr class="tm-empty-row"><td colspan="6">No submissions yet.</td></tr>'}</tbody>
          </table></div>
        </div>

        <div class="tm-tab-panel" id="am-panel-missing">
          ${missing.length ? `<div class="pick-list" style="max-height:320px;">${missing.map((uid) => {
            const p = pmap[uid] || {};
            return `<div class="pick-row">${avatarHtml(p.user_name, null, 30)}<span><strong>${escapeHtml(p.user_name || '—')}</strong><small>${escapeHtml(p.user_email || '')}</small></span></div>`;
          }).join('')}</div>
          <button class="btn-sm-ghost mt-2" id="am-remind"><i class="fa-regular fa-bell"></i> Send reminder to ${missing.length}</button>` : '<p class="text-secondary">Everyone has submitted. 🎉</p>'}
        </div>

        ${a.type === 'Quiz' ? `<div class="tm-tab-panel" id="am-panel-questions"><ol class="quiz-preview-list">
          ${(a.questions || []).map((q) => `<li><strong>${escapeHtml(q.q)}</strong> <small class="text-secondary">(${fmtScore(q.marks)} mark${q.marks == 1 ? '' : 's'})</small>
            <div>${q.options.map((o, i) => `<span class="${i === q.answer ? 'ok' : ''}">${String.fromCharCode(65 + i)}. ${escapeHtml(o)}</span>`).join('')}</div></li>`).join('')}
        </ol></div>` : ''}

        <div class="tm-modal-actions">
          <button class="btn-sm-ghost me-auto" id="am-export"><i class="fa-solid fa-download"></i> Export results</button>
          <button class="btn-sm-ghost" id="am-edit"><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="btn-sm-ghost" data-close-modal="modal-asg-man">Close</button>
        </div>
      </div>
    </div>`;

  document.querySelectorAll('#modal-asg-man [data-am-tab]').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('#modal-asg-man [data-am-tab]').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('#modal-asg-man .tm-tab-panel').forEach((p) => p.classList.toggle('active', p.id === `am-panel-${t.dataset.amTab}`));
  }));
<<<<<<< HEAD
  if (!isManagerRole(getStoredUser())) document.getElementById('am-edit').style.display = 'none'; // mentors grade, managers edit
=======
>>>>>>> 3e563af12ad87a828f24b680d1951b23b7571381
  document.getElementById('am-edit').addEventListener('click', () => openAssignmentEditor(id));
  document.getElementById('am-remind')?.addEventListener('click', async () => {
    await notifyUsers(missing, `Reminder: ${a.title}`, a.due_date ? `Please submit before ${fmtDateTime(a.due_date)}.` : 'Please submit your work.', 'page-assignments');
    showToast(`Reminder sent to ${missing.length}.`, 'success');
  });
  document.getElementById('am-export').addEventListener('click', () => {
    const rows = [['Name', 'Email', 'Status', 'Submitted at', 'Score', 'Max', 'Feedback', 'File']];
    done.forEach((s) => {
      const p = pmap[s.user_id] || {};
      rows.push([p.user_name, p.user_email, s.status, fmtDateTime(s.submitted_at), s.score ?? '', s.max_score ?? a.total_marks, s.feedback || '', s.file_url || '']);
    });
    missing.forEach((uid) => { const p = pmap[uid] || {}; rows.push([p.user_name, p.user_email, 'Not submitted', '', '', a.total_marks, '', '']); });
    downloadTextFile(`${a.title.replace(/[^a-z0-9]+/gi, '-')}-results.csv`, '﻿' + toCsv(rows));
  });
  document.querySelectorAll('#modal-asg-man [data-grade]').forEach((b) => b.addEventListener('click', () => {
    const s = done.find((x) => x.submission_id === b.dataset.grade);
    openGradeModal(a, s, pmap[s.user_id] || {});
  }));
}

function openGradeModal(a, s, person) {
  const isQuiz = a.type === 'Quiz';
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-asg-grade" style="z-index:1600;">
      <div class="tm-modal">
        <div class="tm-modal-head"><h3>${escapeHtml(person.user_name || 'Submission')}</h3><button class="tm-modal-close" data-close-modal="modal-asg-grade">&times;</button></div>
        <p class="mb-2" style="font-size:0.82rem;">Submitted ${fmtDateTime(s.submitted_at)} · ${escapeHtml(s.status)}</p>
        ${s.submission_text ? `<div class="answer-box">${escapeHtml(s.submission_text)}</div>` : ''}
        ${s.file_url ? `<a class="file-chip mb-2" href="${escapeHtml(s.file_url)}" target="_blank" rel="noopener"><i class="fa-solid fa-paperclip"></i> ${escapeHtml(s.file_name || 'Open file')}</a>` : ''}
        ${isQuiz ? quizReviewHtml(a, s.answers || []) : ''}
        <div class="field-row mt-2">
          <div class="field"><label>Score (out of ${fmtScore(s.max_score ?? a.total_marks)})</label>
            <input type="number" min="0" step="0.5" max="${s.max_score ?? a.total_marks}" class="form-control-glass" style="padding-left:1rem;" id="gr-score" value="${s.score ?? ''}" /></div>
        </div>
        <div class="field"><label>Feedback</label><textarea class="form-control-glass" id="gr-feedback" placeholder="Well done! / What to improve…">${escapeHtml(s.feedback || '')}</textarea></div>
        <div class="tm-modal-actions">
          <button class="btn-sm-ghost" data-close-modal="modal-asg-grade">Cancel</button>
          <button class="btn-sm-gradient" id="gr-save"><i class="fa-solid fa-check"></i> Save grade</button>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-root').appendChild(wrap.firstElementChild);
  document.getElementById('gr-save').addEventListener('click', async () => {
    const profile = getStoredUser();
    const scoreRaw = document.getElementById('gr-score').value;
    const patch = {
      score: scoreRaw === '' ? null : Number(scoreRaw),
      max_score: s.max_score ?? a.total_marks,
      feedback: document.getElementById('gr-feedback').value.trim() || null,
      status: 'Graded',
      graded_by: profile.user_id,
      graded_at: new Date().toISOString(),
    };
    const { error } = await sb.from('assignment_submissions').update(patch).eq('submission_id', s.submission_id);
    if (error) return showToast(error.message, 'error');
    notifyUsers([s.user_id], `Marks for "${a.title}"`, `You scored ${fmtScore(patch.score)} / ${fmtScore(patch.max_score)}.`, 'page-assignments');
    showToast('Grade saved.', 'success');
    document.getElementById('modal-asg-grade').remove();
    await loadAssignments(profile);
    openAssignmentManager(a.assignment_id);
  });
}

function quizReviewHtml(a, answers) {
  return `<ol class="quiz-review">${(a.questions || []).map((q, i) => {
    const mine = answers[i];
    const ok = mine === q.answer;
    return `<li class="${ok ? 'ok' : 'bad'}">
      <div class="qr-q">${escapeHtml(q.q)} <small>(${fmtScore(q.marks)})</small></div>
      ${q.options.map((o, j) => `<div class="qr-opt ${j === q.answer ? 'correct' : ''} ${j === mine && !ok ? 'wrong' : ''}">${String.fromCharCode(65 + j)}. ${escapeHtml(o)}
        ${j === q.answer ? '<i class="fa-solid fa-check"></i>' : j === mine ? '<i class="fa-solid fa-xmark"></i>' : ''}</div>`).join('')}
      ${mine === null || mine === undefined ? '<div class="qr-skip">Not answered</div>' : ''}
      ${q.explanation ? `<div class="qr-exp"><i class="fa-regular fa-lightbulb"></i> ${escapeHtml(q.explanation)}</div>` : ''}
    </li>`;
  }).join('')}</ol>`;
}

// =================== Student / employee view ===================
function openAssignmentForStudent(id) {
  const a = ASG_CACHE.find((x) => x.assignment_id === id);
  if (!a) return;
  if (a.type === 'Quiz') return openQuizIntro(a);
  const profile = getStoredUser();
  const s = ASG_MY_SUBS[id];
  const graded = s && (s.status === 'Graded' || s.status === 'Returned');
  const late = isPastDue(a);
  const canSubmit = !graded && a.status !== 'Closed' && (!late || a.allow_late !== false);

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-asg-stu">
      <div class="tm-modal wide">
        <div class="tm-modal-head">
          <div><h3>${escapeHtml(a.title)}</h3>
          <p class="mb-0" style="font-size:0.82rem;">${a.due_date ? `<span class="${late ? 'text-danger' : ''}">Due ${fmtDateTime(a.due_date)}</span>` : 'No due date'} · ${fmtScore(a.total_marks)} marks</p></div>
          <button class="tm-modal-close" data-close-modal="modal-asg-stu">&times;</button>
        </div>
        ${a.description ? `<div class="answer-box" style="white-space:pre-wrap;">${escapeHtml(a.description)}</div>` : ''}
        ${a.file_url ? `<a class="file-chip big mb-3" href="${escapeHtml(a.file_url)}" target="_blank" rel="noopener" download><i class="fa-solid fa-file-arrow-down"></i><span><strong>${escapeHtml(a.file_name || 'Assignment file')}</strong><small>Tap to open / download</small></span></a>` : ''}

        ${graded ? `<div class="grade-banner"><div class="grade-score">${fmtScore(s.score)}<small>/ ${fmtScore(s.max_score ?? a.total_marks)}</small></div>
          <div><strong>Graded</strong>${s.feedback ? `<p class="mb-0">${escapeHtml(s.feedback)}</p>` : ''}</div></div>` : ''}

        ${s ? `<h4 class="sub-h">Your submission <span class="badge-soft ${s.status === 'Late' ? 'danger' : 'info'}">${escapeHtml(s.status)}</span></h4>
          <p class="mb-1" style="font-size:0.8rem;">Submitted ${fmtDateTime(s.submitted_at)}</p>
          ${s.submission_text ? `<div class="answer-box">${escapeHtml(s.submission_text)}</div>` : ''}
          ${s.file_url ? `<a class="file-chip mb-2" href="${escapeHtml(s.file_url)}" target="_blank" rel="noopener"><i class="fa-solid fa-paperclip"></i> ${escapeHtml(s.file_name || 'Your file')}</a>` : ''}` : ''}

        ${canSubmit ? `
          <h4 class="sub-h">${s ? 'Update submission' : 'Submit your work'}</h4>
          <div class="field"><label>Answer / notes</label><textarea class="form-control-glass" id="st-text" placeholder="Write your answer or add a note for your mentor…">${escapeHtml(s?.submission_text || '')}</textarea></div>
          <label class="drop-zone" id="st-drop">
            <input type="file" id="st-file" hidden />
            <i class="fa-solid fa-cloud-arrow-up"></i><span id="st-file-label">Attach your file (PDF, Word, ZIP, image…)</span>
          </label>
          ${late ? '<p class="text-danger mt-2" style="font-size:0.82rem;"><i class="fa-solid fa-triangle-exclamation"></i> The due date has passed — this will be marked late.</p>' : ''}`
        : !graded && !s ? `<p class="text-danger"><i class="fa-solid fa-lock"></i> Submissions are closed for this assignment.</p>` : ''}

        <div class="tm-modal-actions">
          <button class="btn-sm-ghost" data-close-modal="modal-asg-stu">Close</button>
          ${canSubmit ? `<button class="btn-sm-gradient" id="st-submit"><i class="fa-solid fa-paper-plane"></i> ${s ? 'Resubmit' : 'Submit'}</button>` : ''}
        </div>
      </div>
    </div>`;

  if (!canSubmit) return;
  let file = null;
  const input = document.getElementById('st-file');
  const drop = document.getElementById('st-drop');
  const setFile = (f) => { file = f; document.getElementById('st-file-label').textContent = f ? `${f.name} (${Math.round(f.size / 1024)} KB)` : 'Attach your file'; };
  input.addEventListener('change', () => setFile(input.files[0] || null));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && setFile(e.dataTransfer.files[0]));

  document.getElementById('st-submit').addEventListener('click', async () => {
    const text = document.getElementById('st-text').value.trim();
    if (!text && !file && !s?.file_url) return showToast('Add an answer or attach a file.', 'error');
    const btn = document.getElementById('st-submit');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Submitting…';
    try {
      let fileUrl = s?.file_url || null;
      let fileName = s?.file_name || null;
      if (file) {
        const up = await uploadFileToBucket(ASG_BUCKET, file, `submissions/${a.assignment_id}`);
        fileUrl = up.url; fileName = up.name;
      }
      const row = {
        assignment_id: a.assignment_id,
        user_id: profile.user_id,
        submission_text: text || null,
        file_url: fileUrl,
        file_name: fileName,
        max_score: a.total_marks,
        status: isPastDue(a) ? 'Late' : 'Submitted',
        submitted_at: new Date().toISOString(),
      };
      const { error } = await sb.from('assignment_submissions').upsert(row, { onConflict: 'assignment_id,user_id' });
      if (error) throw error;
      if (a.created_by) notifyUsers([a.created_by], 'New submission', `${profile.user_name} submitted "${a.title}".`, 'page-assignments');
      await logActivity(profile.user_id, `Submitted assignment "${a.title}"`);
      showToast('Submitted! Your mentor will be notified.', 'success');
      closeModal('modal-asg-stu');
      loadAssignments(profile);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Submission failed.', 'error');
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Submit';
    }
  });
}

function openQuizIntro(a) {
  const s = ASG_MY_SUBS[a.assignment_id];
  const finished = s && s.answers;
  const late = isPastDue(a);
  const closed = a.status === 'Closed' || (late && a.allow_late === false);
  const qs = a.questions || [];

  let body;
  if (finished) {
    const pct = s.max_score ? Math.round((s.score / s.max_score) * 100) : 0;
    body = `<div class="grade-banner"><div class="grade-score">${fmtScore(s.score)}<small>/ ${fmtScore(s.max_score)}</small></div>
      <div><strong>${pct >= 80 ? 'Excellent work! 🎉' : pct >= 50 ? 'Good effort 👍' : 'Keep practising 💪'}</strong><p class="mb-0">${pct}% · submitted ${fmtDateTime(s.submitted_at)}</p>
      ${s.feedback ? `<p class="mb-0 mt-1">${escapeHtml(s.feedback)}</p>` : ''}</div></div>
      ${a.show_answers !== false ? quizReviewHtml(a, s.answers) : '<p class="text-secondary">Answers are hidden for this quiz.</p>'}`;
  } else {
    const remaining = s && a.time_limit_minutes ? Math.max(0, a.time_limit_minutes * 60 - (Date.now() - new Date(s.started_at || s.submitted_at).getTime()) / 1000) : null;
    body = `
      <div class="quiz-intro">
        <div class="qi-stat"><i class="fa-solid fa-list-ol"></i><strong>${qs.length}</strong><span>questions</span></div>
        <div class="qi-stat"><i class="fa-solid fa-star"></i><strong>${fmtScore(a.total_marks)}</strong><span>marks</span></div>
        <div class="qi-stat"><i class="fa-regular fa-clock"></i><strong>${a.time_limit_minutes || '∞'}</strong><span>${a.time_limit_minutes ? 'minutes' : 'no limit'}</span></div>
      </div>
      ${a.description ? `<div class="answer-box" style="white-space:pre-wrap;">${escapeHtml(a.description)}</div>` : ''}
      ${a.file_url ? `<a class="file-chip mb-2" href="${escapeHtml(a.file_url)}" target="_blank" rel="noopener"><i class="fa-solid fa-paperclip"></i> ${escapeHtml(a.file_name || 'Reference file')}</a>` : ''}
      <ul class="quiz-rules">
        <li>You get <strong>one attempt</strong>. Once you start, the timer keeps running even if you close the page.</li>
        <li>Your score is shown as soon as you submit.</li>
        ${a.due_date ? `<li>Due ${fmtDateTime(a.due_date)}${late ? ' — <span class="text-danger">past due</span>' : ''}.</li>` : ''}
      </ul>
      ${s && remaining !== null && remaining <= 0 ? '<p class="text-danger">Your time is up. Submitting your saved answers.</p>' : ''}
      ${closed ? '<p class="text-danger"><i class="fa-solid fa-lock"></i> This quiz is closed.</p>' : ''}`;
  }

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-quiz-intro">
      <div class="tm-modal wide">
        <div class="tm-modal-head"><div><h3>${escapeHtml(a.title)}</h3><p class="mb-0" style="font-size:0.82rem;">Quiz</p></div><button class="tm-modal-close" data-close-modal="modal-quiz-intro">&times;</button></div>
        ${body}
        <div class="tm-modal-actions">
          <button class="btn-sm-ghost" data-close-modal="modal-quiz-intro">Close</button>
          ${!finished && !closed ? `<button class="btn-gradient" id="qi-start"><i class="fa-solid fa-play"></i> ${s ? 'Resume quiz' : 'Start quiz'}</button>` : ''}
        </div>
      </div>
    </div>`;
  document.getElementById('qi-start')?.addEventListener('click', () => startQuiz(a));
}

async function startQuiz(a) {
  const profile = getStoredUser();
  let s = ASG_MY_SUBS[a.assignment_id];
  if (!s) {
    // Record the attempt start so refreshing can't reset the timer or allow a retake.
    const { data, error } = await sb.from('assignment_submissions').insert({
      assignment_id: a.assignment_id,
      user_id: profile.user_id,
      status: 'Submitted',
      max_score: a.total_marks,
      started_at: new Date().toISOString(),
      submitted_at: new Date().toISOString(),
    }).select().single();
    if (error) return showToast(error.message, 'error');
    s = data;
    ASG_MY_SUBS[a.assignment_id] = s;
  }
  const qs = a.questions || [];
  const draftKey = `quiz_draft_${a.assignment_id}_${profile.user_id}`;
  let answers;
  try { answers = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch (e) { answers = null; }
  if (!Array.isArray(answers) || answers.length !== qs.length) answers = qs.map(() => null);
  let current = 0;
  const startedAt = new Date(s.started_at || s.submitted_at).getTime();
  const limitMs = a.time_limit_minutes ? a.time_limit_minutes * 60000 : null;

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show quiz-runner-backdrop" id="modal-quiz">
      <div class="tm-modal quiz-runner">
        <div class="quiz-top">
          <div><strong>${escapeHtml(a.title)}</strong><div class="text-secondary" style="font-size:0.78rem;" id="qz-pos"></div></div>
          <div class="d-flex align-items-center gap-2">
            ${limitMs ? '<div class="quiz-timer" id="qz-timer"><i class="fa-regular fa-clock"></i> <span>--:--</span></div>' : ''}
            <button class="icon-btn-sm" id="qz-exit" title="Save & exit (timer keeps running)"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>
        <div class="quiz-dots" id="qz-dots"></div>
        <div class="quiz-body" id="qz-body"></div>
        <div class="tm-modal-actions">
          <button class="btn-sm-ghost me-auto" id="qz-prev"><i class="fa-solid fa-arrow-left"></i> Back</button>
          <button class="btn-sm-ghost" id="qz-next">Next <i class="fa-solid fa-arrow-right"></i></button>
          <button class="btn-sm-gradient" id="qz-submit"><i class="fa-solid fa-check"></i> Submit quiz</button>
        </div>
      </div>
    </div>`;

  const backdrop = document.getElementById('modal-quiz');
  // Tapping outside must not close the quiz by accident.
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) e.stopPropagation(); });

  const draw = () => {
    const q = qs[current];
    document.getElementById('qz-pos').textContent = `Question ${current + 1} of ${qs.length} · ${answers.filter((x) => x !== null).length} answered`;
    document.getElementById('qz-dots').innerHTML = qs.map((_, i) => `<button class="${i === current ? 'cur' : ''} ${answers[i] !== null ? 'done' : ''}" data-go="${i}">${i + 1}</button>`).join('');
    document.getElementById('qz-body').innerHTML = `
      <div class="quiz-q">${escapeHtml(q.q)}<small>${fmtScore(q.marks)} mark${q.marks == 1 ? '' : 's'}</small></div>
      <div class="quiz-opts">${q.options.map((o, i) => `
        <button class="quiz-opt ${answers[current] === i ? 'sel' : ''}" data-opt="${i}"><span class="ql">${String.fromCharCode(65 + i)}</span><span>${escapeHtml(o)}</span></button>`).join('')}</div>`;
    document.getElementById('qz-prev').disabled = current === 0;
    document.getElementById('qz-next').style.display = current === qs.length - 1 ? 'none' : '';
  };
  draw();

  backdrop.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-opt]');
    if (opt) {
      answers[current] = Number(opt.dataset.opt);
      localStorage.setItem(draftKey, JSON.stringify(answers));
      draw();
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) { current = Number(go.dataset.go); draw(); }
  });
  document.getElementById('qz-prev').addEventListener('click', () => { if (current > 0) { current--; draw(); } });
  document.getElementById('qz-next').addEventListener('click', () => { if (current < qs.length - 1) { current++; draw(); } });

  let submitting = false;
  const finish = async (auto) => {
    if (submitting) return;
    const unanswered = answers.filter((x) => x === null).length;
    if (!auto && unanswered && !confirm(`You have ${unanswered} unanswered question(s). Submit anyway?`)) return;
    submitting = true;
    clearInterval(ASG_QUIZ_TIMER);
    const score = qs.reduce((t, q, i) => t + (answers[i] === q.answer ? Number(q.marks) || 1 : 0), 0);
    const { error } = await sb.from('assignment_submissions').update({
      answers,
      score,
      max_score: a.total_marks,
      status: 'Graded',
      graded_at: new Date().toISOString(),
      submitted_at: new Date().toISOString(),
    }).eq('submission_id', s.submission_id);
    if (error) { submitting = false; return showToast(error.message, 'error'); }
    localStorage.removeItem(draftKey);
    if (a.created_by) notifyUsers([a.created_by], 'Quiz completed', `${profile.user_name} scored ${fmtScore(score)}/${fmtScore(a.total_marks)} in "${a.title}".`, 'page-assignments');
    await logActivity(profile.user_id, `Completed quiz "${a.title}" (${score}/${a.total_marks})`);
    if (auto) showToast("Time's up! Your quiz was submitted.", 'success');
    await loadAssignments(profile);
    openQuizIntro(a);
    if (typeof launchConfetti === 'function' && a.total_marks && score / a.total_marks >= 0.8) launchConfetti();
  };
  document.getElementById('qz-submit').addEventListener('click', () => finish(false));
  document.getElementById('qz-exit').addEventListener('click', () => {
    clearInterval(ASG_QUIZ_TIMER);
    backdrop.remove();
    showToast(limitMs ? 'Answers saved. Your timer is still running — come back soon.' : 'Answers saved. Resume any time.', 'success');
    loadAssignments(profile);
  });

  if (limitMs) {
    const tick = () => {
      const left = limitMs - (Date.now() - startedAt);
      const el = document.querySelector('#qz-timer span');
      if (!el) return clearInterval(ASG_QUIZ_TIMER);
      if (left <= 0) { el.textContent = '00:00'; return finish(true); }
      const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
      el.textContent = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      document.getElementById('qz-timer').classList.toggle('low', left < 60000);
    };
    clearInterval(ASG_QUIZ_TIMER);
    tick();
    ASG_QUIZ_TIMER = setInterval(tick, 1000);
  }
}

// Little celebration for high quiz scores
function launchConfetti() {
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:3000;';
  c.width = innerWidth; c.height = innerHeight;
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  const colors = ['#6366f1', '#22d3ee', '#f59e0b', '#10b981', '#ec4899'];
  const parts = Array.from({ length: 140 }, () => ({ x: innerWidth / 2, y: innerHeight / 3, vx: (Math.random() - 0.5) * 14, vy: Math.random() * -12 - 2, r: Math.random() * 6 + 3, c: colors[(Math.random() * colors.length) | 0], a: Math.random() * 6 }));
  let t = 0;
  (function frame() {
    ctx.clearRect(0, 0, c.width, c.height);
    parts.forEach((p) => { p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.a += 0.2; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); });
    if (++t < 160) requestAnimationFrame(frame); else c.remove();
  })();
}
