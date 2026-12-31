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
 * NaaB Tools — Core Utilities Module
 * Safe DOM manipulation, storage wrappers, clipboard, toast, file drop, and encoding helpers.
 */

// Selector helper (string-coerced so getElementById({}) can't throw on
// "[object Object]" lookups — returns null for missing ids like the native)
export const $ = (id) => {
  try {
    return document.getElementById(String(id));
  } catch {
    return null;
  }
};

// Safe storage access (prevents exceptions when storage is blocked in private/sandboxed windows)
export function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Storage quota or disabled in iframe/sandbox
    return false;
  }
}

export function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage disabled in iframe/sandbox
  }
}

// Get root path relative to current page location.
// Falls back to a location-derived value so search links never resolve to
// nested duplicates (e.g. /hash/hash/) when data-root is missing.
export function getRootPath() {
  const attr = (document.body && document.body.dataset.root) ||
         (document.documentElement && document.documentElement.dataset.root);
  if (typeof attr === 'string' && attr) return attr.endsWith('/') ? attr : attr + '/';
  try {
    let path = String(window.location.pathname || '/').replace(/\/index\.html?$/i, '');
    const segs = path.split('/').filter(Boolean);
    // Drop a trailing filename (e.g. /encoder.html) — only dirs count.
    // A dot alone is not enough (version dirs like /v1.2/ are real dirs):
    // only strip when the last segment looks like a file (has an extension).
    if (segs.length && !path.endsWith('/') && /\.[a-z0-9]{1,8}$/i.test(segs[segs.length - 1])) segs.pop();
    if (segs.length === 0) return './';
    return '../'.repeat(segs.length);
  } catch {
    return './';
  }
}

// Escape HTML entities to prevent DOM XSS
const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};
export function escapeHtml(s) {
  if (s == null) return '';
  try {
    return String(s).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
  } catch {
    return '';
  }
}

// Toast notification (single element, restart-safe)
// The message is mirrored into #srStatus (the sole announcer) so screen
// readers hear it exactly once. #toast keeps its static role="status" markup
// (asserted by the e2e live-region contract) but is pinned aria-hidden="true"
// whenever shown: aria-hidden removes it from the accessibility tree even
// while visibility:visible, so the two regions can never double-announce
// ("Copied! Copied!") the way the old remove-aria-hidden dance did.
export function toast(msg) {
  const t = $('toast');
  const sr = $('srStatus');
  // Cap toast length: a crafted multi-MB message would freeze the UI thread
  // on textContent + layout. truncateSafe keeps graphemes intact.
  let safe = msg;
  try {
    safe = truncateSafe(msg, 500);
  } catch { safe = String(msg || '').slice(0, 500); }
  if (sr) {
    try { sr.textContent = ''; } catch { /* ignore */ }
    // Force reflow so repeated identical messages re-announce
    void (sr && sr.offsetWidth);
    try { sr.textContent = safe; } catch { /* ignore */ }
  }
  if (!t) return;
  t.textContent = safe;
  // Visual-only: pin aria-hidden BEFORE the .show visibility flip (see above).
  try { t.setAttribute('aria-hidden', 'true'); } catch { /* ignore */ }
  t.classList.remove('show');
  // Force reflow so rapid successive toasts restart the animation
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toast._t);
  const duration = String(msg || '').length > 60 ? 4000 : 3000;
  toast._t = setTimeout(() => {
    t.classList.remove('show');
    try { t.setAttribute('aria-hidden', 'true'); } catch { /* ignore */ }
  }, duration);
}

// Robust async clipboard copy with fallback (preserves focus)
export async function copyText(text) {
  const prevFocus = (typeof document !== 'undefined' && document.activeElement) || null;
  const restoreFocus = () => {
    try {
      if (prevFocus && document.contains(prevFocus) && typeof prevFocus.focus === 'function') {
        prevFocus.focus({ preventScroll: true });
      }
    } catch { /* focus restore is best-effort */ }
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to document.execCommand
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.top = '-9999px';
  ta.style.opacity = '0';
  ta.setAttribute('aria-hidden', 'true');
  // NOTE: no readonly — iOS Safari refuses to select readonly textareas.
  ta.removeAttribute('readonly');
  document.body.appendChild(ta);
  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch { /* older browsers */ }
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    if (ta.parentNode) document.body.removeChild(ta);
    restoreFocus();
  }
  return !!ok;
}

