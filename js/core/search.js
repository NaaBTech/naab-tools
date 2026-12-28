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
 * NaaB Tools — Core Search Module
 * Provides Ctrl+K / Cmd+K quick switcher combobox, filtering, and keyboard navigation.
 */

import { $, escapeHtml, getRootPath, storageGet, storageSet } from './utils.js';

export const toolMeta = [
  { tab: 'encoder', name: 'Encoder / Decoder', cat: 'Crypto & Encoding', keywords: 'base64 url hex html rot13 binary octal decimal encode decode batch' },
  { tab: 'hash', name: 'Hash Generator', cat: 'Crypto & Encoding', keywords: 'md5 sha1 sha256 sha512 sha3 hmac hash digest checksum' },
  { tab: 'aes', name: 'AES Encrypt / Decrypt', cat: 'Crypto & Encoding', keywords: 'aes aes-256 aes256 256 encrypt decrypt symmetric passphrase gcm cipher' },
  { tab: 'revshell', name: 'Reverse Shell', cat: 'Security & Pentest', keywords: 'reverse shell bash python php powershell netcat ruby perl socat payload' },
  { tab: 'dork', name: 'Google Dork Builder', cat: 'Security & Pentest', keywords: 'google dork search recon intitle inurl filetype osint' },
  { tab: 'jwt', name: 'JWT Debugger', cat: 'Security & Pentest', keywords: 'jwt json web token decode debug signature verify hs256' },
  { tab: 'pwgen', name: 'Password Generator', cat: 'Security & Pentest', keywords: 'password generator secure random entropy strong passphrase security' },
  { tab: 'ipdns', name: 'IP / DNS Lookup', cat: 'Network', keywords: 'ip dns lookup geolocation resolve whois records doh ports' },
  { tab: 'cidr', name: 'Subnet / CIDR', cat: 'Network', keywords: 'subnet cidr network mask broadcast wildcard rfc1918 cgnat ipv4' },
  { tab: 'ts', name: 'Unix Timestamp Converter', cat: 'Code & Data', keywords: 'unix timestamp epoch date time utc iso convert calendar' },
  { tab: 'regex', name: 'Regex Tester', cat: 'Code & Data', keywords: 'regex regexp pattern match groups test highlight unicode flags redos' },
  { tab: 'diff', name: 'Text Diff Checker', cat: 'Code & Data', keywords: 'diff compare text lines side contrast delta unified split' },
  { tab: 'codeshot', name: 'Code Screenshot', cat: 'Code & Data', keywords: 'code screenshot snippet image png share highlight theme aspect ratio' },
  { tab: 'uuid', name: 'UUID Generator', cat: 'Code & Data', keywords: 'uuid guid v4 v7 random rfc 9562 identifier hyphens uppercase' },
  { tab: 'json', name: 'JSON Parser', cat: 'Formatters & Validators', keywords: 'json parse format beautify validate minify tree syntax lint' },
  { tab: 'crontab', name: 'Crontab Generator', cat: 'DevOps & SysAdmin', keywords: 'crontab cron schedule job timer parser builder sysadmin devops' },
  { tab: 'chmod', name: 'Chmod Calculator', cat: 'DevOps & SysAdmin', keywords: 'chmod permissions linux file octal 755 644 symbolic rwx suid sgid sysadmin devops' },
];

