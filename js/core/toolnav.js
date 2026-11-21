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
 * NaaB Tools — Core Tool Navigation Module
 * Injects a breadcrumb trail (Home / Category / Tool) at the top of each
 * tool page. Built from the single `toolMeta` source of truth
 * (js/core/search.js) so sidebar, search and breadcrumb can never drift.
 * Pure enhancement: pages remain fully usable without JavaScript.
 */

import { toolMeta } from './search.js';
import { getRootPath } from './utils.js';

function currentTab() {
  try {
    const segs = String(window.location.pathname || '').split('/').filter(Boolean);
    if (!segs.length) return 'home';
    let last = decodeURIComponent(segs[segs.length - 1]);
    // /encoder/index.html -> encoder (nested index.html deploys)
    if (last.toLowerCase() === 'index.html' || last.toLowerCase() === 'index.htm') {
      if (segs.length >= 2) return decodeURIComponent(segs[segs.length - 2]).toLowerCase().replace(/\.html?$/i, '');
      return 'home';
    }
    if (!last) return 'home';
    // Normalize case + extension so /Encoder/, /HASH/, /encoder.html match.
    return last.toLowerCase().replace(/\.html?$/i, '');
  } catch {
    return 'home';
  }
}

function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  return a;
}

const CHEVRON_RIGHT = '<polyline points="9 18 15 12 9 6"/>';

function buildBreadcrumbs(root, meta) {
  const nav = document.createElement('nav');
  nav.className = 'breadcrumbs';
  nav.setAttribute('aria-label', 'Breadcrumb');
  const ol = document.createElement('ol');

  const liHome = document.createElement('li');
  liHome.appendChild(link(root, 'Home'));
  ol.appendChild(liHome);

  const sep = () => {
    const s = document.createElement('span');
    s.className = 'crumb-sep';
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${CHEVRON_RIGHT}</svg>`;
    return s;
  };

  const liCat = document.createElement('li');
  liCat.appendChild(sep());
  const catSpan = document.createElement('span');
  catSpan.textContent = meta.cat;
  liCat.appendChild(catSpan);
  ol.appendChild(liCat);

  const liCur = document.createElement('li');
  liCur.setAttribute('aria-current', 'page');
  liCur.appendChild(sep());
  const curSpan = document.createElement('span');
  curSpan.textContent = meta.name;
  liCur.appendChild(curSpan);
  ol.appendChild(liCur);

  nav.appendChild(ol);
  return nav;
}

export function initToolnav() {
  if (window.__naab_toolnav_inited) return;
  window.__naab_toolnav_inited = true;

  const tab = currentTab();
  const idx = toolMeta.findIndex((t) => t.tab === tab);
  if (idx < 0) return; // home, 404, legal pages: nothing to paginate
  const meta = toolMeta[idx];

  let panel = null;
  try {
    panel = document.querySelector('main .panel');
  } catch { panel = null; }
  if (!panel) return;

  let root = './';
  try {
    root = getRootPath();
  } catch { /* fall back to relative links */ }
  try {
    panel.insertBefore(buildBreadcrumbs(root, meta), panel.firstChild);
  } catch { /* enhancement is best-effort */ }
}
