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
 * NaaB Tools — JSON Parser & Formatter Tool Module
 * Syntax-highlighted formatted view, interactive collapsible tree with
 * bidirectional path highlighting, precise error locations, and drag & drop.
 */

import { $, escapeHtml, toast, copyText, focusResult, clearChildren, makeBadge, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';

// Pure (testable): scan every number token outside strings, whole-token aware
// (intpart [.frac] [exp] consumed as one token, so fraction digits are never
// rescanned as a plain integer). Reports two hazards float64 JSON.parse hides:
//   unsafeInt — a plain integer beyond Number.MAX_SAFE_INTEGER (9007199254740991)
//               that gets silently rounded;
//   overflow  — a float/exponent token past float64 range (1e999) that parses
//               to Infinity and would re-serialize as `null` on copy;
//   underflow — a non-zero float too small for float64 (1e-999) that parses
//               to exactly 0 and would re-serialize as `0` on copy;
//   negativeZero — a -0 token (-0, -0.0, -0e5) that parses to -0 but
//               re-serializes as `0`, silently dropping the sign.
// String contents (hashes, UUIDs, phone numbers) are skipped.
// Fast path for float/exponent tokens: most can be cleared by magnitude and
// shape alone, without Number()/String()/regex work per token (a float-heavy
// multi-MB document previously spent seconds in the exact-decimal check).
// Returns true only when the token could overflow/underflow float64 or be an
// integer-valued token large enough to lose digits:
//   floorLog10 >= 308  -> may overflow (below that, value < 1e308, finite)
//   floorLog10 <= -324 -> may underflow to 0 (above that, >= 1e-323, non-zero)
//   integer-valued with > 15 digits -> may exceed the exact-integer range
// Non-integer fractions are never corruption by this tool's definition, and
// integer-valued tokens of <= 15 digits are < 1e15, hence exact.
function needsFloatSafetyCheck(s, intStart, intEnd, fracStart, fracEnd, expVal) {
  const fracLen = fracStart >= 0 ? fracEnd - fracStart : 0;
  const totalDigits = (intEnd - intStart) + fracLen;
  // Locate first/last non-zero digit in the combined int+frac digit run.
  let firstNz = -1;
  let lastNz = -1;
  let pos = 0;
  for (let k = intStart; k < intEnd; k++, pos++) {
    if (s[k] !== '0') { if (firstNz < 0) firstNz = pos; lastNz = pos; }
  }
  if (fracStart >= 0) {
    for (let k = fracStart; k < fracEnd; k++, pos++) {
      if (s[k] !== '0') { if (firstNz < 0) firstNz = pos; lastNz = pos; }
    }
  }
  if (firstNz < 0) return false; // zero mantissa: 0e999 / 0.0e-999 are exactly 0
  const floorLog10 = (totalDigits - 1 - firstNz) + (expVal - fracLen);
  if (floorLog10 >= 308 || floorLog10 <= -324) return true;
  const trailingZeros = totalDigits - 1 - lastNz;
  const exp10 = expVal - fracLen + trailingZeros;
  if (exp10 < 0) return false; // non-integer fraction: approximation by nature
  const sigDigits = lastNz - firstNz + 1;
  return sigDigits + exp10 > 15;
}

function scanNumberSafety(src) {
  const s = String(src == null ? '' : src);
  const n = s.length;
  let i = 0;
  let inStr = false;
  let esc = false;
  let unsafeInt = false;
  let overflow = false;
  let underflow = false;
  let negativeZero = false;
  while (i < n) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') { inStr = true; i++; continue; }
    if ((c >= '0' && c <= '9') || c === '-') {
      let j = i;
      if (s[j] === '-') j++;
      const intStart = j;
      while (j < n && s[j] >= '0' && s[j] <= '9') j++;
      if (j === intStart) { i++; continue; } // bare '-' — not a number token
      const intEnd = j;
      let isFloat = false;
      let fracStart = -1;
      let fracEnd = -1;
      if (s[j] === '.') {
        isFloat = true;
        j++;
        fracStart = j;
        while (j < n && s[j] >= '0' && s[j] <= '9') j++;
        fracEnd = j;
      }
      let expVal = 0;
      if (s[j] === 'e' || s[j] === 'E') {
        isFloat = true;
        j++;
        let expSign = 1;
        if (s[j] === '+' || s[j] === '-') { if (s[j] === '-') expSign = -1; j++; }
        // Cap the exponent: beyond ±1e6 the exact value cannot change any
        // overflow/underflow/integer verdict below.
        let e = 0;
        while (j < n && s[j] >= '0' && s[j] <= '9') { if (e < 1000000) e = e * 10 + (s.charCodeAt(j) - 48); j++; }
        expVal = expSign * e;
      }
      // Negative zero in any spelling (-0, -0.0, -0e5): JSON.parse keeps
      // -0 but JSON.stringify emits 0, so re-serialization loses the sign
      // exactly like the unsafe-number hazards. A zero mantissa is the
      // whole test — exponent magnitude cannot change it (-0e999 is -0).
      if (s[i] === '-') {
        let zeroMantissa = true;
        for (let k = intStart; k < intEnd && zeroMantissa; k++) {
          if (s[k] !== '0') zeroMantissa = false;
        }
        if (zeroMantissa && fracStart >= 0) {
          for (let k = fracStart; k < fracEnd && zeroMantissa; k++) {
            if (s[k] !== '0') zeroMantissa = false;
          }
        }
        if (zeroMantissa) negativeZero = true;
      }
      if (!isFloat) {
        // Significant-digit count + (only at exactly 16 digits) a lexicographic
        // compare against MAX_SAFE_INTEGER — no slice/replace per token.
        let sigStart = intStart;
        while (sigStart < intEnd && s[sigStart] === '0') sigStart++;
        const sigLen = intEnd - sigStart;
        if (sigLen > 16) {
          unsafeInt = true;
        } else if (sigLen === 16) {
          const maxSafe = '9007199254740991';
          for (let k = 0; k < 16; k++) {
            if (s[sigStart + k] !== maxSafe[k]) {
              if (s[sigStart + k] > maxSafe[k]) unsafeInt = true;
              break;
            }
          }
        }
      } else if (needsFloatSafetyCheck(s, intStart, intEnd, fracStart, fracEnd, expVal)) {
        const tok = s.slice(i, j);
        const num = Number(tok);
        if (!Number.isFinite(num)) {
          overflow = true;
        } else {
          // Underflow: a non-zero mantissa that collapses to exactly 0
          // (1e-999) — re-serialization would silently export 0.
          if (num === 0 && /[1-9]/.test(tok.split(/[eE]/)[0])) underflow = true;
          // Corruption check: does re-serializing the double change the
          // MATHEMATICAL value? 9e99 / 1e308 round-trip exactly ("9e+99",
          // "1e+308") and are safe float64 values; 9007199254740993e0 ->
          // 9007199254740992 and 1e-999 -> 0 are not. Compare both token and
          // String(num) as exact decimals D * 10^exp10 (zeros stripped).
          const parseDecimal = (t) => {
            const m = /^-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(t);
            if (!m) return null;
            let digits = (m[1] + (m[2] || '')).replace(/^0+/, '');
            if (!digits) return { zero: true };
            let exp10 = (m[3] ? parseInt(m[3], 10) : 0) - (m[2] ? m[2].length : 0);
            let tz = 0;
            while (tz < digits.length && digits[digits.length - 1 - tz] === '0') tz++;
            if (tz) { digits = digits.slice(0, digits.length - tz); exp10 += tz; }
            return { digits, exp10 };
          };
          const decA = parseDecimal(tok);
          const decB = parseDecimal(String(num));
          if (decA && decB) {
            const equal = (decA.zero && decB.zero) ||
              (!decA.zero && !decB.zero && decA.digits === decB.digits && decA.exp10 === decB.exp10);
            // Only integer-valued tokens count as corruption here: long
            // decimal fractions (0.12345678901234567890) are float64
            // approximations by nature and round-trip the double exactly,
            // while an integer token whose digits change (…993 -> …992)
            // silently corrupts data. 9e99/1e308 are integer-valued but
            // re-serialize to the identical mathematical value — safe.
            const integerValued = decA.zero || decA.exp10 >= 0;
            if (!equal && integerValued) unsafeInt = true;
          }
        }
      }
      i = j;
      continue;
    }
    i++;
  }
  return { unsafeInt, overflow, underflow, negativeZero };
}

