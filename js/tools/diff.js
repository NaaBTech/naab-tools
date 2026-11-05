/**
 * NaaB Tools — Text Diff Checker Tool Module
 * Line-based unified diff (LCS on capped inputs) with add/remove coloring
 * and a summary. Pure diff core at module scope (exported for reuse).
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge } from '../core/utils.js';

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
      ops.push({ type: 'same', text: a[i] });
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
export function wordDiff(a, b) {
  const ta = splitWords(a);
  const tb = splitWords(b);
  if (ta.length > WORD_DIFF_MAX_TOKENS || tb.length > WORD_DIFF_MAX_TOKENS) return null;
  const w = tb.length + 1;
  const dp = new Uint32Array((ta.length + 1) * w);
  for (let i = ta.length - 1; i >= 0; i--) {
    for (let j = tb.length - 1; j >= 0; j--) {
      dp[i * w + j] = ta[i] === tb[j]
        ? dp[(i + 1) * w + (j + 1)] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + (j + 1)]);
    }
  }
  const changedA = new Set();
  const changedB = new Set();
  let i = 0;
  let j = 0;
  while (i < ta.length && j < tb.length) {
    if (ta[i] === tb[j]) { i++; j++; }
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

export function initDiffTool() {
  const diffCompareBtn = $('diffCompare');
  if (!diffCompareBtn) return;

  const diffA = $('diffA');
  const diffB = $('diffB');
  const diffOutput = $('diffOutput');
  const diffStatus = $('diffStatus');
  const diffIgnoreCase = $('diffIgnoreCase');
  const diffIgnoreWs = $('diffIgnoreWs');

  function readDiffOpts() {
    return {
      ignoreCase: !!(diffIgnoreCase && diffIgnoreCase.checked),
      ignoreWhitespace: !!(diffIgnoreWs && diffIgnoreWs.checked),
    };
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
      const hint = document.createElement('div');
      hint.className = 'field-hint padded-hint';
      hint.textContent = 'Paste two texts above and click Compare — the unified diff appears here.';
      diffOutput.appendChild(hint);
    } else {
      const pre = document.createElement('div');
      pre.className = 'diff-view';
      pre.setAttribute('role', 'list');
      // Pair each del-run with the add-run that follows it (positional
      // pairing, like unified hunks) so changed words inside modified lines
      // can be highlighted. Highlight spans are visual only — textContent
      // stays byte-identical for copy/download.
      const delPair = new Map();
      const addPair = new Map();
      {
        let k = 0;
        // Cap word-level highlighting: each wordDiff is up to ~40k DP cells,
        // so 1000 paired lines would be ~40M ops synchronously.
        // Beyond the cap, lines still render as plain add/del.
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
            const wd = wordDiff(ops[di].text, ops[ai].text);
            if (!wd) continue;
            wordPairs++;
            delPair.set(di, { changed: wd.changedA, tokens: wd.tokensA });
            addPair.set(ai, { changed: wd.changedB, tokens: wd.tokensB });
          }
          k += d;
        }
      }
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
        // Context lines exist in both files: show old:new once they diverge
        // (e.g. after an insertion above), otherwise a single number.
        if (op.type === 'add') gutter.textContent = String(newLine + 1);
        else if (op.type === 'del') gutter.textContent = String(oldLine + 1);
        else gutter.textContent = (oldLine === newLine) ? String(oldLine + 1) : `${oldLine + 1}:${newLine + 1}`;
        const sign = document.createElement('span');
        sign.className = 'diff-sign';
        sign.setAttribute('aria-hidden', 'true');
        // ASCII markers (not icon glyphs): screen readers get the row label.
        // Trailing space keeps downloaded/copied lines in "- old" diff format.
        sign.textContent = op.type === 'same' ? ' ' : (op.type === 'del' ? '- ' : '+ ');
        const code = document.createElement('code');
        if (op.text === '') {
          // Mark blank-line placeholders explicitly: matching on the literal
          // text would corrupt a real "(blank line)" line on copy/export.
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
    if (aText || bText) {
      diffStatus.appendChild(makeBadge('ok', added || removed ? 'Compared' : 'Identical'));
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
  for (const opt of [diffIgnoreCase, diffIgnoreWs]) {
    if (opt) {
      opt.addEventListener('change', () => {
        if ((diffA && diffA.value) || (diffB && diffB.value)) runDiff(true);
      });
    }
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
      if (diffA) {
        diffA.value = '';
        diffA.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (diffB) {
        diffB.value = '';
        diffB.dispatchEvent(new Event('input', { bubbles: true }));
      }
      clearChildren(diffOutput);
      clearChildren(diffStatus);
      if (diffA) diffA.focus();
    });
  }

  if ($('diffCopy')) {
    $('diffCopy').addEventListener('click', async () => {
      const rows = diffOutput ? diffOutput.querySelectorAll('.diff-row') : [];
      if (!rows.length) {
        toast('Nothing to copy — compare two texts first');
        return;
      }
      const txt = Array.from(rows).map((r) => {
        const rawSign = (r.querySelector('.diff-sign') || {}).textContent || ' ';
        const codeEl = r.querySelector('code') || {};
        // Rendered blank lines show a placeholder — copy the real empty line.
        // The data-blank marker (not the literal text) decides, so a genuine
        // "(blank line)" line in the input survives copy/export untouched.
        const isBlank = typeof codeEl.hasAttribute === 'function'
          ? codeEl.hasAttribute('data-blank')
          : codeEl.textContent === '(blank line)';
        const code = isBlank ? '' : (codeEl.textContent || '');
        return formatDiffCopyLine(rawSign, code, isBlank);
      }).join('\n');
      const ok = await copyText(txt);
      toast(ok ? 'Diff copied!' : 'Copy failed');
    });
  }

  if (diffA && diffB && diffOutput && !diffA.value && !diffB.value) {
    clearChildren(diffOutput);
    const hint = document.createElement('div');
    hint.className = 'field-hint padded-hint';
    hint.textContent = 'Paste two texts above and click Compare — the unified diff appears here.';
    diffOutput.appendChild(hint);
  }
}
