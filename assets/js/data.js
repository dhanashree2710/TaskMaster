// ===========================================
// Shared data helpers used across every module
// ===========================================

// ---------- People lookups ----------
async function fetchAllUsers() {
  const { data, error } = await sb.from('users').select('*').order('user_name');
  if (error) throw error;
  return data || [];
}

async function fetchActiveUsers() {
  const { data, error } = await sb.from('users').select('*').eq('status', 'Active').order('user_name');
  if (error) throw error;
  return data || [];
}

async function fetchDepartments() {
  const { data, error } = await sb.from('departments').select('*').order('department_name');
  if (error) throw error;
  return data || [];
}

// ---------- Photo lookups ----------
// The `users` table (used for login/admin/wall/etc.) has no photo_url of
// its own — profile photos live on the employees/interns tables, keyed by
// user_id. This resolves { user_id: photo_url } for a batch of user ids so
// any screen built off `users` can still show a real photo, falling back
// to initials wherever no photo exists (avatarHtml already does that part).
async function fetchUserPhotoMap(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  const map = {};
  if (!ids.length) return map;
  try {
    const { data } = await sb.from('employees').select('user_id, photo_url').in('user_id', ids);
    (data || []).forEach((row) => { if (row.photo_url) map[row.user_id] = row.photo_url; });
  } catch (e) { /* non-critical */ }
  try {
    const { data } = await sb.from('interns').select('user_id, photo_url').in('user_id', ids);
    (data || []).forEach((row) => { if (row.photo_url) map[row.user_id] = row.photo_url; });
  } catch (e) { /* non-critical */ }
  return map;
}

// Sets an existing avatar element's content to a photo if one is given,
// otherwise falls back to initials text — used for chrome elements
// (sidebar/topbar) that already exist in the page markup.
function setAvatarEl(el, name, photoUrl) {
  if (!el) return;
  if (photoUrl) {
    el.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" />`;
  } else {
    el.textContent = getInitials(name);
  }
}

// ---------- Activity log ----------
async function logActivity(userId, activity) {
  try {
    await sb.from('activity_logs').insert({ user_id: userId, activity, device: navigator.userAgent.slice(0, 120) });
  } catch (e) {
    // Non-critical, never block the calling action on a logging failure.
    console.warn('activity log failed', e);
  }
}

// ---------- Notifications ----------
// Creates one notification row per receiver and (best-effort) pings the
// browser Notification API so it can surface on desktop or an installed
// mobile home-screen app.
async function notifyUsers(userIds, title, message, link = '') {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return;
  const rows = ids.map((receiver_id) => ({ title, message, link, receiver_id }));
  const { error } = await sb.from('notifications').insert(rows);
  if (error) console.warn('notifyUsers failed', error);

  // The receiver's open app shows it through realtime (notifications.js);
  // a closed app gets it through Web Push (supabase/functions/send-push).
}

async function notifyAdmins(title, message, link = '') {
  const { data, error } = await sb.from('users').select('user_id').in('role', ['Super Admin', 'Admin']);
  if (error) return;
  await notifyUsers(data.map((u) => u.user_id), title, message, link);
}

async function notifyManagers(title, message, link = '') {
  const { data, error } = await sb
    .from('users')
    .select('user_id')
    .in('role', ['Super Admin', 'Admin', 'Manager']);
  if (error) return;
  await notifyUsers(data.map((u) => u.user_id), title, message, link);
}

// Shows a phone/desktop notification. Android Chrome only allows this through
// the service worker (new Notification() throws there), so use it when present.
async function pushBrowserNotification(title, body, opts = {}) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = {
    body: body || '',
    icon: 'assets/img/icons/icon-192.png',
    badge: 'assets/img/icons/favicon-48.png',
    tag: opts.tag || undefined,
    renotify: !!opts.tag,
    vibrate: [120, 60, 120],
    data: { link: opts.link || '' },
  };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg && reg.showNotification) return await reg.showNotification(title, options);
    const n = new Notification(title, options);
    n.onclick = () => { window.focus(); if (opts.link && typeof navigateTo === 'function') navigateTo(opts.link); n.close(); };
  } catch (e) {
    /* notification blocked by the browser; the in-app bell still has it */
  }
}

