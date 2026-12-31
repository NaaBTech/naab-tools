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
 * NaaB Tools — Core Navigation & UI Enhancement Module
 * Sidebar drawer, custom dropdown enhancer (.csel), stepper, back-to-top, and ethical banner.
 */

import { $, storageGet, storageSet, storageRemove, escapeHtml } from './utils.js';

function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

export function enhanceSelect(sel) {
  if (!sel || !sel.parentNode) return;
  // Allow re-entry when a select was skipped as disabled but later enabled:
  // the 'disabled' marker is a skip-note, not a completed enhancement.
  if (sel.dataset.enhanced === 'disabled' && !sel.disabled) {
    delete sel.dataset.enhanced;
  }
  if (sel.dataset.enhanced) return;
  // A disabled native select must stay non-interactive after enhancement
  if (sel.disabled) { sel.dataset.enhanced = 'disabled'; return; }
  sel.dataset.enhanced = '1';
  // Propagate required state to the custom control for a11y + validation parity
  const isRequired = sel.required || sel.hasAttribute('required') || sel.getAttribute('aria-required') === 'true';
  sel.style.display = 'none';

  const wrapId = 'csel-' + (window.__cselSeq = (window.__cselSeq || 0) + 1);
  const wrap = document.createElement('div');
  wrap.className = 'csel';
  wrap.id = wrapId;
  wrap.setAttribute('role', 'combobox');
  wrap.setAttribute('aria-expanded', 'false');
  wrap.setAttribute('aria-haspopup', 'listbox');
  wrap.setAttribute('aria-controls', wrapId + '-list');

  // Explicit aria-label on the select wins: it is the author's deliberate
  // accessible name ("Encoding format" beats the terse visible "Format").
  // Otherwise fall back to the wrapping label's text, then to name/id.
  const explicitLabel = (sel.getAttribute('aria-label') || '').trim();
  if (explicitLabel) {
    wrap.setAttribute('aria-label', explicitLabel);
  } else {
    const wrapLabel = sel.closest('label');
    if (wrapLabel) {
      const lbl = wrapLabel.querySelector('span');
      if (lbl && lbl.textContent.trim()) wrap.setAttribute('aria-label', lbl.textContent.trim());
    }
    // External <label for="id"> association (select not wrapped in the label).
    if (!wrap.hasAttribute('aria-label') && sel.id) {
      try {
        const ext = document.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
        if (ext && ext.textContent.trim()) wrap.setAttribute('aria-label', ext.textContent.trim().slice(0, 120));
      } catch { /* CSS.escape unavailable — fall through to name/id */ }
    }
  }
  // Fallback label so the control is never unnamed (e.g. selects without a wrapping label).
  if (!wrap.hasAttribute('aria-label') && !wrap.hasAttribute('aria-labelledby')) {
    const fallback = sel.getAttribute('name') || sel.id || 'Options';
    wrap.setAttribute('aria-label', fallback);
  }
  if (isRequired) wrap.setAttribute('aria-required', 'true');
  wrap.tabIndex = 0;
  if (!sel.parentNode) return;
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);

  const trigger = document.createElement('div');
  trigger.className = 'csel-trigger';
  const label = document.createElement('span');
  label.className = 'csel-label';
  const caret = document.createElement('span');
  caret.className = 'csel-caret';
  caret.innerHTML = '<svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 L6 7.5 L9 4.5"/></svg>';
  trigger.appendChild(label);
  trigger.appendChild(caret);
  wrap.appendChild(trigger);

  const list = document.createElement('ul');
  list.className = 'csel-list';
  list.id = wrapId + '-list';
  list.setAttribute('role', 'listbox');

  function currentText() {
    const opt = sel.options[sel.selectedIndex];
    return opt ? opt.textContent : '';
  }
  function updateLabel() { label.textContent = currentText(); }
  updateLabel();

  let focusIdx = -1;
  const optEls = [];

  function makeOpt(opt) {
    const li = document.createElement('li');
    li.className = 'csel-opt' + (opt.selected ? ' selected' : '');
    li.id = wrapId + '-opt-' + optEls.length;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
    // Mirror native semantics: disabled options render but can never be
    // chosen (no current page ships one — this is future-proofing).
    if (opt.disabled) li.setAttribute('aria-disabled', 'true');
    li.dataset.value = opt.value;
    li.dataset.disabled = opt.disabled ? '1' : '';
    li.innerHTML = '<span class="csel-label">' + escapeHtml(opt.textContent) + '</span><span class="csel-check"><svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6 L5 9 L10 3"/></svg></span>';
    optEls.push(li);
    li.addEventListener('click', (e) => {
      e.stopPropagation();
      if (opt.disabled) return;
      selectValue(opt.value);
    });
    return li;
  }

  Array.from(sel.children).forEach(child => {
    if (child.tagName === 'OPTGROUP') {
      const gLabel = document.createElement('li');
      gLabel.className = 'csel-group';
      // Group headers are presentational — never expose them as options.
      gLabel.setAttribute('role', 'presentation');
      gLabel.setAttribute('aria-hidden', 'true');
      gLabel.textContent = child.label;
      list.appendChild(gLabel);
      Array.from(child.children).forEach(opt => {
        list.appendChild(makeOpt(opt));
      });
    } else if (child.tagName === 'OPTION') {
      list.appendChild(makeOpt(child));
    }
  });

  wrap.appendChild(list);

  function selectValue(val) {
    sel.value = val;
    optEls.forEach(li => {
      li.classList.toggle('selected', li.dataset.value === val);
      li.setAttribute('aria-selected', li.dataset.value === val ? 'true' : 'false');
    });
    updateLabel();
    close();
    // Native selects fire both input and change — mirror both so live
    // listeners attached to either event follow programmatic selection.
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Closing another dropdown must reset its FULL open state, not just the
  // CSS class: leaving aria-expanded="true" (plus a stale
  // aria-activedescendant pointing into a now-hidden list) tells assistive
  // tech two comboboxes are open at once, and the second announcement can
  // send a virtual cursor to an invisible option.
  function closeSibling(c) {
    c.classList.remove('open');
    c.setAttribute('aria-expanded', 'false');
    c.removeAttribute('aria-activedescendant');
    c.querySelectorAll('.csel-opt.focused').forEach((li) => li.classList.remove('focused'));
  }

  function open() {
    document.querySelectorAll('.csel.open').forEach(c => c !== wrap && closeSibling(c));
    wrap.classList.add('open');
    wrap.setAttribute('aria-expanded', 'true');
    focusIdx = optEls.findIndex(li => li.classList.contains('selected'));
    if (focusIdx < 0) focusIdx = 0;
    updateFocus();
    const selectedOpt = optEls[focusIdx];
    // list is position:absolute (offsetParent of options), so selectedOpt.offsetTop
    // is already relative to list; subtracting list.offsetTop shifted ~48px too high.
    if (selectedOpt) list.scrollTop = Math.max(0, selectedOpt.offsetTop - 20);
  }

  function close() {
    wrap.classList.remove('open');
    wrap.setAttribute('aria-expanded', 'false');
    wrap.removeAttribute('aria-activedescendant');
    focusIdx = -1;
    optEls.forEach(li => li.classList.remove('focused'));
  }

  function updateFocus() {
    optEls.forEach((li, i) => li.classList.toggle('focused', i === focusIdx));
    if (focusIdx >= 0 && optEls[focusIdx]) {
      wrap.setAttribute('aria-activedescendant', optEls[focusIdx].id);
      const li = optEls[focusIdx];
      const lr = list.getBoundingClientRect();
      const r = li.getBoundingClientRect();
      if (r.top < lr.top) list.scrollTop -= lr.top - r.top + 4;
      else if (r.bottom > lr.bottom) list.scrollTop += r.bottom - lr.bottom + 4;
    } else {
      wrap.removeAttribute('aria-activedescendant');
    }
  }

  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    wrap.classList.contains('open') ? close() : open();
  });
  list.addEventListener('click', (e) => e.stopPropagation());

  wrap.addEventListener('keydown', (e) => {
    if (wrap.classList.contains('open')) {
      const stepFocus = (dir) => {
        // Skip disabled options when arrowing — mirrors native select behavior.
        let idx = focusIdx;
        for (let i = 0; i < optEls.length; i++) {
          idx += dir;
          if (idx < 0 || idx >= optEls.length) break;
          if (optEls[idx].dataset.disabled !== '1') { focusIdx = idx; break; }
        }
        updateFocus();
      };
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepFocus(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepFocus(-1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        const firstIdx = optEls.findIndex((o) => o.dataset.disabled !== '1');
        if (firstIdx >= 0) { focusIdx = firstIdx; updateFocus(); }
      } else if (e.key === 'End') {
        e.preventDefault();
        for (let i = optEls.length - 1; i >= 0; i--) {
          if (optEls[i].dataset.disabled !== '1') { focusIdx = i; updateFocus(); break; }
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const li = focusIdx >= 0 ? optEls[focusIdx] : null;
        if (li && li.dataset.disabled !== '1') selectValue(li.dataset.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        wrap.focus();
      } else if (e.key === 'Tab') {
        close();
      } else if (e.key && e.key.length === 1) {
        // Type-ahead: ignore Ctrl/Meta/Alt combos (e.g. Ctrl+F) so browser
        // shortcuts keep working while the custom dropdown has focus.
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // Multi-char buffer (500ms window): typing "da" matches "Danish"
        // rather than jumping to "d" then "a" separately (native behavior).
        const now = Date.now();
        if (now - (wrap._typeTime || 0) > 500) wrap._typeBuf = '';
        wrap._typeBuf = (wrap._typeBuf || '') + e.key.toLowerCase();
        wrap._typeTime = now;
        const buf = wrap._typeBuf;
        const start = focusIdx >= 0 ? focusIdx + 1 : 0;
        let found = -1;
        for (let i = 0; i < optEls.length; i++) {
          const idx = (start + i) % optEls.length;
          if (optEls[idx].dataset.disabled === '1') continue;
          const txt = (optEls[idx].textContent || '').trim().toLowerCase();
          if (txt.startsWith(buf)) { found = idx; break; }
        }
        // Fall back to the single char so "ddd" still cycles d-options.
        if (found < 0 && buf.length > 1) {
          const ch = e.key.toLowerCase();
          for (let i = 0; i < optEls.length; i++) {
            const idx = (start + i) % optEls.length;
            if (optEls[idx].dataset.disabled === '1') continue;
            const txt = (optEls[idx].textContent || '').trim().toLowerCase();
            if (txt.startsWith(ch)) { found = idx; break; }
          }
        }
        if (found >= 0) {
          e.preventDefault();
          focusIdx = found;
          updateFocus();
        }
      }
    } else {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        open();
      }
    }
  });

  sel.addEventListener('change', () => {
    optEls.forEach(li => {
      li.classList.toggle('selected', li.dataset.value === sel.value);
      li.setAttribute('aria-selected', li.dataset.value === sel.value ? 'true' : 'false');
    });
    updateLabel();
  });
}

const SVG_OPEN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

// Sidebar tool icons — shipped statically in every page's HTML (no first-paint
// flicker), so this only acts as a fallback for dynamically added links.
export const TOOL_ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  encoder: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
  aes: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 2.5 2.5"/><path d="m18.5 4.5 2.5 2.5"/>',
  revshell: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  dork: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  jwt: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
  ipdns: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  cidr: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M9 21V9"/>',
  json: '<path d="M4 7c0-1.7 1.3-3 3-3 1.3 0 2 .8 2 2.3V10c0 1 .7 2 2 2-1.3 0-2 1-2 2v3.7c0 1.5-.7 2.3-2 2.3-1.7 0-3-1.3-3-3"/><path d="M20 7c0-1.7-1.3-3-3-3-1.3 0-2 .8-2 2.3V10c0 1-.7 2-2 2 1.3 0 2 1 2 2v3.7c0 1.5.7 2.3 2 2.3 1.7 0 3-1.3 3-3"/>',
  ts: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  regex: '<polyline points="8 8 4 12 8 16"/><polyline points="16 8 20 12 16 16"/><line x1="14" y1="4" x2="10" y2="20"/>',
  diff: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/>',
  codeshot: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  pwgen: '<path d="m18 8 4 4-4 4M6 8l-4 4 4 4"/><circle cx="12" cy="12" r="3"/>',
  uuid: '<path d="M7 11V7a5 5 0 0 1 10 0v4"/><path d="M12 12v4"/><rect x="4" y="11" width="16" height="10" rx="2"/>',
  crontab: '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
  chmod: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'
};