// In-memory Undo affordance for destructive Clear actions. Nothing is
// persisted: the snapshot lives only in the caller's closure and the bar
// disappears after the timeout (or when replaced by a newer Clear).
let undoEl = null;
let undoTimer = null;
let undoKeyHandler = null;
function hideUndo() {
  if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
  if (undoKeyHandler) {
    try { document.removeEventListener('keydown', undoKeyHandler, true); } catch { /* ignore */ }
    undoKeyHandler = null;
  }
  if (undoEl) undoEl.classList.remove('show');
}
export function showUndo(message, onUndo, duration = 8000) {
  if (typeof document === 'undefined' || !document.body) return;
  if (!undoEl) {
    undoEl = document.createElement('div');
    undoEl.className = 'undo-bar';
    undoEl.id = 'undoBar';
    undoEl.setAttribute('role', 'status');
    undoEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(undoEl);
  }
  clearTimeout(undoTimer);
  if (undoKeyHandler) {
    try { document.removeEventListener('keydown', undoKeyHandler, true); } catch { /* ignore */ }
    undoKeyHandler = null;
  }
  undoEl.replaceChildren();
  const label = document.createElement('span');
  label.textContent = String(message || 'Cleared');
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'btn btn-xs';
  action.textContent = 'Undo';
  action.addEventListener('click', () => {
    hideUndo();
    try { onUndo(); } catch { /* a failed restore must not break the page */ }
  });
  undoEl.appendChild(label);
  undoEl.appendChild(action);
  undoEl.classList.add('show');
  // Keyboard path: the bar sits at the end of <body>, so reaching its button
  // by Tab within the 8s window is unrealistic on long pages. Ctrl/Cmd+Z
  // triggers the same restore — except inside editable fields WITH content,
  // where the browser's native text undo must keep working. An EMPTY
  // editable is the post-Clear state several tools focus right after
  // showUndo (script-set value: native undo has nothing to restore there),
  // so the bar shortcut applies there too.
// Non-text inputs carry non-empty default .value strings ('on', slider numeric
// value) yet have no browser text undo — never let them suppress Ctrl/Cmd+Z
// for the Undo bar.
const NON_TEXT_INPUT_TYPES = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'hidden', 'image']);

  undoKeyHandler = (e) => {
    if (e.repeat || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const k = String(e.key || '').toLowerCase();
    if (k !== 'z' && !(e.code === 'KeyZ' && !/^[a-z]$/.test(k))) return;
    const t = e.target;
    try {
      if (t && t.tagName === 'SELECT') return;
      if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !NON_TEXT_INPUT_TYPES.has(String(t.type || '').toLowerCase())))) {
        if (typeof t.value === 'string' && t.value !== '') return;
      } else if (t && t.isContentEditable) {
        if ((t.textContent || '') !== '') return;
      }
    } catch { /* target check is best-effort */ }
    e.preventDefault();
    hideUndo();
    try { onUndo(); } catch { /* a failed restore must not break the page */ }
  };
  try { document.addEventListener('keydown', undoKeyHandler, true); } catch { undoKeyHandler = null; }
  undoTimer = setTimeout(hideUndo, duration);
}

// Ctrl/Cmd+Enter is the conventional "run" shortcut in developer tools.
export function onCtrlEnter(el, fn) {
  if (!el || typeof fn !== 'function') return;
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      fn();
    }
  });
}

