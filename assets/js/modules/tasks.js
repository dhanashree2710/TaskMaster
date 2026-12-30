// ===========================================
// Tasks module — Jira-style
// • Assign to people, or to a batch (all or some of its members)
// • Each task has a key (TM-123), type, start → due period, estimate,
//   logged time (work log), comments and a change history
// • Views: Board (kanban), List, Timeline (allocation period)
// Import from Excel lives in tasks-import.js, reports in performance.js.
// ===========================================
let TASKS_CACHE = [];
let TASKS_VIEW = 'kanban';
let TASK_CTX = { users: [], batches: [], members: [], teams: [], teamMembers: [], ledTeamIds: [], canAssign: false, canManage: false, mentorBatchIds: [] };

const TASK_TYPES = ['Task', 'Story', 'Bug', 'Learning', 'Research', 'Review'];
const TASK_TYPE_ICON = { Task: 'fa-square-check', Story: 'fa-bookmark', Bug: 'fa-bug', Learning: 'fa-graduation-cap', Research: 'fa-magnifying-glass', Review: 'fa-eye' };
const TASK_SELECT = '*, assignee:users!tasks_assigned_to_fkey(user_id,user_name,user_email,role), assigner:users!tasks_assigned_by_fkey(user_id,user_name)';
// Columns added by supabase/patch_tasks_jira_presence_push.sql — stripped if the patch isn't installed yet.
const TASK_NEW_COLUMNS = ['task_type', 'batch_id', 'group_id', 'started_at', 'completed_at', 'import_source', 'team_id', 'team_leader_id'];

function taskKey(t) { return t && t.task_number ? `TM-${t.task_number}` : ''; }
function taskTypeIcon(type) { return TASK_TYPE_ICON[type] || TASK_TYPE_ICON.Task; }
function newGroupId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
}

function renderTasksSection() {
  return `
    <div class="module-head">
      <div>
        <span class="section-kicker">Work</span>
        <h2>Tasks</h2>
        <p>Plan work for people and batches, track time and progress, and see who delivers on time.</p>
      </div>
      <div class="d-flex gap-2 align-items-center flex-wrap">
        <div class="view-toggle">
          <button data-task-view="kanban" class="active" title="Board"><i class="fa-solid fa-table-cells-large"></i></button>
          <button data-task-view="list" title="List"><i class="fa-solid fa-list"></i></button>
          <button data-task-view="timeline" title="Timeline"><i class="fa-solid fa-chart-gantt"></i></button>
        </div>
        <button class="btn-sm-ghost" id="task-import-btn" style="display:none;"><i class="fa-solid fa-file-import"></i> Import from Excel</button>
        <button class="btn-gradient" id="task-new-btn"><i class="fa-solid fa-plus"></i> New task</button>
      </div>
    </div>

    <div class="task-summary" id="task-summary"></div>

    <div class="filter-bar">
      <input type="text" class="form-control-tm search" id="task-filter-search" placeholder="Search title or key (TM-12)…" />
      <select class="form-select-tm" id="task-filter-status">
        <option value="">All status</option><option>Pending</option><option>In Progress</option><option>Completed</option><option>Overdue</option>
      </select>
      <select class="form-select-tm" id="task-filter-priority">
        <option value="">All priority</option><option>Low</option><option>Medium</option><option>High</option><option>Urgent</option>
      </select>
      <select class="form-select-tm" id="task-filter-type"><option value="">All types</option>${TASK_TYPES.map((t) => `<option>${t}</option>`).join('')}</select>
      <select class="form-select-tm" id="task-filter-batch" style="display:none;"><option value="">All batches</option></select>
      <select class="form-select-tm" id="task-filter-assignee"><option value="">All people</option></select>
      <span class="filter-count" id="task-filter-count"></span>
    </div>

    <div id="task-kanban" class="kanban-wrap"></div>
    <div id="task-list-wrap" class="tm-table-wrap" style="display:none;">
      <table class="tm-table">
        <thead><tr><th>Key</th><th>Task</th><th>Assignee</th><th>Batch</th><th>Priority</th><th>Status</th><th>Period</th><th>Time</th><th>Progress</th></tr></thead>
        <tbody id="task-list-body"></tbody>
      </table>
    </div>
    <div id="task-timeline" style="display:none;"></div>
  `;
}

async function loadTaskContext(profile) {
  const roleMeta = ROLE_LABELS[profile.role] || ROLE_LABELS.Employee;
  const canManage = !!roleMeta.canManageTeam;
  const mentorBatches = (typeof currentProfile !== 'undefined' && currentProfile?.mentorOf) || [];
  let [users, allBatches, members, allTeams, teamMembers] = await Promise.all([
    fetchActiveUsers().catch(() => []),
    fetchBatches().catch(() => []),
    sb.from('interns').select('intern_id, user_id, first_name, middle_name, last_name, batch_id, enrollment_no, status').not('batch_id', 'is', null)
      .then((r) => r.data || []).catch(() => []),
    sb.from('teams').select('*').eq('status', 'Active').order('team_name').then((r) => (r.error ? null : r.data || [])).catch(() => null),
    sb.from('team_members').select('team_id, user_id').then((r) => (r.error ? [] : r.data || [])).catch(() => []),
  ]);
  const teamsTableOk = allTeams !== null; // false until patch_teams_team_leaders.sql is run
  allTeams = allTeams || [];
  const mentorBatchIds = mentorBatches.map((b) => b.batch_id);
  // Teams I lead or created (managers: all teams) — I can give tasks to these.
  const myTeams = canManage ? allTeams : allTeams.filter((t) => t.team_leader_id === profile.user_id || t.created_by === profile.user_id);
  const ledTeamIds = allTeams.filter((t) => t.team_leader_id === profile.user_id).map((t) => t.team_id);
  const myTeamUserIds = new Set(teamMembers.filter((m) => myTeams.some((t) => t.team_id === m.team_id)).map((m) => m.user_id));
  TASK_CTX = {
    canManage,
    canAssign: canManage || mentorBatchIds.length > 0 || myTeams.length > 0,
    mentorBatchIds,
    teams: myTeams,
    allTeams,
    teamsTableOk,
    teamMembers,
    ledTeamIds,
    // Batches you may assign to (all for managers, your own for mentors); allBatches is for labels.
    batches: canManage ? allBatches : allBatches.filter((b) => mentorBatchIds.includes(b.batch_id)),
    allBatches,
    members: canManage ? members : members.filter((m) => mentorBatchIds.includes(m.batch_id)),
    // Mentors may only assign to their own batch members (and themselves).
    // Team leaders: the members of the teams they lead.
    users: canManage ? users : users.filter((u) => u.user_id === profile.user_id || myTeamUserIds.has(u.user_id)
      || members.some((m) => m.user_id === u.user_id && mentorBatchIds.includes(m.batch_id))),
  };
  return TASK_CTX;
}

function teamLabel(teamId) {
  return ((TASK_CTX.allTeams || []).find((t) => t.team_id === teamId) || {}).team_name || '';
}
function userName(userId) {
  return ((TASK_CTX.users || []).find((u) => u.user_id === userId) || {}).user_name || '';
}

function batchLabel(batchId) {
  const b = (TASK_CTX.allBatches || TASK_CTX.batches || []).find((x) => x.batch_id === batchId) || (typeof BATCH_CACHE !== 'undefined' ? (BATCH_CACHE || []).find((x) => x.batch_id === batchId) : null);
  return b ? (b.batch_code || b.batch_name) : '';
}

