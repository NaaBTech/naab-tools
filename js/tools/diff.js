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
 * NaaB Tools — Text Diff Checker Tool Module
 * Line-based unified diff (LCS on capped inputs) with add/remove coloring
 * and a summary. Pure diff core at module scope (exported for reuse).
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';

export const DIFF_MAX_CHARS = 200000;
export const DIFF_MAX_LINES = 1000;

// Pure LCS diff (testable): lines -> [{ type: 'same'|'del'|'add', text }].
// opts.ignoreCase / opts.ignoreWhitespace change comparison keys only —
// display, copy and download always use the raw lines.
// CRLF/CR are normalized and a single trailing newline drops its phantom
// line, so "a\n" equals "a" (POSIX line semantics).
export function diffLines(aLines, bLines, opts = {}) {
  const key = (s) => {
    let k = String(s);
    if (opts.ignoreWhitespace) k = k.trim().replace(/\s+/g, ' ');
    if (opts.ignoreCase) k = k.toLowerCase();
    return k;
  };
  // Slice before mapping so giant pastes never build full key arrays.
  const a = (Array.isArray(aLines) ? aLines : []).slice(0, DIFF_MAX_LINES);
  const b = (Array.isArray(bLines) ? bLines : []).slice(0, DIFF_MAX_LINES);
  const truncated = (Array.isArray(aLines) ? aLines.length : 0) > a.length ||
    (Array.isArray(bLines) ? bLines.length : 0) > b.length;
  const n = a.length;
  const m = b.length;
  const ka = a.map(key);
  const kb = b.map(key);
  // (n+1)*(m+1) Uint32 table; caps keep it ≤ ~4 MB
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = ka[i] === kb[j]
        ? dp[(i + 1) * w + (j + 1)] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + (j + 1)]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ka[i] === kb[j]) {
      // Keep BOTH raw lines: under ignoreCase/ignoreWhitespace the keys
      // match while the texts differ ("Hello" vs "hello"), and the
      // side-by-side B cell must show B's line, not a copy of A's.
      ops.push({ type: 'same', text: a[i], textB: b[j] });
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + (j + 1)]) {
      ops.push({ type: 'del', text: a[i] });
      i++;
    } else {
      ops.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) ops.push({ type: 'del', text: a[i++] });
  while (j < m) ops.push({ type: 'add', text: b[j++] });
  return { ops, truncated };
}

export function splitLines(s) {
  const norm = String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Empty input is zero lines (not one empty line): "" vs "a" must show a
  // pure addition, not a confusing "blank removed + a added" pair.
  if (norm === '') return [];
  const lines = norm.split('\n');
  // Drop the phantom line from a single trailing newline ("a\n" === "a")
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// 200-token cap: each wordDiff is up to ~40k DP cells, so capping keeps a
// pathological line pair from going quadratic.
const WORD_DIFF_MAX_TOKENS = 200;

// Unicode-aware word splitter (letters/numbers/marks incl. Persian, Arabic, CJK)
// with a legacy fallback for engines without Unicode property escapes.
function splitWords(s) {
  const str = String(s);
  try {
    return str.match(/[\p{L}\p{N}\p{M}_]+|[^\p{L}\p{N}\p{M}\s]+|\s+/gu) || [];
  } catch {
    return str.match(/\w+|[^\w\s]+|\s+/g) || [];
  }
}

// Pure word diff (testable): tokenizes two lines and marks changed token
// indexes on each side. Returns null when inputs are too big to bother.
export function wordDiff(a, b, opts = {}) {
  const ta = splitWords(a);
  const tb = splitWords(b);
  if (ta.length > WORD_DIFF_MAX_TOKENS || tb.length > WORD_DIFF_MAX_TOKENS) return null;
  const w = tb.length + 1;
  const dp = new Uint32Array((ta.length + 1) * w);
  const key = (t) => (opts.ignoreCase ? t.toLowerCase() : t);
  const ka = ta.map(key);
  const kb = tb.map(key);
  for (let i = ta.length - 1; i >= 0; i--) {
    for (let j = tb.length - 1; j >= 0; j--) {
      dp[i * w + j] = ka[i] === kb[j]
        ? dp[(i + 1) * w + (j + 1)] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + (j + 1)]);
    }
  }
  const changedA = new Set();
  const changedB = new Set();
  let i = 0;
  let j = 0;
  while (i < ta.length && j < tb.length) {
    if (ka[i] === kb[j]) { i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + (j + 1)]) { changedA.add(i); i++; }
    else { changedB.add(j); j++; }
  }
  while (i < ta.length) changedA.add(i++);
  while (j < tb.length) changedB.add(j++);
  // Whitespace-only churn is noise, not signal — never highlight it
  for (const k of [...changedA]) {
    if (/^\s+$/.test(ta[k])) changedA.delete(k);
  }
  for (const k of [...changedB]) {
    if (/^\s+$/.test(tb[k])) changedB.delete(k);
  }
  return { tokensA: ta, tokensB: tb, changedA, changedB };
}

