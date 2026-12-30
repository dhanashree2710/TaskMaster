// ===========================================
// Performance & progress reports
// • computePerformance(): per-person scores from tasks, work logs,
//   attendance and daily reports in a date range
// • "Performance" page: leaderboard of who works hard and delivers on time
// • Batch page → Tasks tab: progress report for a batch and its members
// ===========================================
const PERF = { period: 'month', from: null, to: null, role: '', batch: '', sort: 'score', dir: -1, rows: [] };

// Score weights (total 100)
const PERF_WEIGHTS = { onTime: 40, completion: 20, progress: 15, attendance: 15, reports: 10 };

function perfPeriodRange(key) {
  const today = officeTodayStr();
  const d = new Date(today + 'T00:00:00Z');
  if (key === 'week') { const dow = (d.getUTCDay() + 6) % 7; return { from: addDaysIso(today, -dow), to: today }; }
  if (key === '30') return { from: addDaysIso(today, -29), to: today };
  if (key === 'last-month') {
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
    return { from: isoDay(first), to: isoDay(last) };
  }
  if (key === 'quarter') return { from: addDaysIso(today, -89), to: today };
  return { from: today.slice(0, 7) + '-01', to: today };
}

function perfWorkingDays(from, to, holidays) {
  const today = officeTodayStr();
  const hol = new Set((holidays || []).map((h) => h.holiday_date));
  const out = [];
  for (let ds = from; ds <= to && ds <= today; ds = addDaysIso(ds, 1)) {
    if (new Date(ds + 'T00:00:00Z').getUTCDay() !== 0 && !hol.has(ds)) out.push(ds);
  }
  return out;
}

// people: [{ user_id, user_name, role, batch_id? }]
// opts.taskFilter(task) limits scoring to some tasks (e.g. one team's); opts.extraCols adds task columns.
async function computePerformance(people, from, to, opts = {}) {
  const ids = people.map((p) => p.user_id).filter(Boolean);
  if (!ids.length) return [];
  const today = officeTodayStr();
  const chunk = (arr, n = 150) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };
  const many = async (build) => (await Promise.all(chunk(ids).map((c) => build(c).then((r) => (r.error ? [] : r.data || [])).catch(() => [])))).flat();

  const [tasks, logs, att, reports, holRes] = await Promise.all([
    many((c) => sb.from('tasks').select('task_id, title, assigned_to, status, progress, start_date, due_date, completed_date, completed_at, estimated_hours, actual_hours, extended_date, approval_status, batch_id, task_number, task_type, priority' + (opts.extraCols ? ', ' + opts.extraCols : '')).in('assigned_to', c).gte('due_date', from).lte('due_date', to)),
    many((c) => sb.from('task_worklogs').select('task_id, user_id, hours, log_date').in('user_id', c).gte('log_date', from).lte('log_date', to)),
    many((c) => sb.from('attendance').select('user_id, attendance_date, status').in('user_id', c).gte('attendance_date', from).lte('attendance_date', to)),
    many((c) => sb.from('daily_reports').select('user_id, report_date, status').in('user_id', c).gte('report_date', from).lte('report_date', to)),
    sb.from('holidays').select('holiday_date').gte('holiday_date', from).lte('holiday_date', to),
  ]);
  const working = perfWorkingDays(from, to, holRes.data || []);
  const marked = markOverdue(opts.taskFilter ? tasks.filter(opts.taskFilter) : tasks);
  const scopedTaskIds = opts.taskFilter ? new Set(marked.map((t) => t.task_id)) : null;

  return people.map((p) => {
    const mine = marked.filter((t) => t.assigned_to === p.user_id);
    const done = mine.filter((t) => t.status === 'Completed');
    const onTime = done.filter((t) => taskOnTime(t) === true).length;
    const late = done.length - onTime;
    const overdue = mine.filter((t) => t.status === 'Overdue').length;
    const avgProgress = mine.length ? Math.round(mine.reduce((s, t) => s + Number(t.progress || 0), 0) / mine.length) : 0;
    const logged = logs.filter((l) => l.user_id === p.user_id && (!scopedTaskIds || scopedTaskIds.has(l.task_id))).reduce((s, l) => s + Number(l.hours || 0), 0);
    const est = mine.reduce((s, t) => s + Number(t.estimated_hours || 0), 0);
    const present = new Set(att.filter((a) => a.user_id === p.user_id && a.status !== 'Absent').map((a) => a.attendance_date)).size;
    const reportsN = new Set(reports.filter((r) => r.user_id === p.user_id && (!r.status || r.status !== 'Draft')).map((r) => r.report_date)).size;
    const days = working.length || 1;
    // Tasks still in the future shouldn't count against anyone.
    const due = mine.filter((t) => t.due_date <= today || t.status === 'Completed');
    const onTimeRate = due.length ? onTime / due.length : null;
    const completionRate = due.length ? done.length / due.length : null;
    const attRate = Math.min(1, present / days);
    const repRate = Math.min(1, reportsN / days);
    const parts = [];
    let score = 0, weight = 0;
    const add = (w, v) => { if (v === null || v === undefined) return; score += w * v; weight += w; };
    add(PERF_WEIGHTS.onTime, onTimeRate);
    add(PERF_WEIGHTS.completion, completionRate);
    add(PERF_WEIGHTS.progress, mine.length ? avgProgress / 100 : null);
    add(PERF_WEIGHTS.attendance, working.length ? attRate : null);
    add(PERF_WEIGHTS.reports, working.length ? repRate : null);
    const final = weight ? Math.round((score / weight) * 100) : 0;
    if (onTimeRate !== null && onTimeRate >= 0.9 && done.length >= 2) parts.push('Always on time');
    if (logged / days >= 6) parts.push('Hard worker');
    if (overdue >= 2) parts.push('Falling behind');
    return {
      ...p, tasks: mine, assigned: mine.length, done: done.length, onTime, late, overdue, avgProgress,
      logged: Math.round(logged * 10) / 10, est: Math.round(est * 10) / 10, hoursPerDay: Math.round((logged / days) * 10) / 10,
      present, workingDays: working.length, attPct: working.length ? Math.round(attRate * 100) : null,
      reports: reportsN, onTimePct: onTimeRate === null ? null : Math.round(onTimeRate * 100), score: final, tags: parts, hasData: weight > 0,
    };
  });
}

