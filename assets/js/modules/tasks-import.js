// ===========================================
// Import tasks from Excel / CSV
// Each row is one task. Who gets it:
//   • Assign To  – names, roll numbers or emails (several separated by ";")
//   • Batch Code – every student of that batch
//   • Team       – an existing team (everyone in it, its leader leads), or a NEW
//                  team name: the team is created from the Assign To people
//   • Team Leader – name / roll no / email of the person leading that task
// Template: real .xlsx with "Tasks", "People", "Teams" and "How to fill" sheets.
// ===========================================
const TASK_IMPORT_COLUMNS = ['Title', 'Description', 'Assign To', 'Batch Code', 'Team', 'Team Leader', 'Type', 'Priority', 'Start Date', 'Due Date', 'Estimated Hours', 'Checklist'];

// ---- Find people by name, roll / enrollment number or email ----
function normPersonKey(v) {
  return String(v || '').toLowerCase().replace(/[.\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
}
function makePersonFinder(users, interns) {
  const idx = new Map();
  const loose = new Map(); // "first last" — so "Sakshi Dattatray Watpade" finds "Sakshi Watpade"
  const firstLast = (k) => { const w = k.split(' ').filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1]}` : ''; };
  const add = (key, u) => {
    const k = normPersonKey(key);
    if (!k) return;
    if (!idx.has(k)) idx.set(k, new Map());
    idx.get(k).set(u.user_id, u);
    const fl = k.includes('@') ? '' : firstLast(k);
    if (fl) { if (!loose.has(fl)) loose.set(fl, new Map()); loose.get(fl).set(u.user_id, u); }
  };
  const byId = new Map((users || []).map((u) => [u.user_id, u]));
  (users || []).forEach((u) => { add(u.user_email, u); add(u.user_name, u); });
  (interns || []).forEach((m) => {
    const u = byId.get(m.user_id);
    if (!u) return;
    add(m.enrollment_no, u);
    add(m.email, u);
    add([m.first_name, m.middle_name, m.last_name].filter(Boolean).join(' '), u);
    add([m.first_name, m.last_name].filter(Boolean).join(' '), u);
  });
  const find = (raw) => {
    let hits = idx.get(normPersonKey(raw));
    if (!hits || !hits.size) hits = loose.get(firstLast(normPersonKey(raw)));
    if (!hits || !hits.size) return { error: `“${raw}” not found` };
    if (hits.size > 1) return { error: `${hits.size} people called “${raw}” — use roll no or email` };
    const u = [...hits.values()][0];
    return { user: { user_id: u.user_id, user_name: u.user_name } };
  };
  // "Sneha Wankhade; GP-102, kunal@x.com" → { people, errors }
  const findMany = (text) => {
    const people = [], errors = [];
    String(text || '').split(/[;\n,|]+/).map((x) => x.trim()).filter(Boolean).forEach((part) => {
      const r = find(part);
      if (r.error) errors.push(r.error);
      else if (!people.some((p) => p.user_id === r.user.user_id)) people.push(r.user);
    });
    return { people, errors };
  };
  return { find, findMany };
}

function taskImportPeopleRows() {
  const interns = TASK_CTX.members || [];
  const batchName = (id) => { const b = (TASK_CTX.batches || []).find((x) => x.batch_id === id); return b ? (b.batch_code || b.batch_name) : ''; };
  return (TASK_CTX.users || []).slice().sort((a, b) => (a.role === 'Intern') - (b.role === 'Intern') || a.user_name.localeCompare(b.user_name)).map((u) => {
    const m = interns.find((x) => x.user_id === u.user_id);
    return [u.user_name, u.user_email || '', m?.enrollment_no || '', u.role || '', m ? batchName(m.batch_id) : ''];
  });
}

function taskTemplateRows(opts = {}) {
  const b = (TASK_CTX.batches || [])[0];
  const users = TASK_CTX.users || [];
  const students = users.filter((u) => u.role === 'Intern');
  const staff = users.filter((u) => u.role !== 'Intern');
  const s1 = students[0] || users[0], s2 = students[1] || users[1], s3 = students[2] || users[2];
  const lead = staff[0] || users[0];
  const nm = (u, d) => (u ? u.user_name : d);
  const team = opts.teamId ? (TASK_CTX.teams || []).find((t) => t.team_id === opts.teamId) : (TASK_CTX.teams || [])[0];
  const roll = (u) => (TASK_CTX.members || []).find((m) => m.user_id === u?.user_id)?.enrollment_no;
  const today = officeTodayStr();
  if (opts.teamId) {
    return [TASK_IMPORT_COLUMNS,
      ['Design the home page', 'Mockup for desktop and phone', '', '', team?.team_name || '', '', 'Task', 'High', today, addDaysIso(today, 4), '5', 'Sketch; Colours; Review with leader'],
      ['Write test cases', '', `${nm(s1, 'Sneha Wankhade')}; ${nm(s2, 'Kunal Deshmukh')}`, '', team?.team_name || '', '', 'Task', 'Medium', today, addDaysIso(today, 6), '3', ''],
      ['Fix menu bug on mobile', '', nm(s3 || s1, 'Sneha Wankhade'), '', team?.team_name || '', '', 'Bug', 'Urgent', today, addDaysIso(today, 1), '1', '']];
  }
  return [
    TASK_IMPORT_COLUMNS,
    ['Build the login page', 'HTML + CSS, mobile friendly', '', b ? (b.batch_code || b.batch_name) : 'WD-JAN27', '', nm(lead, 'Meera Kulkarni'), 'Task', 'High', today, addDaysIso(today, 5), '6', 'Design mockup; Write HTML; Test on phone'],
    ['Prepare demo day', 'Slides + live demo', `${nm(s1, 'Sneha Wankhade')}; ${roll(s2) || nm(s2, 'Kunal Deshmukh')}`, '', '', nm(s1, 'Sneha Wankhade'), 'Task', 'Medium', today, addDaysIso(today, 3), '4', ''],
    ...(team ? [['Weekly progress update', '', '', '', team.team_name, '', 'Review', 'Medium', today, addDaysIso(today, 2), '1', '']] : []),
    ['Research payment gateways', 'Compare Razorpay and PayU', `${nm(s2, 'Kunal Deshmukh')}; ${nm(s3, 'Neha Joshi')}`, '', 'Payments team', nm(s2, 'Kunal Deshmukh'), 'Research', 'Low', today, addDaysIso(today, 10), '4', 'List fees; Check docs; Write summary'],
    ['Weekly sales report', 'Summarise leads and calls', lead ? lead.user_email : 'arjun@example.com', '', '', '', 'Task', 'Medium', today, addDaysIso(today, 2), '3', ''],
  ];
}

const TASK_IMPORT_HELP = [
  ['How to fill the Tasks sheet'],
  [''],
  ['Title', 'Required. One row = one task.'],
  ['Assign To', 'Student / employee names, roll numbers or emails. Several people: separate with ;  (copy names from the People sheet)'],
  ['Batch Code', 'Gives the task to every student of that batch (see People sheet, Batch column)'],
  ['Team', 'Name of an existing team (Teams sheet) → everyone in the team gets it and the team leader leads it.'],
  ['', 'A NEW team name → the team is created from the people in Assign To, with the Team Leader below.'],
  ['Team Leader', 'Optional. Name / roll no / email of the person leading this task (needed for a new team).'],
  ['Type', 'Task, Story, Bug, Learning, Research or Review'],
  ['Priority', 'Low, Medium, High or Urgent'],
  ['Start Date / Due Date', 'YYYY-MM-DD or DD/MM/YYYY'],
  ['Estimated Hours', 'Hours per person'],
  ['Checklist', 'Sub-tasks separated by ;'],
  [''],
  ['Each person gets their own copy of the task, with their own progress.'],
  ['If two people have the same name, use their roll number or email.'],
];

async function downloadTaskTemplate(opts = {}) {
  const tasks = taskTemplateRows(opts);
  const people = [['Name', 'Email', 'Roll No', 'Role', 'Batch'], ...taskImportPeopleRows()];
  const nameOf = (id) => ((TASK_CTX.users || []).find((u) => u.user_id === id) || {}).user_name || '';
  const teams = [['Team', 'Team Leader', 'Members'], ...(TASK_CTX.teams || []).map((t) => [t.team_name, nameOf(t.team_leader_id),
    (TASK_CTX.teamMembers || []).filter((m) => m.team_id === t.team_id).map((m) => nameOf(m.user_id)).filter(Boolean).join('; ')])];
  const file = opts.teamId ? `tasks-${String(((TASK_CTX.teams || []).find((t) => t.team_id === opts.teamId) || {}).team_name || 'team').replace(/[^a-z0-9]+/gi, '-')}` : 'tasks-import-template';
  try {
    const XLSX = await loadScriptOnce(CDN_LIBS.xlsx, 'XLSX');
    const wb = XLSX.utils.book_new();
    const sheet = (rows, widths) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map((w) => ({ wch: w })); return ws; };
    XLSX.utils.book_append_sheet(wb, sheet(tasks, [28, 28, 34, 12, 18, 20, 10, 10, 12, 12, 10, 34]), 'Tasks');
    XLSX.utils.book_append_sheet(wb, sheet(people, [26, 30, 14, 14, 14]), 'People');
    XLSX.utils.book_append_sheet(wb, sheet(teams, [22, 22, 60]), 'Teams');
    XLSX.utils.book_append_sheet(wb, sheet(TASK_IMPORT_HELP, [22, 100]), 'How to fill');
    XLSX.writeFile(wb, file + '.xlsx');
  } catch (err) {
    // Offline / Excel library blocked: CSV of the Tasks sheet + a people list file.
    console.warn('xlsx template failed, using CSV', err);
    downloadTextFile(file + '.csv', '\uFEFF' + toCsv(tasks));
    downloadTextFile('people-list.csv', '\uFEFF' + toCsv(people));
  }
}

function openTaskImport(profile, opts = {}) {
  let rows = [];
  const today = officeTodayStr();
  const fixedTeam = opts.teamId ? (TASK_CTX.teams || []).find((t) => t.team_id === opts.teamId) || (TASK_CTX.allTeams || []).find((t) => t.team_id === opts.teamId) : null;
  const teamsReady = TASK_CTX.teamsTableOk !== false;
  const mayCreateTeams = typeof canCreateTeams === 'function' ? canCreateTeams(profile) : !!TASK_CTX.canManage;
  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-task-import">
      <div class="tm-modal wide" style="max-width:1040px;">
        <div class="tm-modal-head">
          <div><h3><i class="fa-solid fa-file-import"></i> ${fixedTeam ? `Upload tasks for ${escapeHtml(fixedTeam.team_name)}` : 'Import tasks from Excel'}</h3>
            <p class="mb-0" style="font-size:0.82rem;">${fixedTeam
              ? 'Each row is one task for this team. Leave “Assign To” empty to give it to everyone in the team, or write names / roll numbers for some of them.'
              : 'Each row is one task. Write names, roll numbers or emails in “Assign To”, a batch code for a whole batch, or a team name for a whole team.'}</p></div>
          <button class="tm-modal-close" data-close-modal="modal-task-import">&times;</button>
        </div>
        <ol class="import-steps"><li class="on" data-step="1"><span>1</span> File</li><li data-step="2"><span>2</span> Review</li><li data-step="3"><span>3</span> Done</li></ol>

        <div id="ti-step-1">
          <div class="field-row">
            ${fixedTeam ? `<div class="field"><label>Team</label><div class="ti-team-fixed"><i class="fa-solid fa-people-group"></i> ${escapeHtml(fixedTeam.team_name)} <small>· leader ${escapeHtml(userName(fixedTeam.team_leader_id))}</small></div></div>` : `
            <div class="field"><label>Rows with nobody to assign go to…</label>
              <select class="form-control-glass" id="ti-default">
                <option value="">Skip those rows</option>
                ${(TASK_CTX.teams || []).length ? `<optgroup label="Team (everyone)">${TASK_CTX.teams.map((t) => `<option value="team:${t.team_id}">${escapeHtml(t.team_name)}</option>`).join('')}</optgroup>` : ''}
                ${(TASK_CTX.batches || []).length ? `<optgroup label="Batch (every student)">${TASK_CTX.batches.map((b) => `<option value="batch:${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('')}</optgroup>` : ''}
                <optgroup label="Person">${(TASK_CTX.users || []).map((u) => `<option value="user:${u.user_id}">${escapeHtml(u.user_name)}</option>`).join('')}</optgroup>
              </select></div>`}
            <div class="field"><label>Default due date <small class="text-secondary">(if a row has none)</small></label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="ti-due" value="${addDaysIso(today, 7)}" /></div>
          </div>
          <label class="drop-zone big" id="ti-drop">
            <input type="file" id="ti-file" accept=".csv,.xlsx,.xls" hidden />
            <i class="fa-solid fa-file-excel"></i>
            <strong id="ti-file-label">Drop your Excel / CSV here or click to choose</strong>
            <small><strong>Team list?</strong> Upload a sheet with Team | Team Leader | Members (one member per row is fine) and the teams are created.<br>Tasks: ${TASK_IMPORT_COLUMNS.join(', ')}. Only Title is required. Several people or checklist items are separated by “;”. Dates: YYYY-MM-DD or DD/MM/YYYY.</small>
          </label>
          <div class="d-flex justify-content-between align-items-center mt-2 flex-wrap gap-2">
            <button class="btn-sm-ghost" id="ti-template" type="button"><i class="fa-solid fa-download"></i> Download Excel template <small class="text-secondary">(with your people${(TASK_CTX.teams || []).length ? ' & teams' : ''} list)</small></button>
            <span class="text-secondary" style="font-size:0.78rem;">${fixedTeam ? '' : `Batch codes: ${(TASK_CTX.batches || []).map((b) => escapeHtml(b.batch_code || b.batch_name)).join(', ') || 'none yet'}`}</span>
          </div>
        </div>

        <div id="ti-step-2" style="display:none;">
          <div class="import-summary" id="ti-summary"></div>
          <div id="ti-teams-fix"></div>
          <div class="tm-table-wrap" style="max-height:400px;overflow:auto;">
            <table class="tm-table"><thead><tr><th>Row</th><th>Task</th><th>Assigned to</th><th>Type / Priority</th><th>Period</th><th>Est.</th><th>Result</th></tr></thead><tbody id="ti-preview"></tbody></table>
          </div>
          <div class="import-progress" id="ti-progress" style="display:none;"><div class="mini-progress" style="width:100%;height:10px;"><span id="ti-bar" style="width:0%"></span></div><small id="ti-progress-text"></small></div>
        </div>
        <div id="ti-step-3" style="display:none;"></div>

        <div class="tm-modal-actions">
          <button class="btn-sm-ghost me-auto" id="ti-back" style="display:none;"><i class="fa-solid fa-arrow-left"></i> Choose another file</button>
          <button class="btn-sm-ghost" data-close-modal="modal-task-import">Close</button>
          <button class="btn-sm-gradient" id="ti-run" style="display:none;"><i class="fa-solid fa-file-import"></i> Create tasks</button>
        </div>
      </div>
    </div>`;

  const setStep = (n) => {
    document.querySelectorAll('#modal-task-import .import-steps li').forEach((li) => li.classList.toggle('on', Number(li.dataset.step) <= n));
    [1, 2, 3].forEach((i) => (document.getElementById(`ti-step-${i}`).style.display = i === n ? '' : 'none'));
    document.getElementById('ti-back').style.display = n === 2 ? '' : 'none';
    document.getElementById('ti-run').style.display = n === 2 ? '' : 'none';
  };
  document.getElementById('ti-template').addEventListener('click', () => downloadTaskTemplate({ teamId: opts.teamId }));

  const finder = makePersonFinder(TASK_CTX.users || [], TASK_CTX.members || []);
  const findBatch = (code) => {
    const c = String(code || '').trim().toLowerCase();
    if (!c) return null;
    return (TASK_CTX.batches || []).find((b) => String(b.batch_code || '').toLowerCase() === c || String(b.batch_name || '').toLowerCase() === c) || null;
  };
  // "FrontEnd 1 Group", "Frontend-1", "frontend 1 team" all match the team "Frontend 1"
  const teamKey = (name) => normPersonKey(name).replace(/\b(group|team|squad)\b/g, '').replace(/[^a-z0-9]/g, '');
  const findTeam = (name, list) => (list || []).find((t) => normPersonKey(t.team_name) === normPersonKey(name))
    || (teamKey(name) ? (list || []).find((t) => teamKey(t.team_name) === teamKey(name)) : null) || null;
  const teamMap = {};      // sheet team name (key) → 'team:<id>' | 'batch:<id>' chosen in the review box
  let missingTeams = {};   // key → { name, rows, leaderIds, memberIds } for names not found
  const batchUsers = (batchId) => (TASK_CTX.members || []).filter((m) => m.batch_id === batchId && m.user_id && (m.status || 'Active') === 'Active')
    .map((m) => ({ user_id: m.user_id, user_name: fullName(m) }));
  const teamUsersOf = (teamId) => (TASK_CTX.teamMembers || []).filter((m) => m.team_id === teamId)
    .map((m) => ({ user_id: m.user_id, user_name: userName(m.user_id) }));

  const resolve = (raw) => {
    missingTeams = {};
    const def = fixedTeam ? `team:${fixedTeam.team_id}` : document.getElementById('ti-default').value;
    const defDue = document.getElementById('ti-due').value || null;
    const out = raw.map((r, i) => {
      const rec = {
        row: i + 2,
        title: pickCol(r, 'Title', 'Task', 'Task Name', 'Summary'),
        description: pickCol(r, 'Description', 'Details') || null,
        assignText: pickCol(r, 'Assign To', 'Assign To Email', 'Assignee Email', 'Assignee', 'Assignees', 'Students', 'Student Name', 'Names', 'Name', 'Email', 'Roll No'),
        batchCode: pickCol(r, 'Batch Code', 'Batch'),
        teamName: fixedTeam ? '' : pickCol(r, 'Team', 'Team Name', 'Group', 'Group Name'),
        leaderText: pickCol(r, 'Team Leader', 'Team Leader Email', 'Leader Email', 'Leader'),
        type: pickCol(r, 'Type', 'Task Type', 'Issue Type') || 'Task',
        priority: pickCol(r, 'Priority') || 'Medium',
        start: normalizeDateInput(pickCol(r, 'Start Date', 'Start')) || officeTodayStr(),
        due: normalizeDateInput(pickCol(r, 'Due Date', 'Due', 'Deadline', 'End Date')) || defDue,
        est: Number(pickCol(r, 'Estimated Hours', 'Estimate', 'Hours', 'Est Hours')) || null,
        checklist: pickCol(r, 'Checklist', 'Sub-tasks', 'Subtasks').split(/[;\n]/).map((x) => x.trim()).filter(Boolean),
        assignees: [], batch: null, team: null, newTeam: null, leader: null, state: 'ok', note: '',
      };
      if (!rec.title && !rec.assignText && !rec.batchCode && !rec.teamName) return null;
      rec.type = TASK_TYPES.find((t) => t.toLowerCase() === rec.type.toLowerCase()) || 'Task';
      rec.priority = ['Low', 'Medium', 'High', 'Urgent'].find((p) => p.toLowerCase() === rec.priority.toLowerCase()) || 'Medium';
      const fail = (msg) => { rec.state = 'error'; rec.note = msg; return rec; };
      if (!rec.title) return fail('Title missing');
      if (rec.leaderText) {
        const ld = finder.find(rec.leaderText);
        if (ld.error) return fail(`Team leader ${ld.error}`);
        rec.leader = ld.user;
      }
      if (rec.batchCode) {
        rec.batch = findBatch(rec.batchCode);
        if (!rec.batch) return fail(`Unknown batch “${rec.batchCode}”`);
      }
      let named = [];
      if (rec.assignText) {
        const m = finder.findMany(rec.assignText);
        if (m.errors.length) return fail(m.errors.slice(0, 2).join(' · '));
        named = m.people;
      }
      // Team: fixed (team page), existing, or new
      if (fixedTeam) rec.team = fixedTeam;
      else if (rec.teamName) {
        rec.team = teamsReady ? findTeam(rec.teamName, TASK_CTX.teams) : null;
        const key = teamKey(rec.teamName) || normPersonKey(rec.teamName);
        if (!rec.team && !rec.batch) {
          if (!teamMap[key] && findBatch(rec.teamName)) rec.batch = findBatch(rec.teamName); // the "Team" column holds a batch name
          else {
            const m = (missingTeams[key] = missingTeams[key] || { name: rec.teamName.trim(), rows: 0, leaderIds: new Set(), memberIds: new Set() });
            m.rows++;
            if (rec.leader) m.leaderIds.add(rec.leader.user_id);
            named.forEach((p) => m.memberIds.add(p.user_id));
            const choice = teamMap[key];
            if (choice && choice.startsWith('team:')) rec.team = [...(TASK_CTX.teams || []), ...(TASK_CTX.allTeams || [])].find((t) => t.team_id === choice.slice(5)) || null;
            else if (choice && choice.startsWith('batch:')) rec.batch = (TASK_CTX.batches || []).find((b) => b.batch_id === choice.slice(6)) || null;
          }
        }
        if (!rec.team && !rec.batch) {
          if (!teamsReady) return fail('Teams need supabase/patch_teams_team_leaders.sql');
          if (findTeam(rec.teamName, TASK_CTX.allTeams)) return fail(`“${rec.teamName}” is not one of your teams`);
          if (named.length && mayCreateTeams) rec.newTeam = rec.teamName.trim();
          else return fail(`Team “${rec.teamName}” not found — choose or create it in the yellow box above`);
        }
      }
      if (named.length) rec.assignees = named;
      else if (rec.team) rec.assignees = teamUsersOf(rec.team.team_id);
      else if (rec.batch) rec.assignees = batchUsers(rec.batch.batch_id);
      else if (def.startsWith('team:')) { rec.team = (TASK_CTX.teams || []).find((t) => t.team_id === def.slice(5)); rec.assignees = rec.team ? teamUsersOf(rec.team.team_id) : []; }
      else if (def.startsWith('batch:')) { rec.batch = (TASK_CTX.batches || []).find((b) => b.batch_id === def.slice(6)); rec.assignees = batchUsers(rec.batch.batch_id); }
      else if (def.startsWith('user:')) { const u = (TASK_CTX.users || []).find((x) => x.user_id === def.slice(5)); rec.assignees = u ? [{ user_id: u.user_id, user_name: u.user_name }] : []; }
      if (rec.team && !rec.leader && rec.team.team_leader_id) rec.leader = { user_id: rec.team.team_leader_id, user_name: userName(rec.team.team_leader_id) };
      if (!rec.assignees.length) return fail(rec.team ? 'Team has no members' : rec.batch ? 'Batch has no active students' : 'Nobody to assign — fill Assign To or pick a default above');
      if (!rec.due) return fail('Due date missing');
      if (rec.start && rec.due < rec.start) return fail('Due date is before start');
      return rec;
    }).filter(Boolean);
    // A new team named on several rows: one team with everyone from those rows; it needs a leader.
    const groups = {};
    out.filter((r) => r.state === 'ok' && r.newTeam).forEach((r) => (groups[normPersonKey(r.newTeam)] = groups[normPersonKey(r.newTeam)] || []).push(r));
    Object.values(groups).forEach((list) => {
      const leader = list.map((r) => r.leader).find(Boolean);
      if (!leader) list.forEach((r) => { r.state = 'error'; r.note = `New team “${r.newTeam}” needs a Team Leader`; });
      else list.forEach((r) => { if (!r.leader) r.leader = leader; });
    });
    return out;
  };

  let raw = [];
  const draw = () => {
    rows = resolve(raw);
    const ok = rows.filter((r) => r.state === 'ok');
    const taskCount = ok.reduce((s, r) => s + r.assignees.length, 0);
    const people = new Set(ok.flatMap((r) => r.assignees.map((a) => a.user_id))).size;
    const newTeams = [...new Set(ok.filter((r) => r.newTeam).map((r) => r.newTeam))];
    document.getElementById('ti-summary').innerHTML = `
      <div class="imp-pill ok"><strong>${ok.length}</strong> rows ready → <strong>${taskCount}</strong> tasks for ${people} people</div>
      ${newTeams.length ? `<div class="imp-pill new"><i class="fa-solid fa-people-group"></i> <strong>${newTeams.length}</strong> new team${newTeams.length === 1 ? '' : 's'}: ${newTeams.map(escapeHtml).join(', ')}</div>` : ''}
      <div class="imp-pill bad"><strong>${rows.length - ok.length}</strong> rows with problems (skipped)</div>`;
    drawTeamFix();
    const who = (r) => {
      const names = r.assignees.map((a) => escapeHtml(a.user_name));
      const list = names.length > 3 ? `${names.slice(0, 2).join(', ')} +${names.length - 2} more` : names.join(', ');
      return `${r.team ? `<span class="chip-mini team-chip"><i class="fa-solid fa-people-group"></i> ${escapeHtml(r.team.team_name)}</span> ` : ''}${r.newTeam ? `<span class="chip-mini team-chip new">New team: ${escapeHtml(r.newTeam)}</span> ` : ''}${r.batch ? `<span class="chip-mini batch-chip">${escapeHtml(r.batch.batch_code || r.batch.batch_name)}</span> ` : ''}<div style="font-size:0.8rem;">${list || '—'}</div>`;
    };
    document.getElementById('ti-preview').innerHTML = rows.map((r) => `
      <tr class="imp-${r.state}">
        <td>${r.row}</td>
        <td><strong>${escapeHtml(r.title || '—')}</strong>${r.checklist.length ? `<div class="text-secondary" style="font-size:0.74rem;">${r.checklist.length} checklist items</div>` : ''}</td>
        <td>${r.state === 'error' && !r.assignees.length ? `<span class="text-secondary" style="font-size:0.8rem;">${escapeHtml(r.assignText || r.teamName || r.batchCode || '—')}</span>` : who(r)}</td>
        <td>${escapeHtml(r.type)} · ${escapeHtml(r.priority)}${r.leader ? `<div class="text-secondary" style="font-size:0.74rem;"><i class="fa-solid fa-crown" style="color:#d97706;"></i> ${escapeHtml(r.leader.user_name)}</div>` : ''}</td>
        <td class="text-nowrap">${r.start ? fmtDate(r.start) : '—'} → ${r.due ? fmtDate(r.due) : '—'}</td>
        <td>${r.est ? r.est + 'h' : '—'}</td>
        <td>${r.state === 'ok' ? '<span class="badge-soft success">Ready</span>' : r.state === 'done' ? '<span class="badge-soft success"><i class="fa-solid fa-check"></i> Created</span>' : `<span class="badge-soft danger">${escapeHtml(r.note)}</span>`}</td>
      </tr>`).join('');
    document.getElementById('ti-run').disabled = !ok.length;
  };
  // Team names in the sheet that match no team: pick the right team / batch, or create the team now.
  const drawTeamFix = () => {
    const box = document.getElementById('ti-teams-fix');
    const keys = Object.keys(missingTeams);
    if (!keys.length) { box.innerHTML = ''; return; }
    const open = keys.filter((k) => !teamMap[k]);
    const teams = TASK_CTX.teams || [];
    const line = (key, info) => {
      const leaderIds = info ? [...info.leaderIds] : [];
      const suggested = teams.filter((t) => leaderIds.includes(t.team_leader_id));
      const others = teams.filter((t) => !suggested.includes(t));
      const cur = teamMap[key] || '';
      return `<div class="ti-fix-row">
        <div><strong>“${escapeHtml(info.name)}”</strong><small>${info.rows} row${info.rows === 1 ? '' : 's'}${leaderIds.length ? ` · leader ${leaderIds.map((id) => escapeHtml(userName(id))).join(', ')}` : ''}${cur ? ' · <span style="color:#16a34a;">matched</span>' : ''}</small></div>
        <select class="form-select-tm" data-fix-key="${escapeHtml(key)}">
          <option value="">Choose what this means…</option>
          ${suggested.length ? `<optgroup label="Teams led by this leader">${suggested.map((t) => `<option value="team:${t.team_id}" ${cur === 'team:' + t.team_id ? 'selected' : ''}>${escapeHtml(t.team_name)}</option>`).join('')}</optgroup>` : ''}
          ${others.length ? `<optgroup label="Other teams">${others.map((t) => `<option value="team:${t.team_id}" ${cur === 'team:' + t.team_id ? 'selected' : ''}>${escapeHtml(t.team_name)} · ${escapeHtml(userName(t.team_leader_id))}</option>`).join('')}</optgroup>` : ''}
          ${(TASK_CTX.batches || []).length ? `<optgroup label="Whole batch">${TASK_CTX.batches.map((b) => `<option value="batch:${b.batch_id}" ${cur === 'batch:' + b.batch_id ? 'selected' : ''}>${escapeHtml(b.batch_name)}</option>`).join('')}</optgroup>` : ''}
        </select>
        ${mayCreateTeams && teamsReady && !cur ? `<button type="button" class="btn-sm-gradient" data-fix-create="${escapeHtml(key)}"><i class="fa-solid fa-plus"></i> Create this team</button>` : ''}
      </div>`;
    };
    box.innerHTML = `<div class="ti-fix ${open.length ? '' : 'done'}">
      <div class="ti-fix-head"><i class="fa-solid fa-people-group"></i> <div><strong>${open.length ? `${open.length} team name${open.length === 1 ? '' : 's'} in your sheet ${open.length === 1 ? 'is' : 'are'} not a team yet` : '<i class="fa-solid fa-circle-check" style="color:#16a34a;"></i> All team names are matched'}</strong>
        <small>Pick the team (or batch) each name means, or create the team now — choose its members, and every row with that name goes to them.</small></div></div>
      ${keys.map((k) => line(k, missingTeams[k])).join('')}
    </div>`;
    box.querySelectorAll('[data-fix-key]').forEach((sel) => sel.addEventListener('change', () => {
      if (sel.value) teamMap[sel.dataset.fixKey] = sel.value; else delete teamMap[sel.dataset.fixKey];
      draw();
    }));
    box.querySelectorAll('[data-fix-create]').forEach((btn) => btn.addEventListener('click', () => {
      const key = btn.dataset.fixCreate;
      const info = missingTeams[key];
      if (typeof openTeamEditor !== 'function') return showToast('Open the Teams page to create teams.', 'error');
      openTeamEditor(null, {
        prefill: { name: info.name, leaderId: [...info.leaderIds][0] || '', memberIds: [...info.memberIds] },
        onSaved: async (team) => {
          teamMap[key] = 'team:' + team.team_id;
          // make sure the new team and its members are known to the import
          if (!(TASK_CTX.teams || []).some((t) => t.team_id === team.team_id)) TASK_CTX.teams = [...(TASK_CTX.teams || []), team];
          draw();
          showToast(`Team “${team.team_name}” created — its rows are ready.`, 'success');
        },
      });
    }));
  };
  document.getElementById('ti-default')?.addEventListener('change', () => raw.length && draw());
  document.getElementById('ti-due').addEventListener('change', () => raw.length && draw());

  const handleFile = async (file) => {
    const label = document.getElementById('ti-file-label');
    label.textContent = `Reading ${file.name}…`;
    try {
      const sheets = typeof readSpreadsheetSheets === 'function' ? await readSpreadsheetSheets(file) : null;
      // Which sheet holds tasks (a Title / Task column with something under it)?
      const isTitle = (c) => /^(title|task|task name|task title|summary)$/i.test(String(c || '').trim());
      const taskSheet = sheets ? sheets.find((sh) => { const hr = (sh.rows || []).findIndex((r) => (r || []).some(isTitle)); if (hr < 0) return false; const col = sh.rows[hr].findIndex(isTitle); return sh.rows.slice(hr + 1).some((r) => String((r || [])[col] || '').trim()); }) : null;
      // Team lists (Team | Team Leader | Members) in the other sheets — skip our own template's reference sheets
      const teamLists = (sheets || []).filter((sh) => sh !== taskSheet && !/^(people|how to fill)$/i.test(sh.name))
        .map((sh) => (typeof parseTeamListSheet === 'function' ? parseTeamListSheet(sh.rows) : null)).filter(Boolean).flat();
      const goToTasks = () => {
        raw = taskSheet ? rowsToObjects(taskSheet.rows.slice(Math.max(0, taskSheet.rows.findIndex((r) => (r || []).some(isTitle))))) : [];
        if (!raw.length) throw new Error('No rows found. The first row must be the column headings (Title, Assign To, Due Date, …).');
        label.textContent = file.name;
        setStep(2);
        draw();
      };
      if (sheets && teamLists.length && !fixedTeam && mayCreateTeams && teamsReady) {
        // Only bother the user with teams that are new or have new people.
        const known = (TASK_CTX.allTeams || []).map((t) => normPersonKey(t.team_name));
        const fresh = teamLists.filter((t) => !known.includes(normPersonKey(t.name)) || t.members.length);
        if (fresh.length) {
          label.textContent = file.name;
          if (!taskSheet) document.getElementById('modal-task-import')?.remove();
          await openTeamListImport(profile, fresh, { fileName: file.name, onDone: taskSheet ? () => { try { goToTasks(); } catch (e) { showToast(e.message, 'error'); } } : null });
          return;
        }
      }
      if (sheets && !taskSheet) throw new Error(teamLists.length ? 'Those teams already exist — nothing new in this file.' : 'No tasks found. The first row must be the column headings (Title, Assign To, Due Date, …), or use Team | Team Leader | Members for a team list.');
      if (!sheets) { raw = await readSpreadsheetFile(file); if (!raw.length) throw new Error('No rows found.'); label.textContent = file.name; setStep(2); draw(); return; }
      goToTasks();
    } catch (err) {
      label.textContent = 'Drop your Excel / CSV here or click to choose';
      showToast(err.message || 'Could not read the file.', 'error');
    }
  };
  const input = document.getElementById('ti-file');
  const drop = document.getElementById('ti-drop');
  input.addEventListener('change', () => input.files[0] && handleFile(input.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && handleFile(e.dataTransfer.files[0]));
  document.getElementById('ti-back').addEventListener('click', () => { input.value = ''; raw = []; setStep(1); });

  document.getElementById('ti-run').addEventListener('click', async () => {
    const ok = rows.filter((r) => r.state === 'ok');
    const btn = document.getElementById('ti-run');
    btn.disabled = true;
    document.getElementById('ti-back').style.display = 'none';
    document.getElementById('ti-progress').style.display = '';
    let done = 0, created = 0;
    const perUser = {};
    const failed = [];
    const madeTeams = [];

    // 1) Create the new teams (members = everyone named on that team's rows)
    const newTeamRows = {};
    ok.filter((r) => r.newTeam).forEach((r) => (newTeamRows[normPersonKey(r.newTeam)] = newTeamRows[normPersonKey(r.newTeam)] || []).push(r));
    for (const list of Object.values(newTeamRows)) {
      const name = list[0].newTeam;
      const leader = list[0].leader;
      const members = new Map();
      list.forEach((r) => r.assignees.forEach((a) => members.set(a.user_id, a)));
      members.set(leader.user_id, leader);
      const { data: team, error } = await sb.from('teams').insert({ team_name: name, team_leader_id: leader.user_id, created_by: profile.user_id, status: 'Active' }).select().single();
      if (error) { list.forEach((r) => { r.state = 'error'; r.note = `Team not created: ${error.message.slice(0, 50)}`; failed.push(r); }); continue; }
      await sb.from('team_members').insert([...members.keys()].map((user_id) => ({ team_id: team.team_id, user_id })));
      list.forEach((r) => (r.team = team));
      madeTeams.push(name);
      if (leader.user_id !== profile.user_id) await notifyUsers([leader.user_id], 'You are a team leader', `${profile.user_name} made you leader of "${name}" (${members.size} members).`, 'page-teams');
    }

    // 2) Create the tasks
    for (const r of ok.filter((x) => x.state === 'ok')) {
      const groupId = newGroupId();
      const memberBatch = (uid) => (TASK_CTX.members || []).find((m) => m.user_id === uid)?.batch_id || null;
      const taskRows = r.assignees.map((a) => ({
        title: r.title, description: r.description, assigned_to: a.user_id, assigned_by: profile.user_id, owner_id: profile.user_id,
        priority: r.priority, task_type: r.type, start_date: r.start, due_date: r.due, estimated_hours: r.est,
        status: 'Pending', progress: 0, group_id: groupId, batch_id: r.batch ? r.batch.batch_id : memberBatch(a.user_id), import_source: 'excel',
        team_id: r.team ? r.team.team_id : null,
        team_leader_id: r.leader ? r.leader.user_id : null,
      }));
      const { data, error } = await insertTasksSafe(taskRows);
      if (error) { r.state = 'error'; r.note = error.message.slice(0, 60); failed.push(r); }
      else {
        r.state = 'done';
        created += (data || []).length;
        if (r.checklist.length && data && data.length) {
          await sb.from('task_checklists').insert(data.flatMap((t) => r.checklist.map((c) => ({ task_id: t.task_id, title: c, status: false }))));
        }
        (data || []).forEach((t) => logTaskActivity(t.task_id, 'created', null, r.title, { source: 'excel' }));
        r.assignees.forEach((a) => (perUser[a.user_id] = (perUser[a.user_id] || []).concat(r.title)));
        if (r.leader && r.leader.user_id !== profile.user_id && !r.assignees.every((a) => a.user_id === r.leader.user_id)) {
          await notifyUsers([r.leader.user_id], 'You are team leader', `${profile.user_name} made you team leader for "${r.title}"${r.team ? ` (${r.team.team_name})` : ''} — ${r.assignees.length} ${r.assignees.length === 1 ? 'person' : 'people'}`, 'page-teams');
        }
      }
      done++;
      document.getElementById('ti-bar').style.width = `${Math.round((done / ok.length) * 100)}%`;
      document.getElementById('ti-progress-text').textContent = `${done} of ${ok.length} rows…`;
      draw();
    }
    // One notification per person, listing their new tasks.
    for (const [uid, titles] of Object.entries(perUser)) {
      if (uid === profile.user_id) continue;
      await notifyUsers([uid], titles.length > 1 ? `${titles.length} new tasks assigned` : 'New task assigned',
        `${profile.user_name}: ${titles.slice(0, 3).map((x) => `“${x}”`).join(', ')}${titles.length > 3 ? ` +${titles.length - 3} more` : ''}`, 'page-tasks');
    }
    await logActivity(profile.user_id, `Imported ${created} tasks from Excel${madeTeams.length ? ` and created ${madeTeams.length} team(s)` : ''}`);
    setStep(3);
    document.getElementById('ti-step-3').innerHTML = `
      <div class="import-done">
        <div class="done-badge"><i class="fa-solid fa-check"></i></div>
        <h3>${created} task${created === 1 ? '' : 's'} created</h3>
        <p>${Object.keys(perUser).length} people were notified.${madeTeams.length ? ` New team${madeTeams.length === 1 ? '' : 's'}: ${madeTeams.map(escapeHtml).join(', ')}.` : ''}${failed.length ? ` ${failed.length} row(s) failed.` : ''}</p>
        ${ok.some((r) => r.team) && document.getElementById('page-teams') ? '<button class="btn-sm-gradient mt-2" id="ti-open-teams"><i class="fa-solid fa-people-group"></i> Open Teams</button>' : ''}
        ${failed.length ? `<div class="tm-table-wrap mt-3" style="text-align:left;"><table class="tm-table"><thead><tr><th>Row</th><th>Task</th><th>Problem</th></tr></thead><tbody>${failed.map((r) => `<tr><td>${r.row}</td><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.note)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>`;
    if (madeTeams.length) await loadTaskContext(profile).catch(() => {});
    loadTasks(profile, TASK_CTX.canManage);
    document.getElementById('ti-open-teams')?.addEventListener('click', () => {
      document.getElementById('modal-task-import')?.remove();
      if (typeof TEAMS !== 'undefined') TEAMS.view = null;
      if (typeof closeTeamView === 'function' && document.getElementById('team-view')) closeTeamView();
      navigateTo('page-teams');
    });
    if (madeTeams.length && typeof loadTeams === 'function' && document.getElementById('teams-list')) loadTeams(profile).catch(() => {});
    if (typeof opts.onDone === 'function') opts.onDone();
  });
}