export function hasUnsafeIntegers(src) {
  const r = scanNumberSafety(src);
  return r.unsafeInt || r.overflow || r.underflow || r.negativeZero;
}

export function hasJsonNegativeZero(src) {
  return scanNumberSafety(src).negativeZero;
}

export function hasJsonOverflow(src) {
  return scanNumberSafety(src).overflow;
}

// Pure (testable): true when re-serializing the parsed value would change
// key order. JavaScript objects order integer-like keys first (ascending),
// so {"b":1,"2":2,"a":3} stringifies as {"2":2,"b":1,"a":3} — silently
// rewriting the document despite the "only whitespace changes" promise.
// Compare the source key sequence (strings followed by ':') with a DFS
// walk of the parsed value; duplicate keys also count as changed (the
// last-wins collapse is already warned about separately).
export function jsonKeyOrderChanged(src, parsed) {
  // Linear string-aware scan (same state machine as findDuplicateKey). The
  // previous global regex /"((?:\\.|[^"\\])*)"\s*:/g backtracked
  // quadratically on quote-heavy strings (32 KB took ~2.5 s). No key-count
  // cap: the old >200k bail-out returned false, silently disabling the
  // verbatim-copy protection on exactly the large documents that need it;
  // the linear scan makes the cap unnecessary (input is already <= 5 MiB).
  const s = String(src == null ? '' : src);
  const n = s.length;
  const sourceKeys = [];
  const stack = []; // true for objects, false for arrays
  let i = 0;
  let inStr = false;
  let esc = false;
  let strStart = 0;
  while (i < n) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') {
        inStr = false;
        let j = i + 1;
        while (j < n && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n' || s[j] === '\r')) j++;
        if (j < n && s[j] === ':' && stack.length && stack[stack.length - 1]) {
          const rawKey = s.slice(strStart, i);
          let key = rawKey;
          if (rawKey.includes('\\')) {
            try { key = JSON.parse('"' + rawKey + '"'); } catch { key = rawKey; }
          }
          sourceKeys.push(key);
        }
      }
      i++;
      continue;
    }
    if (c === '"') { inStr = true; esc = false; strStart = i + 1; i++; continue; }
    if (c === '{') stack.push(true);
    else if (c === '[') stack.push(false);
    else if (c === '}' || c === ']') stack.pop();
    i++;
  }
  if (!sourceKeys.length) return false;
  // DFS pre-order of the parsed value (key, subtree, key, ...) matching
  // source order. Duplicate keys collapse in the parsed object, so a length
  // mismatch also reports changed.
  const parsedKeys = [];
  const seen = new Set();
  const work = [{ k: null, val: parsed }];
  while (work.length) {
    const f = work.pop();
    if (f.k !== null) parsedKeys.push(f.k);
    const val = f.val;
    if (!val || typeof val !== 'object' || seen.has(val)) continue;
    seen.add(val);
    if (Array.isArray(val)) {
      for (let idx = val.length - 1; idx >= 0; idx--) work.push({ k: null, val: val[idx] });
    } else {
      const keys = Object.keys(val);
      for (let idx = keys.length - 1; idx >= 0; idx--) work.push({ k: keys[idx], val: val[keys[idx]] });
    }
  }
  if (sourceKeys.length !== parsedKeys.length) return true;
  return sourceKeys.some((k, idx) => k !== parsedKeys[idx]);
}

// Pure (testable): deepest [/{ nesting outside strings. JSON.parse accepts
// documents far deeper than JSON.stringify can serialize (V8 throws RangeError
// around depth ~4000), so display paths pre-check this before stringifying.
export function maxJsonDepth(src) {
  const s = String(src == null ? '' : src);
  let depth = 0;
  let max = 0;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') { depth++; if (depth > max) max = depth; }
    else if (c === ']' || c === '}') depth = Math.max(0, depth - 1);
  }
  return max;
}

// Depth at/under which JSON.stringify is relied on for pretty/minified copies.
// V8's serializer comfortably handles 1000; the recursive view renderers are
// separately depth-capped at 150, so deeper documents still display (capped).
const JSON_STRINGIFY_SAFE_DEPTH = 1000;

// Pure (testable): first duplicate object key, or null. JSON.parse applies
// last-wins silently, so a formatter should surface it. String-aware scan;
// keys are compared by decoded value, so {"a":1,"\u0061":2} is still reported
// as a duplicate of "a".
export function findDuplicateKey(src) {
  const s = String(src == null ? '' : src);
  const n = s.length;
  const stack = []; // parallel to open braces: Set of keys, or null for arrays
  let i = 0;
  let inStr = false;
  let esc = false;
  let strStart = 0;
  while (i < n) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') {
        inStr = false;
        // A string is a key iff the next non-space char is ':'.
        let j = i + 1;
        while (j < n && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n' || s[j] === '\r')) j++;
        if (j < n && s[j] === ':' && stack.length && stack[stack.length - 1]) {
          const rawKey = s.slice(strStart, i);
          // Decode escapes so differently-spelled keys collide like they do
          // after JSON.parse. Wrapping the body in quotes is safe: the scan
          // stopped at the terminating quote, and a failure just falls back.
          let key = rawKey;
          if (rawKey.includes('\\')) {
            try { key = JSON.parse('"' + rawKey + '"'); } catch { key = rawKey; }
          }
          const set = stack[stack.length - 1];
          if (set.has(key)) return key.slice(0, 64);
          set.add(key);
        }
      }
      i++;
      continue;
    }
    if (c === '"') { inStr = true; esc = false; strStart = i + 1; i++; continue; }
    if (c === '{') stack.push(new Set());
    else if (c === '[') stack.push(null);
    else if (c === '}' || c === ']') stack.pop();
    i++;
  }
  return null;
}

