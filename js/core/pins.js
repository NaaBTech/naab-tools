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
 * NaaB Tools — Core Pinned Tools Module
 * Opt-in pinning, one piece with the link itself: each sidebar tool row
 * carries a small pin icon overlaid at its end. Pinned state shows a
 * filled pin, unpinned an outline pin — no separate section, no layout
 * shift. Persisted in localStorage (`naab_pinned`, validated tab ids
 * only) — disclosed in privacy/. Never leaves the device; clearing site
 * data removes it. Pure enhancement: sidebar works fully without it.
 */

import { toolMeta } from './search.js';
import { toast, storageGet, storageSet } from './utils.js';
import { resyncSidebarInert } from './navigation.js';

const PIN_KEY = 'naab_pinned';
// Outline pin (unpinned) vs filled pin (pinned) — visually distinct states
const PIN_OUTLINE = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
const PIN_FILLED = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';

function loadPinned() {
  try {
    const raw = storageGet(PIN_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const known = new Set(toolMeta.map((t) => t.tab));
    // Dedupe + drop unknown tabs so crafted storage can never bloat the list.
    // Lowercase BEFORE dedupe: ["Encoder","encoder"] must collapse to one tab.
    return [...new Set(arr.filter((t) => typeof t === 'string').map((t) => t.toLowerCase()).filter((t) => known.has(t)))];
  } catch {
    return [];
  }
}

function savePinned(pinned) {
  return storageSet(PIN_KEY, JSON.stringify(pinned));
}

export function initPins() {
  const nav = document.getElementById('catnav');
  if (!nav) return;
  // Burn the init guard only once the nav exists (same pattern as
  // search.js/share.js), so a bootstrap against partial DOM can't
  // permanently disable pinning.
  if (window.__naab_pins_inited) return;
  window.__naab_pins_inited = true;
  const byTab = new Map(toolMeta.map((t) => [t.tab, t]));
  let pinned = loadPinned();

  function paint(btn, on, name) {
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.innerHTML = on ? PIN_FILLED : PIN_OUTLINE;
    btn.title = `Pin ${name}`; // constant label; aria-pressed carries state
    btn.setAttribute('aria-label', `Pin ${name}`);
  }

  const pinButtons = [];
  // One overlay pin per sidebar tool row (home excluded)
  nav.querySelectorAll('.cat-menu li').forEach((li) => {
    const a = li.querySelector('a[data-tab]');
    if (!a || !a.dataset.tab) return;
    const tab = String(a.dataset.tab).toLowerCase();
    if (tab === 'home') return;
    if (!byTab.has(tab) || li.querySelector('button.pin-btn')) return;
    const meta = byTab.get(tab);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pin-btn';
    paint(b, pinned.includes(tab), meta.name);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      pinned = loadPinned(); // another tab may have changed pins since boot
      const on = !pinned.includes(tab);
      const next = on ? [...new Set([...pinned, tab])] : pinned.filter((t) => t !== tab);
      // Persist first: if storage is unavailable (private mode/quota) the
      // painted state must not lie about what survives a reload.
      if (!savePinned(next)) {
        paint(b, pinned.includes(tab), meta.name);
        toast('Pin not saved — browser storage is unavailable');
        return;
      }
      pinned = next;
      paint(b, on, meta.name);
      toast(on ? `Pinned ${meta.name}` : `Unpinned ${meta.name}`);
    });
    li.appendChild(b);
    pinButtons.push({ btn: b, tab, name: meta.name });
  });
  // Cross-tab sync: pinning/unpinning in another tab fires `storage` here
  // (never in the tab that made the change) — repaint so this sidebar does
  // not keep showing the stale state until reload. e.key === null means
  // localStorage.clear(), which also unpins everything.
  try {
    window.addEventListener('storage', (e) => {
      if (e.key !== null && e.key !== PIN_KEY) return;
      pinned = loadPinned();
      pinButtons.forEach(({ btn, tab, name }) => paint(btn, pinned.includes(tab), name));
    });
  } catch { /* storage events are best-effort */ }
  // Pins inject focusable buttons after navigation's initial inert sync —
  // re-apply the hidden-drawer guard so a closed mobile drawer stays untabbable.
  try { resyncSidebarInert(); } catch { /* best-effort */ }
}