// Short two-tone "ding" for new notifications while the app is open.
function playNotifSound() {
  try {
    if (localStorage.getItem('tm_notif_sound') === 'off') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = playNotifSound.ac || (playNotifSound.ac = new AC());
    const t = ac.currentTime;
    [[880, 0], [1320, 0.11]].forEach(([f, d]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.18, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28);
      o.connect(g).connect(ac.destination); o.start(t + d); o.stop(t + d + 0.3);
    });
  } catch (_) {}
}

async function requestNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') {
    return Notification.requestPermission();
  }
  return Notification.permission;
}

// ---------- Small formatting helpers reused by modules ----------
// The office runs on Indian Standard Time, so every timestamp is shown in
// that zone regardless of what timezone the viewer's device is set to.
// Without this, a check-in stored correctly as UTC could render as the
// wrong wall-clock time on a device with a different/misconfigured
// timezone, which is what caused attendance to look like it had the
// "wrong" time even though the stored value was correct.
const OFFICE_TIMEZONE = 'Asia/Kolkata';

// Postgres 'timestamp without time zone' columns (created_at, etc.) come
// back from Supabase with no offset/Z suffix, e.g. "2026-07-23T05:12:00".
// `new Date(...)` then parses that as LOCAL time on the viewer's device
// instead of the UTC time it was actually stored as — on a UTC+5:30 device
// that turns a 10-minute-old row into something that looks 5+ hours old.
// This treats any offset-less timestamp as UTC (how it was written),
// leaving already-tz-aware strings (with Z or +hh:mm) untouched.
function parseDbDate(d) {
  if (!d) return null;
  if (d instanceof Date) return d;
  let s = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?)?$/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    s = `${s.replace(' ', 'T')}Z`;
  }
  return new Date(s);
}

function fmtDate(d) {
  if (!d) return '-';
  const date = parseDbDate(d);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: OFFICE_TIMEZONE });
}

function fmtDateTime(d) {
  if (!d) return '-';
  const date = parseDbDate(d);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: OFFICE_TIMEZONE });
}

// Returns today's date as YYYY-MM-DD in office-local time (not UTC, not
// the device's own timezone) so attendance_date always lines up with the
// office day even for devices near a date boundary.
function officeTodayStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: OFFICE_TIMEZONE });
}

// Returns { hour, minute } for "now" in office-local time.
function officeNowClock() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: OFFICE_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return { hour, minute };
}

function fmtTimeAgo(d) {
  if (!d) return '-';
  const diffMs = Date.now() - parseDbDate(d).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(d);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fullName(personRow) {
  if (!personRow) return '-';
  return [personRow.first_name, personRow.middle_name, personRow.last_name].filter(Boolean).join(' ') || '-';
}

// Renders a round avatar: the person's photo if they have one, initials otherwise.
function avatarHtml(name, photoUrl, sizePx) {
  const size = sizePx ? ` style="width:${sizePx}px;height:${sizePx}px;font-size:${Math.round(sizePx * 0.32)}px;"` : '';
  if (photoUrl) {
    return `<div class="avatar"${size}><img src="${escapeHtml(photoUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" /></div>`;
  }
  return `<div class="avatar"${size}>${getInitials(name)}</div>`;
}

function statusBadgeClass(status) {
  const s = (status || '').toLowerCase();
  if (['active', 'present', 'approved', 'completed', 'success'].includes(s)) return 'success';
  if (['pending', 'in progress', 'half day'].includes(s)) return 'warning';
  if (['inactive', 'absent', 'rejected', 'overdue', 'cancelled'].includes(s)) return 'danger';
  return 'info';
}

// Simple client-side modal helper shared by every module.
function openModal(id) {
  document.getElementById(id)?.classList.add('show');
}
function closeModal(id) {
  document.getElementById(id)?.classList.remove('show');
}
document.addEventListener('click', (e) => {
  const closer = e.target.closest('[data-close-modal]');
  if (closer) closeModal(closer.dataset.closeModal);
  if (e.target.classList && e.target.classList.contains('tm-modal-backdrop')) {
    e.target.classList.remove('show');
  }
});

// ===========================================
// Learning / batches / files helpers
// (used by Assignments, Interns → Batches & bulk import, QR attendance)
// ===========================================
const CDN_LIBS = {
  xlsx: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  qrcode: 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  qrscanner: 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
};

function isManagerRole(profile) {
  return !!(ROLE_LABELS[profile?.role] || {}).canManageTeam;
}

// Load a third-party script only when a feature needs it.
const _scriptPromises = {};
function loadScriptOnce(src, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (_scriptPromises[src]) return _scriptPromises[src];
  _scriptPromises[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve(globalName ? window[globalName] : true);
    s.onerror = () => {
      delete _scriptPromises[src];
      reject(new Error('Could not load a required library. Check your internet connection.'));
    };
    document.head.appendChild(s);
  });
  return _scriptPromises[src];
}

