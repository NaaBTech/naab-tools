/*
 * NaaB Tools — Modern Privacy-First Web Tools Suite
 * Copyright (c) 2026 NaaB Tech <tools@naabtech.ir>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * Additional terms under AGPLv3 Section 7 apply; see LEGAL/COPYRIGHT-POLICY.md
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * NaaB Tools — Core Share Module
 * Web Share API with a privacy-safe fallback menu (copy link + social intents).
 *
 * Always shares the CLEAN canonical page URL (origin + pathname, hash stripped).
 * Tools never write state to location.hash, so Share can never leak tool
 * state or data. All targets are user-initiated outbound navigations
 * (no tracking, no third-party scripts) — same model as the Dork
 * "Open in Google" button.
 */

import { $, toast, copyText } from './utils.js';

const enc = (s) => encodeURIComponent(String(s));

// Canonical share URL: origin + pathname only (hash AND query stripped —
// UTM/future ? params must never leak into Share). Works on https,
// localhost and file://.
export function cleanShareUrl() {
  // Prefer the page's declared canonical URL: it is the true clean form
  // (apex host, trailing slash) even when the visitor arrived via www, a
  // mirror/staging origin, or /encoder/index.html.
  try {
    const link = document.querySelector('link[rel="canonical"]');
    const href = link && link.href;
    if (href) {
      const c = new URL(href);
      if (c.protocol === 'https:' || c.protocol === 'http:') return c.origin + c.pathname;
    }
  } catch { /* fall through to location-derived form */ }
  try {
    const u = new URL(window.location.href);
    if ((u.protocol === 'https:' || u.protocol === 'http:') && u.origin && u.origin !== 'null') {
      // Normalize /tool/index.html (or .htm, any case) to the canonical /tool/ form.
      const path = u.pathname.replace(/\/index\.html?$/i, '/');
      return u.origin + path;
    }
    // file:// (or any non-http scheme): never share the raw local path —
    // it leaks the username and directory structure to the share target.
    // The canonical link above covers shipped pages; without one there is
    // no safe public URL to share.
    return '';
  } catch {
    return '';
  }
}