// DOM clearing helper
export function clearChildren(el) {
  if (el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
}

// Safe badge node builder (class allowlisted so a future caller can never
// inject arbitrary classes via a user-controlled value)
const BADGE_CLASSES = new Set(['ok', 'warn', 'err', 'info', 'muted']);
export function makeBadge(cls, text) {
  const s = document.createElement('span');
  const safeCls = BADGE_CLASSES.has(String(cls)) ? String(cls) : 'info';
  s.className = 'badge ' + safeCls;
  s.textContent = text;
  return s;
}

// Safe muted text node builder
export function makeMuted(text) {
  const s = document.createElement('span');
  s.className = 'muted';
  s.textContent = text;
  return s;
}

// Safe spinner loader node builder
export function makeSpinner(text) {
  const wrap = document.createElement('span');
  const sp = document.createElement('span');
  sp.className = 'spinner';
  wrap.appendChild(sp);
  if (text) wrap.appendChild(document.createTextNode(' ' + text));
  return wrap;
}

// Safe table renderer using DOM text nodes
export function renderTableSafe(rows) {
  const table = document.createElement('table');
  table.className = 'results';
  const tbody = document.createElement('tbody');
  if (!Array.isArray(rows)) {
    table.appendChild(tbody);
    return table;
  }
  rows.forEach(r => {
    if (!Array.isArray(r)) return;
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.setAttribute('scope', 'row');
    th.textContent = r[0] ?? '';
    const td = document.createElement('td');
    td.textContent = r[1] ?? '';
    tr.appendChild(th);
    tr.appendChild(td);
    if (r.length > 2 && r[2] !== undefined) {
      const td2 = document.createElement('td');
      td2.className = 'rec-count';
      td2.textContent = r[2] > 0 ? r[2] + ' rec' : '—';
      tr.appendChild(td2);
    }
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return table;
}

// Base64 and string conversion helpers with UTF-8 and chunked large-buffer support
export function b64encode(str) {
  if (typeof str !== 'string') throw new Error('Cannot Base64-encode a non-string value');
  const bytes = new TextEncoder().encode(str);
  const CHUNK_SIZE = 8192;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    bin += String.fromCharCode.apply(null, chunk);
  }
  return btoa(bin);
}

export function bytesToB64(bufOrBytes) {
  let bytes;
  if (bufOrBytes instanceof Uint8Array) bytes = bufOrBytes;
  else if (bufOrBytes instanceof ArrayBuffer) bytes = new Uint8Array(bufOrBytes);
  else if (Array.isArray(bufOrBytes)) {
    for (const v of bufOrBytes) {
      if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error('bytesToB64 expects byte values 0-255');
    }
    bytes = Uint8Array.from(bufOrBytes);
  }
  else throw new Error('bytesToB64 expects Uint8Array, ArrayBuffer or number array');
  const CHUNK_SIZE = 8192;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    bin += String.fromCharCode.apply(null, chunk);
  }
  return btoa(bin);
}

export function normalizeB64Payload(str, urlSafe = false) {
  if (typeof str !== 'string') return null;
  let clean = str.replace(/\s+/g, '');
  if (!clean) return '';
  if (urlSafe) clean = clean.replace(/-/g, '+').replace(/_/g, '/');
  // Reject over-padding (tailPad > 2) and explicit padding that mismatches
  // the 4-char quantum (e.g. AAAA==, YWI==, YW=), while preserving unpadded
  // compatibility (e.g. "YWI") when no '=' is present.
  const tailPad = (clean.match(/=+$/) || [''])[0].length;
  if (tailPad > 2) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  const noPad = clean.replace(/=+$/, '');
  if (!noPad || noPad.length % 4 === 1) return null;
  const expectedPad = (4 - (noPad.length % 4)) % 4;
  if (tailPad > 0 && tailPad !== expectedPad) return null;
  return noPad + '='.repeat(expectedPad);
}

export function b64decode(str) {
  const padded = normalizeB64Payload(str, false);
  if (padded === null) throw new Error('Invalid Base64 format or malformed padding');
  if (!padded) return '';
  try {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // ignoreBOM: keep a leading U+FEFF as content so encode->decode round-trips
    // (the default silently strips it).
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (err) {
    throw new Error('Invalid Base64 or malformed UTF-8 payload');
  }
}

export function strToUtf8BinStr(str) {
  if (typeof str !== 'string') throw new Error('Cannot encode a non-string value');
  const bytes = new TextEncoder().encode(str);
  const CHUNK_SIZE = 8192;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    bin += String.fromCharCode.apply(null, chunk);
  }
  return bin;
}

export function b64urlEncode(str) {
  return b64encode(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(str) {
  // Validate/normalize before padding so malformed '=' counts (e.g. YW=)
  // cannot be repaired to the next multiple of 4 before b64decode inspects them.
  const padded = normalizeB64Payload(str, true);
  if (padded === null) throw new Error('Invalid Base64URL');
  return b64decode(padded);
}

export function b64urlToBytes(str) {
  try {
    const padded = normalizeB64Payload(str, true);
    if (padded === null) throw new Error('Invalid Base64URL');
    if (!padded) return new Uint8Array(0);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch (err) {
    if (err && /Invalid Base64URL/.test(err.message)) throw err;
    throw new Error('Invalid Base64URL');
  }
}

// Move keyboard focus to a result region after an explicit Run action.
// preventScroll avoids layout jumps; existing aria-live regions still announce
// the result for screen readers, while sighted keyboard users land where the
// next Tab continues (e.g. onto the Copy button).
export function focusResult(el) {
  if (!el) return;
  try {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  } catch {
    // Focus is best-effort
  }
}

// Surrogate-safe truncation: prefers Intl.Segmenter (grapheme) so ZWJ emoji
// sequences are never split; falls back to surrogate-pair guard.
export function truncateSafe(s, n) {
  const len = Number(n);
  const budget = !Number.isFinite(len) || len < 0 ? 0 : Math.floor(len);
  const str = String(s == null ? '' : s);
  if (str.length <= budget) return str;
  if (budget === 0) return '';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      let out = '';
      let count = 0;
      for (const { segment } of seg.segment(str)) {
        if (out.length + segment.length > budget) break;
        out += segment;
        count++;
        if (count > budget + 16) break; // safety: never loop forever on odd input
      }
      // A single leading grapheme can exceed a tiny budget (e.g. family emoji
      // in n=2): fall through to the unit-safe slice instead of returning "".
      if (out) return out;
    }
  } catch { /* fall through to surrogate guard */ }
  let cut = budget;
  const prev = str.charCodeAt(cut - 1);
  const next = str.charCodeAt(cut);
  if (prev >= 0xD800 && prev <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) cut -= 1;
  return str.slice(0, cut);
}

// Strip a leading BOM pasted from files (encoder preserves it on encode but
// must not reject it on decode; JSON already strips it separately).
export function stripBom(s) {
  const str = String(s == null ? '' : s);
  return str.charCodeAt(0) === 0xFEFF ? str.slice(1) : str;
}

/**
 * Attaches drag-and-drop file reading to a textarea or container element.
 * Reads file text content via FileReader and dispatches input/change events.
 */
// Per-target drop generation, shared across attachFileDrop calls on the
// same element: every file drop bumps it, and a read that finishes after a
// newer drop started is discarded. Without this, a slow earlier file
// (large, cold disk) overwrote the newer drop the user actually wanted —
// callers without their own sequence token (regex, diff, codeshot) had no
// protection at all.
const fileDropGenerations = typeof WeakMap === 'function' ? new WeakMap() : null;

export function attachFileDrop(target, onLoaded, { maxSize = 5 * 1024 * 1024, onDropStart } = {}) {
  const el = typeof target === 'string' ? $(target) : target;
  if (!el) return;
  let localGeneration = 0;
  const bumpGeneration = () => {
    if (fileDropGenerations) {
      const next = (fileDropGenerations.get(el) || 0) + 1;
      fileDropGenerations.set(el, next);
      return next;
    }
    return ++localGeneration;
  };
  const currentGeneration = () => (fileDropGenerations
    ? (fileDropGenerations.get(el) || 0)
    : localGeneration);
  const dragHasFiles = (e) => {
    const types = e.dataTransfer && e.dataTransfer.types;
    return !!types && Array.from(types).includes('Files');
  };
  el.addEventListener('dragover', (e) => {
    // Only intercept file drags: preventDefault on a text drag would
    // swallow the native "drag selected text into the textarea" drop.
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    el.classList.add('dragover');
  });
  el.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    el.classList.remove('dragover');
  });
  el.addEventListener('drop', (e) => {
    el.classList.remove('dragover');
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return; // text drop: let the browser insert it
    e.preventDefault();
    if (files.length > 1) toast('Multiple files dropped — loading the first one only');
    const file = files[0];
    // Bump before the size check: even a rejected drop supersedes an
    // earlier pending read (the user's newest intent wins).
    const generation = bumpGeneration();
    // Optional drop-start signal, fired synchronously before the async read
    // (and before the size check, so even a rejected drop supersedes an
    // earlier pending read). Its return value is handed to onLoaded as a
    // third argument, letting callers capture a sequence token at drop time:
    // edits made while the file reads can then invalidate the late result
    // instead of being silently overwritten by it.
    const dropToken = typeof onDropStart === 'function' ? onDropStart(file) : undefined;
    if (file.size > maxSize) {
      toast(`File too large (max ${Math.round(maxSize / (1024 * 1024))} MB)`);
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      // A newer drop started while this file was reading — discard the
      // stale result (and its toast) instead of overwriting the newer one.
      if (generation !== currentGeneration()) return;
      const text = String(ev.target.result || '');
      let loaded = true;
      if (typeof onLoaded === 'function') {
        loaded = onLoaded(text, file, dropToken) !== false;
      } else if ('value' in el) {
        el.value = text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (loaded) toast('Loaded ' + file.name);
    };
    reader.onerror = () => {
      if (generation === currentGeneration()) toast('Failed to read file');
    };
    reader.readAsText(file);
  });
}

export * from './validators.js';