async function fetchBatches() {
  const { data, error } = await sb.from('intern_batches').select('*').order('created_at', { ascending: false });
  if (error) {
    console.warn('intern_batches unavailable (run supabase/patch_batches_assignments_qr.sql)', error);
    return [];
  }
  return data || [];
}

async function fetchMyInternRow(userId) {
  const { data } = await sb.from('interns').select('*').eq('user_id', userId).maybeSingle();
  return data || null;
}

// Upload any file to a public bucket and return { url, name, path }.
async function uploadFileToBucket(bucket, file, folder = 'files') {
  const safe = (file.name || 'file').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80);
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
  const { error } = await sb.storage.from(bucket).upload(path, file, {
    upsert: false,
    contentType: file.type || 'application/octet-stream',
  });
  if (error) throw new Error(error.message || 'Upload failed');
  const { data } = sb.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl, name: file.name, path };
}

// ---------- CSV / Excel ----------
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  // Auto-detect ; or tab separated files (common from Excel in some locales)
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.split(';').length > firstLine.split(',').length) ? ';'
    : (firstLine.split('\t').length > firstLine.split(',').length ? '\t' : ',');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function rowsToObjects(matrix) {
  if (!matrix.length) return [];
  const header = matrix[0].map((h) => String(h || '').trim());
  return matrix.slice(1).map((r) => {
    const o = {};
    header.forEach((h, i) => { if (h) o[h] = r[i] === undefined || r[i] === null ? '' : String(r[i]).trim(); });
    return o;
  });
}

// Reads .csv, .xlsx or .xls into an array of { Header: value } objects (first sheet).
async function readSpreadsheetFile(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    return rowsToObjects(parseCsv(await file.text()));
  }
  if (!/\.(xlsx|xls|xlsm|ods)$/.test(name)) throw new Error('Please upload a .csv, .xlsx or .xls file.');
  const XLSX = await loadScriptOnce(CDN_LIBS.xlsx, 'XLSX');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
  return rowsToObjects(matrix);
}

// Every sheet as a grid of cells: [{ name, rows: [[...], ...] }]. CSV gives one sheet.
async function readSpreadsheetSheets(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    return [{ name: 'Sheet1', rows: parseCsv(await file.text()) }];
  }
  if (!/\.(xlsx|xls|xlsm|ods)$/.test(name)) throw new Error('Please upload a .csv, .xlsx or .xls file.');
  const XLSX = await loadScriptOnce(CDN_LIBS.xlsx, 'XLSX');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  return wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false, dateNF: 'yyyy-mm-dd' }) }));
}

// Case/space/underscore-insensitive column lookup: pickCol(row, 'First Name', 'Firstname')
function normHeader(h) {
  return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
function pickCol(row, ...names) {
  if (!row) return '';
  const keys = Object.keys(row);
  for (const n of names) {
    const want = normHeader(n);
    const k = keys.find((key) => normHeader(key) === want);
    if (k !== undefined && String(row[k]).trim() !== '') return String(row[k]).trim();
  }
  return '';
}

function toCsv(rows) {
  return rows
    .map((r) => r.map((v) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(','))
    .join('\r\n');
}

function downloadTextFile(filename, text, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Accepts 2026-07-01, 01/07/2026, 01-07-2026, 1 Jul 2026 → YYYY-MM-DD (or null)
function normalizeDateInput(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; // Indian DD/MM/YYYY
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function randomPassword(len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join('');
}

// Batches where this user is the mentor (empty if the batches patch isn't installed).
async function fetchMentoredBatches(userId) {
  if (!userId) return [];
  const { data, error } = await sb.from('intern_batches').select('*').eq('mentor_id', userId).order('start_date', { ascending: false });
  return error ? [] : data || [];
}

// Students (role Intern) are only ever Present or Absent — never Late or Half Day.
function isStudentRole(roleOrProfile) {
  const role = typeof roleOrProfile === 'string' ? roleOrProfile : roleOrProfile?.role;
  return role === 'Intern';
}
// What to show for an attendance status; old Late/Half Day rows of students read as Present.
function displayAttendanceStatus(status, role) {
  if (isStudentRole(role) && (status === 'Late' || status === 'Half Day')) return 'Present';
  return status;
}
