// ===========================================
// Import tasks from Excel / CSV
// Each row becomes a task for one person (Assign To Email) or for every
// student of a batch (Batch Code). Template: samples/tasks-import-template.csv
// ===========================================
const TASK_IMPORT_COLUMNS = ['Title', 'Description', 'Assign To Email', 'Batch Code', 'Type', 'Priority', 'Start Date', 'Due Date', 'Estimated Hours', 'Checklist'];

function taskTemplateRows() {
  const b = (TASK_CTX.batches || [])[0];
  const u = (TASK_CTX.users || []).find((x) => x.role !== 'Intern') || (TASK_CTX.users || [])[0];
  const today = officeTodayStr();
  return [
    TASK_IMPORT_COLUMNS,
    ['Build the login page', 'HTML + CSS, mobile friendly', '', b ? (b.batch_code || b.batch_name) : 'WD-JAN27', 'Task', 'High', today, addDaysIso(today, 5), '6', 'Design mockup; Write HTML; Test on phone'],
    ['Weekly sales report', 'Summarise leads and calls', u ? u.user_email : 'arjun@example.com', '', 'Task', 'Medium', today, addDaysIso(today, 2), '3', ''],
    ['Fix footer alignment bug', '', u ? u.user_email : 'arjun@example.com', '', 'Bug', 'Urgent', today, addDaysIso(today, 1), '1', ''],
  ];
}

