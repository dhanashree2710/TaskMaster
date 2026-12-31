// ===========================================
// Teams & team leaders
// • A team = a named group of people with one Team Leader
// • Any task given to several people can also have a team leader
//   ("task group"), even without a formal team
// • The leader's view: tasks, progress, hours and attendance of the group.
//   Attendance is view-only here (admins correct it on Attendance / batch pages).
// ===========================================
const TEAMS = { list: [], members: [], users: [], ledGroups: [], view: null, tab: 'progress', month: null };

// Who sees the Teams page: managers/admins, mentors, and anyone leading a team or a task group.
async function fetchLeadership(userId) {
  const out = { teams: [], taskGroups: 0 };
  try {
    const [t, g] = await Promise.all([
      sb.from('teams').select('team_id').eq('team_leader_id', userId).eq('status', 'Active'),
      sb.from('tasks').select('task_id', { count: 'exact', head: true }).eq('team_leader_id', userId),
    ]);
    out.teams = t.error ? [] : t.data || [];
    out.taskGroups = g.error ? 0 : g.count || 0;
  } catch (_) { /* teams patch not installed */ }
  return out;
}

function canSeeTeamsPage(profile) {
  const roleMeta = ROLE_LABELS[profile.role] || ROLE_LABELS.Employee;
  return !!roleMeta.canManageTeam || (profile.mentorOf || []).length > 0 || (profile.leads?.teams || []).length > 0 || (profile.leads?.taskGroups || 0) > 0;
}
function canCreateTeams(profile) {
  const roleMeta = ROLE_LABELS[profile.role] || ROLE_LABELS.Employee;
  return !!roleMeta.canManageTeam || (profile.mentorOf || []).length > 0;
}

function renderTeamsSection() {
  return `
    <div class="module-head">
      <div>
        <span class="section-kicker">Work</span>
        <h2>Teams</h2>
        <p>Groups with a team leader. Leaders follow their team's tasks, progress, hours and attendance.</p>
      </div>
      <div class="d-flex gap-2 flex-wrap">
        <button class="btn-ghost" id="team-import-btn" style="display:none;" title="Excel sheet of tasks — a new name in the Team column creates that team"><i class="fa-solid fa-file-excel"></i> Upload tasks & teams</button>
        <button class="btn-gradient" id="team-new-btn" style="display:none;"><i class="fa-solid fa-plus"></i> New team</button>
      </div>
    </div>
    <div id="teams-list"></div>
    <div id="team-view" style="display:none;"></div>`;
}

async function initTeams(profile) {
  if (canCreateTeams(profile)) {
    const btn = document.getElementById('team-new-btn');
    btn.style.display = '';
    btn.addEventListener('click', () => openTeamEditor(null));
    const imp = document.getElementById('team-import-btn');
    imp.style.display = '';
    imp.addEventListener('click', async () => {
      await loadTaskContext(profile);
      openTaskImport(profile, { onDone: () => loadTeams(profile) });
    });
  }
  await loadTeams(profile);
  watchTeams(profile);
}

// Live refresh: a team created / edited anywhere (Excel import, another manager) shows up without reloading.
let TEAMS_WATCH = null;
let TEAMS_REFRESH_TIMER = null;
function watchTeams(profile) {
  if (TEAMS_WATCH || !sb.channel) return;
  const refresh = () => {
    clearTimeout(TEAMS_REFRESH_TIMER);
    TEAMS_REFRESH_TIMER = setTimeout(() => {
      if (typeof loadTaskContext === 'function') loadTaskContext(profile).catch(() => {});
      if (!TEAMS.view) loadTeams(profile).catch(() => {});
    }, 700);
  };
  try {
    TEAMS_WATCH = sb.channel('teams-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'teams' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_members' }, refresh)
      .subscribe();
  } catch (_) { /* realtime not available — the page still reloads when opened */ }
}

