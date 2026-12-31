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
 * NaaB Tools — UUID Generator Tool Module
 * RFC 9562 compliant UUIDv4 (random) and UUIDv7 (48-bit Unix-ms time-ordered + 62 random bits + monotonic counter).
 * Generates ONLY on explicit button click (no auto-generate on load/change).
 */

import { $, toast, copyText, focusResult } from '../core/utils.js';

export function formatOneUuid(u, withHyphens = true, isUpper = false) {
  let hex = String(u || '').replace(/[^0-9a-fA-F]/g, '');
  // Not a UUID-shaped value: return the input untouched instead of silently
  // mangling it into a short/over-long hex string.
  if (hex.length !== 32) return String(u || '');
  if (hex.length === 32 && withHyphens) {
    hex = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }
  return isUpper ? hex.toUpperCase() : hex.toLowerCase();
}

export function initUuidTool() {
  const uuidGenBtn = $('uuidGenerate');
  if (!uuidGenBtn) return;
  const uuidCopyBtn = $('uuidCopy');

  // Version/quantity the displayed UUIDs were generated with; changing
  // either marks them stale (note + Copy disabled) until regenerated.
  // Hyphens/uppercase only reformat in place and never stale the output.
  let uuidLastSnapshot = null;
  let uuidStale = false;
  function syncUuidCopy() {
    const out = $('uuidOutput');
    if (uuidCopyBtn) uuidCopyBtn.disabled = uuidStale || !out || out.classList.contains('empty') || !out.textContent.trim();
  }
  function setUuidStale(stale) {
    uuidStale = !!stale;
    const note = $('uuidStale');
    if (note) note.classList.toggle('is-hidden', !uuidStale);
    const out = $('uuidOutput');
    if (out) out.classList.toggle('is-stale', uuidStale);
    syncUuidCopy();
  }
  function syncUuidStale() {
    if (!uuidLastSnapshot) { setUuidStale(false); return; }
    const out = $('uuidOutput');
    const cur = `${$('uuidVer')?.value || ''}|${$('uuidCount')?.value || ''}`;
    setUuidStale(cur !== uuidLastSnapshot && !!out && !out.classList.contains('empty'));
  }

  function formatUuidBytes(b) {
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
    return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
  }

  function generateV4() {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Secure random generation is unavailable in this browser');
    }
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10
    return formatUuidBytes(b);
  }

  // Monotonicity within the same millisecond (RFC 9562 §6.2 Method 1):
  // rand_a (12 bits) is a fixed-length counter, re-seeded randomly when the
  // millisecond changes and incremented within it; rand_b (62 bits) is
  // freshly random for EVERY UUID. (The previous Method-2 variant incremented
  // the whole previous random value, making same-ms successors predictable
  // from any one UUID — Method 1 keeps ordering without that leak, because
  // rand_a sits in more significant bits than rand_b.)
  let lastTs = 0;
  let lastCounter = null;

  function generateV7() {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Secure random generation is unavailable in this browser');
    }
    // 48-bit big-endian Unix timestamp (ms) + version/variant + 12-bit rand_a counter + 62 random bits.
    const TS_MAX = 0xFFFFFFFFFFFF; // 2^48 - 1
    let ts = Date.now();
    if (ts > TS_MAX) ts = TS_MAX;
    // Clock-regression guard (RFC 9562 §6.2 monotonicity): never go backwards —
    // if the system clock stepped back, reuse lastTs so ordering is preserved.
    if (ts < lastTs) ts = lastTs;
    if (ts > TS_MAX) ts = TS_MAX;
    // rand_b: fresh random bits for every UUID (never derived from the last).
    const randB = new Uint8Array(8);
    crypto.getRandomValues(randB);
    // rand_a counter: random-seeded per millisecond, incremented within it.
    let counter;
    if (ts === lastTs && lastCounter !== null) {
      counter = lastCounter + 1;
      if (counter > 0xfff) {
        // 12-bit counter exhausted within one millisecond (4096+ UUIDs/ms):
        // borrow the next millisecond (RFC 9562 §6.2 allows advancing the
        // timestamp) and restart the counter.
        if (ts < TS_MAX) {
          ts = lastTs + 1;
          counter = 0;
        } else {
          // 48-bit timestamp exhausted — stay valid at TS_MAX with a fresh
          // random counter (monotonic chain breaks; practically unreachable).
          const seed = new Uint8Array(2);
          crypto.getRandomValues(seed);
          counter = ((seed[0] & 0x0f) << 8) | seed[1];
        }
      }
    } else {
      const seed = new Uint8Array(2);
      crypto.getRandomValues(seed);
      counter = ((seed[0] & 0x0f) << 8) | seed[1];
    }
    lastTs = ts;
    lastCounter = counter;
    const b = new Uint8Array(16);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, Math.floor(ts / 0x100000000));
    dv.setUint32(2, ts >>> 0);
    b[6] = ((counter >> 8) & 0x0f) | 0x70; // version 7 + rand_a high 4 bits
    b[7] = counter & 0xff; // rand_a low 8 bits
    b[8] = (randB[0] & 0x3f) | 0x80; // variant 10 + rand_b high 6 bits
    for (let i = 0; i < 7; i++) b[9 + i] = randB[1 + i];
    return formatUuidBytes(b);
  }

  function reformatCurrentOutput() {
    const out = $('uuidOutput');
    if (!out || out.classList.contains('empty') || !out.textContent.trim()) return;
    const hyphensEl = $('uuidHyphens');
    const upperEl = $('uuidUpper');
    const withHyphens = !hyphensEl || hyphensEl.checked !== false;
    const isUpper = !!(upperEl && upperEl.checked);
    const lines = out.textContent.split('\n').filter(Boolean);
    out.textContent = lines.map(line => formatOneUuid(line, withHyphens, isUpper)).join('\n');
  }

  // Note: monotonicity (same-ms ordering + clock-regression guard) holds
  // within a single page session only — lastTs/lastRand live in RAM and
  // reset on reload. Cross-reload ordering is not guaranteed.
  function generateUUIDs(skipFocus = false) {
    const verEl = $('uuidVer');
    const countEl = $('uuidCount');
    const out = $('uuidOutput');
    if (!verEl || !countEl || !out) {
      toast('Tool failed to initialize — please reload the page.');
      return;
    }
    const rawVer = verEl.value;
    const ver = rawVer === 'v7' ? 'v7' : (rawVer === 'v4' ? 'v4' : null);
    if (!ver) {
      toast('Unknown UUID version selected');
      return;
    }
    const count = /^\d+$/.test(String(countEl.value).trim()) ? parseInt(countEl.value, 10) : 1;
    const clamped = Math.min(Math.max(count, 1), 100);
    countEl.value = String(clamped);
    const hyphensEl = $('uuidHyphens');
    const upperEl = $('uuidUpper');
    const withHyphens = !hyphensEl || hyphensEl.checked !== false;
    const isUpper = !!(upperEl && upperEl.checked);
    const results = [];

    try {
      for (let i = 0; i < clamped; i++) {
        const raw = ver === 'v7' ? generateV7() : generateV4();
        results.push(formatOneUuid(raw, withHyphens, isUpper));
      }
    } catch (e) {
      toast(e && e.message ? e.message : 'Generation failed');
      return;
    }

    out.textContent = results.join('\n');
    out.classList.remove('empty');
    uuidLastSnapshot = `${ver}|${clamped}`;
    setUuidStale(false);
    // Random outputs never leave the page except via Copy.
    if (!skipFocus) focusResult(out);
    toast(`${clamped} UUID${clamped > 1 ? 's' : ''} (${ver.toUpperCase()}) generated`);
  }

  uuidGenBtn.addEventListener('click', () => generateUUIDs());
  if ($('uuidHyphens')) $('uuidHyphens').addEventListener('change', reformatCurrentOutput);
  if ($('uuidUpper')) $('uuidUpper').addEventListener('change', reformatCurrentOutput);
  if ($('uuidCount')) {
    $('uuidCount').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        generateUUIDs();
      }
    });
  }

  // NOTE: version/count changes never auto-generate — they only mark
  // generated UUIDs stale. No initial generateUUIDs() call either: output
  // appears only after clicking Generate.
  for (const id of ['uuidVer', 'uuidCount']) {
    const el = $(id);
    if (el) {
      el.addEventListener('input', syncUuidStale);
      el.addEventListener('change', syncUuidStale);
    }
  }

  if ($('uuidCopy')) {
    $('uuidCopy').addEventListener('click', async () => {
      const outEl = $('uuidOutput');
      if (!outEl) return;
      const v = outEl.textContent;
      if (uuidStale || !v || outEl.classList.contains('empty')) {
        toast(uuidStale ? 'Version/quantity changed — generate again before copying' : 'Nothing to copy — click Generate UUIDs first');
        return;
      }
      const ok = await copyText(v);
      toast(ok ? 'UUIDs copied!' : 'Copy failed');
    });
  }
  syncUuidCopy();
}