function scoreBadge(s, hasData) {
  if (!hasData) return '<span class="badge-soft info">No data</span>';
  if (s >= 85) return '<span class="badge-soft success"><i class="fa-solid fa-star"></i> Star</span>';
  if (s >= 70) return '<span class="badge-soft success">Good</span>';
  if (s >= 50) return '<span class="badge-soft warning">Average</span>';
  return '<span class="badge-soft danger">Needs attention</span>';
}

function perfTableHtml(rows, opts = {}) {
  const th = (key, label) => `<th class="sortable ${PERF.sort === key ? 'sorted' : ''}" data-perf-sort="${key}">${label}${PERF.sort === key ? (PERF.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`;
  return `<table class="tm-table perf-table">
    <thead><tr><th>#</th>${th('user_name', 'Person')}${th('assigned', 'Tasks')}${th('done', 'Done')}${th('onTimePct', 'On time')}${th('overdue', 'Overdue')}${th('avgProgress', 'Progress')}${th('logged', 'Hours')}${th('attPct', 'Attendance')}${th('reports', 'Reports')}${th('score', 'Score')}</tr></thead>
    <tbody>${rows.length ? rows.map((r, i) => `
      <tr class="clickable" data-perf-user="${r.user_id}">
        <td class="rank">${opts.noRank ? i + 1 : i < 3 && r.hasData ? ['🥇', '🥈', '🥉'][i] : i + 1}</td>
        <td><div class="person-cell">${avatarHtml(r.user_name, null, 32)}<div><div class="p-name">${escapeHtml(r.user_name)}</div><div class="p-sub">${escapeHtml(r.sub || r.role || '')}${r.tags.length ? ' · ' + r.tags.map((t) => `<span class="perf-tag ${t === 'Falling behind' ? 'bad' : ''}">${t}</span>`).join(' ') : ''}</div></div></div></td>
        <td>${r.assigned}</td>
        <td>${r.done}</td>
        <td>${r.onTimePct === null ? '—' : `<span class="${r.onTimePct >= 80 ? 'text-ok' : r.onTimePct < 50 ? 'text-danger' : ''}">${r.onTimePct}%</span>`}${r.late ? `<small class="text-secondary"> (${r.late} late)</small>` : ''}</td>
        <td>${r.overdue ? `<span class="text-danger">${r.overdue}</span>` : '0'}</td>
        <td><div class="progress-inline"><div class="mini-progress"><span style="width:${r.avgProgress}%;"></span></div><span class="progress-pct">${r.avgProgress}%</span></div></td>
        <td class="text-nowrap">${r.logged}h<small class="text-secondary">${r.est ? ' / ' + r.est + 'h' : ''}</small><div class="text-secondary" style="font-size:0.7rem;">${r.hoursPerDay}h/day</div></td>
        <td>${r.attPct === null ? '—' : r.attPct + '%'}<div class="text-secondary" style="font-size:0.7rem;">${r.present}/${r.workingDays} days</div></td>
        <td>${r.reports}</td>
        <td><div class="score-cell"><div class="score-ring" style="--s:${r.score}"><span>${r.hasData ? r.score : '–'}</span></div>${scoreBadge(r.score, r.hasData)}</div></td>
      </tr>`).join('') : '<tr class="tm-empty-row"><td colspan="11">Nobody to show for this filter.</td></tr>'}</tbody></table>`;
}