async function initTasks(profile) {
  await loadTaskContext(profile);
  const { canManage, canAssign } = TASK_CTX;

  document.getElementById('task-new-btn').addEventListener('click', () => openTaskModal(profile));
  if (canAssign) {
    const imp = document.getElementById('task-import-btn');
    imp.style.display = '';
    imp.addEventListener('click', () => openTaskImport(profile));
  }
  document.querySelectorAll('[data-task-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-task-view]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      TASKS_VIEW = btn.dataset.taskView;
      renderTaskViews();
    });
  });
  ['task-filter-search', 'task-filter-status', 'task-filter-priority', 'task-filter-assignee', 'task-filter-batch', 'task-filter-type'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderTaskViews);
    document.getElementById(id).addEventListener('change', renderTaskViews);
  });

  const assigneeSel = document.getElementById('task-filter-assignee');
  if (canAssign) {
    assigneeSel.innerHTML = '<option value="">All people</option>' + TASK_CTX.users.map((u) => `<option value="${u.user_id}">${escapeHtml(u.user_name)}</option>`).join('');
  } else assigneeSel.style.display = 'none';
  if (TASK_CTX.batches.length) {
    const bs = document.getElementById('task-filter-batch');
    bs.style.display = '';
    bs.innerHTML = '<option value="">All batches</option>' + TASK_CTX.batches.map((b) => `<option value="${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('');
  }

  await loadTasks(profile, canManage);
  remindDueTasks(profile);

  sb.channel('tasks-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => loadTasks(profile, canManage))
    .subscribe();
}

async function loadTasks(profile, canManage) {
  let query = sb.from('tasks').select(TASK_SELECT).order('due_date', { ascending: true });
  const mentorIds = TASK_CTX.mentorBatchIds || [];
  if (!canManage) {
    // Me: my tasks, tasks I assigned, and (for mentors) everything in my batches.
    const parts = [`assigned_to.eq.${profile.user_id}`, `assigned_by.eq.${profile.user_id}`];
    if (mentorIds.length) parts.push(`batch_id.in.(${mentorIds.join(',')})`);
    // Team leaders see every task they lead and everything given to their teams.
    if (TASK_CTX.teamsReady !== false) parts.push(`team_leader_id.eq.${profile.user_id}`);
    if ((TASK_CTX.ledTeamIds || []).length) parts.push(`team_id.in.(${TASK_CTX.ledTeamIds.join(',')})`);
    query = query.or(parts.join(','));
  }
  let { data, error } = await query;
  if (error && !canManage && /team_/.test(error.message || '')) {
    TASK_CTX.teamsReady = false; // teams patch not installed yet
    return loadTasks(profile, canManage);
  }
  if (error && !canManage && /batch_id/.test(error.message || '')) {
    ({ data, error } = await sb.from('tasks').select(TASK_SELECT).or(`assigned_to.eq.${profile.user_id},assigned_by.eq.${profile.user_id}`).order('due_date', { ascending: true }));
  }
  if (error) {
    console.error(error);
    return;
  }
  TASKS_CACHE = markOverdue(data || []);

  const ids = TASKS_CACHE.map((t) => t.task_id);
  if (ids.length) {
    const [files, logs, comments] = await Promise.all([
      sb.from('task_files').select('task_id').in('task_id', ids).then((r) => r.data || []).catch(() => []),
      sb.from('task_worklogs').select('task_id, hours').in('task_id', ids).then((r) => r.data || []).catch(() => []),
      sb.from('task_comments').select('task_id').in('task_id', ids).then((r) => r.data || []).catch(() => []),
    ]);
    const count = (rows) => rows.reduce((m, r) => ((m[r.task_id] = (m[r.task_id] || 0) + 1), m), {});
    const fc = count(files), cc = count(comments);
    const logged = logs.reduce((m, r) => ((m[r.task_id] = (m[r.task_id] || 0) + Number(r.hours || 0)), m), {});
    TASKS_CACHE = TASKS_CACHE.map((t) => ({ ...t, file_count: fc[t.task_id] || 0, comment_count: cc[t.task_id] || 0, logged_hours: logged[t.task_id] ?? Number(t.actual_hours || 0) }));
  }
  renderTaskViews();
}

function markOverdue(tasks) {
  const today = typeof officeTodayStr === 'function' ? officeTodayStr() : new Date().toISOString().slice(0, 10);
  return tasks.map((t) => (t.status !== 'Completed' && t.due_date && t.due_date < today ? { ...t, status: 'Overdue', _realStatus: t.status } : t));
}

// Was it finished by the due date? null = not finished / no due date.
function taskOnTime(t) {
  if (t.status !== 'Completed' && t._realStatus !== 'Completed') return null;
  if (!t.due_date) return true;
  const done = t.completed_at ? new Date(t.completed_at).toLocaleDateString('en-CA', { timeZone: OFFICE_TIMEZONE }) : t.completed_date;
  return !done || done <= (t.extended_date && t.approval_status === 'Approved' ? t.extended_date : t.due_date);
}

function filteredTasks() {
  const search = (document.getElementById('task-filter-search')?.value || '').toLowerCase().trim();
  const status = document.getElementById('task-filter-status')?.value || '';
  const priority = document.getElementById('task-filter-priority')?.value || '';
  const assignee = document.getElementById('task-filter-assignee')?.value || '';
  const batch = document.getElementById('task-filter-batch')?.value || '';
  const type = document.getElementById('task-filter-type')?.value || '';
  return TASKS_CACHE.filter((t) => {
    if (search && !`${t.title || ''} ${taskKey(t)}`.toLowerCase().includes(search)) return false;
    if (status && t.status !== status) return false;
    if (priority && t.priority !== priority) return false;
    if (assignee && t.assigned_to !== assignee) return false;
    if (batch && t.batch_id !== batch) return false;
    if (type && (t.task_type || 'Task') !== type) return false;
    return true;
  });
}

function renderTaskSummary(tasks) {
  const el = document.getElementById('task-summary');
  if (!el) return;
  const done = tasks.filter((t) => t.status === 'Completed');
  const onTime = done.filter((t) => taskOnTime(t) === true).length;
  const overdue = tasks.filter((t) => t.status === 'Overdue').length;
  const est = tasks.reduce((s, t) => s + Number(t.estimated_hours || 0), 0);
  const logged = tasks.reduce((s, t) => s + Number(t.logged_hours || 0), 0);
  const avg = tasks.length ? Math.round(tasks.reduce((s, t) => s + Number(t.progress || 0), 0) / tasks.length) : 0;
  el.innerHTML = `
    <div class="ts-item"><strong>${tasks.length}</strong><span>tasks</span></div>
    <div class="ts-item"><strong>${avg}%</strong><span>avg progress</span></div>
    <div class="ts-item ok"><strong>${done.length}</strong><span>done · ${done.length ? Math.round((onTime / done.length) * 100) : 0}% on time</span></div>
    <div class="ts-item ${overdue ? 'bad' : ''}"><strong>${overdue}</strong><span>overdue</span></div>
    <div class="ts-item"><strong>${fmtHours(logged)}</strong><span>logged of ${fmtHours(est)} planned</span></div>`;
}

function fmtHours(h) {
  const n = Math.round(Number(h || 0) * 10) / 10;
  return `${n}h`;
}

function renderTaskViews() {
  const tasks = filteredTasks();
  document.getElementById('task-filter-count').textContent = `${tasks.length} task${tasks.length === 1 ? '' : 's'}`;
  renderTaskSummary(tasks);
  document.getElementById('task-kanban').style.display = TASKS_VIEW === 'kanban' ? 'grid' : 'none';
  document.getElementById('task-list-wrap').style.display = TASKS_VIEW === 'list' ? 'block' : 'none';
  document.getElementById('task-timeline').style.display = TASKS_VIEW === 'timeline' ? 'block' : 'none';
  if (TASKS_VIEW === 'kanban') renderKanban(tasks);
  else if (TASKS_VIEW === 'list') renderTaskList(tasks);
  else renderTaskTimeline(tasks, document.getElementById('task-timeline'));
}

function renderKanban(tasks) {
  const cols = ['Pending', 'In Progress', 'Completed', 'Overdue'];
  const el = document.getElementById('task-kanban');
  el.innerHTML = cols.map((col) => {
    const items = tasks.filter((t) => t.status === col);
    return `
      <div class="kanban-col" data-col="${col}">
        <div class="kanban-col-head"><span>${col}</span><span class="kanban-count">${items.length}</span></div>
        ${items.map((t) => taskCardHtml(t)).join('') || '<p class="text-secondary" style="font-size:0.78rem;">No tasks</p>'}
      </div>`;
  }).join('');
  el.querySelectorAll('.task-card').forEach((card) => card.addEventListener('click', () => openTaskDetail(card.dataset.id)));
}

function timeBar(t) {
  const est = Number(t.estimated_hours || 0), logged = Number(t.logged_hours || 0);
  if (!est && !logged) return '';
  const pct = est ? Math.min(100, Math.round((logged / est) * 100)) : 100;
  return `<span class="time-chip ${est && logged > est ? 'over' : ''}" title="Logged ${fmtHours(logged)} of ${fmtHours(est)} estimated"><i class="fa-regular fa-clock"></i> ${fmtHours(logged)}${est ? ` / ${fmtHours(est)}` : ''}<i class="tb" style="--p:${pct}%"></i></span>`;
}

function taskCardHtml(t) {
  const ot = taskOnTime(t);
  return `
    <div class="task-card" data-id="${t.task_id}">
      <div class="t-top"><span class="t-key"><i class="fa-solid ${taskTypeIcon(t.task_type)} type-${(t.task_type || 'Task').toLowerCase()}"></i> ${escapeHtml(taskKey(t))}</span>
        <span class="badge-soft ${priorityBadge(t.priority)}">${escapeHtml(t.priority || 'Normal')}</span></div>
      <div class="t-title">${escapeHtml(t.title)}</div>
      <div class="t-tags">
        ${t.batch_id && batchLabel(t.batch_id) ? `<span class="chip-mini batch-chip">${escapeHtml(batchLabel(t.batch_id))}</span>` : ''}
        ${timeBar(t)}
        ${t.file_count ? `<span class="t-ico"><i class="fa-solid fa-paperclip"></i> ${t.file_count}</span>` : ''}
        ${t.comment_count ? `<span class="t-ico"><i class="fa-regular fa-comment"></i> ${t.comment_count}</span>` : ''}
        ${ot === true ? '<span class="t-ico ok"><i class="fa-solid fa-circle-check"></i> on time</span>' : ot === false ? '<span class="t-ico bad"><i class="fa-solid fa-clock"></i> late</span>' : ''}
      </div>
      <div class="progress-inline mt-2"><div class="mini-progress"><span style="width:${t.progress || 0}%;"></span></div><span class="progress-pct">${t.progress || 0}%</span></div>
      <div class="t-meta">
        <span class="t-who">${avatarHtml(t.assignee?.user_name || '?', null, 22)} ${escapeHtml(t.assignee?.user_name || 'Unassigned')}</span>
        <span class="${t.status === 'Overdue' ? 'text-danger' : ''}">${t.start_date ? fmtDate(t.start_date) + ' → ' : ''}${fmtDate(t.due_date)}</span>
      </div>
    </div>`;
}

function renderTaskList(tasks) {
  const body = document.getElementById('task-list-body');
  if (!tasks.length) {
    body.innerHTML = `<tr class="tm-empty-row"><td colspan="9">No tasks match these filters.</td></tr>`;
    return;
  }
  body.innerHTML = tasks.map((t) => `
    <tr class="clickable" data-view-task="${t.task_id}">
      <td class="text-nowrap"><i class="fa-solid ${taskTypeIcon(t.task_type)} type-${(t.task_type || 'Task').toLowerCase()}"></i> <span class="t-key">${escapeHtml(taskKey(t) || '—')}</span></td>
      <td><strong>${escapeHtml(t.title)}</strong>${t.file_count ? ' <i class="fa-solid fa-paperclip text-secondary" style="font-size:0.78rem;"></i>' : ''}${t.comment_count ? ` <i class="fa-regular fa-comment text-secondary" style="font-size:0.78rem;"></i>` : ''}</td>
      <td>${escapeHtml(t.assignee?.user_name || 'Unassigned')}</td>
      <td>${t.batch_id && batchLabel(t.batch_id) ? `<span class="chip-mini batch-chip">${escapeHtml(batchLabel(t.batch_id))}</span>` : '—'}</td>
      <td><span class="badge-soft ${priorityBadge(t.priority)}">${escapeHtml(t.priority || '-')}</span></td>
      <td><span class="badge-soft ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
      <td class="text-nowrap">${t.start_date ? fmtDate(t.start_date) : '—'} → ${fmtDate(t.due_date)}</td>
      <td>${timeBar(t) || '—'}</td>
      <td><div class="progress-inline"><div class="mini-progress"><span style="width:${t.progress || 0}%;"></span></div><span class="progress-pct">${t.progress || 0}%</span></div></td>
    </tr>`).join('');
  body.querySelectorAll('[data-view-task]').forEach((row) => row.addEventListener('click', () => openTaskDetail(row.dataset.viewTask)));
}

// ---------- Timeline (allocation period) ----------
function isoDay(d) { return d.toISOString().slice(0, 10); }
function addDaysIso(ds, n) { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); }
function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }

function renderTaskTimeline(tasks, el, opts = {}) {
  const today = officeTodayStr();
  const dated = tasks.filter((t) => t.due_date || t.start_date);
  if (!dated.length) {
    el.innerHTML = '<div class="glass-card p-3 text-secondary">No tasks with dates to show. Add a start and due date to see the allocation timeline.</div>';
    return;
  }
  let from = dated.reduce((m, t) => { const s = t.start_date || t.due_date; return s < m ? s : m; }, today);
  let to = dated.reduce((m, t) => { const e = t.due_date || t.start_date; return e > m ? e : m; }, today);
  from = addDaysIso(from, -2);
  to = addDaysIso(to, 2);
  if (daysBetween(from, to) > 92) { from = addDaysIso(today, -30); to = addDaysIso(today, 60); }
  const total = daysBetween(from, to) + 1;
  const pct = (ds) => (Math.max(0, Math.min(total, daysBetween(from, ds))) / total) * 100;

  // Group rows by person
  const groups = {};
  dated.forEach((t) => { const k = t.assignee?.user_name || 'Unassigned'; (groups[k] = groups[k] || []).push(t); });
  const months = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    if (d === from || d.slice(8) === '01') months.push({ d, label: new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }) });
  }
  const weeks = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) if (new Date(d + 'T00:00:00Z').getUTCDay() === 1) weeks.push(d);

  el.innerHTML = `
    <div class="gantt">
      <div class="gantt-head"><div class="g-label">Person / task</div><div class="g-track">
        ${months.map((m) => `<span class="g-month" style="left:${pct(m.d)}%">${m.label}</span>`).join('')}
        ${weeks.map((w) => `<span class="g-week" style="left:${pct(w)}%">${Number(w.slice(8))}</span>`).join('')}
      </div></div>
      ${Object.entries(groups).sort().map(([who, list]) => `
        <div class="gantt-group">${avatarHtml(who, null, 22)} ${escapeHtml(who)} <small>${list.length} task${list.length === 1 ? '' : 's'}</small></div>
        ${list.map((t) => {
          const s = t.start_date || t.due_date, e = t.due_date || t.start_date;
          const left = pct(s), width = Math.max(1.2, pct(addDaysIso(e, 1)) - left);
          const cls = t.status === 'Completed' ? (taskOnTime(t) === false ? 'late' : 'done') : t.status === 'Overdue' ? 'overdue' : t.status === 'In Progress' ? 'doing' : 'todo';
          return `<div class="gantt-row" data-gantt-task="${t.task_id}">
            <div class="g-label"><span class="t-key">${escapeHtml(taskKey(t))}</span> ${escapeHtml(t.title)}</div>
            <div class="g-track">
              ${weeks.map((w) => `<i class="g-grid" style="left:${pct(w)}%"></i>`).join('')}
              <i class="g-today" style="left:${pct(today)}%"></i>
              <div class="g-bar ${cls}" style="left:${left}%;width:${width}%" title="${escapeHtml(t.title)} · ${fmtDate(s)} → ${fmtDate(e)} · ${t.progress || 0}%">
                <span class="g-fill" style="width:${t.progress || 0}%"></span><span class="g-text">${t.progress || 0}%</span>
              </div>
            </div>
          </div>`;
        }).join('')}`).join('')}
      <div class="gantt-legend"><span class="todo"></span>To do <span class="doing"></span>In progress <span class="done"></span>Done on time <span class="late"></span>Done late <span class="overdue"></span>Overdue <i class="g-today-l"></i>Today</div>
    </div>`;
  if (!opts.noClick) el.querySelectorAll('[data-gantt-task]').forEach((r) => r.addEventListener('click', () => openTaskDetail(r.dataset.ganttTask)));
}

function priorityBadge(p) {
  if (p === 'Urgent' || p === 'High') return 'danger';
  if (p === 'Medium') return 'warning';
  return 'info';
}

// Insert tasks; if the Jira patch isn't installed, retry without the new columns.
async function insertTasksSafe(rows) {
  let res = await sb.from('tasks').insert(rows).select('task_id, assigned_to, title, task_number');
  if (res.error && TASK_NEW_COLUMNS.some((c) => (res.error.message || '').includes(c))) {
    const stripped = rows.map((r) => { const o = { ...r }; TASK_NEW_COLUMNS.forEach((c) => delete o[c]); return o; });
    res = await sb.from('tasks').insert(stripped).select('task_id, assigned_to, title');
    if (!res.error) showToast('Saved. Run supabase/patch_tasks_jira_presence_push.sql to store batch, type and timing.', 'error');
  }
  return res;
}

async function logTaskActivity(taskId, action, oldValue, newValue, meta) {
  const me = getStoredUser();
  try {
    await sb.from('task_activity').insert({ task_id: taskId, user_id: me?.user_id || null, action, old_value: oldValue == null ? null : String(oldValue), new_value: newValue == null ? null : String(newValue), meta: meta || null });
  } catch (e) { /* history is best-effort */ }
}

// ---------- Assignee picker (people or batch members) ----------
function personPickerHtml(prefix) {
  return `
    <div class="assign-box">
      <div class="seg-control mb-2" id="${prefix}-mode">
        <button type="button" data-mode="people" class="active"><i class="fa-solid fa-user"></i> People</button>
        ${TASK_CTX.batches.length ? '<button type="button" data-mode="batch"><i class="fa-solid fa-layer-group"></i> Batch</button>' : ''}
        ${(TASK_CTX.teams || []).length ? '<button type="button" data-mode="team"><i class="fa-solid fa-people-group"></i> Team</button>' : ''}
      </div>
      <div id="${prefix}-team-wrap" style="display:none;" class="mb-2">
        <select class="form-control-glass" id="${prefix}-team"><option value="">Choose a team…</option>
          ${(TASK_CTX.teams || []).map((t) => `<option value="${t.team_id}">${escapeHtml(t.team_name)}</option>`).join('')}</select>
      </div>
      <div id="${prefix}-batch-wrap" style="display:none;" class="mb-2">
        <select class="form-control-glass" id="${prefix}-batch"><option value="">Choose a batch…</option>
          ${TASK_CTX.batches.map((b) => `<option value="${b.batch_id}">${escapeHtml(b.batch_name)}${b.batch_code ? ' (' + escapeHtml(b.batch_code) + ')' : ''}</option>`).join('')}</select>
      </div>
      <div class="d-flex gap-2 mb-2 align-items-center">
        <input class="form-control-tm" id="${prefix}-search" placeholder="Search people…" style="flex:1;" />
        <button type="button" class="btn-sm-ghost" id="${prefix}-all">All</button>
        <button type="button" class="btn-sm-ghost" id="${prefix}-none">None</button>
      </div>
      <div class="pick-list" id="${prefix}-list" style="max-height:220px;"></div>
      <small class="text-secondary" id="${prefix}-count">0 selected</small>
    </div>`;
}

function wirePersonPicker(prefix, profile, onChange) {
  const state = { mode: 'people', batchId: '', teamId: '', picked: new Set() };
  if (!TASK_CTX.canAssign) state.picked.add(profile.user_id);
  const memberUsers = (batchId) => TASK_CTX.members.filter((m) => m.batch_id === batchId && m.user_id && (m.status || 'Active') === 'Active')
    .map((m) => ({ user_id: m.user_id, user_name: fullName(m), role: 'Intern', sub: m.enrollment_no ? 'Roll ' + m.enrollment_no : '' }));
  const teamUsers = (teamId) => (TASK_CTX.teamMembers || []).filter((m) => m.team_id === teamId)
    .map((m) => TASK_CTX.users.find((u) => u.user_id === m.user_id)).filter(Boolean)
    .map((u) => ({ ...u, sub: u.role + ((TASK_CTX.teams.find((t) => t.team_id === teamId) || {}).team_leader_id === u.user_id ? ' · Team leader' : '') }));
  const pool = () => (state.mode === 'batch' ? (state.batchId ? memberUsers(state.batchId) : [])
    : state.mode === 'team' ? (state.teamId ? teamUsers(state.teamId) : [])
      : TASK_CTX.users.map((u) => ({ ...u, sub: u.role })));
  const draw = () => {
    const q = (document.getElementById(`${prefix}-search`).value || '').toLowerCase();
    const rows = pool().filter((u) => !q || (u.user_name || '').toLowerCase().includes(q));
    const list = document.getElementById(`${prefix}-list`);
    list.innerHTML = rows.length ? rows.map((u) => `
      <label class="pick-row"><input type="checkbox" value="${u.user_id}" ${state.picked.has(u.user_id) ? 'checked' : ''} />
        ${avatarHtml(u.user_name, null, 28)}<span><strong>${escapeHtml(u.user_name)}</strong><small>${escapeHtml(u.sub || '')}</small></span></label>`).join('')
      : `<p class="text-secondary p-3 mb-0">${state.mode === 'batch' && !state.batchId ? 'Choose a batch to see its students.' : state.mode === 'team' && !state.teamId ? 'Choose a team to see its members.' : 'Nobody to show.'}</p>`;
    list.querySelectorAll('input').forEach((cb) => cb.addEventListener('change', () => { cb.checked ? state.picked.add(cb.value) : state.picked.delete(cb.value); count(); }));
    count();
  };
  const count = () => { document.getElementById(`${prefix}-count`).textContent = `${state.picked.size} selected${state.mode === 'batch' && state.batchId ? ` from ${batchLabel(state.batchId)}` : state.mode === 'team' && state.teamId ? ` from ${teamLabel(state.teamId)}` : ''}`; onChange && onChange(state); };
  document.querySelectorAll(`#${prefix}-mode [data-mode]`).forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll(`#${prefix}-mode [data-mode]`).forEach((x) => x.classList.toggle('active', x === b));
    state.mode = b.dataset.mode;
    state.picked.clear();
    document.getElementById(`${prefix}-batch-wrap`).style.display = state.mode === 'batch' ? '' : 'none';
    document.getElementById(`${prefix}-team-wrap`).style.display = state.mode === 'team' ? '' : 'none';
    if (state.mode !== 'team') state.teamId = '';
    if (state.mode !== 'batch') state.batchId = '';
    draw();
  }));
  document.getElementById(`${prefix}-batch`)?.addEventListener('change', (e) => {
    state.batchId = e.target.value;
    state.picked = new Set(memberUsers(state.batchId).map((u) => u.user_id)); // default: whole batch
    draw();
  });
  document.getElementById(`${prefix}-team`)?.addEventListener('change', (e) => {
    state.teamId = e.target.value;
    state.picked = new Set(teamUsers(state.teamId).map((u) => u.user_id)); // default: whole team
    draw();
  });
  document.getElementById(`${prefix}-search`).addEventListener('input', draw);
  document.getElementById(`${prefix}-all`).addEventListener('click', () => { pool().forEach((u) => state.picked.add(u.user_id)); draw(); });
  document.getElementById(`${prefix}-none`).addEventListener('click', () => { state.picked.clear(); draw(); });
  draw();
  state.setTeam = (teamId) => {
    const btn = document.querySelector(`#${prefix}-mode [data-mode="team"]`);
    if (btn) btn.click();
    const sel = document.getElementById(`${prefix}-team`);
    if (sel) { sel.value = teamId; sel.dispatchEvent(new Event('change')); }
  };
  state.setBatch = (batchId) => {
    const btn = document.querySelector(`#${prefix}-mode [data-mode="batch"]`);
    if (btn) btn.click();
    const sel = document.getElementById(`${prefix}-batch`);
    if (sel) { sel.value = batchId; sel.dispatchEvent(new Event('change')); }
  };
  return state;
}