function openTaskImport(profile) {
  let rows = [];
  const today = officeTodayStr();
  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-task-import">
      <div class="tm-modal wide" style="max-width:1000px;">
        <div class="tm-modal-head">
          <div><h3><i class="fa-solid fa-file-import"></i> Import tasks from Excel</h3><p class="mb-0" style="font-size:0.82rem;">Each row is one task. Give an email to assign one person, or a batch code to give the task to every student in that batch.</p></div>
          <button class="tm-modal-close" data-close-modal="modal-task-import">&times;</button>
        </div>
        <ol class="import-steps"><li class="on" data-step="1"><span>1</span> File</li><li data-step="2"><span>2</span> Review</li><li data-step="3"><span>3</span> Done</li></ol>

        <div id="ti-step-1">
          <div class="field-row">
            <div class="field"><label>Rows with no email or batch go to…</label>
              <select class="form-control-glass" id="ti-default">
                <option value="">Skip those rows</option>
                ${(TASK_CTX.batches || []).length ? `<optgroup label="Batch (every student)">${TASK_CTX.batches.map((b) => `<option value="batch:${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('')}</optgroup>` : ''}
                <optgroup label="Person">${(TASK_CTX.users || []).map((u) => `<option value="user:${u.user_id}">${escapeHtml(u.user_name)}</option>`).join('')}</optgroup>
              </select></div>
            <div class="field"><label>Default due date <small class="text-secondary">(if a row has none)</small></label><input type="date" class="form-control-glass" style="padding-left:1rem;" id="ti-due" value="${addDaysIso(today, 7)}" /></div>
          </div>
          <label class="drop-zone big" id="ti-drop">
            <input type="file" id="ti-file" accept=".csv,.xlsx,.xls" hidden />
            <i class="fa-solid fa-file-excel"></i>
            <strong id="ti-file-label">Drop your Excel / CSV here or click to choose</strong>
            <small>Columns: ${TASK_IMPORT_COLUMNS.join(', ')}. Only Title is required. Checklist items are separated by “;”. Dates: YYYY-MM-DD or DD/MM/YYYY.</small>
          </label>
          <div class="d-flex justify-content-between align-items-center mt-2 flex-wrap gap-2">
            <button class="btn-sm-ghost" id="ti-template" type="button"><i class="fa-solid fa-download"></i> Download template</button>
            <span class="text-secondary" style="font-size:0.78rem;">Batch codes: ${(TASK_CTX.batches || []).map((b) => escapeHtml(b.batch_code || b.batch_name)).join(', ') || 'none yet'}</span>
          </div>
        </div>

        <div id="ti-step-2" style="display:none;">
          <div class="import-summary" id="ti-summary"></div>
          <div class="tm-table-wrap" style="max-height:380px;overflow:auto;">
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
  document.getElementById('ti-template').addEventListener('click', () => downloadTextFile('tasks-import-template.csv', '\uFEFF' + toCsv(taskTemplateRows())));

  const userByEmail = {};
  (TASK_CTX.users || []).forEach((u) => (userByEmail[String(u.user_email || '').toLowerCase()] = u));
  const findBatch = (code) => {
    const c = String(code || '').trim().toLowerCase();
    if (!c) return null;
    return (TASK_CTX.batches || []).find((b) => String(b.batch_code || '').toLowerCase() === c || String(b.batch_name || '').toLowerCase() === c) || null;
  };
  const batchUsers = (batchId) => (TASK_CTX.members || []).filter((m) => m.batch_id === batchId && m.user_id && (m.status || 'Active') === 'Active')
    .map((m) => ({ user_id: m.user_id, user_name: fullName(m) }));

  const resolve = (raw) => {
    const def = document.getElementById('ti-default').value;
    const defDue = document.getElementById('ti-due').value || null;
    return raw.map((r, i) => {
      const rec = {
        row: i + 2,
        title: pickCol(r, 'Title', 'Task', 'Task Name', 'Summary'),
        description: pickCol(r, 'Description', 'Details') || null,
        email: pickCol(r, 'Assign To Email', 'Assignee Email', 'Email', 'Assign To', 'Assignee').toLowerCase(),
        batchCode: pickCol(r, 'Batch Code', 'Batch'),
        type: pickCol(r, 'Type', 'Task Type', 'Issue Type') || 'Task',
        priority: pickCol(r, 'Priority') || 'Medium',
        start: normalizeDateInput(pickCol(r, 'Start Date', 'Start')) || officeTodayStr(),
        due: normalizeDateInput(pickCol(r, 'Due Date', 'Due', 'Deadline', 'End Date')) || defDue,
        est: Number(pickCol(r, 'Estimated Hours', 'Estimate', 'Hours', 'Est Hours')) || null,
        checklist: pickCol(r, 'Checklist', 'Sub-tasks', 'Subtasks').split(/[;\n]/).map((s) => s.trim()).filter(Boolean),
        assignees: [], batch: null, state: 'ok', note: '',
      };
      if (!rec.title && !rec.email && !rec.batchCode) return null;
      rec.type = TASK_TYPES.find((t) => t.toLowerCase() === rec.type.toLowerCase()) || 'Task';
      rec.priority = ['Low', 'Medium', 'High', 'Urgent'].find((p) => p.toLowerCase() === rec.priority.toLowerCase()) || 'Medium';
      if (!rec.title) { rec.state = 'error'; rec.note = 'Title missing'; return rec; }
      if (rec.batchCode) {
        rec.batch = findBatch(rec.batchCode);
        if (!rec.batch) { rec.state = 'error'; rec.note = `Unknown batch “${rec.batchCode}”`; return rec; }
      }
      if (rec.email) {
        const u = userByEmail[rec.email];
        if (!u) { rec.state = 'error'; rec.note = `No active user ${rec.email}`; return rec; }
        rec.assignees = [{ user_id: u.user_id, user_name: u.user_name }];
      } else if (rec.batch) {
        rec.assignees = batchUsers(rec.batch.batch_id);
        if (!rec.assignees.length) { rec.state = 'error'; rec.note = 'Batch has no active students'; return rec; }
      } else if (def.startsWith('batch:')) {
        rec.batch = (TASK_CTX.batches || []).find((b) => b.batch_id === def.slice(6));
        rec.assignees = batchUsers(rec.batch.batch_id);
      } else if (def.startsWith('user:')) {
        const u = (TASK_CTX.users || []).find((x) => x.user_id === def.slice(5));
        rec.assignees = u ? [{ user_id: u.user_id, user_name: u.user_name }] : [];
      }
      if (!rec.assignees.length) { rec.state = 'error'; rec.note = 'No email or batch — pick a default above'; return rec; }
      if (!rec.due) { rec.state = 'error'; rec.note = 'Due date missing'; return rec; }
      if (rec.start && rec.due < rec.start) { rec.state = 'error'; rec.note = 'Due date is before start'; return rec; }
      return rec;
    }).filter(Boolean);
  };

  let raw = [];
  const draw = () => {
    rows = resolve(raw);
    const ok = rows.filter((r) => r.state === 'ok');
    const taskCount = ok.reduce((s, r) => s + r.assignees.length, 0);
    const people = new Set(ok.flatMap((r) => r.assignees.map((a) => a.user_id))).size;
    document.getElementById('ti-summary').innerHTML = `
      <div class="imp-pill ok"><strong>${ok.length}</strong> rows ready → <strong>${taskCount}</strong> tasks for ${people} people</div>
      <div class="imp-pill bad"><strong>${rows.length - ok.length}</strong> rows with problems (skipped)</div>`;
    document.getElementById('ti-preview').innerHTML = rows.map((r) => `
      <tr class="imp-${r.state}">
        <td>${r.row}</td>
        <td><strong>${escapeHtml(r.title || '—')}</strong>${r.checklist.length ? `<div class="text-secondary" style="font-size:0.74rem;">${r.checklist.length} checklist items</div>` : ''}</td>
        <td>${r.batch ? `<span class="chip-mini batch-chip">${escapeHtml(r.batch.batch_code || r.batch.batch_name)}</span> ` : ''}${r.assignees.length > 1 ? `${r.assignees.length} students` : escapeHtml(r.assignees[0]?.user_name || '—')}</td>
        <td>${escapeHtml(r.type)} · ${escapeHtml(r.priority)}</td>
        <td class="text-nowrap">${r.start ? fmtDate(r.start) : '—'} → ${r.due ? fmtDate(r.due) : '—'}</td>
        <td>${r.est ? r.est + 'h' : '—'}</td>
        <td>${r.state === 'ok' ? '<span class="badge-soft success">Ready</span>' : r.state === 'done' ? '<span class="badge-soft success"><i class="fa-solid fa-check"></i> Created</span>' : `<span class="badge-soft danger">${escapeHtml(r.note)}</span>`}</td>
      </tr>`).join('');
    document.getElementById('ti-run').disabled = !ok.length;
  };
  document.getElementById('ti-default').addEventListener('change', () => raw.length && draw());
  document.getElementById('ti-due').addEventListener('change', () => raw.length && draw());

  const handleFile = async (file) => {
    const label = document.getElementById('ti-file-label');
    label.textContent = `Reading ${file.name}…`;
    try {
      raw = await readSpreadsheetFile(file);
      if (!raw.length) throw new Error('No rows found. The first row must be the column headings (Title, Due Date, …).');
      label.textContent = file.name;
      setStep(2);
      draw();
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
    for (const r of ok) {
      const groupId = newGroupId();
      const memberBatch = (uid) => (TASK_CTX.members || []).find((m) => m.user_id === uid)?.batch_id || null;
      const taskRows = r.assignees.map((a) => ({
        title: r.title, description: r.description, assigned_to: a.user_id, assigned_by: profile.user_id, owner_id: profile.user_id,
        priority: r.priority, task_type: r.type, start_date: r.start, due_date: r.due, estimated_hours: r.est,
        status: 'Pending', progress: 0, group_id: groupId, batch_id: r.batch ? r.batch.batch_id : memberBatch(a.user_id), import_source: 'excel',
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
    await logActivity(profile.user_id, `Imported ${created} tasks from Excel`);
    setStep(3);
    document.getElementById('ti-step-3').innerHTML = `
      <div class="import-done">
        <div class="done-badge"><i class="fa-solid fa-check"></i></div>
        <h3>${created} task${created === 1 ? '' : 's'} created</h3>
        <p>${Object.keys(perUser).length} people were notified.${failed.length ? ` ${failed.length} row(s) failed.` : ''}</p>
        ${failed.length ? `<div class="tm-table-wrap mt-3" style="text-align:left;"><table class="tm-table"><thead><tr><th>Row</th><th>Task</th><th>Problem</th></tr></thead><tbody>${failed.map((r) => `<tr><td>${r.row}</td><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.note)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>`;
    loadTasks(profile, TASK_CTX.canManage);
  });
}