function sortPerf(rows) {
  const k = PERF.sort, d = PERF.dir;
  return rows.slice().sort((a, b) => {
    const x = a[k] ?? -1, y = b[k] ?? -1;
    if (typeof x === 'string') return x.localeCompare(y) * d;
    return (x - y) * d || (b.score - a.score);
  });
}

function wirePerfTable(container, rerender) {
  container.querySelectorAll('[data-perf-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.perfSort;
    if (PERF.sort === k) PERF.dir *= -1; else { PERF.sort = k; PERF.dir = k === 'user_name' ? 1 : -1; }
    rerender();
  }));
  container.querySelectorAll('[data-perf-user]').forEach((tr) => tr.addEventListener('click', () => openPersonReport(tr.dataset.perfUser)));
}

function exportPerfCsv(rows, from, to, name) {
  const out = [[`Performance report ${fmtDate(from)} to ${fmtDate(to)}`], [], ['Rank', 'Name', 'Role', 'Batch', 'Tasks', 'Done', 'On time', 'Late', 'Overdue', 'On-time %', 'Avg progress %', 'Hours logged', 'Hours estimated', 'Hours/day', 'Days present', 'Working days', 'Attendance %', 'Daily reports', 'Score', 'Notes']];
  rows.forEach((r, i) => out.push([i + 1, r.user_name, r.role, r.batchName || '', r.assigned, r.done, r.onTime, r.late, r.overdue, r.onTimePct ?? '', r.avgProgress, r.logged, r.est, r.hoursPerDay, r.present, r.workingDays, r.attPct ?? '', r.reports, r.score, r.tags.join('; ')]));
  downloadTextFile(`${name}-${from}-to-${to}.csv`, '\uFEFF' + toCsv(out));
}

// ---------- Performance page ----------
function renderPerformanceSection() {
  return `
    <div class="module-head">
      <div>
        <span class="section-kicker">Work</span>
        <h2>Performance</h2>
        <p>Who delivers on time, who works hardest, and who needs help — from tasks, logged hours, attendance and daily reports.</p>
      </div>
      <div class="d-flex gap-2"><button class="btn-sm-ghost" id="perf-export"><i class="fa-solid fa-file-csv"></i> Export</button></div>
    </div>
    <div class="filter-bar">
      <div class="seg-control" id="perf-period">
        ${[['week', 'This week'], ['month', 'This month'], ['last-month', 'Last month'], ['30', '30 days'], ['quarter', '90 days'], ['custom', 'Custom']].map(([k, l]) => `<button data-p="${k}" class="${k === 'month' ? 'active' : ''}">${l}</button>`).join('')}
      </div>
      <input type="date" class="form-control-tm" id="perf-from" style="display:none;" /><input type="date" class="form-control-tm" id="perf-to" style="display:none;" />
      <select class="form-select-tm" id="perf-role"><option value="">Everyone</option><option value="staff">Employees & managers</option><option value="Intern">Interns</option></select>
      <select class="form-select-tm" id="perf-batch"><option value="">All batches</option></select>
      <input class="form-control-tm search" id="perf-search" placeholder="Search…" />
    </div>
    <div class="perf-podium" id="perf-podium"></div>
    <div class="tm-table-wrap" id="perf-table"><div class="p-3 text-secondary">Loading…</div></div>
    <p class="register-legend mt-2">Score = on-time delivery ${PERF_WEIGHTS.onTime}% · completion ${PERF_WEIGHTS.completion}% · task progress ${PERF_WEIGHTS.progress}% · attendance ${PERF_WEIGHTS.attendance}% · daily reports ${PERF_WEIGHTS.reports}%. Tasks count in the period they are due. Click a person for their full report.</p>`;
}