// Pure (testable): locate the first JSON syntax error. Modern V8 no longer
// includes "at position N" in JSON.parse errors (e.g. `{"a": }` reports only
// "Unexpected token '}'"), which left the tool's line/column display empty.
// This scanner returns { index, message } for the first offending character
// (or null when valid). It runs ONLY after JSON.parse already failed.
export function findJsonSyntaxError(src) {
  const s = String(src == null ? '' : src);
  const n = s.length;
  let i = 0;
  const fail = (index, message) => ({ index: Math.min(Math.max(index, 0), n), message });
  const ws = () => {
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++;
      else break;
    }
  };
  const isDigit = (c) => c >= '0' && c <= '9';

  function parseString() {
    if (s[i] !== '"') return fail(i, 'Expected a string in double quotes');
    i++;
    while (i < n) {
      const c = s[i];
      if (c === '"') { i++; return null; }
      if (c === '\\') {
        i++;
        if (i >= n) return fail(i, 'Unterminated escape sequence in string');
        const e = s[i];
        if (e === 'u') {
          i++;
          for (let k = 0; k < 4; k++, i++) {
            if (!/^[0-9a-fA-F]$/.test(s[i] || '')) return fail(i, 'Invalid \\u escape in string');
          }
          continue;
        }
        if (!'"\\/bfnrt'.includes(e)) return fail(i, 'Invalid escape character in string');
        i++;
        continue;
      }
      if (c.charCodeAt(0) < 0x20) return fail(i, 'Unescaped control character in string');
      i++;
    }
    return fail(n, 'Unterminated string');
  }

  function parseNumber() {
    if (s[i] === '-') i++;
    if (s[i] === '0') i++;
    else if (s[i] >= '1' && s[i] <= '9') { while (isDigit(s[i] || '')) i++; }
    else return fail(i, 'Invalid number');
    if (s[i] === '.') {
      i++;
      if (!isDigit(s[i] || '')) return fail(i, 'Invalid number: expected a digit after "."');
      while (isDigit(s[i] || '')) i++;
    }
    if (s[i] === 'e' || s[i] === 'E') {
      i++;
      if (s[i] === '+' || s[i] === '-') i++;
      if (!isDigit(s[i] || '')) return fail(i, 'Invalid number: expected a digit in the exponent');
      while (isDigit(s[i] || '')) i++;
    }
    return null;
  }

  function parseValue(depth) {
    // 2000 frames is far inside every engine's stack budget (parseValue is
    // the only frame per level) and covers the whole stringify-safe range
    // (1000): valid-prefix deep documents now report the REAL late error
    // (e.g. a trailing comma after 250 closers) instead of a depth artifact.
    if (depth > 2000) return fail(i, 'Nesting is too deep');
    ws();
    if (i >= n) return fail(i, 'Unexpected end of input');
    const c = s[i];
    if (c === '{') {
      i++; ws();
      if (s[i] === '}') { i++; return null; }
      for (;;) {
        ws();
        const keyErr = parseString();
        if (keyErr) return keyErr;
        ws();
        if (s[i] !== ':') return fail(i, "Expected ':' after property name");
        i++;
        const valErr = parseValue(depth + 1);
        if (valErr) return valErr;
        ws();
        if (s[i] === '}') { i++; return null; }
        if (s[i] !== ',') return fail(i, "Expected ',' or '}' after property value");
        i++; ws();
        if (s[i] === '}') return fail(i, 'Trailing comma in object');
      }
    }
    if (c === '[') {
      i++; ws();
      if (s[i] === ']') { i++; return null; }
      for (;;) {
        const valErr = parseValue(depth + 1);
        if (valErr) return valErr;
        ws();
        if (s[i] === ']') { i++; return null; }
        if (s[i] !== ',') return fail(i, "Expected ',' or ']' after array element");
        i++; ws();
        if (s[i] === ']') return fail(i, 'Trailing comma in array');
      }
    }
    if (c === '"') return parseString();
    if (c === 't' && s.startsWith('true', i)) { i += 4; return null; }
    if (c === 'f' && s.startsWith('false', i)) { i += 5; return null; }
    if (c === 'n' && s.startsWith('null', i)) { i += 4; return null; }
    if (c === '-' || isDigit(c)) return parseNumber();
    return fail(i, `Unexpected character '${c}'`);
  }

  const err = parseValue(0);
  if (err) return err;
  ws();
  if (i < n) return fail(i, 'Unexpected data after the JSON value');
  return null;
}

