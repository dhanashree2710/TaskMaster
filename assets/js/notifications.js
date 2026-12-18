// ===========================================
// Notification center (bell icon) + phone alerts
// ===========================================
let notifChannel = null;

// Web Push (alerts when the app is closed). Paste your VAPID *public* key here
// after following "Phone notifications" in README.md. Empty = in-app + open-app alerts only.
const WEB_PUSH_PUBLIC_KEY = '';

async function initNotifications(profile) {
  renderNotifBell();
  await refreshNotifications(profile);
  subscribeNotifRealtime(profile);

  // Ask for phone/desktop notification permission once, quietly.
  if ('Notification' in window && Notification.permission === 'default') {
    setTimeout(() => requestNotificationPermission().then((p) => p === 'granted' && subscribeWebPush(profile)), 1500);
  } else if ('Notification' in window && Notification.permission === 'granted') {
    subscribeWebPush(profile);
  }
  // Clicking a system notification while the app is open: go to its page.
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'open-link' && e.data.link && typeof navigateTo === 'function') navigateTo(e.data.link);
  });
}

function renderNotifBell() {
  const actions = document.querySelector('.topbar-actions');
  if (!actions || document.getElementById('notif-btn')) return;

  const wrap = document.createElement('div');
  wrap.className = 'notif-wrap';
  wrap.innerHTML = `
    <button class="icon-btn-round" id="notif-btn" title="Notifications">
      <i class="fa-regular fa-bell"></i>
      <span class="notif-dot" id="notif-dot" style="display:none;"></span>
    </button>
    <div class="notif-panel" id="notif-panel">
      <div class="notif-panel-head">
        <strong>Notifications</strong>
        <button class="link-btn" id="notif-mark-all">Mark all read</button>
      </div>
      <div class="notif-list" id="notif-list">
        <div class="notif-empty">You're all caught up.</div>
      </div>
    </div>`;

  const oldBell = Array.from(actions.querySelectorAll('.icon-btn-round')).find((el) =>
    el.querySelector('.fa-bell')
  );
  if (oldBell) {
    actions.replaceChild(wrap, oldBell);
  } else {
    actions.appendChild(wrap);
  }

  document.getElementById('notif-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('notif-panel').classList.toggle('show');
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.notif-wrap')) document.getElementById('notif-panel')?.classList.remove('show');
  });
  document.getElementById('notif-mark-all').addEventListener('click', async () => {
    const profile = getStoredUser();
    if (!profile) return;
    await sb.from('notifications').update({ is_read: true }).eq('receiver_id', profile.user_id).eq('is_read', false);
    refreshNotifications(profile);
  });
}

async function refreshNotifications(profile) {
  if (!profile) return;
  const { data, error } = await sb
    .from('notifications')
    .select('*')
    .eq('receiver_id', profile.user_id)
    .order('created_at', { ascending: false })
    .limit(25);
  if (error) return;

  const unread = (data || []).filter((n) => !n.is_read).length;
  const dot = document.getElementById('notif-dot');
  if (dot) {
    dot.style.display = unread > 0 ? 'grid' : 'none';
    dot.textContent = unread > 9 ? '9+' : unread || '';
  }
  // App-icon badge on installed apps (Android/desktop Chrome, iOS 16.4+).
  try { if (navigator.setAppBadge) unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge(); } catch (_) {}

  const list = document.getElementById('notif-list');
  if (!list) return;
  if (!data || data.length === 0) {
    list.innerHTML = `<div class="notif-empty">You're all caught up.</div>`;
    return;
  }
  list.innerHTML = data
    .map(
      (n) => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.notification_id}" data-link="${escapeHtml(n.link || '')}">
        <div class="notif-item-title">${escapeHtml(n.title || 'Notification')}</div>
        <div class="notif-item-msg">${escapeHtml(n.message || '')}</div>
        <div class="notif-item-time">${fmtTimeAgo(n.created_at)}</div>
      </div>`
    )
    .join('');

  list.querySelectorAll('.notif-item').forEach((item) => {
    item.addEventListener('click', async () => {
      await sb.from('notifications').update({ is_read: true }).eq('notification_id', item.dataset.id);
      const link = item.dataset.link;
      if (link && typeof navigateTo === 'function') navigateTo(link);
      refreshNotifications(profile);
    });
  });
}

function subscribeNotifRealtime(profile) {
  if (!profile || notifChannel) return;
  notifChannel = sb
    .channel('notifications-' + profile.user_id)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `receiver_id=eq.${profile.user_id}` },
      (payload) => {
        const n = payload.new || {};
        refreshNotifications(profile);
        playNotifSound();
        if (navigator.vibrate) navigator.vibrate(80);
        if (document.visibilityState === 'visible') {
          showToast(`${n.title || 'New notification'}${n.message ? ' — ' + n.message.slice(0, 80) : ''}`, 'success');
        } else {
          // App open in the background: system notification (same tag as Web Push, so no duplicate).
          pushBrowserNotification(n.title || 'TaskMaster', n.message || '', { tag: n.notification_id, link: n.link });
        }
      }
    )
    .subscribe();
}

// ---------- Web Push subscription ----------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function subscribeWebPush(profile) {
  try {
    if (!WEB_PUSH_PUBLIC_KEY || !profile?.user_id || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unavailable';
    if (Notification.permission !== 'granted') return 'no-permission';
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(WEB_PUSH_PUBLIC_KEY) });
    const json = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({
      user_id: profile.user_id, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth, user_agent: navigator.userAgent.slice(0, 200),
    }, { onConflict: 'endpoint' });
    if (error) { console.warn('push subscription not saved', error); return 'error'; }
    return 'subscribed';
  } catch (e) {
    console.warn('Web Push subscribe failed', e);
    return 'error';
  }
}

function notificationStatusText() {
  if (!('Notification' in window)) return 'This browser does not support notifications.';
  if (Notification.permission === 'denied') return 'Notifications are blocked. Allow them for this site in your browser settings (lock icon → Notifications).';
  if (Notification.permission === 'default') return 'Notifications are off on this device.';
  return WEB_PUSH_PUBLIC_KEY
    ? 'On — you get alerts on this device even when TaskMaster is closed.'
    : 'On — you get alerts while TaskMaster is open (also in the background). Ask your admin to set up push to get them when the app is closed.';
}
