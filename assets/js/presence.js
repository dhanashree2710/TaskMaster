// ===========================================
// Presence — who is active today
// • Every open TaskMaster tab updates users.last_seen_at every 2 minutes
// • Admin Panel → "Active today": online now / active today / not active,
//   with check-in, hours logged and daily report for each person
// ===========================================
const PRESENCE_ONLINE_MIN = 5; // "online now" = seen in the last 5 minutes
let PRESENCE_TIMER = null;
let PRESENCE_ROWS = [];

function startPresenceHeartbeat(profile) {
  if (!profile?.user_id) return;
  const beat = async () => {
    if (document.visibilityState === 'hidden') return;
    const { error } = await sb.from('users').update({ last_seen_at: new Date().toISOString() }).eq('user_id', profile.user_id);
    if (error && /last_seen_at/.test(error.message || '')) clearInterval(PRESENCE_TIMER); // patch not installed
  };
  beat();
  PRESENCE_TIMER = setInterval(beat, 120000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') beat(); });
}

function presencePanelHtml() {
  return `
    <div class="presence-stats" id="presence-stats"></div>
    <div class="filter-bar">
      <input type="text" class="form-control-tm search" id="pr-search" placeholder="Search people…" />
      <select class="form-select-tm" id="pr-role"><option value="">All roles</option><option>Super Admin</option><option>Admin</option><option>Manager</option><option>Employee</option><option>Intern</option></select>
      <select class="form-select-tm" id="pr-state"><option value="">Everyone</option><option value="online">Online now</option><option value="active">Active today</option><option value="inactive">Not active today</option></select>
      <span class="filter-count" id="pr-updated"></span>
      <button class="btn-sm-ghost" id="pr-remind"><i class="fa-regular fa-bell"></i> Remind not-active</button>
      <button class="btn-sm-ghost" id="pr-export"><i class="fa-solid fa-file-csv"></i> Export</button>
      <button class="icon-btn-sm" id="pr-refresh" title="Refresh"><i class="fa-solid fa-rotate"></i></button>
    </div>
    <div class="tm-table-wrap">
      <table class="tm-table">
        <thead><tr><th>Person</th><th>Today</th><th>Check in / out</th><th>Last seen</th><th>Hours logged</th><th>Tasks touched</th><th>Daily report</th></tr></thead>
        <tbody id="pr-body"><tr class="tm-empty-row"><td colspan="7">Loading…</td></tr></tbody>
      </table>
    </div>
    <p class="register-legend mt-2"><b class="pres-dot online"></b> Online now (seen in the last ${PRESENCE_ONLINE_MIN} min) <b class="pres-dot active"></b> Active today (opened the app, checked in, or logged work) <b class="pres-dot off"></b> Not active today. Only people with status “Active” are counted.</p>`;
}

async function loadPresence() {
  const today = officeTodayStr();
  const dayStart = new Date(`${today}T00:00:00+05:30`).toISOString();
  const [usersRes, attRes, logRes, repRes, actRes, taskRes] = await Promise.all([
    sb.from('users').select('*').eq('status', 'Active').order('user_name'),
    sb.from('attendance').select('user_id, check_in, check_out, status, marked_via').eq('attendance_date', today),
    sb.from('task_worklogs').select('user_id, hours').eq('log_date', today),
    sb.from('daily_reports').select('user_id, status').eq('report_date', today),
    sb.from('activity_logs').select('user_id, created_at').gte('created_at', dayStart),
    sb.from('task_activity').select('user_id, task_id, created_at').gte('created_at', dayStart),
  ]);
  const users = usersRes.data || [];
  const now = Date.now();
  const byUser = (rows) => (rows || []).reduce((m, r) => ((m[r.user_id] = m[r.user_id] || []).push(r), m), {});
  const att = byUser(attRes.data), logs = byUser(logRes.error ? [] : logRes.data), reps = byUser(repRes.data), acts = byUser(actRes.data), tacts = byUser(taskRes.error ? [] : taskRes.data);

  PRESENCE_ROWS = users.map((u) => {
    const a = (att[u.user_id] || [])[0];
    const lastAct = (acts[u.user_id] || []).map((x) => x.created_at).sort().pop();
    const lastSeen = [u.last_seen_at, lastAct, u.last_login].filter(Boolean).sort().pop() || null;
    const seenToday = lastSeen && lastSeen >= dayStart;
    const hours = (logs[u.user_id] || []).reduce((s, l) => s + Number(l.hours || 0), 0);
    const online = u.last_seen_at && now - new Date(u.last_seen_at).getTime() < PRESENCE_ONLINE_MIN * 60000;
    const active = online || seenToday || !!a || hours > 0;
    return {
      ...u, att: a, lastSeen, hours: Math.round(hours * 10) / 10,
      tasksTouched: new Set((tacts[u.user_id] || []).map((x) => x.task_id)).size,
      report: (reps[u.user_id] || [])[0]?.status || null,
      state: online ? 'online' : active ? 'active' : 'inactive',
    };
  });
  drawPresence();
  const upd = document.getElementById('pr-updated');
  if (upd) upd.textContent = `Updated ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: OFFICE_TIMEZONE })}`;
}

function drawPresence() {
  const q = (document.getElementById('pr-search')?.value || '').toLowerCase();
  const role = document.getElementById('pr-role')?.value || '';
  const state = document.getElementById('pr-state')?.value || '';
  const all = PRESENCE_ROWS;
  const c = (s) => all.filter((r) => r.state === s).length;
  const checkedIn = all.filter((r) => r.att && r.att.status !== 'Absent').length;
  document.getElementById('presence-stats').innerHTML = `
    <div class="ps-card"><span class="pres-dot online"></span><strong>${c('online')}</strong><small>Online now</small></div>
    <div class="ps-card"><span class="pres-dot active"></span><strong>${c('online') + c('active')}</strong><small>Active today</small></div>
    <div class="ps-card warn"><span class="pres-dot off"></span><strong>${c('inactive')}</strong><small>Not active today</small></div>
    <div class="ps-card"><i class="fa-solid fa-user-check"></i><strong>${checkedIn}<small>/${all.length}</small></strong><small>Checked in</small></div>
    <div class="ps-card"><i class="fa-regular fa-clock"></i><strong>${fmtHours(all.reduce((s, r) => s + r.hours, 0))}</strong><small>Logged today</small></div>`;
  const order = { online: 0, active: 1, inactive: 2 };
  const rows = all.filter((r) => (!q || `${r.user_name} ${r.user_email}`.toLowerCase().includes(q)) && (!role || r.role === role)
    && (!state || (state === 'active' ? r.state !== 'inactive' : r.state === state)))
    .sort((a, b) => order[a.state] - order[b.state] || String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));
  const label = { online: 'Online now', active: 'Active today', inactive: 'Not active' };
  document.getElementById('pr-body').innerHTML = rows.length ? rows.map((r) => `
    <tr>
      <td><div class="person-cell">${avatarHtml(r.user_name, (typeof ADMIN_USER_PHOTOS !== 'undefined' && ADMIN_USER_PHOTOS[r.user_id]) || null)}<div><div class="p-name">${escapeHtml(r.user_name)}</div><div class="p-sub">${escapeHtml(r.role)}${r.phone ? ' · ' + escapeHtml(r.phone) : ''}</div></div></div></td>
      <td><span class="pres-pill ${r.state}"><span class="pres-dot ${r.state === 'inactive' ? 'off' : r.state}"></span> ${label[r.state]}</span></td>
      <td class="text-nowrap">${r.att ? `${fmtDateTime(r.att.check_in).split(', ').pop()}${r.att.check_out ? ' → ' + fmtDateTime(r.att.check_out).split(', ').pop() : ''} <span class="badge-soft ${statusBadgeClass(r.att.status)}">${escapeHtml(r.att.status || '')}</span>${r.att.marked_via === 'QR' ? ' <span class="via-qr"><i class="fa-solid fa-qrcode"></i></span>' : ''}` : '<span class="text-secondary">Not checked in</span>'}</td>
      <td>${r.lastSeen ? fmtTimeAgo(r.lastSeen) : '<span class="text-secondary">Never</span>'}</td>
      <td>${r.hours ? fmtHours(r.hours) : '—'}</td>
      <td>${r.tasksTouched || '—'}</td>
      <td>${r.report ? `<span class="badge-soft ${r.report === 'Draft' ? 'warning' : 'success'}">${escapeHtml(r.report)}</span>` : '<span class="text-secondary">—</span>'}</td>
    </tr>`).join('') : '<tr class="tm-empty-row"><td colspan="7">Nobody matches.</td></tr>';
}