// Pure (testable): one rendered diff row -> the line copied to the clipboard.
// Trailing whitespace is part of the compared text and must survive copy — the
// previous inline `trimEnd()` silently turned "old line   " into "old line",
// despite the copy path being documented as byte-identical. Blank-line
// placeholders are display-only and become a real empty line, sign included.
export function formatDiffCopyLine(sign, code, isBlank) {
  const prefix = String(sign == null ? '' : sign).trimEnd();
  const text = isBlank ? '' : String(code == null ? '' : code);
  return prefix ? `${prefix} ${text}` : text;
}

// Pure (testable): whole diff -> clipboard text. A truncated comparison
// (>DIFF_MAX_LINES lines per side) must say so in the copy itself — the
// status line does not travel with the clipboard, and an unmarked partial
// diff reads as the complete comparison.
export function formatDiffCopy(ops, truncated = false) {
  const lines = (Array.isArray(ops) ? ops : []).map((op) => {
    const sign = op.type === 'same' ? ' ' : (op.type === 'del' ? '- ' : '+ ');
    return formatDiffCopyLine(sign, op.text, op.text === '');
  });
  if (truncated) {
    lines.push(`… [truncated past ${DIFF_MAX_LINES} lines per side — this copy is incomplete]`);
  }
  return lines.join('\n');
}

