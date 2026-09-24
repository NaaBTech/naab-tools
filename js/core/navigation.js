/**
 * NaaB Tools — Core Navigation & UI Enhancement Module
 * Sidebar drawer, custom dropdown enhancer (.csel), stepper, back-to-top, and ethical banner.
 */

import { $, storageGet, storageSet, escapeHtml, getRootPath } from './utils.js';

export function enhanceSelect(sel) {
  if (!sel || sel.dataset.enhanced) return;
  sel.dataset.enhanced = '1';
  sel.style.display = 'none';

  const wrapId = 'csel-' + (window.__cselSeq = (window.__cselSeq || 0) + 1);
  const wrap = document.createElement('div');
  wrap.className = 'csel';
  wrap.id = wrapId;
  wrap.setAttribute('role', 'combobox');
  wrap.setAttribute('aria-expanded', 'false');
  wrap.setAttribute('aria-haspopup', 'listbox');
  wrap.setAttribute('aria-controls', wrapId + '-list');

  const wrapLabel = sel.closest('label');
  if (wrapLabel) {
    const lbl = wrapLabel.querySelector('span');
    if (lbl && lbl.textContent.trim()) wrap.setAttribute('aria-label', lbl.textContent.trim());
  }
  wrap.tabIndex = 0;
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
    li.dataset.value = opt.value;
    li.innerHTML = '<span class="csel-label">' + escapeHtml(opt.textContent) + '</span><span class="csel-check"><svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6 L5 9 L10 3"/></svg></span>';
    optEls.push(li);
    li.addEventListener('click', (e) => {
      e.stopPropagation();
      selectValue(opt.value);
    });
    return li;
  }

  Array.from(sel.children).forEach(child => {
    if (child.tagName === 'OPTGROUP') {
      const gLabel = document.createElement('li');
      gLabel.className = 'csel-group';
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
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function open() {
    document.querySelectorAll('.csel.open').forEach(c => c !== wrap && c.classList.remove('open'));
    wrap.classList.add('open');
    wrap.setAttribute('aria-expanded', 'true');
    focusIdx = optEls.findIndex(li => li.classList.contains('selected'));
    if (focusIdx < 0) focusIdx = 0;
    updateFocus();
    const selectedOpt = optEls[focusIdx];
    if (selectedOpt) list.scrollTop = selectedOpt.offsetTop - list.offsetTop - 20;
  }

  function close() {
    wrap.classList.remove('open');
    wrap.setAttribute('aria-expanded', 'false');
    focusIdx = -1;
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
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusIdx = Math.min(focusIdx + 1, optEls.length - 1);
        updateFocus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusIdx = Math.max(focusIdx - 1, 0);
        updateFocus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (focusIdx >= 0) selectValue(optEls[focusIdx].dataset.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    } else {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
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

// Sidebar tool icons — single source of truth for every page.
export const TOOL_ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  encoder: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
  aes: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  revshell: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  dork: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  jwt: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
  ipdns: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  cidr: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M9 21V9"/>',
  json: '<path d="M4 7c0-1.7 1.3-3 3-3 1.3 0 2 .8 2 2.3V10c0 1 .7 2 2 2-1.3 0-2 1-2 2v3.7c0 1.5-.7 2.3-2 2.3-1.7 0-3-1.3-3-3"/><path d="M20 7c0-1.7-1.3-3-3-3-1.3 0-2 .8-2 2.3V10c0 1-.7 2-2 2 1.3 0 2 1 2 2v3.7c0 1.5.7 2.3 2 2.3 1.7 0 3-1.3 3-3"/>',
  ts: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  pwgen: '<path d="m18 8 4 4-4 4M6 8l-4 4 4 4"/><circle cx="12" cy="12" r="3"/>',
  uuid: '<path d="M7 11V7a5 5 0 0 1 10 0v4"/><path d="M12 12v4"/><rect x="4" y="11" width="16" height="10" rx="2"/>'
};

export function addSidebarIcons(scope) {
  const root = scope || document;
  root.querySelectorAll('.cat-menu a[data-tab]').forEach((a) => {
    const tab = a.getAttribute ? a.getAttribute('data-tab') : (a.dataset && a.dataset.tab);
    const paths = TOOL_ICONS[tab];
    if (!paths || a.querySelector('.nav-ico')) return;
    const ico = document.createElement('span');
    ico.className = 'nav-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = SVG_OPEN + paths + '</svg>';
    a.insertBefore(ico, a.firstChild);
  });
}

export function initNavigation() {
  const rootPath = getRootPath();
  const sidebar = $('sidebar');
  const hamburger = $('hamburger');
  const sidebarOverlay = $('sidebarOverlay');

  addSidebarIcons();

  function openSidebar() {
    if (!sidebar || !sidebarOverlay || !hamburger) return;
    sidebar.classList.add('open');
    sidebarOverlay.classList.add('show');
    hamburger.setAttribute('aria-expanded', 'true');
    const firstItem = sidebar.querySelector('.sidebar-home-link') || sidebar.querySelector('.cat-menu a');
    if (firstItem) firstItem.focus({ preventScroll: true });
  }

  function closeSidebar() {
    if (!sidebar || !sidebarOverlay || !hamburger) return;
    sidebar.classList.remove('open');
    sidebarOverlay.classList.remove('show');
    hamburger.setAttribute('aria-expanded', 'false');
    if (sidebar.contains(document.activeElement)) hamburger.focus();
  }

  if (hamburger) {
    hamburger.addEventListener('click', () => {
      sidebar.classList.contains('open') ? closeSidebar() : openSidebar();
    });
  }
  if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSidebar();
  });

  // Mobile tab select dropdown
  const tabSelect = $('tabSelect');
  if (tabSelect) {
    tabSelect.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === 'home') window.location.href = rootPath + 'index.html';
      else window.location.href = rootPath + val + '/';
    });
  }

  // Ethical banner dismiss logic with backward-compatible key migration
  const isBannerDismissed = () => {
    const newKey = storageGet('naab_ethical_dismissed');
    if (newKey) {
      document.documentElement.classList.add('banner-dismissed');
      return true;
    }
    const oldKey = storageGet('psak-ethical-dismissed');
    if (oldKey) {
      storageSet('naab_ethical_dismissed', '1');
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
      if ($('ethicalBanner')) $('ethicalBanner').classList.add('dismissed');
      document.documentElement.classList.add('banner-dismissed');
      storageSet('naab_ethical_dismissed', '1');
    });
  }

  // Custom Select Enhancement
  document.querySelectorAll('select:not(.tab-select)').forEach(enhanceSelect);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.csel')) {
      document.querySelectorAll('.csel.open').forEach(c => {
        c.classList.remove('open');
        c.setAttribute('aria-expanded', 'false');
      });
    }
  });

  // Number Stepper Enhancement
  document.querySelectorAll('.num-stepper').forEach(stepper => {
    const input = stepper.querySelector('input[type=number]');
    if (!input) return;
    const min = parseInt(input.min, 10) || 0;
    const max = parseInt(input.max, 10) || 999999;
    const sync = () => {
      stepper.querySelectorAll('.num-step-btn').forEach(btn => {
        const dir = parseInt(btn.dataset.step, 10);
        const v = parseInt(input.value, 10) || 0;
        btn.disabled = (dir < 0 && v <= min) || (dir > 0 && v >= max);
      });
    };
    stepper.querySelectorAll('.num-step-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const dir = parseInt(btn.dataset.step, 10);
        const v = parseInt(input.value, 10) || 0;
        input.value = Math.min(Math.max(v + dir, min), max);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        sync();
      });
    });
    input.addEventListener('input', () => {
      const v = parseInt(input.value, 10);
      if (Number.isFinite(v) && v > max) input.value = max;
      if (Number.isFinite(v) && v < min) input.value = min;
      sync();
    });
    input.addEventListener('blur', () => {
      const v = parseInt(input.value, 10);
      if (!Number.isFinite(v) || v < min) input.value = min;
      else if (v > max) input.value = max;
      sync();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        input.value = Math.min((parseInt(input.value, 10) || 0) + 1, max);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        input.value = Math.max((parseInt(input.value, 10) || 0) - 1, min);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    sync();
  });

  // Back to top floating button
  const backToTopBtn = document.createElement('button');
  backToTopBtn.className = 'back-to-top';
  backToTopBtn.setAttribute('aria-label', 'Back to top');
  backToTopBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
  document.body.appendChild(backToTopBtn);
  backToTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  let scrollTicking = false;
  window.addEventListener('scroll', () => {
    if (!scrollTicking) {
      scrollTicking = true;
      requestAnimationFrame(() => {
        backToTopBtn.classList.toggle('visible', window.scrollY > 400);
        scrollTicking = false;
      });
    }
  }, { passive: true });

  // Homepage specific behaviors
  if (document.body.classList.contains('home-active')) {
    let countersStarted = false;
    let counterRafIds = [];
    const DURATION = 1400;

    document.querySelectorAll('.home-stat-num').forEach(el => {
      const target = parseInt(el.dataset.count, 10);
      const suffix = el.dataset.suffix || '';
      if (target === 0) { el.textContent = '0' + suffix; return; }
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min((now - start) / DURATION, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased) + suffix;
        if (t < 1) counterRafIds.push(requestAnimationFrame(tick));
      };
      counterRafIds.push(requestAnimationFrame(tick));
    });

    if ('IntersectionObserver' in window) {
      const revealObserver = new IntersectionObserver((entries) => {
        entries.forEach(e => { if (e.isIntersecting) e.target.classList.add('visible'); });
      }, { threshold: 0.1 });
      document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));
    } else {
      document.querySelectorAll('.reveal').forEach(el => el.classList.add('visible'));
    }
  }
}