// ---------- Create ----------
async function openTaskModal(profile, opts = {}) {
  if (!TASK_CTX.users.length) await loadTaskContext(profile);
  const canAssign = TASK_CTX.canAssign;
  const departments = await fetchDepartments().catch(() => []);
  const today = officeTodayStr();

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-task-new">
      <div class="tm-modal wide" style="max-width:860px;">
        <div class="tm-modal-head"><h3><i class="fa-solid fa-plus"></i> New task</h3><button class="tm-modal-close" data-close-modal="modal-task-new">&times;</button></div>
        <div class="task-form-grid">
          <div>
            <div class="field"><label>Title *</label><input type="text" class="form-control-glass" style="padding-left:1rem;" id="nt-title" placeholder="e.g. Build the login page" /></div>
            <div class="field"><label>Description</label><textarea class="form-control-glass" id="nt-desc" rows="3" placeholder="What needs to happen? Definition of done?"></textarea></div>
            <div class="field-row">
              <div class="field"><label>Type</label><select class="form-control-glass" id="nt-type">${TASK_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></div>
              <div class="field"><label>Priority</label><select class="form-control-glass" id="nt-priority"><option>Low</option><option selected>Medium</option><option>High</option><option>Urgent</option></select></div>
            </div>
            <div class="field-row">
              <div class="field"><label>Start date</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="nt-start" value="${today}" /></div>
              <div class="field"><label>Due date *</label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="nt-due" /></div>
            </div>
            <div class="field-row">
              <div class="field"><label>Estimated hours <small class="text-secondary">(per person)</small></label><input type="number" min="0" step="0.5" class="form-control-glass" style="padding-left:1rem;" id="nt-est" placeholder="e.g. 8" /></div>
              <div class="field"><label>Department</label><select class="form-control-glass" id="nt-dept"><option value="">None</option>${departments.map((d) => `<option value="${d.department_id}">${escapeHtml(d.department_name)}</option>`).join('')}</select></div>
            </div>
            <div class="field"><label>Checklist / sub-tasks <small class="text-secondary">(one per line)</small></label><textarea class="form-control-glass" id="nt-checklist" rows="3" placeholder="Design mockup&#10;Write HTML&#10;Test on phone"></textarea></div>
          </div>
          <div>
            <div class="field"><label>Assign to *</label>${canAssign ? personPickerHtml('nt-pick') : `<div class="answer-box mb-0">${avatarHtml(profile.user_name, null, 26)} ${escapeHtml(profile.user_name)} (you)</div>`}</div>
            ${canAssign ? `<div class="field leader-field"><label><i class="fa-solid fa-crown"></i> Team leader <small class="text-secondary">(optional)</small></label>
              <select class="form-control-glass" id="nt-leader"><option value="">No team leader</option>
                ${TASK_CTX.users.map((u) => `<option value="${u.user_id}">${escapeHtml(u.user_name)} · ${escapeHtml(u.role)}</option>`).join('')}</select>
              <small class="text-secondary">Leads this work: sees everyone's progress, hours and attendance, updates status and approves extensions.</small></div>` : ''}
            <div class="field">
              <label>Attach files <span class="text-secondary" style="font-weight:400;">(optional)</span></label>
              <input type="file" id="nt-files" multiple hidden />
              <button type="button" class="btn-sm-ghost" id="nt-files-btn"><i class="fa-solid fa-paperclip"></i> Add files or photos</button>
              <div id="nt-files-list" class="mt-2"></div>
              <span class="photo-field-status" id="nt-files-status"></span>
            </div>
          </div>
        </div>
        <div class="tm-modal-actions">
          <span class="text-secondary me-auto" id="nt-summary" style="font-size:0.8rem;"></span>
          <button class="btn-sm-ghost" data-close-modal="modal-task-new">Cancel</button>
          <button class="btn-sm-gradient" id="nt-submit"><i class="fa-solid fa-check"></i> Create task</button>
        </div>
      </div>
    </div>`;

  let picker = { picked: new Set([profile.user_id]), mode: 'people', batchId: '' };
  if (canAssign) {
    let lastTeam = '';
    picker = wirePersonPicker('nt-pick', profile, (st) => {
      const n = st.picked.size;
      document.getElementById('nt-summary').textContent = n > 1 ? `Creates ${n} tasks — one for each person, each with its own progress.` : '';
      // Picking a team pre-fills its leader.
      if (st.mode === 'team' && st.teamId && st.teamId !== lastTeam) {
        const team = TASK_CTX.teams.find((t) => t.team_id === st.teamId);
        const sel = document.getElementById('nt-leader');
        if (team && team.team_leader_id && sel) sel.value = team.team_leader_id;
      }
      lastTeam = st.teamId;
    });
    if (opts.batchId) picker.setBatch(opts.batchId);
    if (opts.teamId) picker.setTeam(opts.teamId);
  }

  let pendingFiles = [];
  const filesListEl = document.getElementById('nt-files-list');
  const renderPendingFiles = () => {
    filesListEl.innerHTML = pendingFiles.map((f, i) => `<div class="d-flex align-items-center gap-2" style="font-size:0.82rem;margin-bottom:0.25rem;"><i class="fa-solid fa-file"></i> ${escapeHtml(f.name)} <button type="button" class="icon-btn-sm danger" data-remove-pending-file="${i}" style="width:22px;height:22px;"><i class="fa-solid fa-xmark"></i></button></div>`).join('');
    filesListEl.querySelectorAll('[data-remove-pending-file]').forEach((btn) => btn.addEventListener('click', () => { pendingFiles.splice(Number(btn.dataset.removePendingFile), 1); renderPendingFiles(); }));
  };
  document.getElementById('nt-files-btn').addEventListener('click', () => document.getElementById('nt-files').click());
  document.getElementById('nt-files').addEventListener('change', (e) => { pendingFiles = pendingFiles.concat(Array.from(e.target.files || [])); renderPendingFiles(); e.target.value = ''; });

  document.getElementById('nt-submit').addEventListener('click', async () => {
    const title = document.getElementById('nt-title').value.trim();
    if (!title) return showToast('Give the task a title.', 'error');
    const assigneeIds = [...picker.picked];
    if (!assigneeIds.length) return showToast('Pick at least one person (or a batch) to assign this to.', 'error');
    const start = document.getElementById('nt-start').value || null;
    const due = document.getElementById('nt-due').value || null;
    if (!due) return showToast('Set a due date so progress and on-time delivery can be tracked.', 'error');
    if (start && due < start) return showToast('Due date is before the start date.', 'error');
    const btn = document.getElementById('nt-submit');
    btn.disabled = true;

    const groupId = newGroupId();
    const base = {
      title,
      description: document.getElementById('nt-desc').value.trim(),
      assigned_by: profile.user_id,
      owner_id: profile.user_id,
      department_id: document.getElementById('nt-dept').value || null,
      priority: document.getElementById('nt-priority').value,
      task_type: document.getElementById('nt-type').value,
      start_date: start,
      due_date: due,
      estimated_hours: document.getElementById('nt-est').value ? Number(document.getElementById('nt-est').value) : null,
      status: 'Pending',
      progress: 0,
      group_id: groupId,
      batch_id: picker.mode === 'batch' && picker.batchId ? picker.batchId : null,
      team_id: picker.mode === 'team' && picker.teamId ? picker.teamId : null,
      team_leader_id: document.getElementById('nt-leader')?.value || null,
    };
    // A person-mode task for one batch member still belongs to that batch.
    const memberBatch = (uid) => TASK_CTX.members.find((m) => m.user_id === uid)?.batch_id || null;
    const rows = assigneeIds.map((assigned_to) => ({ ...base, assigned_to, batch_id: base.batch_id || memberBatch(assigned_to) }));
    const { data: inserted, error } = await insertTasksSafe(rows);
    if (error) { btn.disabled = false; return showToast(error.message, 'error'); }

    const checklist = document.getElementById('nt-checklist').value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (checklist.length) {
      await sb.from('task_checklists').insert((inserted || []).flatMap((r) => checklist.map((c) => ({ task_id: r.task_id, title: c, status: false }))));
    }
    if (pendingFiles.length) {
      document.getElementById('nt-files-status').textContent = 'Uploading attachments...';
      try {
        const uploaded = [];
        for (const file of pendingFiles) uploaded.push({ file_url: await uploadPhotoToBucket(STORAGE_BUCKETS.taskFiles, file), file_name: file.name });
        const fileRows = (inserted || []).flatMap((row) => uploaded.map((u) => ({ task_id: row.task_id, ...u, uploaded_by: profile.user_id })));
        if (fileRows.length) await sb.from('task_files').insert(fileRows);
      } catch (err) {
        console.error(err);
        showToast('Task created, but attaching files failed.', 'error');
      }
    }
    (inserted || []).forEach((r) => logTaskActivity(r.task_id, 'created', null, title, { batch_id: base.batch_id }));
    const where = base.batch_id ? ` (${batchLabel(base.batch_id)})` : '';
    if (base.team_leader_id && base.team_leader_id !== profile.user_id) {
      await notifyUsers([base.team_leader_id], 'You are team leader', `${profile.user_name} made you team leader for "${title}" (${assigneeIds.length} ${assigneeIds.length === 1 ? 'person' : 'people'}${base.team_id ? ', ' + teamLabel(base.team_id) : ''}) — due ${fmtDate(due)}`, 'page-teams');
    }
    await notifyUsers(assigneeIds.filter((id) => id !== profile.user_id), 'New task assigned', `${profile.user_name} assigned you "${title}"${where} — due ${fmtDate(due)}`, 'page-tasks');
    await logActivity(profile.user_id, `Created task "${title}"${assigneeIds.length > 1 ? ` for ${assigneeIds.length} people` : ''}${where}`);
    showToast(assigneeIds.length > 1 ? `Task created for ${assigneeIds.length} people.` : 'Task created.', 'success');
    closeModal('modal-task-new');
    loadTasks(profile, TASK_CTX.canManage);
    if (typeof opts.onDone === 'function') opts.onDone();
  });
}

// ---------- Detail (Jira-style) ----------
async function openTaskDetail(taskId) {
  const profile = getStoredUser();
  if (!TASK_CTX.users.length) await loadTaskContext(profile).catch(() => {});
  const canManage = TASK_CTX.canManage;
  let t = TASKS_CACHE.find((x) => x.task_id === taskId);
  if (!t) {
    const { data, error } = await sb.from('tasks').select(TASK_SELECT).eq('task_id', taskId).maybeSingle();
    if (error || !data) return showToast('Could not load that task.', 'error');
    t = markOverdue([data])[0];
    TASKS_CACHE = [...TASKS_CACHE, t];
  }
  const realStatus = t._realStatus || t.status;
  const isOwner = t.assigned_to === profile.user_id;
  const isMentor = !!t.batch_id && (TASK_CTX.mentorBatchIds || []).includes(t.batch_id);
  // Team leader: follows and steers the work (status, progress, extensions), but can't reassign or delete.
  const isLeader = !!profile.user_id && (t.team_leader_id === profile.user_id || (!!t.team_id && (TASK_CTX.ledTeamIds || []).includes(t.team_id)));
  const canEdit = canManage || t.assigned_by === profile.user_id || isMentor;
  const canWork = canEdit || isOwner || isLeader;

  const [{ data: checklist }, { data: files }, logsRes, commentsRes, historyRes] = await Promise.all([
    sb.from('task_checklists').select('*').eq('task_id', taskId).order('created_at'),
    sb.from('task_files').select('*').eq('task_id', taskId).order('created_at'),
    sb.from('task_worklogs').select('*, person:users!task_worklogs_user_id_fkey(user_name)').eq('task_id', taskId).order('log_date', { ascending: false }),
    sb.from('task_comments').select('*, person:users!task_comments_user_id_fkey(user_name)').eq('task_id', taskId).order('created_at', { ascending: true }),
    sb.from('task_activity').select('*, person:users!task_activity_user_id_fkey(user_name)').eq('task_id', taskId).order('created_at', { ascending: false }).limit(50),
  ]);
  const logs = logsRes.error ? null : logsRes.data || [];
  const comments = commentsRes.error ? null : commentsRes.data || [];
  const history = historyRes.error ? [] : historyRes.data || [];
  const logged = (logs || []).reduce((s, l) => s + Number(l.hours || 0), 0) || Number(t.actual_hours || 0);
  const est = Number(t.estimated_hours || 0);
  const ot = taskOnTime(t);
  const users = TASK_CTX.users.length ? TASK_CTX.users : [];
  const departments = canEdit ? await fetchDepartments().catch(() => []) : [];
  const dis = canEdit ? '' : 'disabled';
  const sel = (id, opts, val) => `<select class="form-control-glass sm" id="${id}" ${dis}>${opts.map((o) => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('')}</select>`;

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-task-detail">
      <div class="tm-modal wide jira-modal">
        <div class="tm-modal-head">
          <div class="jm-crumbs"><i class="fa-solid ${taskTypeIcon(t.task_type)} type-${(t.task_type || 'Task').toLowerCase()}"></i> <span class="t-key">${escapeHtml(taskKey(t) || 'Task')}</span>
            ${t.batch_id && batchLabel(t.batch_id) ? `<span class="chip-mini batch-chip">${escapeHtml(batchLabel(t.batch_id))}</span>` : ''}
            ${ot === true ? '<span class="badge-soft success">Done on time</span>' : ot === false ? '<span class="badge-soft danger">Done late</span>' : t.status === 'Overdue' ? '<span class="badge-soft danger">Overdue</span>' : ''}</div>
          <button class="tm-modal-close" data-close-modal="modal-task-detail">&times;</button>
        </div>

        <div class="jira-grid">
          <div class="jira-main">
            ${canEdit ? `<input type="text" class="form-control-glass jm-title" id="td-title" value="${escapeHtml(t.title)}" />` : `<h3 class="jm-title-ro">${escapeHtml(t.title)}</h3>`}
            ${canEdit ? `<div class="field"><label>Description</label><textarea class="form-control-glass" id="td-desc" rows="3">${escapeHtml(t.description || '')}</textarea></div>`
              : `<p class="mb-3" style="white-space:pre-wrap;">${escapeHtml(t.description || 'No description provided.')}</p>`}

            <div class="field">
              <label>Checklist ${(checklist || []).length ? `<small class="text-secondary">${(checklist || []).filter((c) => c.status).length}/${(checklist || []).length}</small>` : ''}</label>
              <div id="td-checklist">${(checklist || []).map(checklistItemHtml).join('') || '<p class="text-secondary" style="font-size:0.82rem;">No checklist items yet.</p>'}</div>
              ${canWork ? `<div class="d-flex gap-2 mt-2"><input type="text" class="form-control-glass" style="padding-left:1rem;" id="td-checklist-new" placeholder="Add a checklist item" /><button class="btn-sm-ghost" id="td-checklist-add">Add</button></div>` : ''}
            </div>

            <div class="field">
              <label>Files</label>
              <div id="td-files-list">${(files || []).map(taskFileHtml).join('') || '<p class="text-secondary" style="font-size:0.82rem;">No files attached yet.</p>'}</div>
              ${canWork ? `<input type="file" id="td-file-input" multiple hidden /><button type="button" class="btn-sm-ghost mt-2" id="td-file-add"><i class="fa-solid fa-paperclip"></i> Add files or photos</button><span class="photo-field-status" id="td-file-status"></span>` : ''}
            </div>

            <div class="tm-tabs jm-tabs">
              <div class="tm-tab active" data-jm-tab="comments"><i class="fa-regular fa-comment"></i> Comments ${comments ? `<span class="tab-count">${comments.length}</span>` : ''}</div>
              <div class="tm-tab" data-jm-tab="worklog"><i class="fa-regular fa-clock"></i> Work log ${logs ? `<span class="tab-count">${logs.length}</span>` : ''}</div>
              <div class="tm-tab" data-jm-tab="history"><i class="fa-solid fa-clock-rotate-left"></i> History</div>
            </div>
            <div class="jm-panel" id="jm-comments">
              ${comments === null ? '<p class="text-secondary">Comments need the tasks SQL patch.</p>' : `
              <div class="comment-list">${comments.map((c) => `<div class="comment">${avatarHtml(c.person?.user_name || '?', null, 30)}<div><div class="c-head"><strong>${escapeHtml(c.person?.user_name || 'Someone')}</strong><small>${fmtTimeAgo(c.created_at)}</small></div><div class="c-body">${escapeHtml(c.comment)}</div></div></div>`).join('') || '<p class="text-secondary" style="font-size:0.82rem;">No comments yet.</p>'}</div>
              <div class="d-flex gap-2 mt-2"><textarea class="form-control-glass" rows="2" id="td-comment" placeholder="Write a comment… the other person gets notified"></textarea><button class="btn-sm-gradient" id="td-comment-add"><i class="fa-solid fa-paper-plane"></i></button></div>`}
            </div>
            <div class="jm-panel" id="jm-worklog" style="display:none;">
              ${logs === null ? '<p class="text-secondary">Work logs need the tasks SQL patch.</p>' : `
              ${canWork ? `<div class="worklog-form">
                <input type="date" class="form-control-glass sm" id="wl-date" value="${officeTodayStr()}" />
                <input type="number" min="0.25" max="24" step="0.25" class="form-control-glass sm" id="wl-hours" placeholder="Hours" />
                <input type="text" class="form-control-glass sm" id="wl-note" placeholder="What did you do?" />
                <button class="btn-sm-gradient" id="wl-add"><i class="fa-solid fa-plus"></i> Log work</button></div>` : ''}
              <div class="worklog-list">${logs.map((l) => `<div class="wl-row"><span class="wl-h">${fmtHours(l.hours)}</span><div><strong>${escapeHtml(l.person?.user_name || '')}</strong> · ${fmtDate(l.log_date)}<div class="text-secondary" style="font-size:0.8rem;">${escapeHtml(l.note || '')}</div></div>
                ${l.user_id === profile.user_id || canEdit ? `<button class="icon-btn-sm danger" data-wl-del="${l.id}" title="Delete"><i class="fa-solid fa-trash"></i></button>` : ''}</div>`).join('') || '<p class="text-secondary" style="font-size:0.82rem;">No time logged yet.</p>'}</div>`}
            </div>
            <div class="jm-panel" id="jm-history" style="display:none;">
              <div class="history-list">${history.map((h) => `<div class="h-row"><i class="fa-solid fa-circle"></i><div><strong>${escapeHtml(h.person?.user_name || 'System')}</strong> ${escapeHtml(historyText(h))}<small>${fmtTimeAgo(h.created_at)}</small></div></div>`).join('') || '<p class="text-secondary" style="font-size:0.82rem;">No history yet.</p>'}</div>
            </div>
          </div>

          <aside class="jira-side">
            <div class="js-field"><label>Status</label>
              <select class="form-control-glass sm status-${realStatus.replace(' ', '').toLowerCase()}" id="td-status" ${canWork ? '' : 'disabled'}>${['Pending', 'In Progress', 'Completed'].map((s) => `<option ${realStatus === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
            <div class="js-field"><label>Progress <span id="td-progress-val">${t.progress || 0}</span>%</label><input type="range" min="0" max="100" id="td-progress" value="${t.progress || 0}" ${canWork ? '' : 'disabled'} /></div>
            <div class="js-field"><label>Assignee</label>
              ${canEdit ? `<select class="form-control-glass sm" id="td-assignee">${users.map((u) => `<option value="${u.user_id}" ${u.user_id === t.assigned_to ? 'selected' : ''}>${escapeHtml(u.user_name)}</option>`).join('')}${users.some((u) => u.user_id === t.assigned_to) ? '' : `<option value="${t.assigned_to}" selected>${escapeHtml(t.assignee?.user_name || 'Current')}</option>`}</select>`
                : `<div class="js-val">${avatarHtml(t.assignee?.user_name || '?', null, 24)} ${escapeHtml(t.assignee?.user_name || '-')}</div>`}</div>
            <div class="js-field"><label><i class="fa-solid fa-crown" style="color:#d97706;"></i> Team leader</label>
              ${canEdit ? `<select class="form-control-glass sm" id="td-leader"><option value="">None</option>${users.map((u) => `<option value="${u.user_id}" ${u.user_id === t.team_leader_id ? 'selected' : ''}>${escapeHtml(u.user_name)}</option>`).join('')}${t.team_leader_id && !users.some((u) => u.user_id === t.team_leader_id) ? `<option value="${t.team_leader_id}" selected>Current leader</option>` : ''}</select>`
                : `<div class="js-val">${t.team_leader_id ? `${avatarHtml(userName(t.team_leader_id) || 'Leader', null, 24)} ${escapeHtml(userName(t.team_leader_id) || 'Team leader')}${isLeader ? ' <span class="chip-mini">you</span>' : ''}` : '<span class="text-secondary">None</span>'}</div>`}
              ${t.team_id ? `<small class="text-secondary"><i class="fa-solid fa-people-group"></i> ${escapeHtml(teamLabel(t.team_id))}</small>` : ''}</div>
            <div class="js-field"><label>Reporter</label><div class="js-val">${avatarHtml(t.assigner?.user_name || '?', null, 24)} ${escapeHtml(t.assigner?.user_name || '-')}</div></div>
            <div class="js-2">
              <div class="js-field"><label>Type</label>${sel('td-type', TASK_TYPES, t.task_type || 'Task')}</div>
              <div class="js-field"><label>Priority</label>${sel('td-priority', ['Low', 'Medium', 'High', 'Urgent'], t.priority)}</div>
            </div>
            <div class="js-2">
              <div class="js-field"><label>Start</label><input type="date" class="form-control-glass sm" id="td-start" value="${t.start_date || ''}" ${dis} /></div>
              <div class="js-field"><label>Due</label><input type="date" class="form-control-glass sm" id="td-due" value="${t.due_date || ''}" ${dis} /></div>
            </div>
            <div class="js-field"><label>Time tracking</label>
              <div class="tt-bar"><span style="width:${est ? Math.min(100, (logged / est) * 100) : logged ? 100 : 0}%" class="${est && logged > est ? 'over' : ''}"></span></div>
              <div class="tt-nums"><span><strong>${fmtHours(logged)}</strong> logged</span><span>${est ? `${fmtHours(Math.max(0, est - logged))} left` : 'no estimate'}</span></div>
              ${canEdit ? `<input type="number" min="0" step="0.5" class="form-control-glass sm mt-1" id="td-est" value="${t.estimated_hours ?? ''}" placeholder="Estimate (hours)" />` : `<small class="text-secondary">Estimate ${fmtHours(est)}</small>`}</div>
            ${canEdit && departments.length ? `<div class="js-field"><label>Department</label><select class="form-control-glass sm" id="td-dept"><option value="">None</option>${departments.map((d) => `<option value="${d.department_id}" ${d.department_id === t.department_id ? 'selected' : ''}>${escapeHtml(d.department_name)}</option>`).join('')}</select></div>` : ''}
            <div class="js-dates">
              <span>Created ${fmtDate(t.created_at)}</span>
              ${t.started_at ? `<span>Started ${fmtDateTime(t.started_at)}</span>` : ''}
              ${t.completed_at || t.completed_date ? `<span>Completed ${t.completed_at ? fmtDateTime(t.completed_at) : fmtDate(t.completed_date)}</span>` : ''}
            </div>

            ${isOwner && realStatus !== 'Completed' ? `
            <details class="js-ext"><summary>Need more time?</summary>
              <input type="date" class="form-control-glass sm mt-2" id="td-ext-date" />
              <input type="text" class="form-control-glass sm mt-2" id="td-ext-reason" placeholder="Reason" />
              <button class="btn-sm-ghost mt-2 w-100" id="td-ext-submit">Request extension</button></details>` : ''}
            ${t.extension_requested && (canEdit || isLeader) ? `
            <div class="js-ext-req"><strong>Extension requested</strong> to ${fmtDate(t.extended_date)} — ${escapeHtml(t.extension_reason || '')}
              <div class="d-flex gap-2 mt-2"><button class="btn-sm-gradient" id="td-ext-approve">Approve</button><button class="btn-sm-ghost" id="td-ext-reject">Reject</button></div></div>` : ''}
          </aside>
        </div>

        <div class="tm-modal-actions">
          ${canEdit ? `<button class="btn-sm-ghost me-auto" style="color:var(--danger);border-color:var(--danger);" id="td-delete"><i class="fa-solid fa-trash"></i> Delete</button>` : ''}
          <button class="btn-sm-ghost" data-close-modal="modal-task-detail">Close</button>
          ${canWork ? '<button class="btn-sm-gradient" id="td-save"><i class="fa-solid fa-check"></i> Save changes</button>' : ''}
        </div>
      </div>
    </div>`;

  const reopen = () => openTaskDetail(taskId);
  document.querySelectorAll('[data-jm-tab]').forEach((tab) => tab.addEventListener('click', () => {
    document.querySelectorAll('[data-jm-tab]').forEach((x) => x.classList.toggle('active', x === tab));
    ['comments', 'worklog', 'history'].forEach((k) => (document.getElementById(`jm-${k}`).style.display = k === tab.dataset.jmTab ? '' : 'none'));
  }));
  document.getElementById('td-progress')?.addEventListener('input', (e) => { document.getElementById('td-progress-val').textContent = e.target.value; });
  document.getElementById('td-status')?.addEventListener('change', (e) => {
    if (e.target.value === 'Completed') { document.getElementById('td-progress').value = 100; document.getElementById('td-progress-val').textContent = 100; }
  });

  // checklist
  document.getElementById('td-checklist-add')?.addEventListener('click', async () => {
    const title = document.getElementById('td-checklist-new').value.trim();
    if (!title) return;
    await sb.from('task_checklists').insert({ task_id: taskId, title, status: false });
    reopen();
  });
  document.querySelectorAll('[data-checklist-toggle]').forEach((cb) => {
    if (!canWork) cb.disabled = true;
    cb.addEventListener('change', async () => {
      await sb.from('task_checklists').update({ status: cb.checked }).eq('id', cb.dataset.checklistToggle);
      // Progress follows the checklist when the task has one.
      const boxes = [...document.querySelectorAll('[data-checklist-toggle]')];
      const pct = Math.round((boxes.filter((b) => b.checked).length / boxes.length) * 100);
      const slider = document.getElementById('td-progress');
      if (slider && !slider.disabled) { slider.value = pct; document.getElementById('td-progress-val').textContent = pct; }
    });
  });

  // files
  document.getElementById('td-file-add')?.addEventListener('click', () => document.getElementById('td-file-input').click());
  document.getElementById('td-file-input')?.addEventListener('change', async (e) => {
    const newFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (!newFiles.length) return;
    const status = document.getElementById('td-file-status');
    status.textContent = 'Uploading...';
    try {
      for (const file of newFiles) {
        const url = await uploadPhotoToBucket(STORAGE_BUCKETS.taskFiles, file);
        await sb.from('task_files').insert({ task_id: taskId, file_url: url, file_name: file.name, uploaded_by: profile.user_id });
      }
      logTaskActivity(taskId, 'attached', null, newFiles.map((f) => f.name).join(', '));
      reopen();
    } catch (err) {
      console.error(err);
      status.textContent = '';
      showToast(err.message || 'File upload failed.', 'error');
    }
  });

  // comments
  document.getElementById('td-comment-add')?.addEventListener('click', async () => {
    const text = document.getElementById('td-comment').value.trim();
    if (!text) return;
    const { error } = await sb.from('task_comments').insert({ task_id: taskId, user_id: profile.user_id, comment: text });
    if (error) return showToast(error.message, 'error');
    const others = [t.assigned_to, t.assigned_by].filter((id) => id && id !== profile.user_id);
    notifyUsers(others, `Comment on ${taskKey(t) || 'a task'}`, `${profile.user_name}: ${text.slice(0, 90)}`, 'page-tasks');
    reopen();
  });

  // work log
  document.getElementById('wl-add')?.addEventListener('click', async () => {
    const hours = Number(document.getElementById('wl-hours').value);
    if (!(hours > 0 && hours <= 24)) return showToast('Enter hours between 0.25 and 24.', 'error');
    const row = { task_id: taskId, user_id: profile.user_id, log_date: document.getElementById('wl-date').value || officeTodayStr(), hours, note: document.getElementById('wl-note').value.trim() || null };
    const { error } = await sb.from('task_worklogs').insert(row);
    if (error) return showToast(error.message, 'error');
    const total = Math.round((logged + hours) * 100) / 100;
    const patch = { actual_hours: total };
    if (realStatus === 'Pending') { patch.status = 'In Progress'; if (!t.started_at) patch.started_at = new Date().toISOString(); }
    await updateTaskSafe(taskId, patch);
    logTaskActivity(taskId, 'logged work', null, `${hours}h`, { note: row.note });
    showToast(`Logged ${hours}h.`, 'success');
    await loadTasks(profile, canManage);
    reopen();
  });
  document.querySelectorAll('[data-wl-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this work log entry?')) return;
    const entry = (logs || []).find((l) => l.id === b.dataset.wlDel);
    await sb.from('task_worklogs').delete().eq('id', b.dataset.wlDel);
    await updateTaskSafe(taskId, { actual_hours: Math.max(0, Math.round((logged - Number(entry?.hours || 0)) * 100) / 100) });
    await loadTasks(profile, canManage);
    reopen();
  }));

  // extensions
  document.getElementById('td-ext-submit')?.addEventListener('click', async () => {
    const date = document.getElementById('td-ext-date').value;
    const reason = document.getElementById('td-ext-reason').value.trim();
    if (!date || !reason) return showToast('Add a date and reason.', 'error');
    await sb.from('tasks').update({ extension_requested: true, extension_reason: reason, extended_date: date, approval_status: 'Pending' }).eq('task_id', taskId);
    logTaskActivity(taskId, 'requested extension', t.due_date, date, { reason });
    await notifyUsers([...new Set([t.assigned_by, t.team_leader_id])].filter(Boolean), 'Extension requested', `${profile.user_name} requested more time on "${t.title}"`, 'page-tasks');
    showToast('Extension requested.', 'success');
    closeModal('modal-task-detail');
    loadTasks(profile, canManage);
  });
  document.getElementById('td-ext-approve')?.addEventListener('click', async () => {
    await sb.from('tasks').update({ due_date: t.extended_date, extension_requested: false, approval_status: 'Approved' }).eq('task_id', taskId);
    logTaskActivity(taskId, 'approved extension', t.due_date, t.extended_date);
    await notifyUsers([t.assigned_to], 'Extension approved', `Your extension on "${t.title}" was approved.`, 'page-tasks');
    closeModal('modal-task-detail');
    loadTasks(profile, canManage);
  });
  document.getElementById('td-ext-reject')?.addEventListener('click', async () => {
    await sb.from('tasks').update({ extension_requested: false, approval_status: 'Rejected' }).eq('task_id', taskId);
    logTaskActivity(taskId, 'rejected extension', null, t.extended_date);
    await notifyUsers([t.assigned_to], 'Extension rejected', `Your extension on "${t.title}" was rejected.`, 'page-tasks');
    closeModal('modal-task-detail');
    loadTasks(profile, canManage);
  });

  document.getElementById('td-delete')?.addEventListener('click', async () => {
    if (!confirm('Delete this task?')) return;
    const { error } = await sb.from('tasks').delete().eq('task_id', taskId);
    if (error) return showToast(error.message, 'error');
    await logActivity(profile.user_id, `Deleted task "${t.title}"`);
    showToast('Task deleted.', 'success');
    closeModal('modal-task-detail');
    loadTasks(profile, canManage);
  });

  document.getElementById('td-save')?.addEventListener('click', async () => {
    const btn = document.getElementById('td-save');
    btn.disabled = true;
    try {
      const status = document.getElementById('td-status').value;
      const progress = Number(document.getElementById('td-progress').value);
      const patch = { status, progress };
      if (status === 'Completed') {
        patch.progress = 100;
        if (realStatus !== 'Completed') { patch.completed_date = officeTodayStr(); patch.completed_at = new Date().toISOString(); }
      } else { patch.completed_date = null; patch.completed_at = null; }
      if (status === 'In Progress' && !t.started_at) patch.started_at = new Date().toISOString();

      if (canEdit) {
        const newTitle = document.getElementById('td-title')?.value?.trim();
        if (!newTitle) return showToast('Give the task a title.', 'error');
        patch.title = newTitle;
        patch.description = document.getElementById('td-desc')?.value?.trim() || null;
        const newAssignee = document.getElementById('td-assignee')?.value;
        if (newAssignee) patch.assigned_to = newAssignee;
        if (document.getElementById('td-leader')) patch.team_leader_id = document.getElementById('td-leader').value || null;
        if (document.getElementById('td-dept')) patch.department_id = document.getElementById('td-dept').value || null;
        patch.priority = document.getElementById('td-priority').value;
        patch.task_type = document.getElementById('td-type').value;
        patch.start_date = document.getElementById('td-start').value || null;
        patch.due_date = document.getElementById('td-due').value || null;
        const estVal = document.getElementById('td-est')?.value;
        patch.estimated_hours = estVal === '' || estVal == null ? null : Number(estVal);
        if (patch.start_date && patch.due_date && patch.due_date < patch.start_date) return showToast('Due date is before the start date.', 'error');
      }

      const { error } = await updateTaskSafe(taskId, patch);
      if (error) return showToast(error.message || 'Could not save task.', 'error');

      // History + notifications
      const changes = [['team leader', t.team_leader_id, patch.team_leader_id], ['status', realStatus, status], ['progress', t.progress || 0, patch.progress], ['assignee', t.assigned_to, patch.assigned_to], ['due date', t.due_date, patch.due_date], ['priority', t.priority, patch.priority]];
      changes.forEach(([name, a, b]) => {
        if (b !== undefined && String(a ?? '') !== String(b ?? '')) {
          const nm = (id) => users.find((u) => u.user_id === id)?.user_name || id || 'none';
          const label = name === 'assignee' || name === 'team leader' ? nm(b) : b;
          const old = name === 'assignee' ? (t.assignee?.user_name || a) : name === 'team leader' ? nm(a) : a;
          logTaskActivity(taskId, `changed ${name}`, old, label);
        }
      });
      if (status === 'Completed' && realStatus !== 'Completed') {
        const late = t.due_date && officeTodayStr() > t.due_date;
        await notifyUsers([...new Set([t.assigned_by, t.team_leader_id])].filter((id) => id && id !== profile.user_id), late ? 'Task completed (late)' : 'Task completed on time', `${profile.user_name} completed "${patch.title || t.title}"`, 'page-tasks');
      } else if (status !== realStatus) {
        await notifyUsers([...new Set([t.assigned_by, t.team_leader_id, t.assigned_to])].filter((id) => id && id !== profile.user_id), 'Task status changed', `${profile.user_name} moved "${t.title}" to ${status}`, 'page-tasks');
      }
      if (patch.team_leader_id && patch.team_leader_id !== t.team_leader_id && patch.team_leader_id !== profile.user_id) {
        await notifyUsers([patch.team_leader_id], 'You are team leader', `${profile.user_name} made you team leader for "${patch.title || t.title}"`, 'page-teams');
      }
      if (patch.assigned_to && patch.assigned_to !== t.assigned_to) {
        await notifyUsers([patch.assigned_to], 'Task assigned to you', `${profile.user_name} assigned you "${patch.title || t.title}"`, 'page-tasks');
      }
      await logActivity(profile.user_id, `Updated task "${patch.title || t.title}"`);
      showToast('Task updated.', 'success');
      closeModal('modal-task-detail');
      loadTasks(profile, canManage);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Save failed', 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

async function updateTaskSafe(taskId, patch) {
  let res = await sb.from('tasks').update(patch).eq('task_id', taskId);
  if (res.error && TASK_NEW_COLUMNS.some((c) => (res.error.message || '').includes(c))) {
    const p = { ...patch };
    TASK_NEW_COLUMNS.forEach((c) => delete p[c]);
    res = await sb.from('tasks').update(p).eq('task_id', taskId);
  }
  return res;
}

function historyText(h) {
  const a = h.action || '';
  if (h.old_value && h.new_value) return `${a} from “${h.old_value}” to “${h.new_value}”`;
  if (h.new_value) return `${a} ${a === 'created' ? 'the task' : '“' + h.new_value + '”'}`;
  return a;
}

function taskFileHtml(f) {
  const isImage = /\.(png|jpe?g|gif|webp)$/i.test(f.file_name || f.file_url || '');
  return `
    <a class="task-file-row" href="${escapeHtml(f.file_url)}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:0.5rem;font-size:0.85rem;margin-bottom:0.35rem;color:var(--text-primary);text-decoration:none;">
      <i class="fa-solid ${isImage ? 'fa-image' : 'fa-file'}"></i>
      <span style="text-decoration:underline;">${escapeHtml(f.file_name || 'Attachment')}</span>
    </a>`;
}

function checklistItemHtml(item) {
  return `<label class="checklist-item"><input type="checkbox" data-checklist-toggle="${item.id}" ${item.status ? 'checked' : ''}/> <span style="${item.status ? 'text-decoration:line-through;color:var(--text-secondary);' : ''}">${escapeHtml(item.title)}</span></label>`;
}

// Once a day: remind me about my tasks due today/tomorrow (and overdue ones).
async function remindDueTasks(profile) {
  const today = officeTodayStr();
  const key = `tm_due_reminded_${profile.user_id}_${today}`;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch (_) { return; }
  const tomorrow = addDaysIso(today, 1);
  const mine = TASKS_CACHE.filter((t) => t.assigned_to === profile.user_id && (t._realStatus || t.status) !== 'Completed');
  const dueToday = mine.filter((t) => t.due_date === today);
  const dueTomorrow = mine.filter((t) => t.due_date === tomorrow);
  const overdue = mine.filter((t) => t.status === 'Overdue');
  const parts = [];
  if (overdue.length) parts.push(`${overdue.length} overdue`);
  if (dueToday.length) parts.push(`${dueToday.length} due today`);
  if (dueTomorrow.length) parts.push(`${dueTomorrow.length} due tomorrow`);
  if (!parts.length) return;
  const names = [...overdue, ...dueToday, ...dueTomorrow].slice(0, 3).map((t) => `“${t.title}”`).join(', ');
  await notifyUsers([profile.user_id], `Tasks: ${parts.join(', ')}`, names, 'page-tasks');
}
