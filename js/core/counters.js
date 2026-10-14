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
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
    if (seg) return [...seg.segment(s)].length;
  } catch { /* fall through */ }
  return [...s].length;
}

export function countText(text) {
  const s = String(text == null ? '' : text);
  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(s).length;
  } catch {
    bytes = s.length;
  }
  return `${charCount(s).toLocaleString('en-US')} chars · ${fmtSize(bytes)}`;
}

export function initCounters() {
  if (window.__naab_counters_inited) return;
  window.__naab_counters_inited = true;

  document.querySelectorAll('[data-count-for]').forEach((out) => {
    const target = document.getElementById(out.dataset.countFor);
    if (!target) return;
    // rAF-throttled: a multi-MB paste fires input events in bursts, and each
    // update re-encodes + re-segments the whole value. Trailing-edge only —
    // the readout always converges to the latest value.
    let queued = false;
    const update = () => {
      if (queued) return;
      queued = true;
      const run = () => {
        queued = false;
        try {
          out.textContent = countText(target.value);
        } catch { /* best-effort */ }
      };
      try {
        if (window.requestAnimationFrame) window.requestAnimationFrame(run);
        else run();
      } catch { run(); }
    };
    target.addEventListener('input', update);
    update();
  });
}

// Re-syncs every counter with its current field value. Called once after
// tool initialization because deep-link restore fills fields programmatically
// (no input events), which would otherwise leave stale "0 chars" readouts.
export function refreshCounters() {
  try {
    document.querySelectorAll('[data-count-for]').forEach((out) => {
      const target = document.getElementById(out.dataset.countFor);
      if (!target) return;
      out.textContent = countText(target.value);
    });
  } catch { /* best-effort */ }
}
