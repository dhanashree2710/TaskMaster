// ===========================================
// QR attendance
// Manager/Admin opens a session → a QR code is shown that changes every
// 20 seconds (so a photo forwarded on WhatsApp stops working quickly).
// Students/employees scan it with the in-app scanner or their phone camera
// (the QR is a link that opens the app) — or type the 6-digit code.
// ===========================================
const QR_ROTATE_SECONDS = 20;
let QR_PRESENTER = null; // { session, timers, qr }
let QR_SCANNER = null;   // Html5Qrcode instance

function qrAppBaseUrl() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}
function qrLinkFor(sessionId, token) {
  return `${qrAppBaseUrl()}dashboard.html?qr=${sessionId}.${token}`;
}
function newQrToken() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}
// Accepts a full link, "sessionId.token", or "TMQR:sessionId.token"
function parseQrPayload(text) {
  const raw = String(text || '').trim();
  let v = raw;
  if (/^https?:\/\//i.test(raw)) {
    try { v = new URL(raw).searchParams.get('qr') || ''; } catch (_) { v = ''; }
  }
  v = v.replace(/^TMQR:/i, '');
  const m = v.match(/^([0-9a-f-]{36})\.(\d{6})$/i);
  return m ? { sessionId: m[1], token: m[2] } : null;
}