export function initDiffTool() {
  const diffCompareBtn = $('diffCompare');
  if (!diffCompareBtn) return;

  const diffA = $('diffA');
  const diffB = $('diffB');
  const diffOutput = $('diffOutput');
  const diffStatus = $('diffStatus');
  const diffIgnoreCase = $('diffIgnoreCase');
  const diffIgnoreWs = $('diffIgnoreWs');
  const diffSideBySide = $('diffSideBySide');
  const diffStaleEl = $('diffStale');
  const diffCopyBtn = $('diffCopy');
  const diffClearBtn = $('diffClear');
  const diffSwapBtn = $('diffSwap');
  let diffLastOps = null;
  let diffLastTruncated = false;
  let diffLastSnapshot = null;

  function readDiffOpts() {
    return {
      ignoreCase: !!(diffIgnoreCase && diffIgnoreCase.checked),
      ignoreWhitespace: !!(diffIgnoreWs && diffIgnoreWs.checked),
      sideBySide: !!(diffSideBySide && diffSideBySide.checked),
    };
  }
  function diffHasText() {
    return !!((diffA && diffA.value) || (diffB && diffB.value));
  }
  function syncDiffActions() {
    const stale = !!diffStaleEl && !diffStaleEl.classList.contains('is-hidden');
    const hasText = diffHasText();
    // A stale render is still content the user may need to clear, even after
    // both editors have been emptied manually.
    const hasResult = !!(diffLastOps && diffLastOps.length);
    if (diffCompareBtn) diffCompareBtn.disabled = !hasText;
    if (diffSwapBtn) diffSwapBtn.disabled = !hasText;
    if (diffClearBtn) diffClearBtn.disabled = !hasText && !hasResult;
    if (diffCopyBtn) diffCopyBtn.disabled = stale || !hasResult;
  }
  function setDiffStale(stale) {
    if (diffStaleEl) diffStaleEl.classList.toggle('is-hidden', !stale);
    if (diffOutput) diffOutput.classList.toggle('is-stale', !!stale);
    syncDiffActions();
  }
  function syncDiffStale() {
    if (!diffLastSnapshot) { setDiffStale(false); return; }
    const opts = readDiffOpts();
    const changed = (diffA ? diffA.value : '') !== diffLastSnapshot.a ||
      (diffB ? diffB.value : '') !== diffLastSnapshot.b ||
      !!opts.ignoreCase !== diffLastSnapshot.ignoreCase ||
      !!opts.ignoreWhitespace !== diffLastSnapshot.ignoreWhitespace;
    setDiffStale(changed);
  }

  function appendSideCode(cell, op, marks) {
    const code = document.createElement('code');
    if (op.text === '') {
      code.textContent = '(blank line)';
      code.setAttribute('data-blank', '1');
    } else if (marks) {
      const cls = op.type === 'del' ? 'diff-chg-del' : 'diff-chg-add';
      marks.tokens.forEach((tok, ti) => {
        if (marks.changed.has(ti)) {
          const hl = document.createElement('span');
          hl.className = cls;
          hl.textContent = tok;
          code.appendChild(hl);
        } else code.appendChild(document.createTextNode(tok));
      });
    } else code.textContent = op.text;
    cell.appendChild(code);
  }

  function renderSideBySide(ops, delPair, addPair) {
    const side = document.createElement('div');
    side.className = 'diff-side';
    side.setAttribute('role', 'table');
    side.setAttribute('aria-label', 'Side-by-side diff');
    const head = document.createElement('div');
    head.className = 'diff-side-head';
    head.setAttribute('role', 'row');
    const aHead = document.createElement('span');
    aHead.setAttribute('role', 'columnheader');
    aHead.textContent = 'A (original)';
    const bHead = document.createElement('span');
    bHead.setAttribute('role', 'columnheader');
    bHead.textContent = 'B (changed)';
    head.append(aHead, bHead);
    side.appendChild(head);
    let oldLine = 0;
    let newLine = 0;
    let k = 0;
    const makeCell = (op, marks, lineNo, sideName) => {
      const cell = document.createElement('div');
      cell.className = 'diff-side-cell' + (op ? ` diff-${op.type}` : '');
      cell.dataset.side = sideName;
      cell.setAttribute('role', 'cell');
      const gutter = document.createElement('span');
      gutter.className = 'diff-gutter';
      gutter.setAttribute('aria-hidden', 'true');
      gutter.textContent = op ? String(lineNo) : '';
      cell.appendChild(gutter);
      if (op) {
        // Color is never the only signal: the same ASCII +/- markers used by
        // the unified view stay visible in each side-by-side cell.
        const sign = document.createElement('span');
        sign.className = 'diff-sign';
        sign.setAttribute('aria-hidden', 'true');
        sign.textContent = op.type === 'del' ? '- ' : (op.type === 'add' ? '+ ' : ' ');
        cell.appendChild(sign);
        const sr = document.createElement('span');
        sr.className = 'sr-only';
        sr.textContent = `${op.type === 'del' ? 'removed' : op.type === 'add' ? 'added' : 'unchanged'} ${sideName}:`;
        cell.appendChild(sr);
        appendSideCode(cell, op, marks);
      }
      return cell;
    };
    while (k < ops.length) {
      if (ops[k].type === 'same') {
        const row = document.createElement('div');
        row.className = 'diff-side-row';
        row.setAttribute('role', 'row');
        row.appendChild(makeCell(ops[k], null, oldLine + 1, 'A'));
        // B cell shows B's raw line (differs from A's under ignore options).
        row.appendChild(makeCell({ ...ops[k], text: ops[k].textB ?? ops[k].text }, null, newLine + 1, 'B'));
        side.appendChild(row);
        oldLine++; newLine++; k++;
        continue;
      }
      const dels = [];
      const adds = [];
      while (k < ops.length && ops[k].type === 'del') { dels.push({ op: ops[k], i: k }); k++; }
      while (k < ops.length && ops[k].type === 'add') { adds.push({ op: ops[k], i: k }); k++; }
      const n = Math.max(dels.length, adds.length);
      for (let p = 0; p < n; p++) {
        const d = dels[p];
        const a = adds[p];
        const row = document.createElement('div');
        row.className = 'diff-side-row';
        row.setAttribute('role', 'row');
        row.appendChild(makeCell(d ? d.op : null, d ? delPair.get(d.i) : null, oldLine + 1, 'A'));
        row.appendChild(makeCell(a ? a.op : null, a ? addPair.get(a.i) : null, newLine + 1, 'B'));
        side.appendChild(row);
        if (d) oldLine++;
        if (a) newLine++;
      }
    }
    diffOutput.appendChild(side);
  }

  // skipFocus=true keeps programmatic runs from stealing focus
  function runDiff(skipFocus = false) {
    if (!diffStatus || !diffOutput) return;
    clearChildren(diffStatus);
    const aText = diffA ? diffA.value : '';
    const bText = diffB ? diffB.value : '';
    if (aText.length > DIFF_MAX_CHARS || bText.length > DIFF_MAX_CHARS) {
      // Clear stale output first: an old diff must never linger next to the
      // error badge (copy would export the previous comparison's text).
      diffLastOps = null;
      diffLastTruncated = false;
      diffLastSnapshot = null;
      setDiffStale(false);
      clearChildren(diffOutput);
      diffStatus.appendChild(makeBadge('err', 'Input too large'));
      diffStatus.appendChild(document.createTextNode(` Keep each side under ${DIFF_MAX_CHARS.toLocaleString('en-US')} chars.`));
      toast('Input too large');
      return;
    }
    const opts = readDiffOpts();
    const { ops, truncated } = diffLines(splitLines(aText), splitLines(bText), opts);
    let same = 0;
    let added = 0;
    let removed = 0;
    clearChildren(diffOutput);
    if (!aText && !bText) {
      diffLastOps = null;
      diffLastTruncated = false;
      diffLastSnapshot = null;
      setDiffStale(false);
      const hint = document.createElement('div');
      hint.className = 'field-hint padded-hint';
      hint.textContent = 'Paste two texts above and click Compare — the diff appears here.';
      diffOutput.appendChild(hint);
    } else {
      // Pair del-runs with the following add-runs so changed words inside
      // modified lines can be highlighted in either view.
      const delPair = new Map();
      const addPair = new Map();
      {
        let k = 0;
        const WORD_PAIR_BUDGET = 200;
        let wordPairs = 0;
        while (k < ops.length) {
          if (ops[k].type !== 'del') { k++; continue; }
          let d = 0;
          while (k + d < ops.length && ops[k + d].type === 'del') d++;
          const adds = [];
          for (let q = k + d; q < ops.length && ops[q].type === 'add'; q++) adds.push(q);
          const pairs = Math.min(d, adds.length);
          for (let p = 0; p < pairs; p++) {
            if (wordPairs >= WORD_PAIR_BUDGET) break;
            const di = k + p;
            const ai = adds[p];
            if (!ops[di].text || !ops[ai].text) continue;
            const wd = wordDiff(ops[di].text, ops[ai].text, opts);
            if (!wd) continue;
            wordPairs++;
            delPair.set(di, { changed: wd.changedA, tokens: wd.tokensA });
            addPair.set(ai, { changed: wd.changedB, tokens: wd.tokensB });
          }
          k += d;
        }
      }

      same = 0; added = 0; removed = 0;
      if (opts.sideBySide) {
        for (const op of ops) {
          if (op.type === 'same') same++;
          else if (op.type === 'add') added++;
          else removed++;
        }
        renderSideBySide(ops, delPair, addPair);
      } else {
        const pre = document.createElement('div');
        pre.className = 'diff-view';
        pre.setAttribute('role', 'list');
        let oldLine = 0;
        let newLine = 0;
        for (let k = 0; k < ops.length; k++) {
          const op = ops[k];
          const marks = op.type === 'del' ? delPair.get(k) : (op.type === 'add' ? addPair.get(k) : null);
          const row = document.createElement('div');
          row.className = `diff-row diff-${op.type}`;
          row.setAttribute('role', 'listitem');
          const gutter = document.createElement('span');
          gutter.className = 'diff-gutter';
          gutter.setAttribute('aria-hidden', 'true');
          gutter.setAttribute('data-export', 'skip');
          if (op.type === 'add') gutter.textContent = String(newLine + 1);
          else if (op.type === 'del') gutter.textContent = String(oldLine + 1);
          else gutter.textContent = (oldLine === newLine) ? String(oldLine + 1) : `${oldLine + 1}:${newLine + 1}`;
          const sign = document.createElement('span');
          sign.className = 'diff-sign';
          sign.setAttribute('aria-hidden', 'true');
          sign.textContent = op.type === 'same' ? ' ' : (op.type === 'del' ? '- ' : '+ ');
          const code = document.createElement('code');
          if (op.text === '') {
            code.textContent = '(blank line)';
            code.setAttribute('data-blank', '1');
          } else if (marks) {
            const cls = op.type === 'del' ? 'diff-chg-del' : 'diff-chg-add';
            marks.tokens.forEach((tok, ti) => {
              if (marks.changed.has(ti)) {
                const hl = document.createElement('span');
                hl.className = cls;
                hl.textContent = tok;
                code.appendChild(hl);
              } else {
                code.appendChild(document.createTextNode(tok));
              }
            });
          } else {
            code.textContent = op.text;
          }
          const sr = document.createElement('span');
          sr.className = 'sr-only';
          sr.textContent = op.type === 'same' ? 'unchanged:' : (op.type === 'del' ? 'removed:' : 'added:');
          row.appendChild(gutter);
          row.appendChild(sign);
          row.appendChild(code);
          row.appendChild(sr);
          pre.appendChild(row);
          if (op.type === 'same') { same++; oldLine++; newLine++; }
          else if (op.type === 'add') { added++; newLine++; }
          else { removed++; oldLine++; }
        }
        diffOutput.appendChild(pre);
      }
      diffLastOps = ops;
      diffLastTruncated = !!truncated;
      diffLastSnapshot = {
        a: aText, b: bText,
        ignoreCase: !!opts.ignoreCase, ignoreWhitespace: !!opts.ignoreWhitespace,
      };
      setDiffStale(false);
    }
    syncDiffActions();
    if (aText || bText) {
      // Truncated with no diffs in the compared prefix is NOT "Identical" —
      // the un-compared tail may differ. Say exactly what was compared.
      const prefixOnly = truncated && !added && !removed;
      diffStatus.appendChild(makeBadge(
        prefixOnly ? 'warn' : 'ok',
        added || removed ? 'Compared' : (prefixOnly ? 'Identical in compared prefix' : 'Identical'),
      ));
      const notes = [];
      if (opts.ignoreCase) notes.push('ignoring case');
      if (opts.ignoreWhitespace) notes.push('ignoring whitespace');
      if (truncated) notes.push(`truncated past ${DIFF_MAX_LINES} lines per side`);
      diffStatus.appendChild(document.createTextNode(` ${same} same · ${added} added · ${removed} removed${notes.length ? ` (${notes.join(', ')})` : ''}`));
    }
    // NOTE: no automatic URL sync — compared texts may be sensitive.
    // Per-tool Copy is the only export path; the topbar Share sends just the
    // clean page URL.
    if (!skipFocus) focusResult(diffOutput);
  }

  diffCompareBtn.addEventListener('click', () => runDiff());

  // Option toggles re-run silently when there is something to compare
  for (const opt of [diffIgnoreCase, diffIgnoreWs, diffSideBySide]) {
    if (opt) {
      opt.addEventListener('change', () => {
        if ((diffA && diffA.value) || (diffB && diffB.value)) runDiff(true);
        else syncDiffStale();
      });
    }
  }

  // A completed comparison is stale as soon as either text is edited; Copy is
  // disabled until the user compares again.
  for (const el of [diffA, diffB]) {
    if (el) el.addEventListener('input', () => { syncDiffStale(); syncDiffActions(); });
    if (el) onCtrlEnter(el, () => { if (!diffCompareBtn.disabled) diffCompareBtn.click(); });
  }

  if ($('diffSample')) {
    $('diffSample').addEventListener('click', () => {
      if (!diffA || !diffB) return;
      // Load only: Compare remains the user's explicit action.
      diffA.value = 'The quick brown fox\njumps over the lazy dog\nline three';
      diffB.value = 'The quick brown fox\njumps over the very lazy dog\nline 3';
      diffA.dispatchEvent(new Event('input', { bubbles: true }));
      diffB.dispatchEvent(new Event('input', { bubbles: true }));
      diffA.focus();
      toast('Example loaded — click Compare');
    });
  }

  if ($('diffSwap')) {
    $('diffSwap').addEventListener('click', () => {
      if (!diffA || !diffB) return;
      const tmp = diffA.value;
      diffA.value = diffB.value;
      diffB.value = tmp;
      diffA.dispatchEvent(new Event('input', { bubbles: true }));
      diffB.dispatchEvent(new Event('input', { bubbles: true }));
      runDiff();
    });
  }

  if ($('diffClear')) {
    $('diffClear').addEventListener('click', () => {
      const snapshot = {
        a: diffA ? diffA.value : '',
        b: diffB ? diffB.value : '',
        ignoreCase: !!(diffIgnoreCase && diffIgnoreCase.checked),
        ignoreWhitespace: !!(diffIgnoreWs && diffIgnoreWs.checked),
        side: !!(diffSideBySide && diffSideBySide.checked),
        hadResult: Boolean(diffLastOps && diffLastOps.length),
        wasStale: Boolean(diffStaleEl && !diffStaleEl.classList.contains('is-hidden')),
        lastSnapshot: diffLastSnapshot ? { ...diffLastSnapshot } : null,
      };
      if (diffA) {
        diffA.value = '';
        diffA.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (diffB) {
        diffB.value = '';
        diffB.dispatchEvent(new Event('input', { bubbles: true }));
      }
      diffLastOps = null;
      diffLastTruncated = false;
      diffLastSnapshot = null;
      setDiffStale(false);
      syncDiffActions();
      clearChildren(diffOutput);
      const hint = document.createElement('div');
      hint.className = 'field-hint padded-hint';
      hint.textContent = 'Paste two texts above and click Compare — the diff appears here.';
      diffOutput.appendChild(hint);
      clearChildren(diffStatus);
      if (diffA) diffA.focus();
      if (snapshot.a || snapshot.b || snapshot.hadResult) {
        showUndo('Diff texts cleared', () => {
          const applyInputs = (aVal, bVal, icVal, iwVal) => {
            if (diffA) {
              diffA.value = aVal;
              diffA.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (diffB) {
              diffB.value = bVal;
              diffB.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (diffIgnoreCase) diffIgnoreCase.checked = icVal;
            if (diffIgnoreWs) diffIgnoreWs.checked = iwVal;
            if (diffSideBySide) diffSideBySide.checked = snapshot.side;
          };
          if (snapshot.hadResult && snapshot.wasStale && snapshot.lastSnapshot) {
            applyInputs(snapshot.lastSnapshot.a, snapshot.lastSnapshot.b, snapshot.lastSnapshot.ignoreCase, snapshot.lastSnapshot.ignoreWhitespace);
            runDiff(true);
            applyInputs(snapshot.a, snapshot.b, snapshot.ignoreCase, snapshot.ignoreWhitespace);
            syncDiffStale();
            syncDiffActions();
          } else {
            applyInputs(snapshot.a, snapshot.b, snapshot.ignoreCase, snapshot.ignoreWhitespace);
            if (snapshot.hadResult) runDiff(true);
            else { syncDiffStale(); syncDiffActions(); }
          }
          diffA?.focus();
        });
      }
    });
  }

  if ($('diffCopy')) {
    $('diffCopy').addEventListener('click', async () => {
      if (diffLastSnapshot) {
        const opts = readDiffOpts();
        if ((diffA ? diffA.value : '') !== diffLastSnapshot.a ||
            (diffB ? diffB.value : '') !== diffLastSnapshot.b ||
            !!opts.ignoreCase !== diffLastSnapshot.ignoreCase ||
            !!opts.ignoreWhitespace !== diffLastSnapshot.ignoreWhitespace) {
          toast('Texts changed — compare again before copying');
          return;
        }
      }
      if (!diffLastOps || !diffLastOps.length) {
        toast('Nothing to copy — compare two texts first');
        return;
      }
      const txt = formatDiffCopy(diffLastOps, diffLastTruncated);
      const ok = await copyText(txt);
      toast(ok ? 'Diff copied!' : 'Copy failed');
    });
  }

  if (diffA && diffB && diffOutput && !diffA.value && !diffB.value) {
    clearChildren(diffOutput);
    const hint = document.createElement('div');
    hint.className = 'field-hint padded-hint';
    hint.textContent = 'Paste two texts above and click Compare — the diff appears here.';
    diffOutput.appendChild(hint);
  }
  syncDiffActions();

  attachFileDrop(diffA);
  attachFileDrop(diffB);
}