async function loadTeams(profile) {
  profile = profile || getStoredUser();
  const roleMeta = ROLE_LABELS[profile.role] || ROLE_LABELS.Employee;
  const [teamsRes, membersRes, users, ledTasksRes] = await Promise.all([
    sb.from('teams').select('*').order('team_name'),
    sb.from('team_members').select('team_id, user_id'),
    fetchActiveUsers().catch(() => []),
    sb.from('tasks').select('task_id, title, group_id, team_id, assigned_to, status, progress, due_date, start_date, team_leader_id').eq('team_leader_id', profile.user_id),
  ]);
  const listEl = document.getElementById('teams-list');
  if (!listEl) return;
  if (teamsRes.error) {
    listEl.innerHTML = `<div class="glass-card p-3 team-diag bad"><i class="fa-solid fa-triangle-exclamation"></i><div><strong>Teams can't be loaded from the database.</strong>
      <small>Run <code>supabase/patch_teams_team_leaders.sql</code>, then <code>supabase/fix_teams_visibility.sql</code>, in the Supabase SQL editor.</small>
      <small class="mono">Database said: ${escapeHtml(teamsRes.error.message || String(teamsRes.error))}</small></div></div>`;
    return;
  }
  TEAMS.users = users;
  TEAMS.members = membersRes.data || [];
  const all = (teamsRes.data || []).filter((t) => t.status !== 'Archived');
  // Managers see every team; others see teams they lead, created, or belong to.
  TEAMS.list = roleMeta.canManageTeam ? all : all.filter((t) => t.team_leader_id === profile.user_id || t.created_by === profile.user_id
    || TEAMS.members.some((m) => m.team_id === t.team_id && m.user_id === profile.user_id));

  // Task groups I lead that aren't a formal team
  const groups = {};
  (ledTasksRes.error ? [] : ledTasksRes.data || []).filter((t) => !t.team_id).forEach((t) => {
    const k = t.group_id || t.task_id;
    (groups[k] = groups[k] || []).push(t);
  });
  TEAMS.ledGroups = Object.entries(groups).map(([id, list]) => ({ id, title: list[0].title, list }));

  // Today's attendance + open tasks for the cards
  const today = officeTodayStr();
  const memberIds = [...new Set(TEAMS.members.filter((m) => TEAMS.list.some((t) => t.team_id === m.team_id)).map((m) => m.user_id))];
  const [att, tasks] = await Promise.all([
    memberIds.length ? sb.from('attendance').select('user_id, status').in('user_id', memberIds).eq('attendance_date', today).then((r) => r.data || []) : [],
    TEAMS.list.length ? sb.from('tasks').select('team_id, status, progress, due_date').in('team_id', TEAMS.list.map((t) => t.team_id)).then((r) => (r.error ? [] : r.data || [])) : [],
  ]);
  const here = new Set(att.filter((a) => a.status !== 'Absent').map((a) => a.user_id));
  const name = (id) => (TEAMS.users.find((u) => u.user_id === id) || {}).user_name || '—';
  const membersOf = (teamId) => TEAMS.members.filter((m) => m.team_id === teamId).map((m) => m.user_id);

  const teamCards = TEAMS.list.map((t) => {
    const ids = membersOf(t.team_id);
    const mt = markOverdue(tasks.filter((x) => x.team_id === t.team_id));
    const done = mt.filter((x) => x.status === 'Completed').length;
    const overdue = mt.filter((x) => x.status === 'Overdue').length;
    const avg = mt.length ? Math.round(mt.reduce((s, x) => s + Number(x.progress || 0), 0) / mt.length) : 0;
    const iLead = t.team_leader_id === profile.user_id;
    return `
      <div class="glass-card team-card ${iLead ? 'mine' : ''}" data-team-open="${t.team_id}">
        <div class="team-card-top">
          <div class="team-badge"><i class="fa-solid fa-people-group"></i></div>
          ${iLead ? '<span class="badge-soft warning"><i class="fa-solid fa-crown"></i> You lead</span>' : ''}
        </div>
        <h3 class="batch-name">${escapeHtml(t.team_name)}</h3>
        <p class="batch-prog">${escapeHtml(t.description || (t.batch_id ? 'Linked to ' + batchLabel(t.batch_id) : 'No description'))}</p>
        <div class="team-leader-row">${avatarHtml(name(t.team_leader_id), null, 26)}<div><small>Team leader</small><strong>${escapeHtml(name(t.team_leader_id))}</strong></div></div>
        <div class="team-stats">
          <span><strong>${ids.length}</strong> members</span>
          <span><strong>${ids.filter((id) => here.has(id)).length}/${ids.length}</strong> in today</span>
          <span><strong>${done}/${mt.length}</strong> tasks done</span>
          ${overdue ? `<span class="text-danger"><strong>${overdue}</strong> overdue</span>` : ''}
        </div>
        <div class="mini-progress" style="width:100%;margin-top:0.6rem;"><span style="width:${avg}%"></span></div>
      </div>`;
  }).join('');

  const groupCards = TEAMS.ledGroups.map((g) => {
    const mt = markOverdue(g.list);
    const done = mt.filter((x) => x.status === 'Completed').length;
    const avg = Math.round(mt.reduce((s, x) => s + Number(x.progress || 0), 0) / mt.length);
    return `
      <div class="glass-card team-card mine" data-group-open="${g.id}">
        <div class="team-card-top"><div class="team-badge group"><i class="fa-solid fa-list-check"></i></div><span class="badge-soft warning"><i class="fa-solid fa-crown"></i> You lead</span></div>
        <h3 class="batch-name">${escapeHtml(g.title)}</h3>
        <p class="batch-prog">Task group · due ${fmtDate(mt[0].due_date)}</p>
        <div class="team-stats"><span><strong>${mt.length}</strong> people</span><span><strong>${done}/${mt.length}</strong> done</span>${mt.some((x) => x.status === 'Overdue') ? `<span class="text-danger"><strong>${mt.filter((x) => x.status === 'Overdue').length}</strong> overdue</span>` : ''}</div>
        <div class="mini-progress" style="width:100%;margin-top:0.6rem;"><span style="width:${avg}%"></span></div>
      </div>`;
  }).join('');

  // Why is the list empty? Say so instead of a bare "No teams yet".
  let diag = '';
  const archived = (teamsRes.data || []).filter((t) => t.status === 'Archived');
  if (!TEAMS.list.length) {
    if ((teamsRes.data || []).length === 0) {
      const linked = await sb.from('tasks').select('task_id', { count: 'exact', head: true }).not('team_id', 'is', null);
      const memberRows = TEAMS.members.length;
      if ((linked.count || 0) > 0 || memberRows > 0) {
        diag = `<div class="glass-card p-3 team-diag bad mb-3"><i class="fa-solid fa-lock"></i><div><strong>Your teams exist, but the database is hiding them from the app.</strong>
          <small>${linked.count || 0} task(s) and ${memberRows} team member row(s) point to teams, yet the teams table returned nothing. This happens when Row Level Security is switched on for the <code>teams</code> table.
          Fix: open Supabase → SQL editor → run <code>supabase/fix_teams_visibility.sql</code>, then press Refresh.</small></div></div>`;
      }
    } else if (all.length && !roleMeta.canManageTeam) {
      diag = `<div class="glass-card p-3 team-diag mb-3"><i class="fa-solid fa-circle-info"></i><div><strong>${all.length} team(s) exist, but you're not the leader, creator or a member of any.</strong>
        <small>Managers and admins see every team.</small></div></div>`;
    }
  }
  const archivedHtml = archived.length && (roleMeta.canManageTeam || archived.some((t) => t.created_by === profile.user_id)) ? `
    <details class="team-archived mt-4"><summary><i class="fa-solid fa-box-archive"></i> Archived teams (${archived.length})</summary>
      <div class="team-archived-list">${archived.filter((t) => roleMeta.canManageTeam || t.created_by === profile.user_id).map((t) => `
        <div class="team-archived-row"><span><strong>${escapeHtml(t.team_name)}</strong><small> · leader ${escapeHtml(name(t.team_leader_id))}</small></span>
          <button class="btn-sm-ghost" data-team-restore="${t.team_id}"><i class="fa-solid fa-rotate-left"></i> Restore</button></div>`).join('')}</div></details>` : '';

  listEl.innerHTML = `
    <div class="d-flex justify-content-end mb-2"><button class="btn-sm-ghost" id="teams-refresh"><i class="fa-solid fa-rotate"></i> Refresh</button></div>
    ${diag}
    ${teamCards ? `<div class="batch-grid">${teamCards}</div>` : `<div class="empty-state glass-card"><div class="icon-badge"><i class="fa-solid fa-people-group"></i></div><h3>No teams yet</h3>
      <p class="mt-1">${canCreateTeams(profile) ? 'Create a team, choose its leader and members, then give it tasks from Tasks → New task → Team.' : 'When you are made a team leader, your team shows up here.'}</p>
      ${canCreateTeams(profile) ? '<button class="btn-gradient mt-3" data-team-new><i class="fa-solid fa-plus"></i> New team</button>' : ''}</div>`}
    ${groupCards ? `<h3 class="sub-h mt-4"><i class="fa-solid fa-crown" style="color:#d97706;"></i> Task groups you lead</h3><div class="batch-grid">${groupCards}</div>` : ''}
    ${archivedHtml}`;
  document.getElementById('teams-refresh').addEventListener('click', () => loadTeams(profile));
  listEl.querySelectorAll('[data-team-restore]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await sb.from('teams').update({ status: 'Active' }).eq('team_id', b.dataset.teamRestore);
    if (error) return showToast(error.message, 'error');
    showToast('Team restored.', 'success');
    if (typeof loadTaskContext === 'function') loadTaskContext(profile).catch(() => {});
    loadTeams(profile);
  }));
  listEl.querySelector('[data-team-new]')?.addEventListener('click', () => openTeamEditor(null));
  listEl.querySelectorAll('[data-team-open]').forEach((c) => c.addEventListener('click', () => openTeamView({ kind: 'team', id: c.dataset.teamOpen })));
  listEl.querySelectorAll('[data-group-open]').forEach((c) => c.addEventListener('click', () => openTeamView({ kind: 'group', id: c.dataset.groupOpen })));
}

