// ===========================================
// "Download the app" — installable PWA support
// Registers the service worker, captures the browser's install prompt,
// and shows a Get-the-app dialog with steps for Android, iPhone and desktop.
// ===========================================
let PWA_PROMPT = null;

const PWA = {
  isStandalone: () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true,
  isIOS: () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  isAndroid: () => /android/i.test(navigator.userAgent),
  isMobile: () => /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent),
};

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker not registered', e));
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  PWA_PROMPT = e;
  document.documentElement.classList.add('can-install');
  maybeShowInstallBanner();
});

window.addEventListener('appinstalled', () => {
  PWA_PROMPT = null;
  document.documentElement.classList.remove('can-install');
  document.getElementById('install-banner')?.remove();
  document.getElementById('modal-install')?.remove();
  if (typeof showToast === 'function') showToast('TaskMaster is installed. Open it from your home screen.', 'success');
});

async function triggerInstall() {
  if (!PWA_PROMPT) return false;
  PWA_PROMPT.prompt();
  const { outcome } = await PWA_PROMPT.userChoice;
  PWA_PROMPT = null;
  document.documentElement.classList.remove('can-install');
  return outcome === 'accepted';
}

function openInstallDialog() {
  document.getElementById('modal-install')?.remove();
  const installed = PWA.isStandalone();
  const ios = PWA.isIOS();
  const android = PWA.isAndroid();
  const steps = ios
    ? [
        ['fa-solid fa-compass', 'Open this page in <strong>Safari</strong>'],
        ['fa-solid fa-arrow-up-from-bracket', 'Tap the <strong>Share</strong> button at the bottom'],
        ['fa-regular fa-square-plus', 'Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>'],
      ]
    : android
      ? [
          ['fa-brands fa-chrome', 'Open this page in <strong>Chrome</strong>'],
          ['fa-solid fa-ellipsis-vertical', 'Tap the <strong>⋮ menu</strong> at the top right'],
          ['fa-solid fa-mobile-screen-button', 'Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>)'],
        ]
      : [
          ['fa-brands fa-chrome', 'Use <strong>Chrome</strong> or <strong>Edge</strong>'],
          ['fa-solid fa-display', 'Click the <strong>install icon</strong> at the right end of the address bar'],
          ['fa-solid fa-mobile-screen', 'On your phone? Scan the QR to open TaskMaster there'],
        ];

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="tm-modal-backdrop show" id="modal-install" style="z-index:1700;">
      <div class="tm-modal install-modal">
        <button class="tm-modal-close install-close" id="inst-close" aria-label="Close">&times;</button>
        <div class="install-hero">
          <img src="assets/img/icons/icon-192.png" alt="" />
          <div>
            <h3>Get the TaskMaster app</h3>
            <p>Home-screen icon, full-screen view, faster loading and one-tap QR attendance.</p>
          </div>
        </div>
        ${installed ? `<div class="install-done"><i class="fa-solid fa-circle-check"></i> You're already using the installed app.</div>` : `
          ${PWA_PROMPT ? `<button class="btn-gradient w-100 install-cta" id="inst-go"><i class="fa-solid fa-download"></i> Install now — it's free</button>
            <div class="scan-or"><span>or install manually</span></div>` : ''}
          <ol class="install-steps">${steps.map(([icon, text], i) => `<li><span class="n">${i + 1}</span><i class="${icon}"></i><span>${text}</span></li>`).join('')}</ol>
          ${!PWA.isMobile() ? `<div class="install-qr"><div id="inst-qr"></div><p><strong>Open on your phone</strong>Scan with the camera, then install from there.</p></div>` : ''}
        `}
        <div class="install-feats">
          <span><i class="fa-solid fa-bolt"></i> Fast</span><span><i class="fa-solid fa-qrcode"></i> QR check-in</span><span><i class="fa-regular fa-bell"></i> Alerts</span><span><i class="fa-solid fa-shield-halved"></i> No app store</span>
        </div>
      </div>
    </div>`;
  document.body.appendChild(wrap.firstElementChild);
  document.getElementById('inst-close').addEventListener('click', () => document.getElementById('modal-install')?.remove());
  document.getElementById('modal-install').addEventListener('click', (e) => { if (e.target.id === 'modal-install') e.currentTarget.remove(); });
  document.getElementById('inst-go')?.addEventListener('click', async () => {
    const ok = await triggerInstall();
    if (ok) document.getElementById('modal-install')?.remove();
  });
  const qrBox = document.getElementById('inst-qr');
  if (qrBox && typeof loadScriptOnce === 'function') {
    loadScriptOnce(CDN_LIBS.qrcode, 'QRCode').then(() => {
      // eslint-disable-next-line no-new
      new QRCode(qrBox, { text: location.origin + location.pathname.replace(/[^/]*$/, '') + 'index.html', width: 120, height: 120, colorDark: '#0f1029', colorLight: '#ffffff' });
    }).catch(() => qrBox.remove());
  }
}

function maybeShowInstallBanner() {
  if (PWA.isStandalone() || !PWA.isMobile()) return;
  if (!document.querySelector('.app-shell')) return; // dashboard only
  try {
    const until = Number(localStorage.getItem('tm_install_dismissed') || 0);
    if (until > Date.now()) return;
  } catch (_) {}
  if (document.getElementById('install-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'install-banner';
  bar.className = 'install-banner';
  bar.innerHTML = `<img src="assets/img/icons/icon-192.png" alt="" /><div><strong>Install TaskMaster</strong><small>Add it to your home screen</small></div>
    <button class="btn-sm-gradient" data-install-app>Install</button><button class="ib-x" aria-label="Dismiss">&times;</button>`;
  document.body.appendChild(bar);
  bar.querySelector('.ib-x').addEventListener('click', () => {
    bar.remove();
    try { localStorage.setItem('tm_install_dismissed', String(Date.now() + 7 * 86400000)); } catch (_) {}
  });
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-install-app]');
  if (!btn) return;
  e.preventDefault();
  if (PWA_PROMPT && btn.closest('#install-banner')) {
    const ok = await triggerInstall();
    if (ok) document.getElementById('install-banner')?.remove();
    return;
  }
  openInstallDialog();
});

document.addEventListener('DOMContentLoaded', () => {
  if (PWA.isStandalone()) document.documentElement.classList.add('is-standalone');
  // iOS never fires beforeinstallprompt — offer the banner with instructions instead.
  if (PWA.isIOS()) setTimeout(maybeShowInstallBanner, 4000);
});