export function initSearch() {
  if (window.__naab_search_inited) return;

  const searchInput = $('toolSearch');
  const searchResults = $('searchResults');
  // Burn the guard only once the required elements exist, so a missing-element
  // early return cannot permanently disable search for the page life.
  if (!searchInput || !searchResults) return;
  window.__naab_search_inited = true;

  const topbar = searchInput.closest('header.topbar');
  const topbarRight = topbar ? topbar.querySelector('.topbar-right') : null;
  let mobileSearchBtn = $('mobileSearchBtn');
  if (topbar && topbarRight && !mobileSearchBtn) {
    mobileSearchBtn = document.createElement('button');
    mobileSearchBtn.type = 'button';
    mobileSearchBtn.className = 'topbar-btn mobile-search-btn';
    mobileSearchBtn.id = 'mobileSearchBtn';
    mobileSearchBtn.setAttribute('aria-label', 'Search tools');
    mobileSearchBtn.setAttribute('aria-expanded', 'false');
    mobileSearchBtn.setAttribute('aria-controls', 'toolSearchWrap');
    mobileSearchBtn.title = 'Search tools';
    mobileSearchBtn.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="7" cy="7" r="5"/><path d="M11 11l3 3"/></svg>';
    topbarRight.insertBefore(mobileSearchBtn, topbarRight.firstChild);
  }

  function setMobileSearchOpen(open) {
    if (!topbar) return;
    const next = Boolean(open);
    topbar.classList.toggle('search-open', next);
    if (next) topbar.classList.remove('topbar-hidden');
    if (mobileSearchBtn) mobileSearchBtn.setAttribute('aria-expanded', String(next));
  }

  // The listbox is rendered by JS on every page, so its accessible name is
  // assigned here instead of duplicating it across all HTML files.
  try { searchResults.setAttribute('aria-label', 'Tool suggestions'); } catch { /* best-effort */ }

  const rootPath = getRootPath();
  const PIN_KEY = 'naab_pinned';
  const RECENT_KEY = 'naab_recent';
  let searchSelected = -1;
  let searchMatches = [];

  function storedTabs(key, limit = 5) {
    try {
      const arr = JSON.parse(storageGet(key) || '[]');
      if (!Array.isArray(arr)) return [];
      const known = new Set(toolMeta.map((t) => t.tab));
      // Lowercase before dedupe/allowlist (matches pins.js): crafted mixed-case
      // storage then resolves to the same canonical tab instead of duplicates
      // or silently-dropped entries. The result is allowlist-bounded (<=17
      // tabs), so an Infinity limit for Pinned is safe from crafted bloat.
      return [...new Set(arr.filter((t) => typeof t === 'string').map((t) => t.toLowerCase()).filter((t) => known.has(t)))].slice(0, limit);
    } catch { return []; }
  }
  function recordRecent(tab) {
    const next = [tab, ...storedTabs(RECENT_KEY).filter((t) => t !== tab)].slice(0, 5);
    storageSet(RECENT_KEY, JSON.stringify(next));
  }

  // Visiting a tool directly (bookmark, sidebar, external link) is an
  // "opened tool" just as much as choosing it from the quick switcher. Record
  // it on boot so Recent reflects every entry path, not only search clicks.
  function currentToolTab() {
    try {
      const segs = String(window.location.pathname || '').split('/').filter(Boolean);
      if (!segs.length) return null;
      let last = decodeURIComponent(segs[segs.length - 1]);
      if ((last.toLowerCase() === 'index.html' || last.toLowerCase() === 'index.htm') && segs.length >= 2) {
        last = decodeURIComponent(segs[segs.length - 2]);
      }
      last = last.toLowerCase().replace(/\.html?$/i, '');
      return toolMeta.some((t) => t.tab === last) ? last : null;
    } catch {
      return null;
    }
  }
  const openedTab = currentToolTab();
  if (openedTab) recordRecent(openedTab);

  function renderSearchResults(q) {
    const rawQuery = String(q || '').trim();
    const tokens = rawQuery.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    // A non-empty query with zero searchable tokens (punctuation-only or
    // non-ASCII text) is a query that matches nothing — not an empty
    // search. Falling through to the full list would tell the user every
    // tool matches "!!!".
    const hasQuery = rawQuery.length > 0;
    const scoreTool = (t) => {
      // Word-boundary hits (tab/name/keyword tokens) rank above pure
      // substrings (e.g. "aes" should hit AES first, not "case" in Cascading).
      // Include tab (URL slug) so queries like revshell/pwgen/ipdns/ts find
      // tools whose display names contain spaces or slashes (Reverse Shell…).
      const hay = `${t.tab} ${t.name} ${t.cat} ${t.keywords}`.toLowerCase();
      const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
      let score = 0;
      for (const tok of tokens) {
        if (!hay.includes(tok)) return -1;
        if (t.tab.toLowerCase() === tok) score += 100;
        else if (words.includes(tok)) score += 50;
        else if (t.name.toLowerCase().includes(tok)) score += 20;
        else if (t.tab.toLowerCase().startsWith(tok)) score += 30;
        else score += 1;
      }
      return score;
    };
    searchMatches = !hasQuery ? toolMeta.slice()
      : !tokens.length ? []
      : toolMeta
        .map((t) => ({ t, s: scoreTool(t) }))
        .filter((x) => x.s >= 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.t);
    searchSelected = -1;
    searchInput.setAttribute('aria-expanded', 'true');

    if (searchMatches.length === 0) {
      searchResults.innerHTML = '<div class="search-empty" role="status">No matching tools</div>';
      searchResults.classList.add('show');
      searchInput.removeAttribute('aria-activedescendant');
      return;
    }

    const groups = {};
    // Empty search shows quick access: pinned tools, then recently opened
    // tools. Both lists are local-only (naab_pinned / naab_recent). Tools in a
    // quick-access group are NOT repeated under their category — each tool
    // appears exactly once in the listbox.
    const quickTabs = new Set();
    if (!hasQuery) {
      const pinned = storedTabs(PIN_KEY, Infinity);
      const recent = storedTabs(RECENT_KEY).filter((t) => !pinned.includes(t));
      pinned.forEach((t) => quickTabs.add(t));
      recent.forEach((t) => quickTabs.add(t));
      const byTab = new Map(toolMeta.map((t) => [t.tab, t]));
      if (pinned.length) groups['Pinned'] = pinned.map((t) => byTab.get(t)).filter(Boolean);
      if (recent.length) groups['Recent'] = recent.map((t) => byTab.get(t)).filter(Boolean);
    }
    searchMatches.forEach(t => {
      if (quickTabs.has(t.tab)) return;
      (groups[t.cat] = groups[t.cat] || []).push(t);
    });
    // Flatten back in display order: results render grouped by category, so
    // the flat filter order and the on-screen order can differ (e.g. the 2nd
    // match renders 5th). Keyboard selection, aria-activedescendant and Enter
    // all index by position — they must share the display order, otherwise
    // Enter opens a different tool than the highlighted one.
    searchMatches = Object.keys(groups).flatMap(cat => groups[cat]);

    let html = '', idx = 0;
    Object.keys(groups).forEach(cat => {
      // APG listbox structure: labelled groups actually CONTAIN their
      // options (the visual caption repeats the group label, aria-hidden
      // so screen readers announce it once, via the group).
      html += `<div class="search-group-wrap" role="group" aria-label="${escapeHtml(cat)}"><div class="search-group" aria-hidden="true">${escapeHtml(cat)}</div>`;
      groups[cat].forEach(t => {
        const url = escapeHtml(rootPath + t.tab + '/');
        const tab = escapeHtml(t.tab);
        // tabindex -1: with the aria-activedescendant pattern focus stays in
        // the input and Arrow/Enter is the keyboard path — Tab must not walk
        // every result. Links remain clickable and reachable in browse mode.
        html += `<a href="${url}" class="search-item" id="search-item-${idx}" role="option" aria-selected="false" tabindex="-1" data-tab="${tab}" data-idx="${idx}"><span class="sname">${escapeHtml(t.name)}</span><span class="scat">${escapeHtml(t.cat)}</span></a>`;
        idx++;
      });
      html += `</div>`;
    });

    searchResults.innerHTML = html;
    searchInput.removeAttribute('aria-activedescendant');
    searchResults.classList.add('show');
  }

  function closeSearch(clearQuery = false) {
    searchResults.classList.remove('show');
    if (clearQuery) searchInput.value = '';
    searchSelected = -1;
    searchInput.setAttribute('aria-expanded', 'false');
    searchInput.removeAttribute('aria-activedescendant');
  }

  function openSearchInternal() {
    setMobileSearchOpen(true);
    try {
      searchInput.focus({ preventScroll: true });
    } catch {
      try { searchInput.focus(); } catch { /* focus is best-effort */ }
    }
    try {
      renderSearchResults(searchInput.value);
    } catch { /* render is best-effort */ }
  }

  function searchSelect(idx) {
    if (!searchResults.classList.contains('show')) return;
    const item = searchMatches[idx];
    if (item) {
      recordRecent(item.tab);
      window.location.href = rootPath + item.tab + '/';
      closeSearch();
    }
  }

  function updateSearchSelection() {
    searchResults.querySelectorAll('.search-item').forEach((el, i) => {
      el.classList.toggle('selected', i === searchSelected);
      el.setAttribute('aria-selected', String(i === searchSelected));
    });
    if (searchSelected >= 0) {
      searchInput.setAttribute('aria-activedescendant', 'search-item-' + searchSelected);
    } else {
      searchInput.removeAttribute('aria-activedescendant');
    }
    const sel = searchResults.querySelector('.search-item.selected');
    if (sel) {
      let reduceMotion = false;
      try {
        reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch { /* motion query is best-effort */ }
      try {
        sel.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
      } catch {
        try { sel.scrollIntoView(); } catch { /* best-effort */ }
      }
    }
  }

  searchInput.addEventListener('input', () => renderSearchResults(searchInput.value));
  // Mouse/touch selection bypasses searchSelect (the anchor navigates), so
  // record the recent entry here as well as on the keyboard Enter path.
  searchResults.addEventListener('click', (e) => {
    const link = e.target && e.target.closest ? e.target.closest('.search-item') : null;
    if (link && link.dataset.tab) recordRecent(link.dataset.tab);
  });
  searchInput.addEventListener('focus', () => renderSearchResults(searchInput.value));
  searchInput.addEventListener('keydown', (e) => {
    const isOpen = searchResults.classList.contains('show');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      // Closed -> open AND select the first item in the same press (the
      // previous open-only press needed a second ArrowDown to do anything).
      if (!isOpen) {
        renderSearchResults(searchInput.value);
        if (searchMatches.length) { searchSelected = 0; updateSearchSelection(); }
        return;
      }
      if (searchMatches.length === 0) return;
      searchSelected = searchSelected < 0 ? 0 : (searchSelected + 1) % searchMatches.length;
      updateSearchSelection();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        renderSearchResults(searchInput.value);
        if (searchMatches.length) { searchSelected = searchMatches.length - 1; updateSearchSelection(); }
        return;
      }
      if (searchMatches.length === 0) return;
      searchSelected = searchSelected <= 0 ? searchMatches.length - 1 : searchSelected - 1;
      updateSearchSelection();
    } else if (e.key === 'Home') {
      if (isOpen && searchMatches.length) { e.preventDefault(); searchSelected = 0; updateSearchSelection(); }
    } else if (e.key === 'End') {
      if (isOpen && searchMatches.length) { e.preventDefault(); searchSelected = searchMatches.length - 1; updateSearchSelection(); }
    } else if (e.key === 'Enter') {
      if (!isOpen) return;
      e.preventDefault();
      // If nothing highlighted, pick the first result — Enter should always do something useful
      if (searchSelected < 0 && searchMatches.length > 0) searchSelected = 0;
      if (searchSelected >= 0) searchSelect(searchSelected);
    } else if (e.key === 'Escape') {
      // The input is type="search": Chrome and Firefox clear it as the DEFAULT
      // action of Escape. That native clear fires an `input` event, which
      // re-renders the list and flips aria-expanded back to "true" — Escape
      // would silently wipe the query and leave the results open. Suppress the
      // default so the documented two-step behavior below actually happens.
      e.preventDefault();
      e.stopPropagation();
      // Two-step Escape: first closes the list, second clears the query
      if (isOpen) closeSearch(false);
      else {
        const wasCompact = !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
        closeSearch(true);
        setMobileSearchOpen(false);
        if (wasCompact && mobileSearchBtn) {
          try { mobileSearchBtn.focus({ preventScroll: true }); } catch { searchInput.blur(); }
        } else {
          searchInput.blur();
        }
      }
    } else if (e.key === 'Tab') {
      closeSearch();
    }
  });

  const searchWrap = $('toolSearchWrap');
  if (searchWrap) {
    searchWrap.addEventListener('click', (e) => {
      if (e.target !== searchInput && !e.target.closest('#searchResults')) {
        openSearchInternal();
      }
    });
  }

  if (mobileSearchBtn) {
    mobileSearchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (topbar && topbar.classList.contains('search-open')) {
        closeSearch(false);
        setMobileSearchOpen(false);
      } else {
        openSearchInternal();
      }
    });
  }

  try {
    const mqDesktopSearch = window.matchMedia('(min-width: 701px)');
    const syncMobileSearch = () => { if (mqDesktopSearch.matches) setMobileSearchOpen(false); };
    if (typeof mqDesktopSearch.addEventListener === 'function') mqDesktopSearch.addEventListener('change', syncMobileSearch);
    else if (typeof mqDesktopSearch.addListener === 'function') mqDesktopSearch.addListener(syncMobileSearch);
  } catch { /* matchMedia unavailable */ }

  document.addEventListener('click', (e) => {
    const focusBtn = e.target.closest('[data-action="focus-search"]');
    if (focusBtn) {
      e.preventDefault();
      openSearchInternal();
      return;
    }
    if (!e.target.closest('.tool-search') && !e.target.closest('#mobileSearchBtn')) {
      closeSearch(false);
      setMobileSearchOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    // Ctrl+Shift+K is exempt (browser devtools/console shortcuts own it);
    // plain Ctrl/Cmd+K — including CapsLock 'K' without Shift — opens search.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
      e.preventDefault();
      openSearchInternal();
    } else if (e.key === 'Escape') {
      // Close the list even when focus is on a result link, not just the input
      if (searchResults.classList.contains('show')) {
        const activeInList = searchResults.contains(document.activeElement);
        closeSearch(false);
        if (activeInList) searchInput.focus({ preventScroll: true });
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      const focusBtn = e.target.closest('[data-action="focus-search"]');
      if (focusBtn && focusBtn.tagName !== 'BUTTON') {
        e.preventDefault();
        openSearchInternal();
      }
    }
  });
}
