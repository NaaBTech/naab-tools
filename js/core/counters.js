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
 * NaaB Tools — Core Counters Module
 * Auto-wires `[data-count-for="inputId"]` elements: live "N chars · M size"
 * readouts under large free-text inputs (encoder / hash / JSON). Plain text,
 * never a live region (screen-reader noise on every keystroke), updated on
 * input events with a cheap byte length via TextEncoder.
 */

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// Grapheme-aware length: emoji/ZWJ sequences count as users see them.
// Falls back to code points (still better than UTF-16 units) where
// Intl.Segmenter is unavailable. The instance is cached: constructing one
// per keystroke plus a full re-encode/re-segment of multi-MB pastes would
// jank the main thread.
let segCache = null;
let segTried = false;
function getSegmenter() {
  if (!segTried) {
    segTried = true;
    try {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        segCache = new Intl.Segmenter('en', { granularity: 'grapheme' });
      }
    } catch { /* fall through to code points */ }
  }
  return segCache;
}
function charCount(s) {
  try {
    const seg = getSegmenter();
    // Never spread a multi-MB segmentation into an array ([...seg.segment(s)]
    // allocates one object per grapheme and OOMs on large pastes — count iteratively.
    if (seg) {
      let n = 0;
      for (const _ of seg.segment(s)) n++;
      return n;
    }
  } catch { /* fall through */ }
  // Code-point fallback WITHOUT materializing an array: [...s] allocates one
  // entry per code point (~40 MB for a 5 MB paste) on engines without
  // Intl.Segmenter. Counting surrogate pairs in place is O(1) memory.
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xDC00 && d <= 0xDFFF) i++;
    }
    n++;
  }
  return n;
}

let encCache = null;
function byteLen(s) {
  try {
    if (!encCache) encCache = new TextEncoder();
    return encCache.encode(s).length;
  } catch {
    return s.length;
  }
}

export function countText(text) {
  const s = String(text == null ? '' : text);
  const bytes = byteLen(s);
  return `${charCount(s).toLocaleString('en-US')} chars · ${fmtSize(bytes)}`;
}

export function initCounters() {
  if (window.__naab_counters_inited) return;
  window.__naab_counters_inited = true;

  document.querySelectorAll('[data-count-for]').forEach((out) => {
    const target = document.getElementById(out.dataset.countFor);
    if (!target) return;
    // rAF-coalesce every update: countText full-encodes + grapheme-segments the
    // value, so at most one run per frame regardless of payload size. Typing
    // bursts between frames collapse into a single count instead of paying
    // encode+segment per keystroke. Explicit refreshCounters() stays sync.
    let queued = false;
    const run = () => {
      queued = false;
      try {
        out.textContent = countText(targetValue(target));
      } catch { /* best-effort */ }
    };
    const update = (e) => {
      // Programmatic (untrusted) input events — Undo restores, Clear, sample
      // loaders, file drops — are discrete completed actions: refresh the
      // readout synchronously instead of leaving a stale value until the
      // next animation frame. Trusted typing keeps the rAF coalescing above.
      if (!e || e.isTrusted === false || document.hidden || !window.requestAnimationFrame) {
        run();
        return;
      }
      if (queued) return;
      queued = true;
      try {
        window.requestAnimationFrame(run);
      } catch { run(); }
    };
    target.addEventListener('input', update);
    if (target.form) target.form.addEventListener('reset', () => setTimeout(update, 0));
    update();
  });
}

function targetValue(target) {
  try {
    if (typeof target.value === 'string') return target.value;
    if (typeof target.textContent === 'string') return target.textContent;
  } catch { /* ignore */ }
  return '';
}

// Re-syncs every counter with its current field value. Called once after
// tool initialization so readouts never sit at a stale "0 chars".
export function refreshCounters() {
  try {
    document.querySelectorAll('[data-count-for]').forEach((out) => {
      const target = document.getElementById(out.dataset.countFor);
      if (!target) return;
      out.textContent = countText(targetValue(target));
    });
  } catch { /* best-effort */ }
}