function intentTargets(url, title) {
  return [
    { id: 'telegram', name: 'Telegram', href: `https://t.me/share/url?url=${enc(url)}&text=${enc(title)}` },
    { id: 'whatsapp', name: 'WhatsApp', href: `https://wa.me/?text=${enc(`${title} ${url}`)}` },
    { id: 'x', name: 'X', href: `https://x.com/intent/post?text=${enc(title)}&url=${enc(url)}` },
    { id: 'linkedin', name: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}` },
    { id: 'email', name: 'Email', href: `mailto:?subject=${enc(title)}&body=${enc(url)}` },
  ];
}

function closeMenu(btn, menu) {
  // Removing the focused menu fires focusout, which calls closeMenu again.
  // Guard the removal so a re-entrant call cannot throw NotFoundError (which
  // would abort the Escape handler before it restores focus to the button).
  if (menu) {
    if (menu.__naabClosing) return;
    menu.__naabClosing = true;
    try { menu.remove(); } catch { /* already detached */ }
  }
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    // Restore the init-time state on native-share-capable browsers: the
    // fallback menu restored aria-haspopup when it opened, but leaving it
    // behind would keep announcing a phantom menu for the whole session.
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        btn.removeAttribute('aria-haspopup');
        btn.removeAttribute('aria-expanded');
      }
    } catch { /* ignore */ }
  }
  if (closeMenu._onDoc) {
    try { document.removeEventListener('click', closeMenu._onDoc, true); } catch { /* ignore */ }
    closeMenu._onDoc = null;
  }
  if (closeMenu._onKey) {
    try { document.removeEventListener('keydown', closeMenu._onKey, true); } catch { /* ignore */ }
    closeMenu._onKey = null;
  }
  if (closeMenu._onViewport) {
    try { window.removeEventListener('resize', closeMenu._onViewport); } catch { /* ignore */ }
    try { document.removeEventListener('scroll', closeMenu._onViewport, true); } catch { /* ignore */ }
    closeMenu._onViewport = null;
  }
}

function openFallbackMenu(btn) {
  closeMenu(btn, document.querySelector('.share-menu'));
  const url = cleanShareUrl();
  const title = document.title || 'NaaB Tools';

  const menu = document.createElement('div');
  menu.className = 'share-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Share options');

  const copyItem = document.createElement('button');
  copyItem.type = 'button';
  copyItem.className = 'share-item';
  copyItem.setAttribute('role', 'menuitem');
  copyItem.textContent = 'Copy link';
  copyItem.addEventListener('click', async () => {
    // cleanShareUrl() is '' when there is no safe public URL (file:// page
    // without a canonical link): copying '' and toasting success would
    // silently clobber the clipboard with nothing.
    if (!url) {
      toast('No shareable link for this page');
      closeMenu(btn, menu);
      try { btn.focus({ preventScroll: true }); } catch { /* best-effort */ }
      return;
    }
    const ok = await copyText(url);
    toast(ok ? 'Share link copied!' : 'Copy failed');
    closeMenu(btn, menu);
    try { btn.focus({ preventScroll: true }); } catch { /* best-effort */ }
  });
  menu.appendChild(copyItem);

  for (const t of (url ? intentTargets(url, title) : [])) {
    const a = document.createElement('a');
    a.className = 'share-item';
    a.setAttribute('role', 'menuitem');
    a.href = t.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = t.name;
    a.addEventListener('click', () => {
      // Defer removal so older WebKit/Safari builds complete anchor navigation
      // before the clicked element is detached from the DOM.
      setTimeout(() => {
        closeMenu(btn, menu);
        try { btn.focus({ preventScroll: true }); } catch { /* best-effort */ }
      }, 0);
    });
    menu.appendChild(a);
  }

  // Anchor under the button (fixed so sticky topbar scrolling cannot detach it).
  // Flips above the button when there is no room below (near-bottom buttons).
  document.body.appendChild(menu);
  try {
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth || 200;
    const h = menu.offsetHeight || 220;
    const below = r.bottom + 8 + h <= window.innerHeight - 8;
    menu.style.top = below ? `${r.bottom + 8}px` : `${Math.max(8, r.top - h - 8)}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
  } catch { /* keep default placement */ }
  // Restore menu semantics: initShare strips aria-haspopup where the
  // native sheet exists, but this fallback can still open after a
  // non-AbortError share rejection — the button must announce its menu.
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'true');

  // Roving focus: Up/Down moves between menu items per ARIA menu pattern.
  menu.addEventListener('keydown', (e) => {
    try {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      const items = Array.from(menu.querySelectorAll('.share-item'));
      if (!items.length) return;
      e.preventDefault();
      const cur = items.indexOf(document.activeElement);
      let next = 0;
      if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % items.length;
      else if (e.key === 'ArrowUp') next = cur < 0 ? items.length - 1 : (cur - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else next = items.length - 1;
      items[next].focus({ preventScroll: true });
    } catch { /* best-effort */ }
  });

  closeMenu._onDoc = (e) => {
    if (!menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) closeMenu(btn, menu);
  };
  closeMenu._onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu(btn, menu);
      try { btn.focus({ preventScroll: true }); } catch { /* best-effort */ }
    }
  };
  // A resize/scroll would detach the anchored menu from the button: close it.
  closeMenu._onViewport = () => closeMenu(btn, menu);
  // Keyboard Tab-out orphans the floating menu (click/Escape are not the
  // only ways out): close when focus leaves both the menu and the button.
  menu.addEventListener('focusout', (e) => {
    try {
      if (!menu.isConnected || menu.__naabClosing) return;
      const to = e.relatedTarget;
      if (!to || (!menu.contains(to) && to !== btn && !btn.contains(to))) closeMenu(btn, menu);
    } catch { /* best-effort */ }
  });
  try {
    document.addEventListener('click', closeMenu._onDoc, true);
    document.addEventListener('keydown', closeMenu._onKey, true);
    window.addEventListener('resize', closeMenu._onViewport);
    document.addEventListener('scroll', closeMenu._onViewport, true);
  } catch { /* best-effort */ }
  try {
    const first = menu.querySelector('.share-item');
    if (first) first.focus({ preventScroll: true });
  } catch { /* best-effort */ }
}

async function sharePage(btn) {
  const url = cleanShareUrl();
  const title = document.title || 'NaaB Tools';
  if (typeof navigator.share === 'function' && url) {
    try {
      await navigator.share({ title, text: title, url });
      return;
    } catch (err) {
      // User dismissal is silent. A permission/activation failure
      // (NotAllowedError) is not a dismissal: fall through to the privacy-safe
      // menu so the Share button never appears dead when the native sheet is
      // unavailable or blocked.
      if (err && err.name === 'AbortError') return;
    }
  }
  openFallbackMenu(btn);
}

export function initShare() {
  if (window.__naab_share_inited) return;

  const btn = $('shareBtn') || document.querySelector('[data-action="share"]');
  // Burn the guard only once the button exists (see initSearch).
  if (!btn) return;
  window.__naab_share_inited = true;
  // The button opens a menu only where the Web Share API is unavailable;
  // with native share it opens the OS sheet — don't announce a phantom menu.
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      btn.removeAttribute('aria-haspopup');
      btn.removeAttribute('aria-expanded');
    }
  } catch { /* ignore */ }
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const expanded = btn.getAttribute('aria-expanded') === 'true';
    if (expanded && document.querySelector('.share-menu')) {
      closeMenu(btn, document.querySelector('.share-menu'));
      return;
    }
    // Synchronous share() call inside the click handler preserves the
    // user gesture (required by some browsers for the native sheet)
    sharePage(btn).catch(() => openFallbackMenu(btn));
  });
}