// ---------- Create / edit team ----------
// opts.prefill = { name, leaderId, memberIds } · opts.onSaved(team) — used by the Excel task import
function openTeamEditor(teamId, opts = {}) {
  const profile = getStoredUser();
  if (!TEAMS.users.length) TEAMS.users = (TASK_CTX.users || []).slice();
  const t = TEAMS.list.find((x) => x.team_id === teamId) || (opts.prefill ? { team_name: opts.prefill.name || '', team_leader_id: opts.prefill.leaderId || '' } : {});
  const isEdit = !!t.team_id;
  const picked = new Set(TEAMS.members.filter((m) => m.team_id === teamId).map((m) => m.user_id));
  (opts.prefill?.memberIds || []).forEach((id) => id && picked.add(id));
  if (opts.prefill?.leaderId) picked.add(opts.prefill.leaderId);
  const batches = (TASK_CTX.allBatches && TASK_CTX.allBatches.length ? TASK_CTX.allBatches : []) ;
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-team-edit" style="z-index:1600;">
      <div class="tm-modal wide" style="max-width:760px;">
        <div class="tm-modal-head"><h3><i class="fa-solid fa-people-group"></i> ${isEdit ? 'Edit team' : 'New team'}</h3><button class="tm-modal-close" data-close-modal="modal-team-edit">&times;</button></div>
        <div class="field-row">
          <div class="field"><label>Team name *</label><input class="form-control-glass" style="padding-left:1rem;" id="te-name" value="${escapeHtml(t.team_name || '')}" placeholder="e.g. Website squad" /></div>
          <div class="field"><label><i class="fa-solid fa-crown" style="color:#d97706;"></i> Team leader *</label>
            <select class="form-control-glass" id="te-leader"><option value="">Choose…</option>${TEAMS.users.map((u) => `<option value="${u.user_id}" ${u.user_id === t.team_leader_id ? 'selected' : ''}>${escapeHtml(u.user_name)} · ${escapeHtml(u.role)}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label>Description</label><input class="form-control-glass" style="padding-left:1rem;" id="te-desc" value="${escapeHtml(t.description || '')}" placeholder="What this team works on" /></div>
        <div class="field"><label>Members *</label>
          <div class="d-flex gap-2 mb-2 flex-wrap">
            <input class="form-control-tm" id="te-search" placeholder="Search people…" style="flex:1;min-width:160px;" />
            <label class="btn-sm-ghost mb-0" style="cursor:pointer;" title="Excel / CSV with a Name, Roll No or Email column — one person per row">
              <i class="fa-solid fa-file-arrow-up"></i> Upload member list<input type="file" id="te-upload" accept=".csv,.xlsx,.xls" hidden /></label>
            ${batches.length ? `<select class="form-select-tm" id="te-batch"><option value="">Add a whole batch…</option>${batches.map((b) => `<option value="${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('')}</select>` : ''}
          </div>
          <div class="pick-list" id="te-list" style="max-height:260px;"></div>
          <div class="d-flex justify-content-between flex-wrap gap-2"><small class="text-secondary" id="te-count"></small>
            <button type="button" class="link-btn" id="te-sample"><i class="fa-solid fa-download"></i> Member list template</button></div>
          <div id="te-upload-result"></div>
        </div>
        <div class="tm-modal-actions">
          ${isEdit ? '<button class="btn-sm-ghost me-auto text-danger" id="te-archive"><i class="fa-solid fa-box-archive"></i> Archive team</button>' : ''}
          <button class="btn-sm-ghost" data-close-modal="modal-team-edit">Cancel</button>
          <button class="btn-sm-gradient" id="te-save"><i class="fa-solid fa-check"></i> ${isEdit ? 'Save' : 'Create team'}</button>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-team-edit')?.remove();
  document.getElementById('modal-root').appendChild(wrap.firstElementChild);

  const draw = () => {
    const q = document.getElementById('te-search').value.toLowerCase();
    const leader = document.getElementById('te-leader').value;
    const rows = TEAMS.users.filter((u) => !q || u.user_name.toLowerCase().includes(q))
      .sort((a, b) => (picked.has(b.user_id) - picked.has(a.user_id)) || a.user_name.localeCompare(b.user_name));
    document.getElementById('te-list').innerHTML = rows.map((u) => `
      <label class="pick-row"><input type="checkbox" value="${u.user_id}" ${picked.has(u.user_id) ? 'checked' : ''} />
        ${avatarHtml(u.user_name, null, 28)}<span><strong>${escapeHtml(u.user_name)}${u.user_id === leader ? ' <i class="fa-solid fa-crown" style="color:#d97706;"></i>' : ''}</strong><small>${escapeHtml(u.role)}</small></span></label>`).join('');
    document.querySelectorAll('#te-list input').forEach((cb) => cb.addEventListener('change', () => { cb.checked ? picked.add(cb.value) : picked.delete(cb.value); count(); }));
    count();
  };
  const count = () => (document.getElementById('te-count').textContent = `${picked.size} member${picked.size === 1 ? '' : 's'} selected`);
  draw();
  document.getElementById('te-search').addEventListener('input', draw);
  document.getElementById('te-leader').addEventListener('change', (e) => { if (e.target.value) picked.add(e.target.value); draw(); });
  document.getElementById('te-batch')?.addEventListener('change', async (e) => {
    if (!e.target.value) return;
    const { data } = await sb.from('interns').select('user_id').eq('batch_id', e.target.value);
    (data || []).forEach((r) => r.user_id && picked.add(r.user_id));
    e.target.value = '';
    draw();
  });

  // Member list from Excel / CSV: one person per row (Name, Roll No or Email; a "Team Leader" column also works)
  document.getElementById('te-sample').addEventListener('click', () => {
    const rows = [['Name', 'Roll No', 'Email', 'Team Leader'], ...TEAMS.users.filter((u) => u.role === 'Intern').slice(0, 3).map((u, i) => [u.user_name, '', u.user_email || '', i === 0 ? 'Yes' : '']),
      ['(write one person per row — name, roll no or email is enough)', '', '', '']];
    downloadTextFile('team-members-template.csv', '\uFEFF' + toCsv(rows));
  });
  document.getElementById('te-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const box = document.getElementById('te-upload-result');
    box.innerHTML = '<small class="text-secondary">Reading…</small>';
    try {
      const [raw, interns] = await Promise.all([readSpreadsheetFile(file), sb.from('interns').select('user_id, first_name, middle_name, last_name, enrollment_no, email').then((r) => r.data || [])]);
      const finder = makePersonFinder(TEAMS.users, interns);
      let added = 0, already = 0, leaderSet = null;
      const missing = [];
      raw.forEach((r) => {
        const keys = [pickCol(r, 'Email', 'Email ID', 'Mail'), pickCol(r, 'Roll No', 'Roll Number', 'Enrollment No', 'Enrollment Number', 'PRN', 'ID'), pickCol(r, 'Name', 'Full Name', 'Student Name', 'Member', 'Members', 'Student')].filter(Boolean);
        if (!keys.length) return;
        let hit = null, lastErr = '';
        for (const k of keys) {
          const res = /[;,]/.test(k) ? finder.findMany(k) : null;
          if (res) { res.people.forEach((p) => { picked.has(p.user_id) ? already++ : (picked.add(p.user_id), added++); }); missing.push(...res.errors); hit = 'many'; break; }
          const one = finder.find(k);
          if (one.user) { hit = one.user; break; }
          lastErr = one.error;
        }
        if (hit === 'many') return;
        if (!hit) { missing.push(lastErr); return; }
        picked.has(hit.user_id) ? already++ : (picked.add(hit.user_id), added++);
        if (/^(y|yes|true|1|leader)$/i.test(pickCol(r, 'Team Leader', 'Leader', 'Is Leader'))) leaderSet = hit;
      });
      if (leaderSet) document.getElementById('te-leader').value = leaderSet.user_id;
      if (!document.getElementById('te-name').value.trim()) {
        const tn = raw.map((r) => pickCol(r, 'Team', 'Team Name', 'Group')).find(Boolean);
        if (tn) document.getElementById('te-name').value = tn;
      }
      draw();
      box.innerHTML = `<div class="te-upload-result ${missing.length ? 'warn' : 'ok'}"><i class="fa-solid ${missing.length ? 'fa-triangle-exclamation' : 'fa-circle-check'}"></i>
        <div><strong>${added} added</strong>${already ? `, ${already} already in` : ''}${leaderSet ? ` · leader: ${escapeHtml(leaderSet.user_name)}` : ''}${missing.length ? `<br><small>Not matched (${missing.length}): ${missing.slice(0, 6).map(escapeHtml).join(' · ')}${missing.length > 6 ? ' …' : ''}</small>` : ''}</div></div>`;
    } catch (err) {
      box.innerHTML = '';
      showToast(err.message || 'Could not read the file.', 'error');
    }
    e.target.value = '';
  });

  document.getElementById('te-archive')?.addEventListener('click', async () => {
    if (!confirm(`Archive "${t.team_name}"? Its tasks stay; the team disappears from the list.`)) return;
    const { error } = await sb.from('teams').update({ status: 'Archived' }).eq('team_id', t.team_id);
    if (error) return showToast(error.message, 'error');
    showToast('Team archived.', 'success');
    document.getElementById('modal-team-edit')?.remove();
    closeTeamView();
    loadTeams(profile);
  });

  document.getElementById('te-save').addEventListener('click', async () => {
    const name = document.getElementById('te-name').value.trim();
    const leader = document.getElementById('te-leader').value;
    if (!name) return showToast('Give the team a name.', 'error');
    if (!leader) return showToast('Choose a team leader.', 'error');
    picked.add(leader);
    const btn = document.getElementById('te-save');
    btn.disabled = true;
    const row = { team_name: name, description: document.getElementById('te-desc').value.trim() || null, team_leader_id: leader };
    const res = isEdit
      ? await sb.from('teams').update(row).eq('team_id', t.team_id).select().single()
      : await sb.from('teams').insert({ ...row, created_by: profile.user_id, status: 'Active' }).select().single();
    if (res.error) {
      btn.disabled = false;
      const msg = res.error.message || '';
      return showToast(/row-level security|permission denied|PGRST116|no rows/i.test(msg)
        ? 'The database blocked saving the team. Run supabase/fix_teams_visibility.sql in Supabase, then try again.'
        : /relation .*teams|does not exist/i.test(msg) ? 'Run supabase/patch_teams_team_leaders.sql first.' : msg, 'error');
    }
    const teamIdSaved = res.data.team_id;
    const before = new Set(TEAMS.members.filter((m) => m.team_id === teamIdSaved).map((m) => m.user_id));
    const add = [...picked].filter((id) => !before.has(id));
    const remove = [...before].filter((id) => !picked.has(id));
    if (add.length) await sb.from('team_members').insert(add.map((user_id) => ({ team_id: teamIdSaved, user_id })));
    if (remove.length) await sb.from('team_members').delete().eq('team_id', teamIdSaved).in('user_id', remove);
    // Leader changed: the team's open tasks follow the new leader.
    if (isEdit && t.team_leader_id !== leader) await sb.from('tasks').update({ team_leader_id: leader }).eq('team_id', teamIdSaved).neq('status', 'Completed');
    if (leader !== profile.user_id && (!isEdit || t.team_leader_id !== leader)) {
      await notifyUsers([leader], 'You are a team leader', `${profile.user_name} made you leader of "${name}" (${picked.size} members).`, 'page-teams');
    }
    const newcomers = add.filter((id) => id !== leader && id !== profile.user_id);
    if (newcomers.length) await notifyUsers(newcomers, 'Added to a team', `You joined "${name}". Team leader: ${(TEAMS.users.find((u) => u.user_id === leader) || {}).user_name || ''}.`, 'page-tasks');
    await logActivity(profile.user_id, `${isEdit ? 'Updated' : 'Created'} team "${name}"`);
    showToast(isEdit ? 'Team saved.' : 'Team created.', 'success');
    document.getElementById('modal-team-edit')?.remove();
    if (typeof opts.onSaved === 'function') {
      if (typeof loadTaskContext === 'function') await loadTaskContext(profile).catch(() => {});
      await opts.onSaved(res.data);
      if (document.getElementById('teams-list')) loadTeams(profile).catch(() => {});
      return;
    }
    if (typeof loadTaskContext === 'function') loadTaskContext(profile).catch(() => {});
    await loadTeams(profile);
    if (isEdit) openTeamView({ kind: 'team', id: teamIdSaved });
  });
}

// ---------- Team / task-group view ----------
function closeTeamView() {
  document.getElementById('team-view').style.display = 'none';
  document.getElementById('teams-list').style.display = '';
  TEAMS.view = null;
}

function teamViewData() {
  const v = TEAMS.view;
  if (!v) return null;
  if (v.kind === 'team') {
    const t = TEAMS.list.find((x) => x.team_id === v.id);
    if (!t) return null;
    return { ...v, name: t.team_name, leaderId: t.team_leader_id, team: t, memberIds: TEAMS.members.filter((m) => m.team_id === t.team_id).map((m) => m.user_id) };
  }
  const g = TEAMS.ledGroups.find((x) => x.id === v.id);
  if (!g) return null;
  return { ...v, name: g.title, leaderId: g.list[0].team_leader_id, memberIds: [...new Set(g.list.map((x) => x.assigned_to))] };
}

async function openTeamView(view, tab) {
  const profile = getStoredUser();
  TEAMS.view = view;
  TEAMS.tab = tab || TEAMS.tab || 'progress';
  if (!TEAMS.month) TEAMS.month = officeTodayStr().slice(0, 7);
  if (typeof navigateTo === 'function' && !document.getElementById('page-teams').classList.contains('active')) navigateTo('page-teams');
  const d = teamViewData();
  if (!d) return showToast('That team could not be found.', 'error');
  const roleMeta = ROLE_LABELS[profile.role] || ROLE_LABELS.Employee;
  const isLeader = d.leaderId === profile.user_id;
  const canManageTeam = !!roleMeta.canManageTeam || (d.team && d.team.created_by === profile.user_id);
  const name = (id) => (TEAMS.users.find((u) => u.user_id === id) || {}).user_name || '—';

  document.getElementById('teams-list').style.display = 'none';
  const el = document.getElementById('team-view');
  el.style.display = '';
  el.innerHTML = `
    <div class="bw-head">
      <button class="btn-sm-ghost" id="tv-back"><i class="fa-solid fa-arrow-left"></i> All teams</button>
      <div class="bw-title">
        <div class="team-badge big ${d.kind === 'group' ? 'group' : ''}"><i class="fa-solid ${d.kind === 'team' ? 'fa-people-group' : 'fa-list-check'}"></i></div>
        <div><h2>${escapeHtml(d.name)}</h2>
          <p><span class="chip-mini"><i class="fa-solid fa-crown"></i> ${escapeHtml(name(d.leaderId))}${isLeader ? ' (you)' : ''}</span> · ${d.memberIds.length} ${d.kind === 'team' ? 'members' : 'people'}${d.kind === 'group' ? ' · task group' : ''}</p></div>
      </div>
      <div class="bw-actions">
        ${d.kind === 'team' && (isLeader || canManageTeam) ? '<button class="btn-sm-ghost" id="tv-upload"><i class="fa-solid fa-file-excel"></i> Upload tasks</button><button class="btn-sm-gradient" id="tv-assign"><i class="fa-solid fa-plus"></i> Assign task</button>' : ''}
        ${d.kind === 'team' && canManageTeam ? '<button class="btn-sm-ghost" id="tv-edit"><i class="fa-solid fa-pen"></i> Edit team</button>' : ''}
      </div>
    </div>
    <div class="tm-tabs bw-tabs">
      ${[['progress', 'fa-solid fa-chart-line', 'Tasks & Progress'], ['attendance', 'fa-solid fa-clipboard-user', 'Attendance'], ['members', 'fa-solid fa-users', `Members <span class="tab-count">${d.memberIds.length}</span>`]]
        .map(([k, i, l]) => `<div class="tm-tab ${TEAMS.tab === k ? 'active' : ''}" data-tv-tab="${k}"><i class="${i}"></i> ${l}</div>`).join('')}
    </div>
    <div id="tv-body"><div class="p-3 text-secondary">Loading…</div></div>`;
  document.getElementById('tv-back').addEventListener('click', closeTeamView);
  document.getElementById('tv-edit')?.addEventListener('click', () => openTeamEditor(d.id));
  document.getElementById('tv-assign')?.addEventListener('click', async () => {
    if (!TASK_CTX.users.length || !(TASK_CTX.teams || []).some((t) => t.team_id === d.id)) await loadTaskContext(profile);
    openTaskModal(profile, { teamId: d.id, onDone: () => setTimeout(() => openTeamView(TEAMS.view, 'progress'), 400) });
  });
  document.getElementById('tv-upload')?.addEventListener('click', async () => {
    if (!(TASK_CTX.teams || []).some((t) => t.team_id === d.id)) await loadTaskContext(profile);
    openTaskImport(profile, { teamId: d.id, onDone: () => setTimeout(() => openTeamView(TEAMS.view, 'progress'), 300) });
  });
  el.querySelectorAll('[data-tv-tab]').forEach((t) => t.addEventListener('click', () => {
    TEAMS.tab = t.dataset.tvTab;
    el.querySelectorAll('[data-tv-tab]').forEach((x) => x.classList.toggle('active', x === t));
    renderTeamTab();
  }));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  renderTeamTab();
}

function renderTeamTab() {
  const fn = { progress: renderTeamProgress, attendance: renderTeamAttendance, members: renderTeamMembers }[TEAMS.tab];
  fn().catch((e) => { console.error(e); document.getElementById('tv-body').innerHTML = `<div class="glass-card p-3 text-danger">${escapeHtml(e.message || 'Something went wrong')}</div>`; });
}

async function teamTasks(d) {
  const q = sb.from('tasks').select(TASK_SELECT).order('due_date');
  const { data, error } = d.kind === 'team' ? await q.eq('team_id', d.id) : await q.eq('group_id', d.id);
  if (error) {
    if (d.kind === 'group') { const r = await sb.from('tasks').select(TASK_SELECT).eq('task_id', d.id); return markOverdue(r.data || []); }
    throw error;
  }
  return markOverdue(data || []);
}

async function renderTeamProgress() {
  const d = teamViewData();
  const body = document.getElementById('tv-body');
  const tasks = await teamTasks(d);
  const ids = tasks.map((t) => t.task_id);
  const logs = ids.length ? ((await sb.from('task_worklogs').select('task_id, hours').in('task_id', ids)).data || []) : [];
  tasks.forEach((t) => (t.logged_hours = logs.filter((l) => l.task_id === t.task_id).reduce((s, l) => s + Number(l.hours || 0), 0) || Number(t.actual_hours || 0)));
  const today = officeTodayStr();
  const from = tasks.map((t) => t.start_date || t.due_date).filter(Boolean).sort()[0] || today.slice(0, 7) + '-01';
  const to = [tasks.map((t) => t.due_date).filter(Boolean).sort().pop(), today].filter(Boolean).sort().pop();
  const people = d.memberIds.map((id) => { const u = TEAMS.users.find((x) => x.user_id === id) || { user_id: id, user_name: '—', role: '' }; return { user_id: id, user_name: u.user_name, role: u.role, sub: u.role + (id === d.leaderId ? ' · Team leader' : '') }; });
  const taskIdSet = new Set(ids);
  const rows = await computePerformance(people, from, to, { taskFilter: (t) => taskIdSet.has(t.task_id) });

  const groups = {};
  tasks.forEach((t) => { const k = t.group_id || t.task_id; (groups[k] = groups[k] || []).push(t); });
  const done = tasks.filter((t) => t.status === 'Completed');
  const onTime = done.filter((t) => taskOnTime(t) === true).length;
  const avg = tasks.length ? Math.round(tasks.reduce((s, t) => s + Number(t.progress || 0), 0) / tasks.length) : 0;

  body.innerHTML = `
    <div class="bento-grid mb-3" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
      <div class="glass-card mini-stat"><div class="stat-value">${avg}%</div><div class="stat-label">Average progress</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${done.length}<small>/${tasks.length}</small></div><div class="stat-label">Tasks completed</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${done.length ? Math.round((onTime / done.length) * 100) : 0}%</div><div class="stat-label">Delivered on time</div></div>
      <div class="glass-card mini-stat"><div class="stat-value ${tasks.some((t) => t.status === 'Overdue') ? 'text-danger' : ''}">${tasks.filter((t) => t.status === 'Overdue').length}</div><div class="stat-label">Overdue</div></div>
      <div class="glass-card mini-stat"><div class="stat-value">${fmtHours(tasks.reduce((s, t) => s + Number(t.logged_hours || 0), 0))}</div><div class="stat-label">Hours logged</div></div>
    </div>
    <h4 class="sub-h"><i class="fa-solid fa-list-check"></i> Tasks</h4>
    <div class="tm-table-wrap mb-3"><table class="tm-table"><thead><tr><th>Task</th><th>Period</th><th>Done</th><th>Avg progress</th><th>Overdue</th><th>Hours</th></tr></thead>
      <tbody>${Object.entries(groups).map(([k, list]) => { const t0 = list[0]; const dn = list.filter((t) => t.status === 'Completed').length; return `<tr class="clickable" data-tv-group="${k}">
        <td><i class="fa-solid ${taskTypeIcon(t0.task_type)} type-${(t0.task_type || 'Task').toLowerCase()}"></i> <strong>${escapeHtml(t0.title)}</strong><div class="text-secondary" style="font-size:0.74rem;">${list.length > 1 ? list.length + ' people' : escapeHtml(t0.assignee?.user_name || '')}</div></td>
        <td class="text-nowrap">${t0.start_date ? fmtDate(t0.start_date) : '—'} → ${fmtDate(t0.due_date)}</td>
        <td style="min-width:120px;"><div class="d-flex align-items-center gap-2"><div class="mini-progress" style="flex:1;"><span style="width:${Math.round((dn / list.length) * 100)}%"></span></div><small>${dn}/${list.length}</small></div></td>
        <td>${Math.round(list.reduce((s, t) => s + Number(t.progress || 0), 0) / list.length)}%</td>
        <td>${list.filter((t) => t.status === 'Overdue').length || '0'}</td><td>${fmtHours(list.reduce((s, t) => s + Number(t.logged_hours || 0), 0))}</td></tr>`; }).join('') || '<tr class="tm-empty-row"><td colspan="6">No tasks yet. Use “Assign task”.</td></tr>'}</tbody></table></div>
    <h4 class="sub-h"><i class="fa-solid fa-ranking-star"></i> Members' progress <small class="text-secondary">${fmtDate(from)} → ${fmtDate(to)}</small>
      <button class="btn-sm-ghost ms-auto" id="tv-export"><i class="fa-solid fa-file-csv"></i> Export</button></h4>
    <div class="tm-table-wrap mb-3" id="tv-members"></div>
    <h4 class="sub-h"><i class="fa-solid fa-chart-gantt"></i> Timeline</h4>
    <div id="tv-timeline"></div>`;
  const drawMembers = () => { const m = document.getElementById('tv-members'); m.innerHTML = perfTableHtml(sortPerf(rows), { noRank: false }); wirePerfTable(m, drawMembers); };
  drawMembers();
  renderTaskTimeline(tasks, document.getElementById('tv-timeline'));
  body.querySelectorAll('[data-tv-group]').forEach((tr) => tr.addEventListener('click', () => openTaskGroup(groups[tr.dataset.tvGroup])));
  document.getElementById('tv-export').addEventListener('click', () => exportPerfCsv(sortPerf(rows), from, to, `team-${d.name.replace(/[^a-z0-9]+/gi, '-')}`));
}

// View-only attendance register for the team leader
async function renderTeamAttendance() {
  const d = teamViewData();
  const body = document.getElementById('tv-body');
  const today = officeTodayStr();
  const ym = TEAMS.month;
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${ym}-01`, to = `${ym}-${String(last).padStart(2, '0')}`;
  const ids = d.memberIds;
  const [attRes, holRes] = await Promise.all([
    ids.length ? sb.from('attendance').select('user_id, attendance_date, status, check_in, check_out, marked_via').in('user_id', ids).gte('attendance_date', from).lte('attendance_date', to) : { data: [] },
    sb.from('holidays').select('holiday_date, title').gte('holiday_date', from).lte('holiday_date', to),
  ]);
  const map = {};
  (attRes.data || []).forEach((a) => (map[`${a.user_id}|${a.attendance_date}`] = a));
  const hol = new Map((holRes.data || []).map((h) => [h.holiday_date, h.title]));
  const days = [];
  for (let i = 1; i <= last; i++) days.push(`${ym}-${String(i).padStart(2, '0')}`);
  const sunday = (ds) => new Date(ds + 'T00:00:00Z').getUTCDay() === 0;
  const working = days.filter((ds) => ds <= today && !sunday(ds) && !hol.has(ds));
  const people = ids.map((id) => TEAMS.users.find((u) => u.user_id === id) || { user_id: id, user_name: '—', role: '' }).sort((a, b) => a.user_name.localeCompare(b.user_name));
  const code = (u, ds) => {
    const a = map[`${u.user_id}|${ds}`];
    if (!a || a.status === 'Absent') return 'A';
    const st = displayAttendanceStatus(a.status, u.role);
    return st === 'Late' ? 'L' : st === 'Half Day' ? 'HD' : 'P';
  };
  const todayIn = people.filter((u) => { const a = map[`${u.user_id}|${today}`]; return a && a.status !== 'Absent'; });
  const notIn = people.filter((u) => !todayIn.includes(u));

  body.innerHTML = `
    <div class="view-only-note"><i class="fa-solid fa-eye"></i> View only — people mark their own attendance (QR or check-in); admins correct it on the Attendance page.</div>
    <div class="bw-att-top" style="grid-template-columns:1fr;">
      <div class="home-card">
        <div class="hc-head"><h3><i class="fa-regular fa-calendar-check"></i> Today · ${fmtDate(today)}</h3></div>
        <div class="bw-today-nums"><div><strong class="ok">${todayIn.length}</strong><span>present</span></div><div><strong class="bad">${notIn.length}</strong><span>not in yet</span></div><div><strong>${people.length}</strong><span>total</span></div></div>
        <div class="team-today">${people.map((u) => { const a = map[`${u.user_id}|${today}`]; const st = a && a.status !== 'Absent' ? displayAttendanceStatus(a.status, u.role) : null; return `
          <div class="tt-person ${st ? 'in' : 'out'}">${avatarHtml(u.user_name, null, 28)}<div><strong>${escapeHtml(u.user_name)}</strong><small>${st ? `${escapeHtml(st)} · in ${fmtDateTime(a.check_in).split(', ').pop()}${a.check_out ? ' · out ' + fmtDateTime(a.check_out).split(', ').pop() : ''}${a.marked_via === 'QR' ? ' · QR' : ''}` : 'Not checked in'}</small></div></div>`; }).join('')}</div>
      </div>
    </div>
    <div class="filter-bar"><input type="month" class="form-control-tm" id="tv-month" value="${ym}" /><span class="filter-count">${working.length} working days</span><button class="btn-sm-ghost ms-auto" id="tv-att-csv"><i class="fa-solid fa-file-csv"></i> Export</button></div>
    <div class="register-wrap">
      <table class="register">
        <thead><tr><th class="name">Member</th>${days.map((ds) => `<th class="${sunday(ds) || hol.has(ds) ? 'off' : ''} ${ds === today ? 'today' : ''}" title="${hol.has(ds) ? 'Holiday: ' + escapeHtml(hol.get(ds)) : fmtDate(ds)}">${Number(ds.slice(8))}</th>`).join('')}<th>Present</th><th>%</th></tr></thead>
        <tbody>${people.map((u) => {
          const present = working.filter((ds) => code(u, ds) !== 'A').length;
          const pct = working.length ? Math.round((present / working.length) * 100) : null;
          return `<tr class="${pct !== null && pct < 75 ? 'defaulter' : ''}"><td class="name">${escapeHtml(u.user_name)}${u.user_id === d.leaderId ? ' <i class="fa-solid fa-crown" style="color:#d97706;"></i>' : ''}</td>
            ${days.map((ds) => { if (hol.has(ds) || sunday(ds)) return '<td class="c-H">H</td>'; if (ds > today) return '<td class="fut"></td>'; const c = code(u, ds); return `<td class="c-${c}">${c}</td>`; }).join('')}
            <td class="tot">${present}/${working.length}</td><td class="pct">${pct === null ? '-' : pct + '%'}</td></tr>`;
        }).join('') || `<tr><td class="name" colspan="${days.length + 3}">No members.</td></tr>`}</tbody>
      </table>
    </div>
    <p class="register-legend"><b class="c-P">P</b> Present <b class="c-L">L</b> Late <b class="c-HD">HD</b> Half day <b class="c-A">A</b> Absent <b class="c-H">H</b> Holiday / Sunday · students show only P or A.</p>`;
  document.getElementById('tv-month').addEventListener('change', (e) => { TEAMS.month = e.target.value || today.slice(0, 7); renderTeamAttendance(); });
  document.getElementById('tv-att-csv').addEventListener('click', () => {
    const out = [[`Attendance — ${d.name} — ${ym}`], [], ['Member', 'Role', ...days.map((ds) => ds.slice(8)), 'Present', 'Working days']];
    people.forEach((u) => out.push([u.user_name, u.role, ...days.map((ds) => (hol.has(ds) || sunday(ds) ? 'H' : ds > today ? '' : code(u, ds))), working.filter((ds) => code(u, ds) !== 'A').length, working.length]));
    downloadTextFile(`attendance-${d.name.replace(/[^a-z0-9]+/gi, '-')}-${ym}.csv`, '\uFEFF' + toCsv(out));
  });
}

async function renderTeamMembers() {
  const d = teamViewData();
  const body = document.getElementById('tv-body');
  const { data: full } = d.memberIds.length ? await sb.from('users').select('*').in('user_id', d.memberIds) : { data: [] };
  const people = (full || []).sort((a, b) => (b.user_id === d.leaderId) - (a.user_id === d.leaderId) || a.user_name.localeCompare(b.user_name));
  body.innerHTML = `
    ${d.team?.description ? `<p class="mb-3">${escapeHtml(d.team.description)}</p>` : ''}
    <div class="tm-table-wrap"><table class="tm-table"><thead><tr><th>Member</th><th>Role</th><th>Email</th><th>Mobile</th><th>Last seen</th></tr></thead>
      <tbody>${people.map((u) => `<tr class="clickable" data-tv-person="${u.user_id}">
        <td><div class="person-cell">${avatarHtml(u.user_name, null, 32)}<div><div class="p-name">${escapeHtml(u.user_name)}${u.user_id === d.leaderId ? ' <span class="badge-soft warning"><i class="fa-solid fa-crown"></i> Team leader</span>' : ''}</div></div></div></td>
        <td>${escapeHtml(u.role)}</td><td>${u.user_email ? `<a href="mailto:${escapeHtml(u.user_email)}" onclick="event.stopPropagation()">${escapeHtml(u.user_email)}</a>` : '—'}</td>
        <td>${u.phone ? `<a href="tel:${escapeHtml(u.phone)}" onclick="event.stopPropagation()">${escapeHtml(u.phone)}</a>` : '—'}</td>
        <td>${u.last_seen_at || u.last_login ? fmtTimeAgo([u.last_seen_at, u.last_login].filter(Boolean).sort().pop()) : 'Never'}</td></tr>`).join('') || '<tr class="tm-empty-row"><td colspan="5">No members.</td></tr>'}</tbody></table></div>
    <p class="register-legend mt-2">Click a member for their full report.</p>`;
  body.querySelectorAll('[data-tv-person]').forEach((tr) => tr.addEventListener('click', () => openPersonReport(tr.dataset.tvPerson)));
}

// ===========================================
// Team list from Excel / CSV
//   Team | Team Leader | Members        (header row optional)
//   FrontEnd 1 Group | Muskan Khan | Shravni Shelke
//                    |             | ShriKrishna Yadav      ← blank team cell = same team
//   FrontEnd 2 Group | Krishna Diwakar | Anjali Patel; Asina Kerketta
// Members may also sit in one cell (separated by ; , or new lines) or across columns.
// ===========================================
function parseTeamListSheet(matrix) {
  const rows = (matrix || []).map((r) => (r || []).map((c) => String(c == null ? '' : c).trim()));
  const low = (c) => c.toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  let hi = -1, cTeam = -1, cLead = -1, cMem = -1;
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    const r = rows[i].map(low);
    if (r.some((c) => /^(title|task|task name|task title|summary)$/.test(c))) return null; // a tasks sheet
    const t = r.findIndex((c) => /^(team|group|team name|group name|teams|groups)$/.test(c));
    const l = r.findIndex((c) => /(leader|lead|head|captain)/.test(c));
    const m = r.findIndex((c, k) => k !== t && k !== l && /(member|student|intern|people|name)/.test(c));
    if (t >= 0 && (l >= 0 || m >= 0)) { hi = i; cTeam = t; cLead = l; cMem = m; break; }
  }
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (hi < 0) { // no header: Team | Leader | Members…
    if (width < 2) return null;
    cTeam = 0; cLead = 1; cMem = 2;
  }
  const memberCols = [];
  for (let k = 0; k < width; k++) {
    if (k === cTeam || k === cLead) continue;
    if (cMem >= 0 ? k >= cMem : k > Math.max(cTeam, cLead)) memberCols.push(k);
  }
  const teams = [];
  let cur = null;
  rows.slice(hi + 1).forEach((r) => {
    const tn = r[cTeam] || '';
    if (/^(team|group|team name)$/i.test(tn)) return; // repeated header
    if (tn) { cur = { name: tn, leader: cLead >= 0 ? r[cLead] || '' : '', members: [] }; teams.push(cur); }
    else if (cLead >= 0 && r[cLead] && cur && !cur.leader) cur.leader = r[cLead];
    else if (cLead >= 0 && r[cLead] && cur) cur.members.push(r[cLead]); // a second name in the leader column → member
    if (!cur) return;
    memberCols.forEach((k) => String(r[k] || '').split(/[;\n,|]+/).map((x) => x.trim()).filter(Boolean).forEach((x) => {
      if (!/^(members?|students?|names?)$/i.test(x) && !cur.members.some((y) => normPersonKey(y) === normPersonKey(x))) cur.members.push(x);
    }));
  });
  const good = teams.filter((t) => t.name && (t.leader || t.members.length));
  return good.length ? good : null;
}

async function openTeamListImport(profile, parsed, opts = {}) {
  if (!TASK_CTX.users || !TASK_CTX.users.length) await loadTaskContext(profile).catch(() => {});
  const users = TASK_CTX.users || [];
  const [{ data: interns }, { data: existingTeams }, { data: existingMembers }] = await Promise.all([
    sb.from('interns').select('user_id, first_name, middle_name, last_name, enrollment_no, email'),
    sb.from('teams').select('*'),
    sb.from('team_members').select('team_id, user_id'),
  ]);
  const finder = makePersonFinder(users, interns || []);
  const tKey = (n) => normPersonKey(n).replace(/\b(group|team|squad)\b/g, '').replace(/[^a-z0-9]/g, '');
  const findExisting = (n) => (existingTeams || []).find((t) => normPersonKey(t.team_name) === normPersonKey(n)) || (existingTeams || []).find((t) => tKey(t.team_name) && tKey(t.team_name) === tKey(n));
  const userOpts = (sel) => users.map((u) => `<option value="${u.user_id}" ${u.user_id === sel ? 'selected' : ''}>${escapeHtml(u.user_name)} · ${escapeHtml(u.role || '')}</option>`).join('');

  // model
  const model = parsed.map((t, i) => {
    const lead = t.leader ? finder.find(t.leader) : null;
    const members = t.members.map((txt) => { const r = finder.find(txt); return { text: txt, userId: r.user ? r.user.user_id : '', error: r.error || '' }; });
    const ex = findExisting(t.name);
    return { i, name: t.name, leaderText: t.leader, leaderId: lead?.user ? lead.user.user_id : '', leaderError: lead?.error || '', members, existing: ex || null };
  });

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-team-list" style="z-index:1650;">
      <div class="tm-modal wide" style="max-width:980px;">
        <div class="tm-modal-head"><div><h3><i class="fa-solid fa-people-group"></i> Create teams from your sheet</h3>
          <p class="mb-0" style="font-size:0.82rem;">Found <strong>${model.length}</strong> team${model.length === 1 ? '' : 's'}${opts.fileName ? ` in ${escapeHtml(opts.fileName)}` : ''}. Names shown in red weren't found — pick the right person or leave them out.</p></div>
          <button class="tm-modal-close" data-close-modal="modal-team-list">&times;</button></div>
        <div id="tl-body" style="max-height:60vh;overflow:auto;"></div>
        <div class="tm-modal-actions">
          <span class="me-auto text-secondary" id="tl-sum" style="font-size:0.82rem;"></span>
          <button class="btn-sm-ghost" data-close-modal="modal-team-list">Cancel</button>
          <button class="btn-sm-gradient" id="tl-save"><i class="fa-solid fa-check"></i> Create teams</button>
        </div>
      </div>
    </div>`;
  document.getElementById('modal-team-list')?.remove();
  document.getElementById('modal-root').appendChild(wrap.firstElementChild);

  const draw = () => {
    document.getElementById('tl-body').innerHTML = model.map((t) => {
      const have = new Set((existingMembers || []).filter((m) => t.existing && m.team_id === t.existing.team_id).map((m) => m.user_id));
      const ok = t.members.filter((m) => m.userId);
      const adds = ok.filter((m) => !have.has(m.userId)).length;
      return `<div class="tl-team">
        <div class="tl-team-head">
          <div class="team-badge"><i class="fa-solid fa-people-group"></i></div>
          <div class="tl-name"><strong>${escapeHtml(t.name)}</strong>
            ${t.existing ? `<span class="badge-soft warning">Already exists as “${escapeHtml(t.existing.team_name)}”${t.existing.status === 'Archived' ? ' (archived — will be restored)' : ''} · adds ${adds} new member${adds === 1 ? '' : 's'}</span>` : '<span class="badge-soft success">New team</span>'}</div>
          <div class="tl-leader"><label><i class="fa-solid fa-crown" style="color:#d97706;"></i> Leader${t.leaderText && !t.leaderId ? ` <span class="text-danger">“${escapeHtml(t.leaderText)}” not found</span>` : ''}</label>
            <select class="form-select-tm ${t.leaderId ? '' : 'bad'}" data-tl-leader="${t.i}"><option value="">Choose the leader…</option>${userOpts(t.leaderId)}</select></div>
        </div>
        <div class="tl-members">${t.members.map((m, k) => m.userId && !m.picked
          ? `<span class="tl-chip ok"><i class="fa-solid fa-check"></i> ${escapeHtml(userName(m.userId))}${normPersonKey(userName(m.userId)) !== normPersonKey(m.text) ? ` <small>(${escapeHtml(m.text)})</small>` : ''}</span>`
          : `<span class="tl-chip ${m.userId ? 'ok' : 'bad'}"><i class="fa-solid ${m.userId ? 'fa-check' : 'fa-circle-question'}"></i> ${escapeHtml(m.text)}
              <select data-tl-mem="${t.i}:${k}"><option value="">${m.userId ? 'Change…' : 'Not found — pick person…'}</option><option value="__skip">Leave out</option>${userOpts(m.userId)}</select></span>`).join('') || '<span class="text-secondary" style="font-size:0.8rem;">No members listed — only the leader will be in this team.</span>'}</div>
      </div>`;
    }).join('');
    document.querySelectorAll('[data-tl-leader]').forEach((s) => s.addEventListener('change', () => { model[Number(s.dataset.tlLeader)].leaderId = s.value; draw(); }));
    document.querySelectorAll('[data-tl-mem]').forEach((s) => s.addEventListener('change', () => {
      const [ti, k] = s.dataset.tlMem.split(':').map(Number);
      const m = model[ti].members[k];
      if (s.value === '__skip') { model[ti].members.splice(k, 1); } else { m.userId = s.value; m.picked = true; }
      draw();
    }));
    const ready = model.filter((t) => t.leaderId);
    const missing = model.reduce((n, t) => n + t.members.filter((m) => !m.userId).length, 0);
    document.getElementById('tl-sum').innerHTML = `${ready.length} of ${model.length} teams ready${model.length - ready.length ? ` · <span class="text-danger">${model.length - ready.length} need a leader</span>` : ''}${missing ? ` · ${missing} name${missing === 1 ? '' : 's'} not matched (will be left out)` : ''}`;
    const btn = document.getElementById('tl-save');
    btn.disabled = !ready.length;
    btn.innerHTML = `<i class="fa-solid fa-check"></i> ${model.some((t) => t.existing) && !model.some((t) => !t.existing) ? 'Update' : 'Create'} ${ready.length} team${ready.length === 1 ? '' : 's'}`;
  };
  draw();

  document.getElementById('tl-save').addEventListener('click', async () => {
    const btn = document.getElementById('tl-save');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Saving…';
    let made = 0, updated = 0;
    const errors = [];
    for (const t of model.filter((x) => x.leaderId)) {
      const ids = new Set(t.members.map((m) => m.userId).filter(Boolean));
      ids.add(t.leaderId);
      let teamId;
      if (t.existing) {
        teamId = t.existing.team_id;
        const patch = { team_leader_id: t.leaderId, status: 'Active' };
        const { error } = await sb.from('teams').update(patch).eq('team_id', teamId);
        if (error) { errors.push(`${t.name}: ${error.message}`); continue; }
        if (t.existing.team_leader_id !== t.leaderId) await sb.from('tasks').update({ team_leader_id: t.leaderId }).eq('team_id', teamId).neq('status', 'Completed');
        updated++;
      } else {
        const { data, error } = await sb.from('teams').insert({ team_name: t.name, team_leader_id: t.leaderId, created_by: profile.user_id, status: 'Active' }).select().single();
        if (error || !data) { errors.push(`${t.name}: ${error ? error.message : 'not saved'}`); continue; }
        teamId = data.team_id;
        made++;
      }
      const have = new Set((existingMembers || []).filter((m) => m.team_id === teamId).map((m) => m.user_id));
      const add = [...ids].filter((id) => !have.has(id));
      if (add.length) {
        const { error } = await sb.from('team_members').insert(add.map((user_id) => ({ team_id: teamId, user_id })));
        if (error) errors.push(`${t.name} members: ${error.message}`);
      }
      if (t.leaderId !== profile.user_id && (!t.existing || t.existing.team_leader_id !== t.leaderId)) {
        await notifyUsers([t.leaderId], 'You are a team leader', `${profile.user_name} made you leader of "${t.name}" (${ids.size} members).`, 'page-teams');
      }
      const newcomers = add.filter((id) => id !== t.leaderId && id !== profile.user_id);
      if (newcomers.length) await notifyUsers(newcomers, 'Added to a team', `You joined "${t.name}". Team leader: ${userName(t.leaderId)}.`, 'page-tasks');
    }
    await logActivity(profile.user_id, `Team list upload: ${made} created, ${updated} updated`);
    await loadTaskContext(profile).catch(() => {});
    if (errors.length) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-rotate"></i> Try again';
      showToast(/row-level security|permission/i.test(errors[0]) ? 'The database blocked saving teams. Run supabase/fix_teams_visibility.sql in Supabase.' : errors[0], 'error');
    } else {
      document.getElementById('modal-team-list')?.remove();
      showToast(`${made ? `${made} team${made === 1 ? '' : 's'} created` : ''}${made && updated ? ', ' : ''}${updated ? `${updated} updated` : ''}.`, 'success');
    }
    if (document.getElementById('teams-list') && typeof TEAMS !== 'undefined' && !TEAMS.view) loadTeams(profile).catch(() => {});
    if (!errors.length && typeof opts.onDone === 'function') opts.onDone();
  });
}