function initPresencePanel() {
  ['pr-search', 'pr-role', 'pr-state'].forEach((id) => { document.getElementById(id)?.addEventListener('input', drawPresence); document.getElementById(id)?.addEventListener('change', drawPresence); });
  document.getElementById('pr-refresh')?.addEventListener('click', loadPresence);
  document.getElementById('pr-export')?.addEventListener('click', () => {
    const out = [[`Active today — ${fmtDate(officeTodayStr())}`], [], ['Name', 'Email', 'Mobile', 'Role', 'Status today', 'Check in', 'Check out', 'Attendance', 'Last seen', 'Hours logged', 'Tasks touched', 'Daily report']];
    PRESENCE_ROWS.forEach((r) => out.push([r.user_name, r.user_email, r.phone || '', r.role, r.state === 'online' ? 'Online now' : r.state === 'active' ? 'Active today' : 'Not active', r.att?.check_in ? fmtDateTime(r.att.check_in) : '', r.att?.check_out ? fmtDateTime(r.att.check_out) : '', r.att?.status || 'Not checked in', r.lastSeen ? fmtDateTime(r.lastSeen) : 'Never', r.hours, r.tasksTouched, r.report || '']));
    downloadTextFile(`active-today-${officeTodayStr()}.csv`, '\uFEFF' + toCsv(out));
  });
  document.getElementById('pr-remind')?.addEventListener('click', async () => {
    const ids = PRESENCE_ROWS.filter((r) => r.state === 'inactive').map((r) => r.user_id);
    if (!ids.length) return showToast('Everyone has been active today.', 'success');
    if (!confirm(`Send a reminder to ${ids.length} people who haven't been active today?`)) return;
    await notifyUsers(ids, 'Reminder: check in', 'You have not checked in or opened TaskMaster today. Please mark attendance and update your tasks.', 'page-attendance');
    showToast(`Reminder sent to ${ids.length} people.`, 'success');
  });
  loadPresence();
  setInterval(() => { if (document.getElementById('admin-panel-presence')?.classList.contains('active') && document.visibilityState === 'visible') loadPresence(); }, 60000);
}