export function addSidebarIcons(scope) {
  const root = scope || document;
  root.querySelectorAll('.cat-menu a[data-tab]').forEach((a) => {
    const tab = a.getAttribute ? a.getAttribute('data-tab') : (a.dataset && a.dataset.tab);
    const paths = Object.prototype.hasOwnProperty.call(TOOL_ICONS, tab) ? TOOL_ICONS[tab] : null;
    if (!paths || a.querySelector('.nav-ico')) return;
    const ico = document.createElement('span');
    ico.className = 'nav-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = SVG_OPEN + paths + '</svg>';
    a.insertBefore(ico, a.firstChild);
  });
}

export function initNavigation() {
  if (window.__naab_nav_inited) return;
  window.__naab_nav_inited = true;

  const sidebar = $('sidebar');
  const hamburger = $('hamburger');
  const sidebarOverlay = $('sidebarOverlay');

  addSidebarIcons();

  function openSidebar() {
    if (!sidebar || !sidebarOverlay || !hamburger) return;
    if (sidebar.classList.contains('open')) return;
    sidebar.classList.add('open');
    sidebarOverlay.classList.add('show');
    hamburger.setAttribute('aria-expanded', 'true');
    // Announce the open drawer as a modal dialog (mobile only — on desktop
    // the sidebar is a persistent landmark, so these are removed on close).
    try {
      sidebar.setAttribute('role', 'dialog');
      sidebar.setAttribute('aria-modal', 'true');
      sidebar.setAttribute('aria-label', 'Tools navigation');
    } catch { /* best-effort */ }
    try { document.body.classList.add('drawer-open'); } catch { /* ignore */ }
    try { sidebar.removeAttribute('inert'); sidebar.removeAttribute('aria-hidden'); } catch { /* ignore */ }
    try {
      if (document.body.dataset.prevOverflow === undefined) {
        document.body.dataset.prevOverflow = document.body.style.overflow || '';
      }
    } catch { /* ignore */ }
    document.body.style.overflow = 'hidden';
    // Flush style + layout: `.open` must be applied before the handoff so the
    // drawer is not still laid out at translateX(-100%) when we focus into it.
    try { void sidebar.offsetWidth; } catch { /* ignore */ }
    // Only steal focus for keyboard users (mouse click would otherwise jump
    // unexpectedly).
    //
    // Deferred to the first painted frame, not done synchronously: the closed
    // drawer is `visibility: hidden`, the flip lands on the next style/paint
    // pass, and focusing a still-hidden node is a silent no-op in every
    // browser. Doing it inline left focus on the hamburger BEHIND the overlay
    // (while the drawer announced itself as aria-modal); a single rAF was still
    // dropped in Chrome, so the handoff waits for the frame after that.
    try {
      if (document.activeElement === hamburger) {
        const firstItem = sidebar.querySelector('.cat-menu a');
        if (firstItem) {
          const focusFirst = () => {
            if (!sidebar.classList.contains('open')) return;
            try { firstItem.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
          };
          const raf = window.requestAnimationFrame;
          if (typeof raf === 'function') raf(() => raf(focusFirst));
          else focusFirst();
        }
      }
    } catch { /* focus is best-effort */ }
  }

  function closeSidebar(returnFocus = true) {
    if (!sidebar || !sidebarOverlay || !hamburger) return;
    if (!sidebar.classList.contains('open')) return;
    sidebar.classList.remove('open');
    sidebarOverlay.classList.remove('show');
    hamburger.setAttribute('aria-expanded', 'false');
    try {
      sidebar.removeAttribute('role');
      sidebar.removeAttribute('aria-modal');
      sidebar.removeAttribute('aria-label');
    } catch { /* best-effort */ }
    try { document.body.classList.remove('drawer-open'); } catch { /* ignore */ }
    try {
      const prev = document.body.dataset.prevOverflow;
      document.body.style.overflow = prev || '';
      delete document.body.dataset.prevOverflow;
    } catch {
      document.body.style.overflow = '';
    }
    if (returnFocus && sidebar.contains(document.activeElement)) {
      try { hamburger.focus({ preventScroll: true }); } catch { hamburger.focus(); }
    }
  }

  // Hidden drawer must not be keyboard-focusable on mobile.
  // Exported as resyncSidebarInert so late enhancements (pins.js) can
  // re-apply the hidden-drawer tab order after injecting new buttons.
  function syncSidebarInert() {
    try {
      if (!sidebar) return;
      const isMobile = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
      const hidden = isMobile && !sidebar.classList.contains('open');
      // Resizing to mobile with focus inside the (desktop-visible) sidebar
      // would strand focus in an inert/aria-hidden subtree — hand it to
      // the hamburger before inerting.
      if (hidden && hamburger && sidebar.contains(document.activeElement)) {
        try { hamburger.focus({ preventScroll: true }); } catch { hamburger.focus(); }
      }
      if ('inert' in sidebar) {
        if (hidden) sidebar.setAttribute('inert', '');
        else sidebar.removeAttribute('inert');
      }
      // Fallback for browsers without `inert`: hide from AT + drop from tab order.
      if (hidden) {
        hideSidebarForMobile(sidebar);
      } else {
        sidebar.removeAttribute('aria-hidden');
        sidebar.querySelectorAll('a[href], button').forEach((el) => {
          try {
            const prev = el.getAttribute('data-naab-tab');
            if (prev === '') el.removeAttribute('tabindex');
            else if (prev != null) el.setAttribute('tabindex', prev);
            el.removeAttribute('data-naab-tab');
          } catch { /* ignore */ }
        });
        try { if (!('inert' in sidebar)) sidebar.removeAttribute('inert'); } catch { /* ignore */ }
      }
    } catch { /* inert unsupported — CSS visibility still hides it */ }
  }

  if (hamburger && sidebar) {
    hamburger.addEventListener('click', () => {
      sidebar.classList.contains('open') ? closeSidebar() : openSidebar();
      syncSidebarInert();
    });
  }
  if (sidebarOverlay) sidebarOverlay.addEventListener('click', () => { closeSidebar(true); syncSidebarInert(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar && sidebar.classList.contains('open')) { closeSidebar(); syncSidebarInert(); return; }
    // Focus trap: keep Tab inside the open mobile drawer
    if (e.key === 'Tab' && sidebar && sidebar.classList.contains('open')) {
      try {
        const isMobile = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
        if (!isMobile) return;
        const focusables = sidebar.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
        const items = Array.from(focusables).filter((el) => el.getClientRects().length > 0 || el === document.activeElement);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        // Focus outside the drawer (e. user opened it by mouse in Safari,
        // which does not focus buttons on click, so the open-time handoff
        // never ran): pull Tab into the aria-modal drawer instead of
        // walking the page behind it.
        if (!sidebar.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus({ preventScroll: true });
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      } catch { /* trap is best-effort */ }
    }
  });
  // Auto-close drawer when resizing up to desktop layout
  try {
    const mq = window.matchMedia('(min-width: 901px)');
    const autoClose = () => { if (mq.matches) { closeSidebar(false); syncSidebarInert(); } };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', autoClose);
    else if (typeof mq.addListener === 'function') mq.addListener(autoClose);
    window.addEventListener('resize', () => { if (window.innerWidth > 900) { closeSidebar(false); syncSidebarInert(); } }, { passive: true });
    const mqMobile = window.matchMedia('(max-width: 900px)');
    const syncOnChange = () => syncSidebarInert();
    if (typeof mqMobile.addEventListener === 'function') mqMobile.addEventListener('change', syncOnChange);
    else if (typeof mqMobile.addListener === 'function') mqMobile.addListener(syncOnChange);
  } catch { /* matchMedia unavailable */ }
  syncSidebarInert();

  // Ethical banner dismiss logic with backward-compatible key migration.
  // Explicit '1' only: truthy garbage (crafted storage) must not dismiss
  // the banner forever — the code only ever writes '1'.
  const isBannerDismissed = () => {
    const newKey = storageGet('naab_ethical_dismissed');
    if (newKey === '1') {
      document.documentElement.classList.add('banner-dismissed');
      return true;
    }
    const oldKey = storageGet('psak-ethical-dismissed');
    // Strict '1' only — matches init.js and theme.js: truthy garbage (e.g. a
    // crafted "false") must not dismiss the banner forever.
    if (oldKey === '1') {
      // One-way migration: drop the legacy key only once the new key is
      // actually persisted — if storageSet fails (quota/blocked), removing
      // the legacy key would lose the dismissal entirely.
      if (storageSet('naab_ethical_dismissed', '1')) {
        storageRemove('psak-ethical-dismissed');
      }
      document.documentElement.classList.add('banner-dismissed');
      return true;
    }
    return false;
  };

  if (isBannerDismissed() && $('ethicalBanner')) {
    $('ethicalBanner').classList.add('dismissed');
  }
  if ($('ethicalClose')) {
    $('ethicalClose').addEventListener('click', () => {
      const banner = $('ethicalBanner');
      const done = () => {
        if (banner) banner.classList.add('dismissed');
        document.documentElement.classList.add('banner-dismissed');
        storageSet('naab_ethical_dismissed', '1');
      };
      if (!banner || prefersReducedMotion()) { done(); return; }
      // Fade out (see .ethical.closing in CSS), then hide for good
      banner.classList.add('closing');
      setTimeout(done, 200);
    });
  }

  // Custom Select Enhancement
  try {
    document.querySelectorAll('select').forEach(enhanceSelect);
  } catch (err) {
    console.error('[NaaB] select enhancement failed:', err);
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.csel')) {
      document.querySelectorAll('.csel.open').forEach((c) => {
        c.classList.remove('open');
        c.setAttribute('aria-expanded', 'false');
        c.removeAttribute('aria-activedescendant');
        // Drop the visual focus marker too: a reopened dropdown recomputes
        // it, so a leftover .focused row would highlight two options for the
        // instant before the next open() runs.
        c.querySelectorAll('.csel-opt.focused').forEach((li) => li.classList.remove('focused'));
      });
    }
  });

  // Number Stepper Enhancement (supports integer and decimal steps via
  // the native step attribute; defaults to 1 when absent/invalid)
  document.querySelectorAll('.num-stepper').forEach(stepper => {
    try {
      const input = stepper.querySelector('input[type=number]');
      if (!input) return;
      const parsedMin = parseFloat(input.min);
      const parsedMax = parseFloat(input.max);
      const parsedStep = parseFloat(input.step);
      const min = Number.isFinite(parsedMin) ? parsedMin : 0;
      // An explicit max="0" is a real bound — only a missing/invalid max
      // falls back to the open-ended default.
      const max = Number.isFinite(parsedMax) ? parsedMax : 999999;
      const stepAttr = Number.isFinite(parsedStep) && parsedStep > 0 ? parsedStep : 1;
      const decimals = (() => {
        try {
          const s = String(input.step || '1');
          const dot = s.indexOf('.');
          return dot < 0 ? 0 : Math.min(6, s.length - dot - 1);
        } catch { return 0; }
      })();
      const round = (v) => {
        if (!Number.isFinite(v)) return v;
        return decimals ? Number(v.toFixed(decimals)) : v;
      };
      const sync = () => {
        stepper.querySelectorAll('.num-step-btn').forEach(btn => {
          const dir = parseFloat(btn.dataset.step);
          const step = Number.isFinite(dir) && dir !== 0 ? Math.sign(dir) : 0;
          const v = parseFloat(input.value);
          const cur = Number.isFinite(v) ? v : min;
          btn.disabled = (step < 0 && cur <= min) || (step > 0 && cur >= max);
        });
      };
    stepper.querySelectorAll('.num-step-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const dir = parseFloat(btn.dataset.step);
        if (!Number.isFinite(dir) || dir === 0) return;
        const inc = Math.sign(dir) * stepAttr;
        const v = parseFloat(input.value);
        const cur = Number.isFinite(v) ? v : min;
        input.value = round(Math.min(Math.max(cur + inc, min), max));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      });
    });
    input.addEventListener('input', () => {
      // Do not clamp while typing — clamping mid-keystroke breaks values
      // like "100" when max is 50. Clamp happens on blur/change instead.
      sync();
    });
    input.addEventListener('blur', () => {
      const before = input.value;
      const v = parseFloat(input.value);
      if (!Number.isFinite(v) || v < min) input.value = round(min);
      else if (v > max) input.value = round(max);
      else input.value = round(v);
      sync();
      if (input.value !== before) {
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const v = parseFloat(input.value);
        const cur = Number.isFinite(v) ? v : min;
        input.value = round(Math.min(cur + stepAttr, max));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const v = parseFloat(input.value);
        const cur = Number.isFinite(v) ? v : min;
        input.value = round(Math.max(cur - stepAttr, min));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      }
    });
    sync();
    } catch (err) {
      console.error('[NaaB] stepper init failed:', err);
    }
  });

  // Back to top floating button (guard against double-init).
  // NOTE: this guard skips ONLY the button creation — everything below
  // (scroll listener, counters, reveal, FAQ) must still initialize.
  let backToTopBtn = document.querySelector('.back-to-top');
  if (!backToTopBtn) {
  backToTopBtn = document.createElement('button');
  backToTopBtn.type = 'button';
  backToTopBtn.className = 'back-to-top';
  backToTopBtn.setAttribute('aria-label', 'Back to top');
  backToTopBtn.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
  document.body.appendChild(backToTopBtn);
  } // end if (!backToTopBtn) — wiring below applies to new or pre-existing buttons
  if (!backToTopBtn.dataset.clickBound) {
    backToTopBtn.dataset.clickBound = '1';
    backToTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }));
  }

  const topbar = document.querySelector('header.topbar');
  let lastScrollY = Math.max(window.scrollY || 0, 0);
  const isCompactTopbarViewport = () => {
    try {
      return window.matchMedia ? window.matchMedia('(max-width: 900px)').matches : (window.innerWidth <= 900);
    } catch {
      return window.innerWidth <= 900;
    }
  };
  const syncTopbarOnScroll = () => {
    const y = Math.max(window.scrollY || 0, 0);
    if (!topbar) { lastScrollY = y; return; }
    if (!isCompactTopbarViewport()) {
      topbar.classList.remove('topbar-hidden', 'topbar-scrolled');
      lastScrollY = y;
      return;
    }
    topbar.classList.toggle('topbar-scrolled', y > 8);
    const active = document.activeElement;
    const searchWrap = topbar.querySelector('.tool-search');
    // Keep visible while actively typing in the search field; other topbar
    // buttons (e.g. #mobileSearchBtn after Escape closes search) must not
    // pin the bar open on scroll. Tabbing into topbar reveals it via focusin.
    const searchFocused = !!(active && searchWrap && searchWrap.contains(active));
    const keepVisible =
      y <= 16 ||
      (sidebar && sidebar.classList.contains('open')) ||
      topbar.classList.contains('search-open') ||
      searchFocused ||
      !!document.querySelector('.share-menu');
    if (keepVisible) {
      topbar.classList.remove('topbar-hidden');
      lastScrollY = y;
      return;
    }
    const delta = y - lastScrollY;
    const hideThreshold = Math.max((topbar.offsetHeight || 56) + 16, 72);
    if (delta > 6 && y > hideThreshold) {
      topbar.classList.add('topbar-hidden');
      lastScrollY = y;
    } else if (delta < -6) {
      topbar.classList.remove('topbar-hidden');
      lastScrollY = y;
    }
  };
  if (topbar && !topbar.dataset.scrollBound) {
    topbar.dataset.scrollBound = '1';
    topbar.addEventListener('focusin', () => topbar.classList.remove('topbar-hidden'));
    window.addEventListener('resize', () => {
      if (!isCompactTopbarViewport()) topbar.classList.remove('topbar-hidden', 'topbar-scrolled');
    }, { passive: true });
  }

  let scrollTicking = false;
  const raf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : (fn) => setTimeout(fn, 16);
  backToTopBtn.classList.toggle('visible', window.scrollY > 400);
  window.addEventListener('scroll', () => {
    if (!scrollTicking) {
      scrollTicking = true;
      raf(() => {
        backToTopBtn.classList.toggle('visible', window.scrollY > 400);
        syncTopbarOnScroll();
        scrollTicking = false;
      });
    }
  }, { passive: true });

  // Homepage specific behaviors
  if (document.body.classList.contains('home-active')) {
    const DURATION = 1400;

    const animateCounter = (el) => {
      const raw = parseInt(el.dataset.count, 10);
      const target = Number.isFinite(raw) && raw >= 0 ? raw : 0;
      const suffix = el.dataset.suffix || '';
      if (target === 0 || prefersReducedMotion()) { el.textContent = target + suffix; return; }
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min((now - start) / DURATION, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased) + suffix;
        if (t < 1) raf(tick);
      };
      raf(tick);
    };

    const counters = document.querySelectorAll('.home-stat-num');
    if ('IntersectionObserver' in window) {
      const cntObserver = new IntersectionObserver((entries) => {
        entries.forEach(e => {
          if (e.isIntersecting) {
            animateCounter(e.target);
            cntObserver.unobserve(e.target);
          }
        });
      }, { threshold: 0.3 });
      counters.forEach(el => cntObserver.observe(el));
    } else {
      counters.forEach(animateCounter);
    }

    if ('IntersectionObserver' in window) {
      const revealObserver = new IntersectionObserver((entries) => {
        entries.forEach(e => {
          if (e.isIntersecting) {
            e.target.classList.add('visible');
            revealObserver.unobserve(e.target);
          }
        });
      }, { threshold: 0.1 });
      document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));
    } else {
      document.querySelectorAll('.reveal').forEach(el => el.classList.add('visible'));
    }
  }

  // FAQ accordion: opening one question closes the others in the same card.
  // Done on 'click' BEFORE the browser toggles the <details>, so collapsing
  // the old entry and expanding the new one merge into a single paint
  // (listening to 'toggle' instead would act after the expand — two
  // layouts, visible blink). Progressive enhancement — without JS every
  // entry still opens independently.
  try {
    document.querySelectorAll('.faq-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        const t = e.target;
        const summary = t && t.closest ? t.closest('summary') : null;
        const current = summary && summary.closest ? summary.closest('details.faq') : null;
        if (!current || !card.contains(current)) return;
        if (current.open) return; // user is closing the open one: nothing else to do
        card.querySelectorAll('details.faq[open]').forEach((d) => {
          d.open = false;
        });
      });
    });
  } catch (err) {
    console.error('[NaaB] FAQ accordion failed:', err);
  }
}

function hideSidebarForMobile(sidebar) {
  if ('inert' in sidebar) sidebar.setAttribute('inert', '');
  // Fallback for browsers without `inert`: hide from AT + drop from tab order.
  sidebar.setAttribute('aria-hidden', 'true');
  sidebar.querySelectorAll('a[href], button').forEach((el) => {
    try {
      if (!el.hasAttribute('data-naab-tab')) el.setAttribute('data-naab-tab', el.getAttribute('tabindex') || '');
      el.setAttribute('tabindex', '-1');
    } catch { /* ignore */ }
  });
}

// Re-applies the hidden-drawer focus guard after late DOM injections
// (pins.js adds .pin-btn buttons after initNavigation ran). Safe to call
// any time: it queries the live sidebar and is a no-op on desktop.
export function resyncSidebarInert() {
  try {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    const isMobile = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
    const hidden = isMobile && !sidebar.classList.contains('open');
    if (!hidden) return;
    const hamburger = document.getElementById('hamburger');
    if (hamburger && sidebar.contains(document.activeElement)) {
      try { hamburger.focus({ preventScroll: true }); } catch { hamburger.focus(); }
    }
    hideSidebarForMobile(sidebar);
  } catch { /* best-effort */ }
}