// =================== Manager: present QR ===================
<<<<<<< HEAD
async function openQrPresenter(profile, opts = {}) {
=======
<<<<<<< HEAD
async function openQrPresenter(profile, opts = {}) {
=======
async function openQrPresenter(profile) {
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
  const batches = await fetchBatches();
  const today = officeTodayStr();

  // Resume a still-running session I started today.
  const { data: running } = await sb.from('attendance_qr_sessions').select('*')
    .eq('created_by', profile.user_id).eq('is_active', true).eq('session_date', today)
    .order('created_at', { ascending: false }).limit(1);
  const live = (running || []).find((s) => !s.expires_at || new Date(s.expires_at) > new Date());

  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show qr-backdrop" id="modal-qr-present">
      <div class="tm-modal wide qr-present">
        <div class="tm-modal-head">
          <div><h3><i class="fa-solid fa-qrcode"></i> QR attendance</h3><p class="mb-0" style="font-size:0.82rem;">Show this on a projector, TV or your phone. People scan it to check in.</p></div>
          <button class="tm-modal-close" id="qrp-close">&times;</button>
        </div>
        <div id="qrp-body"></div>
      </div>
    </div>`;
  document.getElementById('qrp-close').addEventListener('click', () => closeQrPresenter(false));
  document.getElementById('modal-qr-present').addEventListener('click', (e) => { if (e.target.id === 'modal-qr-present') e.stopPropagation(); });

  if (live) return runQrSession(live);

  document.getElementById('qrp-body').innerHTML = `
    <div class="field"><label>Session name</label><input class="form-control-glass" style="padding-left:1rem;" id="qrp-title" value="Attendance · ${fmtDate(today)}" /></div>
    <div class="field-row">
      <div class="field"><label>What does scanning do?</label>
        <select class="form-control-glass" id="qrp-mode">
          <option value="auto">Check in — or check out if already in</option>
          <option value="in">Check in only</option>
          <option value="out">Check out only</option>
        </select></div>
      <div class="field"><label>Who can scan</label>
        <select class="form-control-glass" id="qrp-aud">
          <option value="Everyone">Everyone</option><option value="Employees">Employees only</option><option value="Interns">Interns only</option>
          ${batches.length ? '<option value="Batch">One batch</option>' : ''}
        </select></div>
    </div>
    <div class="field-row">
      <div class="field" id="qrp-batch-wrap" style="display:none;"><label>Batch</label>
        <select class="form-control-glass" id="qrp-batch">${batches.map((b) => `<option value="${b.batch_id}">${escapeHtml(b.batch_name)}</option>`).join('')}</select></div>
      <div class="field"><label>Keep open for</label>
        <select class="form-control-glass" id="qrp-dur">
          <option value="15">15 minutes</option><option value="30" selected>30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option><option value="0">Until I close it</option>
        </select></div>
    </div>
    <div class="qr-hint"><i class="fa-solid fa-shield-halved"></i> The code changes every ${QR_ROTATE_SECONDS} seconds, so a forwarded photo of it stops working almost immediately.</div>
    <div class="tm-modal-actions">
      <button class="btn-sm-ghost" id="qrp-cancel">Cancel</button>
      <button class="btn-gradient" id="qrp-start"><i class="fa-solid fa-play"></i> Start session</button>
    </div>`;
  const aud = document.getElementById('qrp-aud');
<<<<<<< HEAD
=======
<<<<<<< HEAD
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
  if (opts.batchId && batches.find((b) => b.batch_id === opts.batchId)) {
    aud.value = 'Batch';
    document.getElementById('qrp-batch-wrap').style.display = '';
    document.getElementById('qrp-batch').value = opts.batchId;
    const bn = batches.find((b) => b.batch_id === opts.batchId).batch_name;
    document.getElementById('qrp-title').value = `${bn} · ${fmtDate(today)}`;
  }
<<<<<<< HEAD
=======
=======
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
  aud.addEventListener('change', () => (document.getElementById('qrp-batch-wrap').style.display = aud.value === 'Batch' ? '' : 'none'));
  document.getElementById('qrp-cancel').addEventListener('click', () => closeQrPresenter(false));
  document.getElementById('qrp-start').addEventListener('click', async () => {
    const mins = Number(document.getElementById('qrp-dur').value);
    const token = newQrToken();
    const row = {
      title: document.getElementById('qrp-title').value.trim() || 'Attendance',
      mode: document.getElementById('qrp-mode').value,
      audience: aud.value,
      batch_id: aud.value === 'Batch' ? document.getElementById('qrp-batch').value : null,
      session_date: today,
      token,
      previous_token: null,
      token_expires_at: new Date(Date.now() + QR_ROTATE_SECONDS * 1000).toISOString(),
      expires_at: mins ? new Date(Date.now() + mins * 60000).toISOString() : null,
      is_active: true,
      created_by: profile.user_id,
    };
    const { data, error } = await sb.from('attendance_qr_sessions').insert(row).select().single();
    if (error) {
      const msg = /attendance_qr_sessions/.test(error.message || '') ? 'QR attendance needs the SQL patch (supabase/patch_batches_assignments_qr.sql).' : error.message;
      return showToast(msg, 'error');
    }
    await logActivity(profile.user_id, `Started QR attendance "${row.title}"`);
    runQrSession(data);
  });
}

async function runQrSession(session) {
  const body = document.getElementById('qrp-body');
  const audLabel = session.audience === 'Batch'
    ? ((await fetchBatches()).find((b) => b.batch_id === session.batch_id)?.batch_name || 'Batch')
    : session.audience;
  const modeLabel = { auto: 'Check in / out', in: 'Check in', out: 'Check out' }[session.mode] || 'Check in';

  body.innerHTML = `
    <div class="qr-stage">
      <div class="qr-left">
        <div class="qr-frame" id="qrp-frame">
          <div class="qr-canvas" id="qrp-qr"></div>
        </div>
        <div class="qr-timer-bar"><span id="qrp-ring"></span></div>
        <div class="qr-code-text">Code <strong id="qrp-code">${session.token.slice(0, 3)} ${session.token.slice(3)}</strong></div>
        <div class="qr-sub" id="qrp-refresh">Refreshes in ${QR_ROTATE_SECONDS}s</div>
      </div>
      <div class="qr-right">
        <div class="qr-session-title">${escapeHtml(session.title || 'Attendance')}</div>
        <div class="qr-tags"><span class="chip-mini"><i class="fa-solid fa-arrows-rotate"></i> ${modeLabel}</span><span class="chip-mini"><i class="fa-solid fa-users"></i> ${escapeHtml(audLabel)}</span>
          <span class="chip-mini" id="qrp-expiry"><i class="fa-regular fa-clock"></i> ${session.expires_at ? 'Until ' + fmtDateTime(session.expires_at) : 'Open'}</span></div>
        <div class="qr-counter"><strong id="qrp-count">0</strong><span>scanned so far</span></div>
        <div class="qr-feed" id="qrp-feed"><p class="text-secondary mb-0">Waiting for the first scan…</p></div>
      </div>
    </div>
    <div class="tm-modal-actions">
      <button class="btn-sm-ghost me-auto" id="qrp-full"><i class="fa-solid fa-expand"></i> Full screen</button>
      <button class="btn-sm-ghost" id="qrp-hide">Hide (keep running)</button>
      <button class="btn-sm-gradient danger" id="qrp-end"><i class="fa-solid fa-stop"></i> End session</button>
    </div>`;

  QR_PRESENTER = { session, timers: [], qr: null, rotateAt: Date.now() + QR_ROTATE_SECONDS * 1000, seen: new Set() };
  await drawQr(session.session_id, session.token);

  const rotate = async () => {
    const s = QR_PRESENTER?.session;
    if (!s) return;
    if (s.expires_at && new Date(s.expires_at) <= new Date()) {
      showToast('QR session ended (time limit reached).', 'success');
      return closeQrPresenter(true);
    }
    const token = newQrToken();
    const patch = { previous_token: s.token, token, token_expires_at: new Date(Date.now() + QR_ROTATE_SECONDS * 1000).toISOString() };
    const { error } = await sb.from('attendance_qr_sessions').update(patch).eq('session_id', s.session_id);
    if (error) return console.warn('QR rotate failed', error);
    Object.assign(s, patch);
    QR_PRESENTER.rotateAt = Date.now() + QR_ROTATE_SECONDS * 1000;
    const code = document.getElementById('qrp-code');
    if (code) code.textContent = `${token.slice(0, 3)} ${token.slice(3)}`;
    drawQr(s.session_id, token);
  };
  const tick = () => {
    const left = Math.max(0, Math.ceil((QR_PRESENTER.rotateAt - Date.now()) / 1000));
    const el = document.getElementById('qrp-refresh');
    const ring = document.getElementById('qrp-ring');
    if (!el) return;
    el.textContent = `Refreshes in ${left}s`;
    if (ring) ring.style.width = `${(left / QR_ROTATE_SECONDS) * 100}%`;
    if (left <= 0) { QR_PRESENTER.rotateAt = Date.now() + QR_ROTATE_SECONDS * 1000; rotate(); }
  };
  const poll = async () => {
    const s = QR_PRESENTER?.session;
    if (!s) return;
    let { data, error } = await sb.from('attendance').select('attendance_id, user_id, check_in, check_out, status, person:users!attendance_user_id_fkey(user_name, role)')
      .eq('qr_session_id', s.session_id).order('check_in', { ascending: false });
    if (error) return;
    data = data || [];
    const c = document.getElementById('qrp-count');
    if (c) c.textContent = data.length;
    const feed = document.getElementById('qrp-feed');
    if (feed && data.length) {
      feed.innerHTML = data.slice(0, 30).map((a) => {
        const isNew = !QR_PRESENTER.seen.has(a.attendance_id + (a.check_out || ''));
        QR_PRESENTER.seen.add(a.attendance_id + (a.check_out || ''));
        return `<div class="qr-feed-row ${isNew ? 'new' : ''}">${avatarHtml(a.person?.user_name, null, 30)}
          <div><strong>${escapeHtml(a.person?.user_name || 'Someone')}</strong><small>${escapeHtml(a.person?.role || '')} · ${a.check_out ? 'out ' + fmtDateTime(a.check_out) : 'in ' + fmtDateTime(a.check_in)}</small></div>
          <span class="badge-soft ${statusBadgeClass(a.status)}">${escapeHtml(a.status || '')}</span></div>`;
      }).join('');
    }
  };
  tick();
  poll();
  QR_PRESENTER.timers.push(setInterval(tick, 500), setInterval(poll, 4000));

  document.getElementById('qrp-end').addEventListener('click', () => { if (confirm('End this QR session? The code will stop working.')) closeQrPresenter(true); });
  document.getElementById('qrp-hide').addEventListener('click', () => {
    closeQrPresenter(false);
    showToast('Session still running. Tap "Show attendance QR" to bring it back.', 'success');
  });
  document.getElementById('qrp-full').addEventListener('click', () => {
    const el = document.querySelector('#modal-qr-present .tm-modal');
    el.classList.toggle('is-full');
    if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {});
    else if (document.exitFullscreen && document.fullscreenElement) document.exitFullscreen();
  });
}

async function drawQr(sessionId, token) {
  const box = document.getElementById('qrp-qr');
  if (!box) return;
  const link = qrLinkFor(sessionId, token);
  try {
    await loadScriptOnce(CDN_LIBS.qrcode, 'QRCode');
    box.innerHTML = '';
    // eslint-disable-next-line no-new
    new QRCode(box, { text: link, width: 320, height: 320, colorDark: '#0f1029', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
    box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  } catch (e) {
    box.innerHTML = `<div class="qr-fallback"><i class="fa-solid fa-wifi"></i><p>QR library could not load. People can still type the code below.</p></div>`;
  }
}

async function closeQrPresenter(endSession) {
  if (QR_PRESENTER) {
    QR_PRESENTER.timers.forEach(clearInterval);
    if (endSession) {
      await sb.from('attendance_qr_sessions').update({ is_active: false }).eq('session_id', QR_PRESENTER.session.session_id);
      const p = getStoredUser();
      if (p) logActivity(p.user_id, `Ended QR attendance "${QR_PRESENTER.session.title}"`);
    }
  }
  QR_PRESENTER = null;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  document.getElementById('modal-qr-present')?.remove();
  const p = getStoredUser();
  if (p && typeof loadAttendance === 'function') loadAttendance(p, isManagerRole(p));
}

// =================== Student / employee: scan ===================
function openQrScanner(profile) {
  document.getElementById('modal-root').innerHTML = `
    <div class="tm-modal-backdrop show qr-backdrop" id="modal-qr-scan">
      <div class="tm-modal qr-scan">
        <div class="tm-modal-head">
          <div><h3><i class="fa-solid fa-camera"></i> Scan attendance QR</h3><p class="mb-0" style="font-size:0.82rem;">Point your camera at the code shown by your mentor or manager.</p></div>
          <button class="tm-modal-close" id="qrs-close">&times;</button>
        </div>
        <div id="qrs-body">
          <div class="scan-view">
            <div id="qrs-reader"></div>
            <div class="scan-overlay"><span></span></div>
            <div class="scan-status" id="qrs-status"><span class="spinner-border spinner-border-sm"></span> Starting camera…</div>
          </div>
          <div class="scan-or"><span>or type the 6-digit code</span></div>
          <form class="code-entry" id="qrs-code-form">
            <input id="qrs-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" />
            <button class="btn-gradient" type="submit"><i class="fa-solid fa-check"></i> Mark</button>
          </form>
        </div>
      </div>
    </div>`;
  document.getElementById('qrs-close').addEventListener('click', closeQrScanner);
  document.getElementById('qrs-code-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('qrs-code').value.replace(/\D/g, '');
    if (code.length !== 6) return showToast('Enter the 6-digit code shown on the screen.', 'error');
    const { data } = await sb.from('attendance_qr_sessions').select('session_id, token, previous_token')
      .eq('is_active', true).eq('session_date', officeTodayStr()).or(`token.eq.${code},previous_token.eq.${code}`).limit(1);
    if (!data || !data.length) return showToast('That code is wrong or has expired. Check the screen and try again.', 'error');
    await stopQrCamera();
    processQrAttendance(profile, data[0].session_id, code);
  });
  startQrCamera(profile);
}

async function startQrCamera(profile) {
  const status = document.getElementById('qrs-status');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera. Type the code instead.');
    await loadScriptOnce(CDN_LIBS.qrscanner, 'Html5Qrcode');
    QR_SCANNER = new Html5Qrcode('qrs-reader', { verbose: false });
    let handled = false;
    await QR_SCANNER.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
      async (text) => {
        if (handled) return;
        const parsed = parseQrPayload(text);
        if (!parsed) { if (status) status.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i> That is not a TaskMaster attendance QR.'; return; }
        handled = true;
        if (navigator.vibrate) navigator.vibrate(60);
        await stopQrCamera();
        processQrAttendance(profile, parsed.sessionId, parsed.token);
      },
      () => {}
    );
    if (status) status.innerHTML = '<i class="fa-solid fa-expand"></i> Hold steady inside the frame';
  } catch (err) {
    console.warn(err);
    const msg = /Permission|NotAllowed/i.test(String(err && (err.name || err.message || err)))
      ? 'Camera permission was blocked. Allow camera access in your browser settings, or type the code.'
      : (err.message || 'Could not start the camera. Type the code instead.');
    if (status) status.innerHTML = `<i class="fa-solid fa-video-slash"></i> ${escapeHtml(msg)}`;
    document.querySelector('#modal-qr-scan .scan-view')?.classList.add('no-cam');
  }
}

async function stopQrCamera() {
  if (QR_SCANNER) {
    try { await QR_SCANNER.stop(); } catch (_) {}
    try { QR_SCANNER.clear(); } catch (_) {}
  }
  QR_SCANNER = null;
}

async function closeQrScanner() {
  await stopQrCamera();
  document.getElementById('modal-qr-scan')?.remove();
}

function showScanResult(ok, title, detail, extraHtml = '') {
  let body = document.getElementById('qrs-body');
  if (!body) {
    // Arrived from a phone-camera link: open the scanner shell first.
    document.getElementById('modal-root').innerHTML = `
      <div class="tm-modal-backdrop show qr-backdrop" id="modal-qr-scan"><div class="tm-modal qr-scan">
        <div class="tm-modal-head"><h3><i class="fa-solid fa-qrcode"></i> QR attendance</h3><button class="tm-modal-close" id="qrs-close">&times;</button></div>
        <div id="qrs-body"></div></div></div>`;
    document.getElementById('qrs-close').addEventListener('click', closeQrScanner);
    body = document.getElementById('qrs-body');
  }
  body.innerHTML = `
    <div class="scan-result ${ok ? 'ok' : 'bad'}">
      <div class="sr-icon"><i class="fa-solid ${ok ? 'fa-check' : 'fa-xmark'}"></i></div>
      <h3>${escapeHtml(title)}</h3>
      <p>${detail}</p>
      ${extraHtml}
      <div class="d-flex gap-2 justify-content-center mt-3 flex-wrap">
        ${ok ? '' : '<button class="btn-sm-ghost" id="sr-retry"><i class="fa-solid fa-rotate"></i> Scan again</button>'}
        <button class="btn-gradient" id="sr-done">Done</button>
      </div>
    </div>`;
  document.getElementById('sr-done').addEventListener('click', closeQrScanner);
  document.getElementById('sr-retry')?.addEventListener('click', () => openQrScanner(getStoredUser()));
  if (ok && typeof launchConfetti === 'function') launchConfetti();
}

function getGpsQuick() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    const t = setTimeout(() => resolve(null), 3500);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(t); resolve(`${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)} (±${Math.round(p.coords.accuracy)}m)`); },
      () => { clearTimeout(t); resolve(null); },
      { enableHighAccuracy: true, timeout: 3000, maximumAge: 60000 }
    );
  });
}

async function processQrAttendance(profile, sessionId, token) {
  const body = document.getElementById('qrs-body');
  if (body) body.innerHTML = '<div class="scan-result"><div class="spinner-border"></div><p class="mt-3">Marking your attendance…</p></div>';

  const today = officeTodayStr();
  const { data: s, error } = await sb.from('attendance_qr_sessions').select('*').eq('session_id', sessionId).maybeSingle();
  if (error || !s) return showScanResult(false, 'QR not recognised', 'This code is not from an active attendance session.');
  if (!s.is_active) return showScanResult(false, 'Session closed', 'This attendance session has been closed by your manager.');
  if (s.expires_at && new Date(s.expires_at) <= new Date()) return showScanResult(false, 'Session expired', 'This QR session has timed out. Ask for a new code.');
  if (s.session_date && s.session_date !== today) return showScanResult(false, 'Old QR code', 'This code was for a different day.');
  if (token !== s.token && token !== s.previous_token) return showScanResult(false, 'Code expired', 'The QR changes every few seconds. Scan the code on the screen right now.');

  // Audience
  const isIntern = profile.role === 'Intern';
  if (s.audience === 'Interns' && !isIntern) return showScanResult(false, 'Not for you', 'This session is for interns only.');
  if (s.audience === 'Employees' && isIntern) return showScanResult(false, 'Not for you', 'This session is for employees only.');
  if (s.audience === 'Batch') {
    const me = await fetchMyInternRow(profile.user_id);
    if (!me || me.batch_id !== s.batch_id) return showScanResult(false, 'Different batch', 'This QR is for another batch. Check with your mentor.');
  }

  const { data: rows } = await sb.from('attendance').select('*').eq('user_id', profile.user_id).eq('attendance_date', today).limit(1);
  const mine = (rows || [])[0] || null;
  const gps = await getGpsQuick();
  const now = new Date();
  const wantOut = s.mode === 'out' || (s.mode === 'auto' && mine && mine.check_in && !mine.check_out);

  const bumpScans = () => sb.from('attendance_qr_sessions').update({ scans: (Number(s.scans) || 0) + 1 }).eq('session_id', s.session_id);
  const refresh = () => typeof loadAttendance === 'function' && loadAttendance(profile, isManagerRole(profile));

  if (!wantOut) {
    if (mine) {
      return showScanResult(true, 'Already checked in', `You checked in at <strong>${fmtDateTime(mine.check_in)}</strong>${mine.check_out ? ` and out at <strong>${fmtDateTime(mine.check_out)}</strong>` : ''}.`);
    }
    const late = typeof isLateNow === 'function' ? isLateNow() : false;
    const row = {
      user_id: profile.user_id,
      attendance_date: today,
      check_in: now.toISOString(),
      status: late ? 'Late' : 'Present',
      device: navigator.userAgent.slice(0, 60),
      gps_location: gps,
      marked_via: 'QR',
      qr_session_id: s.session_id,
      remarks: `QR: ${s.title || 'session'}`,
    };
    let res = await sb.from('attendance').insert(row);
    if (res.error && /marked_via|qr_session_id/.test(res.error.message || '')) {
      const { marked_via, qr_session_id, ...rest } = row;
      res = await sb.from('attendance').insert(rest);
    }
    if (res.error) return showScanResult(false, 'Could not mark attendance', escapeHtml(res.error.message));
    bumpScans();
    logActivity(profile.user_id, `Checked in by QR (${s.title || 'session'})`);
    refresh();
    return showScanResult(true, late ? 'Checked in — Late' : 'You are checked in!',
      `${fmtDateTime(now.toISOString())} · ${escapeHtml(s.title || 'Attendance')}`,
      late ? '<p class="text-secondary" style="font-size:0.82rem;">Check-ins after 11:00 AM are marked Late.</p>' : '');
  }

  // ----- check out -----
  if (!mine) return showScanResult(false, 'Not checked in yet', 'This QR is for check-out, but you have no check-in today.');
  if (mine.check_out) return showScanResult(true, 'Already checked out', `You checked out at <strong>${fmtDateTime(mine.check_out)}</strong>.`);

  // Same rule as the Check out button: today's daily report must be submitted first.
  const { data: report } = await sb.from('daily_reports').select('report_id, status').eq('user_id', profile.user_id).eq('report_date', today).maybeSingle();
  const submitted = report && (!report.status || report.status === 'Submitted' || report.status === 'Reviewed');
  if (!submitted) {
    showScanResult(false, 'Daily report needed', 'Submit today’s work report, then scan again to check out.',
      '<button class="btn-sm-ghost mt-2" id="sr-report"><i class="fa-solid fa-file-pen"></i> Write report now</button>');
    document.getElementById('sr-report')?.addEventListener('click', () => { closeQrScanner(); if (typeof openReportModal === 'function') openReportModal(profile); });
    return;
  }
  const hours = Math.max(0, (now - new Date(mine.check_in)) / 3600000).toFixed(2);
  let patch = { check_out: now.toISOString(), working_hours: hours, status: hours < 4 ? 'Half Day' : mine.status, marked_via: 'QR', qr_session_id: s.session_id };
  let res = await sb.from('attendance').update(patch).eq('attendance_id', mine.attendance_id);
  if (res.error && /marked_via|qr_session_id/.test(res.error.message || '')) {
    const { marked_via, qr_session_id, ...rest } = patch;
    res = await sb.from('attendance').update(rest).eq('attendance_id', mine.attendance_id);
  }
  if (res.error) return showScanResult(false, 'Could not check out', escapeHtml(res.error.message));
  bumpScans();
  logActivity(profile.user_id, `Checked out by QR (${s.title || 'session'})`);
  refresh();
  return showScanResult(true, 'Checked out. See you tomorrow!', `${hours} hours today · out at ${fmtDateTime(now.toISOString())}`);
}

// Phone-camera flow: the QR is a link like dashboard.html?qr=<session>.<token>.
// auth.js keeps it through the login page; dashboard.js calls this after load.
function handlePendingQrLink(profile) {
  const params = new URLSearchParams(location.search);
  let payload = params.get('qr');
  if (!payload) {
    try { payload = localStorage.getItem('pending_qr'); } catch (_) {}
  }
  try { localStorage.removeItem('pending_qr'); } catch (_) {}
  if (!payload) return;
  if (params.get('qr') && history.replaceState) history.replaceState(null, '', location.pathname + location.hash);
  const parsed = parseQrPayload(`TMQR:${payload}`);
  if (!parsed) return showToast('That attendance link is not valid.', 'error');
  if (typeof navigateTo === 'function') navigateTo('page-attendance');
  processQrAttendance(profile, parsed.sessionId, parsed.token);
}
