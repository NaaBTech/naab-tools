/**
 * NaaB Tools — PWA Install Prompt Module
 * Reveals the Install button only when the browser fires
 * `beforeinstallprompt` (Chromium on HTTPS). Everywhere else —
 * iOS, Firefox, already-installed windows — the button stays hidden
 * and nothing changes. No network calls, no tracking.
 */

export function initPwa() {
  if (window.__naab_pwa_inited) return;
  window.__naab_pwa_inited = true;

  const btn = document.querySelector('[data-action="install"]');
  if (!btn) return;

  // Already running as an installed app: never show the button
  try {
    if (window.matchMedia) {
      if (window.matchMedia('(display-mode: standalone)').matches) return;
      if (window.matchMedia('(display-mode: fullscreen)').matches) return;
      if (window.matchMedia('(display-mode: window-controls-overlay)').matches) return;
    }
    if (navigator.standalone) return; // iOS Safari
  } catch { /* ignore — fall through to prompt capture */ }

  let deferred = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });

  btn.addEventListener('click', async () => {
    if (!deferred) return;
    try {
      deferred.prompt();
      await deferred.userChoice;
    } catch { /* prompt is best-effort */ }
    deferred = null;
    btn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    btn.hidden = true;
  });
}