export function initJsonTool() {
  const jsonParseBtn = $('jsonParse');
  if (!jsonParseBtn) return;

  const jsonInput = $('jsonInput');
  const jsonFormatted = $('jsonFormatted');
  const jsonTree = $('jsonTree');
  const jsonStatus = $('jsonStatus');
  const jsonDropZone = $('jsonDropZone');
  const jsonFileInput = $('jsonFile');
  if (!jsonInput || !jsonFormatted || !jsonTree || !jsonStatus) return;
  const jsonStaleEl = $('jsonStale');
  const jsonCopyBtn = $('jsonCopy');
  const jsonClearBtn = $('jsonClear');
  const jsonTreeViewBtn = $('jsonTreeBtn');
  const jsonToolbar = $('jsonToolbar');
  const jsonFilterInput = $('jsonFilter');
  const jsonFilterClear = $('jsonFilterClear');
  let jsonLastSnapshot = null;
  let jsonMinified = false;
  let jsonActiveView = 'formatted';

  function jsonIsStale() {
    return !!jsonStaleEl && !jsonStaleEl.classList.contains('is-hidden');
  }
  function syncJsonActions() {
    const hasInput = !!jsonInput.value.trim();
    const hasOutput = !!lastValidJsonText;
    const hasTree = !!jsonTree.querySelector('.json-node');
    if (jsonCopyBtn) jsonCopyBtn.disabled = !hasOutput || jsonIsStale();
    if (jsonClearBtn) jsonClearBtn.disabled = !hasInput && !hasOutput;
    if (jsonTreeViewBtn) {
      jsonTreeViewBtn.disabled = jsonMinified || !hasTree;
      // Minified output has no tree switch: Tree only belongs to Formatted.
      jsonTreeViewBtn.classList.toggle('is-hidden', jsonMinified);
    }
    syncJsonFilterClear();
  }
  function syncJsonFilterClear() {
    if (!jsonFilterClear) return;
    jsonFilterClear.classList.toggle('is-hidden', !(jsonFilterInput && jsonFilterInput.value));
  }
  function setJsonView(view) {
    const tree = view === 'tree' && !jsonMinified && !!jsonTree.querySelector('.json-node');
    jsonActiveView = tree ? 'tree' : 'formatted';
    document.querySelectorAll('.json-view').forEach((b) => {
      const active = b.dataset.jview === jsonActiveView;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    jsonFormatted.style.display = tree ? 'none' : 'block';
    jsonTree.style.display = tree ? 'block' : 'none';
    if (jsonToolbar) jsonToolbar.classList.toggle('is-hidden', !tree);
  }
  function setJsonStale(stale) {
    if (jsonStaleEl) jsonStaleEl.classList.toggle('is-hidden', !stale);
    jsonFormatted.classList.toggle('is-stale', !!stale);
    jsonTree.classList.toggle('is-stale', !!stale);
    syncJsonActions();
  }
  function syncJsonStale() {
    if (!jsonLastSnapshot) { setJsonStale(false); return; }
    setJsonStale(jsonInput.value !== jsonLastSnapshot.input);
  }
  // Collapse/visibility state captured when filtering starts, restored when
  // the filter clears. Filtering force-expands ancestors of matches; without
  // this snapshot, clearing left every touched branch expanded, destroying
  // the collapse state the user had arranged before filtering.
  let jsonFilterSnapshot = null;
  function captureJsonTreeState() {
    return Array.from(jsonTree.querySelectorAll('.json-node, .json-children')).map((el) => ({
      el,
      display: el.style.display,
    })).concat(Array.from(jsonTree.querySelectorAll('.json-toggle')).map((el) => ({
      el,
      collapsed: el.classList.contains('collapsed'),
    }))).concat(Array.from(jsonTree.querySelectorAll('.json-row[aria-expanded]')).map((el) => ({
      el,
      expanded: el.getAttribute('aria-expanded'),
    })));
  }
  function restoreJsonTreeState(snapshot) {
    for (const item of snapshot) {
      if ('display' in item) item.el.style.display = item.display;
      else if ('collapsed' in item) item.el.classList.toggle('collapsed', item.collapsed);
      else item.el.setAttribute('aria-expanded', item.expanded);
    }
  }
  function resetJsonFilter() {
    if (jsonFilterInput) jsonFilterInput.value = '';
    // A re-render replaces the tree nodes; a snapshot of detached nodes must
    // never be restored over the fresh tree.
    jsonFilterSnapshot = null;
    syncJsonFilterClear();
  }
  // Filtering shows matching rows plus every ancestor needed to see them, and
  // hides unrelated branches. Clearing restores the tree exactly as rendered.
  function applyJsonFilter(query) {
    const q = String(query || '').trim().toLowerCase();
    const nodes = Array.from(jsonTree.querySelectorAll('.json-node'));
    if (!q) {
      if (jsonFilterSnapshot) {
        restoreJsonTreeState(jsonFilterSnapshot);
        jsonFilterSnapshot = null;
      } else {
        nodes.forEach((n) => { n.style.display = ''; });
      }
      return;
    }
    if (!jsonFilterSnapshot) jsonFilterSnapshot = captureJsonTreeState();
    nodes.forEach((n) => { n.style.display = 'none'; });
    const rows = Array.from(jsonTree.querySelectorAll('.json-row'));
    for (const row of rows) {
      const text = (row.textContent || '').toLowerCase();
      // String leaves carry their full (untruncated) value for filtering.
      const full = row.dataset && row.dataset.fullText ? row.dataset.fullText.toLowerCase() : '';
      if (!text.includes(q) && !full.includes(q)) continue;
      const matchedNode = row.parentElement;
      if (matchedNode && matchedNode.classList && matchedNode.classList.contains('json-node')) {
        matchedNode.style.display = '';
        // A matched container matches as a whole: reveal its entire subtree.
        // Previously only the container row showed and every descendant stayed
        // display:none, so filtering for a parent key hid the very content
        // the user asked to see.
        matchedNode.querySelectorAll('.json-node').forEach((n) => { n.style.display = ''; });
        matchedNode.querySelectorAll('.json-children').forEach((n) => { n.style.display = ''; });
        matchedNode.querySelectorAll('.json-toggle').forEach((n) => { n.classList.remove('collapsed'); });
        matchedNode.querySelectorAll('.json-row[aria-expanded]').forEach((n) => n.setAttribute('aria-expanded', 'true'));
        const ownKids = matchedNode.querySelector(':scope > .json-children');
        if (ownKids) ownKids.style.display = '';
        const ownToggle = matchedNode.querySelector(':scope > .json-row > .json-toggle');
        if (ownToggle) ownToggle.classList.remove('collapsed');
        if (row.hasAttribute('aria-expanded')) row.setAttribute('aria-expanded', 'true');
      }
      let anc = matchedNode ? matchedNode.parentElement : null;
      while (anc && anc !== jsonTree) {
        if (anc.classList && anc.classList.contains('json-node')) {
          anc.style.display = '';
          const kids = anc.querySelector(':scope > .json-children');
          if (kids) kids.style.display = '';
          const ancToggle = anc.querySelector(':scope > .json-row > .json-toggle');
          if (ancToggle) ancToggle.classList.remove('collapsed');
          const ancRow = anc.querySelector(':scope > .json-row');
          if (ancRow && ancRow.hasAttribute('aria-expanded')) ancRow.setAttribute('aria-expanded', 'true');
        }
        anc = anc.parentElement;
      }
    }
  }
  function setAllTreeNodes(expand) {
    jsonTree.querySelectorAll('.json-children').forEach((el) => { el.style.display = expand ? '' : 'none'; });
    jsonTree.querySelectorAll('.json-toggle').forEach((el) => { el.classList.toggle('collapsed', !expand); });
    jsonTree.querySelectorAll('.json-row[aria-expanded]').forEach((el) => el.setAttribute('aria-expanded', expand ? 'true' : 'false'));
    // An explicit Expand/Collapse All while filtering is the user's new
    // intent: clearing the filter must restore THIS state, not the older one.
    if (jsonFilterSnapshot) jsonFilterSnapshot = captureJsonTreeState();
  }

  const JSON_MAX_DEPTH = 150;
  // Per-view node budget (formatted view + tree view each get their own
  // budget). A shared counter would double-count the same document and
  // truncate legitimate mid-size docs that render fine in each view alone.
  const JSON_MAX_NODES = 20000;
  let jsonNodeCount = 0;
  const resetNodeBudget = () => { jsonNodeCount = 0; };
  const pathMap = new Map();
  const pathParents = new Map();
  const clearPathState = () => { pathMap.clear(); pathParents.clear(); };
  let lastValidJsonText = '';
  // FileReader has no portable abort for a read already in progress. A run
  // token makes late reads harmless after Clear, a newer file selection, or
  // typing in the editor.
  let jsonFileReadSeq = 0;
  // The "Formatted" view button doubles as the label of the pretty/minified
  // mode, so it has to name what the pane actually shows after Minify.
  const jsonFormattedViewBtn = document.querySelector('.json-view[data-jview="formatted"]');
  function setFormattedViewLabel(minified) {
    jsonMinified = !!minified;
    if (jsonFormattedViewBtn) jsonFormattedViewBtn.textContent = jsonMinified ? 'Minified' : 'Formatted';
    if (jsonMinified) setJsonView('formatted');
    syncJsonActions();
  }

  // One reset path for failed/empty/oversized Minify. Clearing only the status
  // left the previous document visible and copyable, so Copy could export a
  // JSON value that no longer matched the input.
  function resetJsonResultViews(formattedHint, treeHint) {
    lastValidJsonText = '';
    jsonLastSnapshot = null;
    setJsonStale(false);
    resetJsonFilter();
    clearPathState();
    clearChildren(jsonFormatted);
    jsonFormatted.style.whiteSpace = '';
    if (formattedHint) {
      const hint = document.createElement('div');
      hint.className = 'field-hint padded-hint';
      hint.textContent = formattedHint;
      jsonFormatted.appendChild(hint);
    }
    clearChildren(jsonTree);
    if (treeHint) {
      const hint = document.createElement('div');
      hint.className = 'field-hint';
      hint.textContent = treeHint;
      jsonTree.appendChild(hint);
    }
    setFormattedViewLabel(false);
    setJsonView('formatted');
    syncJsonActions();
  }

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function getLineColFromPosition(str, pos) {
    let line = 1;
    let col = 1;
    for (let i = 0; i < pos && i < str.length; i++) {
      if (str[i] === '\n') { line++; col = 1; }
      else col++;
    }
    return { line, col };
  }

  function keyToPathSegment(key) {
    const safe = JSON.stringify(key).slice(1, -1);
    return key.includes('.') || key.includes('[') || key.includes(']') || key.includes('"') ? `["${safe}"]` : `.${key}`;
  }

  function formatJsonValue(value, indent, path, depth) {
    if (++jsonNodeCount > JSON_MAX_NODES) {
      return '<span class="json-dim">… more items not shown (too many nodes)</span>';
    }
    if (depth > JSON_MAX_DEPTH) {
      return '<span class="json-dim">… more items not shown (max depth exceeded)</span>';
    }
    const padStr = '  '.repeat(indent);
    const padInner = '  '.repeat(indent + 1);

    if (value === null) return '<span class="json-null">null</span>';
    const t = typeof value;
    if (t === 'string') return `<span class="json-string">${escapeHtml(JSON.stringify(value))}</span>`;
    if (t === 'number') return `<span class="json-number">${escapeHtml(String(value))}</span>`;
    if (t === 'boolean') return `<span class="json-boolean">${String(value)}</span>`;

    if (Array.isArray(value)) {
      if (value.length === 0) return '<span class="json-bracket">[]</span>';
      // Cap huge arrays — rendering 1M nodes would OOM the tab
      const CAP = 1000;
      const shown = value.slice(0, CAP);
      // Break out once the node budget is spent: continuing to call
      // formatJsonValue per remaining child appended a placeholder (and built
      // its string) for every one of up to ~1M leaves.
      const items = [];
      for (let i = 0; i < shown.length; i++) {
        if (jsonNodeCount > JSON_MAX_NODES) {
          items.push(`\n${padInner}<span class="json-dim">… more items not shown (too many nodes)</span>`);
          break;
        }
        const comma = (i < shown.length - 1 || value.length > CAP) ? '<span class="json-comma">,</span>' : '';
        items.push(`${padInner}${formatJsonValue(shown[i], indent + 1, `${path}[${i}]`, depth + 1)}${comma}`);
      }
      const trunc = value.length > CAP ? `\n${padInner}<span class="json-dim">… ${value.length - CAP} more items not shown (copy full JSON to see all)</span>` : '';
      return `<span class="json-region" data-path="${escapeAttr(path)}"><span class="json-bracket">[</span></span>\n${items.join('\n')}${trunc}\n${padStr}<span class="json-bracket">]</span>`;
    }

    if (t === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) return '<span class="json-bracket">{}</span>';
      const CAP = 1000;
      const shownKeys = keys.slice(0, CAP);
      const entries = [];
      for (let i = 0; i < shownKeys.length; i++) {
        if (jsonNodeCount > JSON_MAX_NODES) {
          entries.push(`\n${padInner}<span class="json-dim">… more items not shown (too many nodes)</span>`);
          break;
        }
        const k = shownKeys[i];
        const comma = (i < shownKeys.length - 1 || keys.length > CAP) ? '<span class="json-comma">,</span>' : '';
        entries.push(`${padInner}<span class="json-key">${escapeHtml(JSON.stringify(k))}</span><span class="json-colon">:</span> ${formatJsonValue(value[k], indent + 1, path + keyToPathSegment(k), depth + 1)}${comma}`);
      }
      const trunc = keys.length > CAP ? `\n${padInner}<span class="json-dim">… ${keys.length - CAP} more items not shown</span>` : '';
      return `<span class="json-region" data-path="${escapeAttr(path)}"><span class="json-bracket">{</span></span>\n${entries.join('\n')}${trunc}\n${padStr}<span class="json-bracket">}</span>`;
    }

    return escapeHtml(String(value));
  }

  function renderTree(key, value, path, isRoot, depth) {
    if (++jsonNodeCount > JSON_MAX_NODES) {
      const stop = document.createElement('div');
      stop.className = 'field-hint';
      stop.textContent = '… more items not shown (too many nodes)';
      return stop;
    }
    const node = document.createElement('div');
    node.className = 'json-node';
    if (!isRoot) node.style.marginLeft = '18px';

    const row = document.createElement('div');
    row.className = 'json-row';
    row.dataset.path = path;

    if (!pathMap.has(path)) pathMap.set(path, {});
    pathMap.get(path).row = row;

    node.appendChild(row);

    const toggle = document.createElement('span');
    toggle.className = 'json-toggle';
    // Static chevron icon (aria-hidden; the row itself is the labelled button).
    // Expanded = chevron-down; the .collapsed class rotates it via CSS.
    toggle.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
    row.appendChild(toggle);

    const keyEl = document.createElement('span');
    keyEl.className = 'json-key';
    keyEl.textContent = isRoot ? '$root' : key;
    row.appendChild(keyEl);

    if (!isRoot) {
      const colon = document.createElement('span');
      colon.className = 'json-colon';
      colon.textContent = ':';
      row.appendChild(colon);
    }

    const badge = document.createElement('span');
    badge.className = 'json-type-badge';
    badge.textContent = value === null ? 'null' : (Array.isArray(value) ? `array · ${value.length}` : (value !== null && typeof value === 'object' ? `object · ${Object.keys(value).length}` : typeof value));
    row.appendChild(badge);

    const preview = document.createElement('span');
    preview.className = 'json-preview';
    row.appendChild(preview);

    const childrenContainer = document.createElement('div');
    childrenContainer.className = 'json-children';
    node.appendChild(childrenContainer);
    // Exposed for expandAncestors(): highlighting a nested path from the
    // formatted view must first reveal any collapsed parents.
    pathMap.get(path).children = childrenContainer;
    pathMap.get(path).toggle = toggle;

    let hasChildren = false;

    if (depth > JSON_MAX_DEPTH) {
      toggle.style.visibility = 'hidden';
      row.style.cursor = 'default';
      preview.textContent = '[max depth exceeded]';
    } else if (Array.isArray(value)) {
      if (value.length === 0) {
        toggle.style.visibility = 'hidden';
        row.style.cursor = 'default';
        preview.textContent = '[]';
      } else {
        hasChildren = true;
        preview.textContent = `Array(${value.length})`;
        const CAP = 1000;
        const shownArr = value.slice(0, CAP);
        for (let i = 0; i < shownArr.length; i++) {
          // Stop materializing stop-divs once the budget is spent (the entry
          // check in renderTree alone still created one node per remaining
          // leaf — up to ~1M DOM nodes on adversarial input).
          if (jsonNodeCount > JSON_MAX_NODES) {
            const stop = document.createElement('div');
            stop.className = 'field-hint';
            stop.textContent = '… more items not shown (too many nodes)';
            childrenContainer.appendChild(stop);
            break;
          }
          const cp = `${path}[${i}]`;
          pathParents.set(cp, path);
          childrenContainer.appendChild(renderTree(String(i), shownArr[i], cp, false, depth + 1));
        }
        if (value.length > CAP) {
          const trunc = document.createElement('div');
          trunc.className = 'field-hint';
          trunc.textContent = `… ${value.length - CAP} more items not shown`;
          childrenContainer.appendChild(trunc);
        }
      }
    } else if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        toggle.style.visibility = 'hidden';
        row.style.cursor = 'default';
        preview.textContent = '{}';
      } else {
        hasChildren = true;
        preview.textContent = `Object{${keys.length}}`;
        const CAP = 1000;
        const shownKeys = keys.slice(0, CAP);
        for (let i = 0; i < shownKeys.length; i++) {
          if (jsonNodeCount > JSON_MAX_NODES) {
            const stop = document.createElement('div');
            stop.className = 'field-hint';
            stop.textContent = '… more items not shown (too many nodes)';
            childrenContainer.appendChild(stop);
            break;
          }
          const k = shownKeys[i];
          const cp = path + keyToPathSegment(k);
          pathParents.set(cp, path);
          childrenContainer.appendChild(renderTree(k, value[k], cp, false, depth + 1));
        }
        if (keys.length > CAP) {
          const trunc = document.createElement('div');
          trunc.className = 'field-hint';
          trunc.textContent = `… ${keys.length - CAP} more items not shown`;
          childrenContainer.appendChild(trunc);
        }
      }
    } else {
      toggle.style.visibility = 'hidden';
      row.style.cursor = 'default';
      if (value === null) {
        preview.textContent = 'null';
        preview.className = 'json-preview json-null';
      } else if (typeof value === 'string') {
        const displayStr = value.length > 48 ? value.slice(0, 45) + '…' : value;
        preview.textContent = JSON.stringify(displayStr);
        preview.className = 'json-preview json-string';
        // Full value for tree filtering: the 45-char preview above would hide
        // matches past the truncation point. Kept on the row, not rendered.
        row.dataset.fullText = value;
      } else if (typeof value === 'number') {
        preview.textContent = String(value);
        preview.className = 'json-preview json-number';
      } else if (typeof value === 'boolean') {
        preview.textContent = String(value);
        preview.className = 'json-preview json-boolean';
      } else {
        preview.textContent = String(value);
      }
    }

    const toggleNode = () => {
      if (hasChildren) {
        const collapsed = childrenContainer.style.display === 'none';
        childrenContainer.style.display = collapsed ? '' : 'none';
        // Icon rotates via the .collapsed class — no text glyphs needed
        toggle.classList.toggle('collapsed', !collapsed);
        row.setAttribute('aria-expanded', String(collapsed));
      }
      highlightPath(path);
    };

    row.addEventListener('click', toggleNode);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleNode();
      }
    });

    // Only expandable nodes are buttons and announce a state. A leaf row is
    // display-only: `role="button" aria-expanded="true"` on a scalar made
    // every primitive look like an expanded control and added one tab stop
    // per value.
    if (hasChildren) {
      row.setAttribute('tabindex', '0');
      row.setAttribute('role', 'button');
      row.setAttribute('aria-expanded', 'true');
    }

    return node;
  }

  function expandAncestors(path) {
    const chain = [];
    let parent = pathParents.get(path);
    while (parent) {
      chain.push(parent);
      parent = pathParents.get(parent);
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      const entry = pathMap.get(chain[i]);
      if (!entry) continue;
      if (entry.children) entry.children.style.display = '';
      if (entry.toggle) entry.toggle.classList.remove('collapsed');
      if (entry.row && entry.row.hasAttribute('aria-expanded')) entry.row.setAttribute('aria-expanded', 'true');
    }
  }

  function highlightPath(path) {
    // Reveal collapsed ancestors first, otherwise the highlighted tree row
    // stays hidden inside a closed parent and the click appears to do nothing.
    expandAncestors(path);
    if (jsonFormatted) {
      jsonFormatted.querySelectorAll('.json-region.active').forEach((el) => el.classList.remove('active'));
    }
    if (jsonTree) {
      jsonTree.querySelectorAll('.json-row.json-hl').forEach((el) => el.classList.remove('json-hl'));
    }
    const entry = pathMap.get(path);
    if (!entry) return;
    if (entry.region) {
      entry.region.classList.add('active');
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      entry.region.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    if (entry.row) entry.row.classList.add('json-hl');
  }

  /** Render syntax error location (including V8 fallback scan) and reset stale outputs. */
  function renderJsonParseError(src, err) {
    const msg = (err && err.message) || String(err || 'Check syntax and try again.');
    // V8: "... at position 12" — Firefox: "... at line 2 column 5 ..."
    const posMatch = msg.match(/position\s+(\d+)/i);
    let errorLoc = '';
    let errorDetail = '';
    if (posMatch) {
      const pos = parseInt(posMatch[1], 10);
      const { line, col } = getLineColFromPosition(src, pos);
      errorLoc = ` [Line ${line}, Col ${col}]`;
      errorDetail = `Line ${line}, Column ${col} (offset ${pos})`;
    } else {
      const ffMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
      if (ffMatch) {
        const line = parseInt(ffMatch[1], 10);
        const col = parseInt(ffMatch[2], 10);
        errorLoc = ` [Line ${line}, Col ${col}]`;
        errorDetail = `Line ${line}, Column ${col}`;
      }
    }
    // Current V8 reports only "Unexpected token '}'" with no position, so
    // locate the first structural error ourselves rather than showing an
    // error with no line/column at all.
    if (!errorDetail) {
      // Depth-2000 recursion is fine in V8 but could RangeError on a
      // smaller-stack engine — location is best-effort, never fatal.
      let located = null;
      try { located = findJsonSyntaxError(src); } catch { located = null; }
      if (located) {
        const { line, col } = getLineColFromPosition(src, located.index);
        errorLoc = ` [Line ${line}, Col ${col}]`;
        errorDetail = `Line ${line}, Column ${col} — ${located.message}`;
      }
    }
    resetJsonResultViews(null, 'Tree view is unavailable while the JSON contains syntax errors.');
    const errBox = document.createElement('div');
    errBox.className = 'json-error';
    const strong = document.createElement('strong');
    strong.textContent = 'JSON Syntax Error: ';
    errBox.appendChild(strong);
    errBox.appendChild(document.createTextNode(msg));
    // errorDetail is built only from parsed integers (line/col), never raw input
    if (errorDetail) {
      errBox.appendChild(document.createElement('br'));
      const locStrong = document.createElement('strong');
      locStrong.textContent = 'Location: ';
      errBox.appendChild(locStrong);
      errBox.appendChild(document.createTextNode(errorDetail));
    }
    jsonFormatted.appendChild(errBox);
    clearChildren(jsonStatus);
    jsonStatus.appendChild(makeBadge('err', 'Invalid JSON' + errorLoc));
    jsonStatus.appendChild(document.createTextNode(' ' + msg));
  }

  // skipFocus=true keeps programmatic parses from stealing focus
  function parseAndDisplay(raw, skipFocus = false) {
    clearChildren(jsonStatus);
    resetNodeBudget();
    if (!raw.trim()) {
      jsonLastSnapshot = null;
      setJsonStale(false);
      clearChildren(jsonFormatted);
      {
        const hint = document.createElement('div');
        hint.className = 'field-hint padded-hint';
        hint.textContent = 'Paste JSON above and click Format / Validate — the highlighted result appears here.';
        jsonFormatted.appendChild(hint);
      }
      clearChildren(jsonTree);
      const h = document.createElement('div');
      h.className = 'field-hint';
      h.textContent = 'Tree view will appear here after successful parsing.';
      jsonTree.appendChild(h);
      lastValidJsonText = '';
      clearPathState();
      jsonStatus.appendChild(makeBadge('warn', 'Empty input'));
      jsonStatus.appendChild(document.createTextNode(' Paste JSON and click Format / Validate.'));
      setFormattedViewLabel(false);
      setJsonView('formatted');
      syncJsonActions();
      return;
    }
    // Guard pasted text against multi-MB payloads freezing the tab
    // (file input is capped at 5 MB — paste gets the same budget).
    if (raw.length > 5 * 1024 * 1024) {
      lastValidJsonText = '';
      jsonLastSnapshot = null;
      setJsonStale(false);
      clearPathState();
      clearChildren(jsonFormatted);
      clearChildren(jsonTree);
      jsonStatus.appendChild(makeBadge('err', 'Input too large'));
      jsonStatus.appendChild(document.createTextNode(' Pasted JSON exceeds 5,242,880 characters (5 MiB) — split the document or load a smaller file.'));
      setFormattedViewLabel(false);
      setJsonView('formatted');
      syncJsonActions();
      toast('JSON too large (max 5,242,880 characters)');
      return;
    }
    // Strip UTF-8 BOM that FileReader may preserve; it breaks JSON.parse
    const src = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
    let parsed;
    try {
      parsed = JSON.parse(src);
    } catch (e) {
      renderJsonParseError(src, e);
      return;
    }

    clearPathState();
    resetNodeBudget();
    // JSON.stringify throws RangeError on very deep documents that JSON.parse
    // accepted. Past the safe depth — or whenever re-serialization would
    // corrupt unsafe numbers (1e999 -> null, big ints rounded) — the copy
    // source falls back to the user's original text, which is always
    // faithful. The renderers below are depth-capped, so deep input displays.
    const srcDepth = maxJsonDepth(src);
    const safety = scanNumberSafety(src);
    const unsafeNums = safety.unsafeInt || safety.overflow || safety.underflow || safety.negativeZero;
    let formatted = null;
    if (srcDepth <= JSON_STRINGIFY_SAFE_DEPTH) {
      try { formatted = JSON.stringify(parsed, null, 2); } catch { formatted = null; }
    }
    const keyOrderChanged = jsonKeyOrderChanged(src, parsed);
    lastValidJsonText = (formatted !== null && !unsafeNums && !keyOrderChanged) ? formatted : src;
    // Reset any minify styling — pretty view must wrap normally
    if (jsonFormatted) jsonFormatted.style.whiteSpace = '';
    setFormattedViewLabel(false);
    jsonFormatted.innerHTML = formatJsonValue(parsed, 0, '$root', 0);
    jsonFormatted.querySelectorAll('.json-region').forEach((el) => {
      const p = el.getAttribute('data-path');
      if (!pathMap.has(p)) pathMap.set(p, {});
      pathMap.get(p).region = el;
    });

    clearChildren(jsonTree);
    resetNodeBudget();
    jsonTree.appendChild(renderTree('$root', parsed, '$root', true, 0));

    jsonLastSnapshot = { input: raw };
    setJsonStale(false);
    resetJsonFilter();
    syncJsonActions();
    jsonStatus.appendChild(makeBadge('ok', 'Valid JSON'));
    const count = Array.isArray(parsed) ? parsed.length : (parsed !== null && typeof parsed === 'object' ? Object.keys(parsed).length : 1);
    jsonStatus.appendChild(document.createTextNode(Array.isArray(parsed) ? ` (${count} items)` : (parsed !== null && typeof parsed === 'object' ? ` (${count} keys)` : ' (primitive value)')));
    // float64 parses silently rounds integers with 16+ digits — flag the
    // document instead of displaying/copying corrupted digits.
    if (unsafeNums) {
      jsonStatus.appendChild(makeBadge('warn', safety.overflow || safety.underflow
        ? 'Number out of range'
        : (safety.negativeZero && !safety.unsafeInt ? 'Negative zero' : 'Large integers')));
      jsonStatus.appendChild(document.createTextNode(safety.overflow
        ? ' A number exceeds the float64 range (it parses to Infinity) — Copy exports your original text verbatim.'
        : safety.underflow
          ? ' A number is too small for float64 (it parses to 0) — Copy exports your original text verbatim.'
          : safety.negativeZero && !safety.unsafeInt
            ? ' A -0 value would re-serialize as 0, dropping its sign — Copy exports your original text verbatim.'
            : ' Integers beyond the exact range may be rounded in the display — Copy exports your original text.'));
    }
    if (srcDepth > JSON_STRINGIFY_SAFE_DEPTH) {
      jsonStatus.appendChild(makeBadge('warn', 'Deeply nested'));
      jsonStatus.appendChild(document.createTextNode(` Nesting depth ${srcDepth} exceeds the pretty-print limit — views are depth-capped and Copy exports the original text.`));
    }
    // JSON.parse applies last-wins to duplicate keys without a word — a
    // formatter pasting configs should say so. Computed before the
    // key-order warning: a duplicate-only document also trips
    // jsonKeyOrderChanged (length mismatch), but claiming integer-like
    // key reordering for it would be false — the duplicate warning below
    // is the accurate one (Copy still exports the original verbatim).
    const dupKey = findDuplicateKey(src);
    if (keyOrderChanged && dupKey === null) {
      jsonStatus.appendChild(makeBadge('warn', 'Key order'));
      jsonStatus.appendChild(document.createTextNode(' Integer-like keys are reordered by JavaScript objects in the display — Copy exports your original text verbatim.'));
    }
    if (dupKey !== null) {
      jsonStatus.appendChild(makeBadge('warn', 'Duplicate key'));
      jsonStatus.appendChild(document.createTextNode(` Key "${dupKey}" appears more than once — the last value wins.`));
    }
    // NOTE: no automatic URL sync — JSON often contains secrets (tokens,
    // passwords). Per-tool Copy is the only export path; the topbar Share
    // sends just the clean page URL.
    if (!skipFocus) focusResult(jsonFormatted);
  }

  jsonParseBtn.addEventListener('click', () => parseAndDisplay(jsonInput.value));
  jsonInput.addEventListener('input', () => { jsonFileReadSeq++; syncJsonStale(); syncJsonActions(); });
  onCtrlEnter(jsonInput, () => jsonParseBtn.click());

  if ($('jsonSample')) {
    $('jsonSample').addEventListener('click', () => {
      // Loading an example only fills the editor. The user chooses Format or
      // Minify explicitly, so the current format/mode is never silently changed.
      jsonInput.value = '{\n  "name": "NaaB Tools",\n  "private": true,\n  "tools": ["hash", "jwt", "diff"],\n  "counts": { "free": 17, "ads": 0 }\n}';
      jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
      jsonInput.focus();
      toast('Example loaded — click Format / Validate or Minify');
    });
  }

  if ($('jsonExpandAll')) $('jsonExpandAll').addEventListener('click', () => setAllTreeNodes(true));
  if ($('jsonCollapseAll')) $('jsonCollapseAll').addEventListener('click', () => setAllTreeNodes(false));
  let jsonFilterTimer = null;
  if (jsonFilterInput) {
    // Debounced: applyJsonFilter scans every tree row, so per-keystroke runs
    // on a large tree cost tens of ms/frame. The clear-button state stays
    // immediate; only the scan waits for a typing pause.
    jsonFilterInput.addEventListener('input', (e) => {
      syncJsonFilterClear();
      clearTimeout(jsonFilterTimer);
      const val = e.target.value;
      jsonFilterTimer = setTimeout(() => applyJsonFilter(val), 150);
    });
  }
  if (jsonFilterClear) {
    jsonFilterClear.addEventListener('click', () => {
      if (!jsonFilterInput) return;
      clearTimeout(jsonFilterTimer);
      jsonFilterInput.value = '';
      applyJsonFilter('');
      syncJsonFilterClear();
      jsonFilterInput.focus();
    });
  }

  // Formatted -> tree direction of the path highlighting. The CSS already
  // presents .json-region as clickable (pointer cursor, hover/active state);
  // without this listener clicking a bracket did nothing. Keyboard users get
  // the same mapping from the focusable tree rows.
  if (jsonFormatted) {
    jsonFormatted.addEventListener('click', (e) => {
      const region = e.target && e.target.closest ? e.target.closest('.json-region') : null;
      if (!region) return;
      const p = region.getAttribute('data-path');
      if (p) highlightPath(p);
    });
  }

  function minifyAndDisplay(raw, skipFocus = false) {
    if (!raw.trim()) {
      resetJsonResultViews(
        'Paste JSON above and click Minify — the minified result appears here.',
        'Tree view will appear here after successful parsing.',
      );
      clearChildren(jsonStatus);
      jsonStatus.appendChild(makeBadge('warn', 'Empty input'));
      jsonStatus.appendChild(document.createTextNode(' Paste JSON and click Minify.'));
      toast('Nothing to minify');
      return;
    }
    // Same 5 MB budget as parseAndDisplay: minify builds the full object
    // model plus a second rendered tree, so unbounded input would freeze
    // the tab exactly like an oversized Format would.
    if (raw.length > 5 * 1024 * 1024) {
      resetJsonResultViews(
        'Pasted JSON is too large to display. Split the document or load a smaller file.',
        'Tree view is unavailable for oversized input.',
      );
      clearChildren(jsonStatus);
      jsonStatus.appendChild(makeBadge('err', 'Input too large'));
      jsonStatus.appendChild(document.createTextNode(' Pasted JSON exceeds 5,242,880 characters (5 MiB) — split the document or load a smaller file.'));
      toast('JSON too large (max 5,242,880 characters)');
      return;
    }
    // Strip UTF-8 BOM (same as parseAndDisplay) so pasted/file content minifies consistently
    const src = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
    try {
      const parsed = JSON.parse(src);
      // Same hazards as the Format path: very deep documents make
      // JSON.stringify throw RangeError, and overflow numbers (1e999)
      // silently serialize as null. Both fall back to the original text.
      const srcDepth = maxJsonDepth(src);
      const safety = scanNumberSafety(src);
      let minified = null;
      if (srcDepth <= JSON_STRINGIFY_SAFE_DEPTH && !safety.overflow && !safety.underflow) {
        try { minified = JSON.stringify(parsed); } catch { minified = null; }
      }
      if (minified === null) {
        lastValidJsonText = src;
        jsonLastSnapshot = { input: raw };
        setJsonStale(false);
        resetJsonFilter();
        clearPathState();
        resetNodeBudget();
        jsonFormatted.textContent = src;
        jsonFormatted.style.whiteSpace = 'pre-wrap';
        setFormattedViewLabel(false);
        clearChildren(jsonTree);
        resetNodeBudget();
        jsonTree.appendChild(renderTree('$root', parsed, '$root', true, 0));
        syncJsonActions();
        clearChildren(jsonStatus);
        jsonStatus.appendChild(makeBadge('ok', 'Valid JSON'));
        jsonStatus.appendChild(makeBadge('warn', safety.overflow || safety.underflow ? 'Number out of range' : 'Too deeply nested to minify'));
        jsonStatus.appendChild(document.createTextNode(safety.overflow
          ? ' A number exceeds the float64 range — minification would corrupt it, so the original text is shown and copied verbatim.'
          : safety.underflow
            ? ' A number underflows float64 to 0 — minification would corrupt it, so the original text is shown and copied verbatim.'
            : ` Nesting depth ${srcDepth} exceeds the serialization limit — the original text is shown and copied verbatim.`));
        if (!skipFocus) focusResult(jsonFormatted);
        toast('Valid JSON — shown verbatim (see notes)');
        return;
      }
      // Big-but-finite integers: the minified display may round them, but
      // Copy keeps the faithful original text.
      const keyOrderChangedMin = jsonKeyOrderChanged(src, parsed);
      lastValidJsonText = (safety.unsafeInt || safety.overflow || safety.underflow || safety.negativeZero || keyOrderChangedMin) ? src : minified;
      jsonLastSnapshot = { input: raw };
      setJsonStale(false);
      resetJsonFilter();
      clearPathState();
      resetNodeBudget();
      // Show the minified document on one line, exactly as produced
      jsonFormatted.textContent = minified;
      jsonFormatted.style.whiteSpace = 'pre-wrap';
      setFormattedViewLabel(true);
      clearChildren(jsonTree);
      resetNodeBudget();
      jsonTree.appendChild(renderTree('$root', parsed, '$root', true, 0));
      syncJsonActions();
      clearChildren(jsonStatus);
      jsonStatus.appendChild(makeBadge('ok', 'Minified'));
      jsonStatus.appendChild(document.createTextNode(` (${minified.length} chars)`));
      if (safety.unsafeInt) {
        jsonStatus.appendChild(makeBadge('warn', 'Large integers'));
        jsonStatus.appendChild(document.createTextNode(' Integers beyond the exact range may be rounded in the output — Copy exports your original text.'));
      }
      if (safety.negativeZero && !safety.unsafeInt) {
        jsonStatus.appendChild(makeBadge('warn', 'Negative zero'));
        jsonStatus.appendChild(document.createTextNode(' A -0 value would re-serialize as 0, dropping its sign — Copy exports your original text verbatim.'));
      }
      const dupKeyMin = findDuplicateKey(src);
      // Duplicate-only documents trip the key-order check without any
      // reordering — see the Format path; only the duplicate warning is
      // accurate there.
      if (keyOrderChangedMin && dupKeyMin === null) {
        jsonStatus.appendChild(makeBadge('warn', 'Key order'));
        jsonStatus.appendChild(document.createTextNode(' Integer-like keys are reordered in the minified display — Copy exports your original text verbatim.'));
      }
      if (dupKeyMin !== null) {
        jsonStatus.appendChild(makeBadge('warn', 'Duplicate key'));
        jsonStatus.appendChild(document.createTextNode(` Key "${dupKeyMin}" appears more than once — the last value wins.`));
      }
      if (!skipFocus) focusResult(jsonFormatted);
      toast('JSON minified!');
    } catch (e) {
      renderJsonParseError(src, e);
      toast('Invalid JSON — fix the syntax and try again');
    }
  }

  if ($('jsonMinify')) {
    $('jsonMinify').addEventListener('click', () => minifyAndDisplay(jsonInput.value));
  }

  if ($('jsonClear')) {
    $('jsonClear').addEventListener('click', () => {
      const hadContent = !!jsonInput.value || !!lastValidJsonText;
      const snapshot = {
        input: jsonInput.value,
        hadResult: !!lastValidJsonText,
        wasMinified: jsonMinified,
        wasTree: jsonActiveView === 'tree',
        wasStale: jsonIsStale(),
        lastSnapshot: jsonLastSnapshot ? { ...jsonLastSnapshot } : null,
      };
      // Invalidate a pending file read before clearing, so it cannot refill
      // the editor after the user has explicitly reset the tool.
      jsonFileReadSeq++;
      jsonInput.value = '';
      jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
      clearChildren(jsonFormatted);
      jsonFormatted.style.whiteSpace = '';
      clearChildren(jsonTree);
      clearChildren(jsonStatus);
      lastValidJsonText = '';
      jsonLastSnapshot = null;
      setJsonStale(false);
      clearPathState();
      setFormattedViewLabel(false);
      resetJsonFilter();
      setJsonView('formatted');
      syncJsonActions();
      jsonInput.focus();
      if (hadContent && (snapshot.input || snapshot.hadResult)) {
        showUndo('JSON input cleared', () => {
          if (snapshot.hadResult) {
            const sourceInput = (snapshot.wasStale && snapshot.lastSnapshot) ? snapshot.lastSnapshot.input : snapshot.input;
            jsonInput.value = sourceInput;
            if (snapshot.wasMinified) minifyAndDisplay(sourceInput, true);
            else parseAndDisplay(sourceInput, true);
            if (snapshot.wasTree && !snapshot.wasMinified) setJsonView('tree');
          }
          jsonInput.value = snapshot.input;
          jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
          syncJsonStale();
          syncJsonActions();
          jsonInput.focus();
        });
      }
    });
  }

  if ($('jsonCopy')) {
    $('jsonCopy').addEventListener('click', async () => {
      if (jsonLastSnapshot && jsonInput.value !== jsonLastSnapshot.input) {
        toast('Input changed — format again before copying');
        return;
      }
      // lastValidJsonText is the single source of truth: a failed parse
      // clears it while the panel shows only the error — copying the error
      // text with a success toast would be a lie.
      const txt = lastValidJsonText;
      if (!txt) {
        toast('Nothing to copy — format valid JSON first');
        return;
      }
      toast(await copyText(txt) ? 'JSON copied!' : 'Copy failed');
    });
  }

  // View switchers (Formatted vs Tree) — main markup uses .json-view + data-jview.
  document.querySelectorAll('.json-view').forEach((btn) => {
    btn.addEventListener('click', () => setJsonView(btn.dataset.jview));
  });
  setJsonView('formatted');
  syncJsonActions();

  // Drag and Drop files
  if (jsonInput) {
    attachFileDrop(jsonInput, (text, _file, seq) => {
      // seq was captured at drop start (see onDropStart below): typing during
      // the async read bumps jsonFileReadSeq via the input listener, so the
      // late file content no longer overwrites what the user typed meanwhile.
      return applyLoadedJsonText(text, typeof seq === 'number' ? seq : ++jsonFileReadSeq);
    }, { onDropStart: () => ++jsonFileReadSeq });
  }
  if (jsonDropZone && jsonFileInput) {
    jsonDropZone.addEventListener('click', () => jsonFileInput.click());
    jsonDropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        jsonFileInput.click();
      }
    });
    jsonDropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      jsonDropZone.classList.add('dragover');
    });
    jsonDropZone.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && jsonDropZone.contains(e.relatedTarget)) return;
      jsonDropZone.classList.remove('dragover');
    });
    jsonDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      jsonDropZone.classList.remove('dragover');
      if (e.dataTransfer.files.length) {
        if (e.dataTransfer.files.length > 1) toast('Multiple files dropped — loading the first one only');
        loadJsonFile(e.dataTransfer.files[0]);
      }
    });
    jsonFileInput.addEventListener('change', (e) => {
      if (e.target.files.length) loadJsonFile(e.target.files[0]);
      e.target.value = '';
    });
  }

  function applyLoadedJsonText(text, seq) {
    if (seq !== jsonFileReadSeq) return false;
    jsonInput.value = String(text);
    // The input listener above bumps the sequence; the read has already
    // completed and this value is the newest input, so that is intentional.
    jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
    parseAndDisplay(jsonInput.value);
    return true;
  }

  function loadJsonFile(file) {
    if (!file) return;
    // A newer selection always supersedes the previous read, including when
    // the newer file is rejected as oversized.
    const seq = ++jsonFileReadSeq;
    if (file.size > 5 * 1024 * 1024) {
      toast('File too large (max 5 MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      if (seq !== jsonFileReadSeq) return;
      applyLoadedJsonText(e.target.result, seq);
      toast('Loaded ' + file.name);
    };
    reader.onerror = () => {
      if (seq === jsonFileReadSeq) toast('Failed to read file');
    };
    reader.readAsText(file);
  }
}