let PERF_PEOPLE = [];
async function initPerformance(profile) {
  const [users, members, batches] = await Promise.all([
    fetchActiveUsers().catch(() => []),
    sb.from('interns').select('user_id, batch_id, enrollment_no').then((r) => r.data || []).catch(() => []),
    fetchBatches().catch(() => []),
  ]);
  const bName = (id) => batches.find((b) => b.batch_id === id)?.batch_name || '';
  PERF_PEOPLE = users.map((u) => {
    const m = members.find((x) => x.user_id === u.user_id);
    return { user_id: u.user_id, user_name: u.user_name, role: u.role, batch_id: m?.batch_id || null, batchName: bName(m?.batch_id), sub: m?.batch_id ? `${u.role} · ${bName(m.batch_id)}` : u.role };
  });
  const bs = document.getElementById('perf-batch');
  bs.innerHTML = '<option value="">All batches</option>' + batches.map((b) => `<option value="${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('');
  if (!batches.length) bs.style.display = 'none';

  const range = perfPeriodRange('month');
  PERF.from = range.from; PERF.to = range.to;
  document.querySelectorAll('#perf-period [data-p]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#perf-period [data-p]').forEach((x) => x.classList.toggle('active', x === b));
    PERF.period = b.dataset.p;
    const custom = PERF.period === 'custom';
    document.getElementById('perf-from').style.display = custom ? '' : 'none';
    document.getElementById('perf-to').style.display = custom ? '' : 'none';
    if (custom) { document.getElementById('perf-from').value = PERF.from; document.getElementById('perf-to').value = PERF.to; return; }
    Object.assign(PERF, perfPeriodRange(PERF.period));
    loadPerformance();
  }));
  ['perf-from', 'perf-to'].forEach((id) => document.getElementById(id).addEventListener('change', () => {
    PERF.from = document.getElementById('perf-from').value || PERF.from;
    PERF.to = document.getElementById('perf-to').value || PERF.to;
    loadPerformance();
  }));
  ['perf-role', 'perf-batch'].forEach((id) => document.getElementById(id).addEventListener('change', loadPerformance));
  document.getElementById('perf-search').addEventListener('input', drawPerformance);
  document.getElementById('perf-export').addEventListener('click', () => exportPerfCsv(sortPerf(PERF.rows), PERF.from, PERF.to, 'performance'));
  // Load when the page is first opened (keeps dashboard start-up fast).
  document.querySelector('[data-nav="page-performance"]')?.addEventListener('click', () => { if (!PERF.loaded) loadPerformance(); });
  if (location.hash === '#performance') loadPerformance();
}

async function loadPerformance() {
  PERF.loaded = true;
  const role = document.getElementById('perf-role').value;
  const batch = document.getElementById('perf-batch').value;
  const people = PERF_PEOPLE.filter((p) => (!role || (role === 'staff' ? p.role !== 'Intern' : p.role === role)) && (!batch || p.batch_id === batch));
  document.getElementById('perf-table').innerHTML = '<div class="p-3 text-secondary"><span class="spinner-border spinner-border-sm"></span> Calculating…</div>';
  PERF.rows = await computePerformance(people, PERF.from, PERF.to);
  drawPerformance();
}

function drawPerformance() {
  const q = (document.getElementById('perf-search')?.value || '').toLowerCase();
  const rows = sortPerf(PERF.rows.filter((r) => !q || r.user_name.toLowerCase().includes(q)));
  const top = PERF.rows.filter((r) => r.hasData && r.assigned).sort((a, b) => b.score - a.score).slice(0, 3);
  const pod = document.getElementById('perf-podium');
  const hardest = PERF.rows.slice().sort((a, b) => b.logged - a.logged)[0];
  const behind = PERF.rows.filter((r) => r.overdue).sort((a, b) => b.overdue - a.overdue).slice(0, 3);
  pod.innerHTML = `
    ${top.map((r, i) => `<div class="podium-card p${i + 1}" data-perf-user="${r.user_id}"><div class="pc-medal">${['🥇', '🥈', '🥉'][i]}</div>${avatarHtml(r.user_name, null, 44)}<strong>${escapeHtml(r.user_name)}</strong><small>${escapeHtml(r.sub || r.role)}</small><div class="pc-score">${r.score}</div><small>${r.onTimePct ?? 0}% on time · ${r.logged}h</small></div>`).join('')}
    <div class="podium-side">
      ${hardest && hardest.logged ? `<div class="ps-item" data-perf-user="${hardest.user_id}"><i class="fa-solid fa-fire"></i><div><small>Most hours logged</small><strong>${escapeHtml(hardest.user_name)}</strong> · ${hardest.logged}h</div></div>` : ''}
      ${behind.length ? `<div class="ps-item bad"><i class="fa-solid fa-triangle-exclamation"></i><div><small>Most overdue</small>${behind.map((r) => `<span data-perf-user="${r.user_id}">${escapeHtml(r.user_name)} (${r.overdue})</span>`).join(', ')}</div></div>` : '<div class="ps-item"><i class="fa-solid fa-circle-check"></i><div><small>Overdue</small><strong>Nobody is behind</strong></div></div>'}
      <div class="ps-item"><i class="fa-regular fa-calendar"></i><div><small>Period</small><strong>${fmtDate(PERF.from)} → ${fmtDate(PERF.to)}</strong></div></div>
    </div>`;
  pod.querySelectorAll('[data-perf-user]').forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); openPersonReport(el.dataset.perfUser); }));
  const table = document.getElementById('perf-table');
  table.innerHTML = perfTableHtml(rows);
  wirePerfTable(table, drawPerformance);
}

// ---------- Person report (drawer) ----------
async function openPersonReport(userId) {
  const from = PERF.from || perfPeriodRange('month').from;
  const to = PERF.to || officeTodayStr();
  const base = (PERF.rows.find((r) => r.user_id === userId)) || (BW_TASK_REPORT?.rows || []).find((r) => r.user_id === userId);
  let row = base;
  if (!row) {
    const { data: u } = await sb.from('users').select('user_id, user_name, role').eq('user_id', userId).maybeSingle();
    if (!u) return;
    row = (await computePerformance([u], from, to))[0];
  }
  // All open tasks too (not only those due in the period)
  const { data: open } = await sb.from('tasks').select(TASK_SELECT).eq('assigned_to', userId).neq('status', 'Completed');
  const taskMap = {};
  [...(row.tasks || []), ...markOverdue(open || [])].forEach((t) => (taskMap[t.task_id] = t));
  const tasks = Object.values(taskMap).sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')));

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-person-report" style="z-index:1650;">
      <div class="tm-modal wide" style="max-width:1000px;">
        <div class="tm-modal-head">
          <div class="d-flex align-items-center gap-2">${avatarHtml(row.user_name, null, 44)}<div><h3>${escapeHtml(row.user_name)}</h3><p class="mb-0" style="font-size:0.82rem;">${escapeHtml(row.sub || row.role || '')} · ${fmtDate(from)} → ${fmtDate(to)}</p></div></div>
          <button class="tm-modal-close" id="pr-close">&times;</button>
        </div>
        <div class="bento-grid mb-3" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr));">
          <div class="glass-card mini-stat"><div class="stat-value">${row.hasData ? row.score : '–'}</div><div class="stat-label">Score</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${row.done}<small>/${row.assigned}</small></div><div class="stat-label">Tasks done</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${row.onTimePct ?? '–'}${row.onTimePct === null ? '' : '%'}</div><div class="stat-label">On time</div></div>
          <div class="glass-card mini-stat"><div class="stat-value ${row.overdue ? 'text-danger' : ''}">${row.overdue}</div><div class="stat-label">Overdue</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${row.logged}<small>h</small></div><div class="stat-label">${row.hoursPerDay}h per day</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${row.attPct ?? '–'}${row.attPct === null ? '' : '%'}</div><div class="stat-label">Attendance</div></div>
          <div class="glass-card mini-stat"><div class="stat-value">${row.reports}</div><div class="stat-label">Daily reports</div></div>
        </div>
        <h4 class="sub-h"><i class="fa-solid fa-chart-gantt"></i> Timeline</h4>
        <div id="pr-timeline"></div>
        <h4 class="sub-h"><i class="fa-solid fa-list-check"></i> Tasks</h4>
        <div class="tm-table-wrap" style="max-height:320px;overflow:auto;">
          <table class="tm-table"><thead><tr><th>Key</th><th>Task</th><th>Period</th><th>Status</th><th>Progress</th><th>Delivery</th></tr></thead>
          <tbody>${tasks.map((t) => { const ot = taskOnTime(t); return `<tr class="clickable" data-pr-task="${t.task_id}"><td class="t-key">${escapeHtml(taskKey(t))}</td><td>${escapeHtml(t.title)}</td><td class="text-nowrap">${t.start_date ? fmtDate(t.start_date) : '—'} → ${fmtDate(t.due_date)}</td>
            <td><span class="badge-soft ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
            <td><div class="progress-inline"><div class="mini-progress"><span style="width:${t.progress || 0}%;"></span></div><span class="progress-pct">${t.progress || 0}%</span></div></td>
            <td>${ot === true ? '<span class="badge-soft success">On time</span>' : ot === false ? '<span class="badge-soft danger">Late</span>' : t.status === 'Overdue' ? '<span class="badge-soft danger">Overdue</span>' : '—'}</td></tr>`; }).join('') || '<tr class="tm-empty-row"><td colspan="6">No tasks.</td></tr>'}</tbody></table>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-person-report')?.remove();
  document.body.appendChild(wrap.firstElementChild);
  const close = () => document.getElementById('modal-person-report')?.remove();
  document.getElementById('pr-close').addEventListener('click', close);
  document.getElementById('modal-person-report').addEventListener('click', (e) => { if (e.target.id === 'modal-person-report') close(); });
  renderTaskTimeline(tasks.map((t) => ({ ...t, assignee: { user_name: row.user_name } })), document.getElementById('pr-timeline'));
  document.querySelectorAll('[data-pr-task]').forEach((tr) => tr.addEventListener('click', () => { close(); openTaskDetail(tr.dataset.prTask); }));
}

// ---------- Batch page → Tasks tab ----------
let BW_TASK_REPORT = null;
async function renderBwTasks() {
  const b = bwBatch();
  const profile = getStoredUser();
  if (!TASK_CTX.users.length) await loadTaskContext(profile).catch(() => {});
  const students = bwStudents().filter((s) => s.user_id);
  const today = officeTodayStr();
  const body = document.getElementById('bw-body');
  body.innerHTML = '<div class="p-3 text-secondary"><span class="spinner-border spinner-border-sm"></span> Building the progress report…</div>';

  let { data: tasks, error } = await sb.from('tasks').select(TASK_SELECT).eq('batch_id', b.batch_id).order('due_date');
  if (error) {
    body.innerHTML = '<div class="glass-card p-3 text-secondary">Batch tasks need supabase/patch_tasks_jira_presence_push.sql.</div>';
    return;
  }
  tasks = markOverdue(tasks || []);
  const ids = tasks.map((t) => t.task_id);
  const logs = ids.length ? ((await sb.from('task_worklogs').select('task_id, user_id, hours').in('task_id', ids)).data || []) : [];
  tasks.forEach((t) => (t.logged_hours = logs.filter((l) => l.task_id === t.task_id).reduce((s, l) => s + Number(l.hours || 0), 0) || Number(t.actual_hours || 0)));

  // Report period: from the earliest of batch start / first task, up to the later of today / last due date.
  const firstTask = tasks.map((t) => t.start_date || t.due_date).filter(Boolean).sort()[0];
  const from = [b.start_date, firstTask].filter(Boolean).sort()[0] || today.slice(0, 7) + '-01';
  const lastDue = tasks.map((t) => t.due_date).filter(Boolean).sort().pop();
  const to = [lastDue, today].filter(Boolean).sort().pop();
  const people = students.map((s) => ({ user_id: s.user_id, user_name: fullName(s), role: 'Intern', sub: s.enrollment_no ? 'Roll ' + s.enrollment_no : 'Student' }));
  const rows = await computePerformance(people, from, to);
  BW_TASK_REPORT = { rows, from, to };

  // Task groups (one task given to many students)
  const groups = {};
  tasks.forEach((t) => { const k = t.group_id || t.task_id; (groups[k] = groups[k] || []).push(t); });
  const groupRows = Object.values(groups).map((list) => {
    const t0 = list[0];
    const done = list.filter((t) => t.status === 'Completed');
    return { t0, list, done: done.length, onTime: done.filter((t) => taskOnTime(t) === true).length, overdue: list.filter((t) => t.status === 'Overdue').length,
      avg: Math.round(list.reduce((s, t) => s + Number(t.progress || 0), 0) / list.length), logged: list.reduce((s, t) => s + Number(t.logged_hours || 0), 0) };
  }).sort((a, b) => String(a.t0.due_date || '').localeCompare(String(b.t0.due_date || '')));

  const done = tasks.filter((t) => t.status === 'Completed');
  const onTime = done.filter((t) => taskOnTime(t) === true).length;
  const avg = tasks.length ? Math.round(tasks.reduce((s, t) => s + Number(t.progress || 0), 0) / tasks.length) : 0;
  const can = typeof bwCan === 'function' ? bwCan() : { manage: isManagerRole(profile), mentor: false };

  body.innerHTML = `
    <div class="filter-bar">
      <strong style="font-size:0.9rem;">${groupRows.length} task${groupRows.length === 1 ? '' : 's'} · ${tasks.length} assignments to ${students.length} students</strong>
      <span class="ms-auto"></span>
      <button class="btn-sm-ghost" id="bwt-export"><i class="fa-solid fa-file-csv"></i> Export report</button>
      ${can.manage || can.mentor ? `<button class="btn-sm-ghost" id="bwt-import"><i class="fa-solid fa-file-import"></i> Import tasks</button>
      <button class="btn-sm-gradient" id="bwt-new"><i class="fa-solid fa-plus"></i> Assign task</button>` : ''}
    </div>
    <div class="bento-grid mb-3" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
      <div class="glass-card mini-stat"><div class="stat-value">${avg}%</div><div class="stat-label">Average progress</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${done.length}<small>/${tasks.length}</small></div><div class="stat-label">Completed</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${done.length ? Math.round((onTime / done.length) * 100) : 0}%</div><div class="stat-label">Delivered on time</div></div>
      <div class="glass-card mini-stat"><div class="stat-value ${tasks.some((t) => t.status === 'Overdue') ? 'text-danger' : ''}">${tasks.filter((t) => t.status === 'Overdue').length}</div><div class="stat-label">Overdue</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${fmtHours(tasks.reduce((s, t) => s + Number(t.logged_hours || 0), 0))}</div><div class="stat-label">Hours logged</div></div>
    </div>

    <h4 class="sub-h"><i class="fa-solid fa-layer-group"></i> Tasks given to this batch</h4>
    <div class="tm-table-wrap mb-3">
      <table class="tm-table"><thead><tr><th>Task</th><th>Period</th><th>Done</th><th>Avg progress</th><th>On time</th><th>Overdue</th><th>Hours</th></tr></thead>
      <tbody>${groupRows.map((g) => `<tr class="clickable" data-bwt-group="${g.t0.group_id || g.t0.task_id}">
        <td><i class="fa-solid ${taskTypeIcon(g.t0.task_type)} type-${(g.t0.task_type || 'Task').toLowerCase()}"></i> <strong>${escapeHtml(g.t0.title)}</strong><div class="text-secondary" style="font-size:0.74rem;">${escapeHtml(g.t0.priority || '')}${g.list.length > 1 ? ` · ${g.list.length} students` : ` · ${escapeHtml(g.t0.assignee?.user_name || '')}`}</div></td>
        <td class="text-nowrap">${g.t0.start_date ? fmtDate(g.t0.start_date) : '—'} → ${fmtDate(g.t0.due_date)}</td>
        <td style="min-width:130px;"><div class="d-flex align-items-center gap-2"><div class="mini-progress" style="flex:1;"><span style="width:${Math.round((g.done / g.list.length) * 100)}%"></span></div><small>${g.done}/${g.list.length}</small></div></td>
        <td>${g.avg}%</td><td>${g.done ? Math.round((g.onTime / g.done) * 100) + '%' : '—'}</td>
        <td>${g.overdue ? `<span class="text-danger">${g.overdue}</span>` : '0'}</td><td>${fmtHours(g.logged)}</td></tr>`).join('') || '<tr class="tm-empty-row"><td colspan="7">No tasks for this batch yet. Use “Assign task” or import from Excel.</td></tr>'}</tbody></table>
    </div>

    <h4 class="sub-h"><i class="fa-solid fa-ranking-star"></i> Members' progress <small class="text-secondary">${fmtDate(from)} → ${fmtDate(to)}</small></h4>
    <div class="tm-table-wrap mb-3" id="bwt-members"></div>

    <h4 class="sub-h"><i class="fa-solid fa-chart-gantt"></i> Allocation timeline</h4>
    <div id="bwt-timeline"></div>`;

  const drawMembers = () => {
    const el = document.getElementById('bwt-members');
    el.innerHTML = perfTableHtml(sortPerf(rows));
    wirePerfTable(el, drawMembers);
  };
  drawMembers();
  renderTaskTimeline(tasks, document.getElementById('bwt-timeline'));
  document.querySelectorAll('[data-bwt-group]').forEach((tr) => tr.addEventListener('click', () => openTaskGroup(groups[tr.dataset.bwtGroup])));
  document.getElementById('bwt-export').addEventListener('click', () => exportPerfCsv(sortPerf(rows), from, to, `batch-${(b.batch_code || b.batch_name).replace(/[^a-z0-9]+/gi, '-')}`));
  document.getElementById('bwt-new')?.addEventListener('click', () => openTaskModal(profile, { batchId: b.batch_id, onDone: () => setTimeout(renderBwTasks, 400) }));
  document.getElementById('bwt-import')?.addEventListener('click', () => {
    openTaskImport(profile);
    const def = document.getElementById('ti-default');
    if (def) def.value = `batch:${b.batch_id}`;
  });
}

// One task given to many students: who has done it, who hasn't.
function openTaskGroup(list) {
  if (!list || !list.length) return;
  if (list.length === 1) return openTaskDetail(list[0].task_id);
  const t0 = list[0];
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-task-group" style="z-index:1650;">
      <div class="tm-modal wide" style="max-width:860px;">
        <div class="tm-modal-head"><div><h3>${escapeHtml(t0.title)}</h3><p class="mb-0" style="font-size:0.82rem;">${t0.start_date ? fmtDate(t0.start_date) : '—'} → ${fmtDate(t0.due_date)} · ${list.length} students</p></div><button class="tm-modal-close" id="tg-close">&times;</button></div>
        <div class="tm-table-wrap" style="max-height:60vh;overflow:auto;"><table class="tm-table"><thead><tr><th>Student</th><th>Status</th><th>Progress</th><th>Hours</th><th>Delivery</th></tr></thead>
        <tbody>${list.slice().sort((a, b) => (b.progress || 0) - (a.progress || 0)).map((t) => { const ot = taskOnTime(t); return `<tr class="clickable" data-tg-task="${t.task_id}">
          <td><div class="person-cell">${avatarHtml(t.assignee?.user_name || '?', null, 28)}<div class="p-name">${escapeHtml(t.assignee?.user_name || '')}</div></div></td>
          <td><span class="badge-soft ${statusBadgeClass(t.status)}">${escapeHtml(t.status)}</span></td>
          <td><div class="progress-inline"><div class="mini-progress"><span style="width:${t.progress || 0}%;"></span></div><span class="progress-pct">${t.progress || 0}%</span></div></td>
          <td>${fmtHours(t.logged_hours)}</td>
          <td>${ot === true ? '<span class="badge-soft success">On time</span>' : ot === false ? '<span class="badge-soft danger">Late</span>' : t.status === 'Overdue' ? '<span class="badge-soft danger">Overdue</span>' : '—'}</td></tr>`; }).join('')}</tbody></table></div>
        <div class="tm-modal-actions"><button class="btn-sm-ghost me-auto" id="tg-remind"><i class="fa-regular fa-bell"></i> Remind students who haven't finished</button><button class="btn-sm-ghost" id="tg-close2">Close</button></div>
      </div>
    </div>`;
  document.body.appendChild(wrap.firstElementChild);
  const close = () => document.getElementById('modal-task-group')?.remove();
  document.getElementById('tg-close').addEventListener('click', close);
  document.getElementById('tg-close2').addEventListener('click', close);
  document.querySelectorAll('[data-tg-task]').forEach((tr) => tr.addEventListener('click', () => { close(); openTaskDetail(tr.dataset.tgTask); }));
  document.getElementById('tg-remind').addEventListener('click', async () => {
    const pending = list.filter((t) => t.status !== 'Completed').map((t) => t.assigned_to);
    if (!pending.length) return showToast('Everyone has finished this task.', 'success');
    await notifyUsers(pending, 'Reminder: task due', `“${t0.title}” is due ${fmtDate(t0.due_date)}. Please update your progress.`, 'page-tasks');
    showToast(`Reminded ${pending.length} student${pending.length === 1 ? '' : 's'}.`, 'success');
  });
}
