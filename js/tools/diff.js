/**
 * NaaB Tools — Text Diff Checker Tool Module
 * Line-based unified diff (LCS on capped inputs) with add/remove coloring
 * and a summary. Pure diff core at module scope (exported for reuse).
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink, clearHashParams } from '../core/deeplink.js';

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
  const lines = norm.split('\n');
  // Drop the phantom line from a single trailing newline ("a\n" === "a")
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export const WORD_DIFF_MAX_TOKENS = 200;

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

  // skipFocus=true on deep-link auto-run so page load never steals focus
  function runDiff(skipFocus = false) {
    if (!diffStatus || !diffOutput) return;
    clearChildren(diffStatus);
    const aText = diffA ? diffA.value : '';
    const bText = diffB ? diffB.value : '';
    if (aText.length > DIFF_MAX_CHARS || bText.length > DIFF_MAX_CHARS) {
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
        // so 1000 paired lines would be ~40M ops synchronously (incl. deep-link
        // auto-runs). Beyond the cap, lines still render as plain add/del.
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
    // Sharing is explicit via the Copy Link button.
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
      clearHashParams();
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
        const s = rawSign.trimEnd();
        return (s ? `${s} ${code}` : code).trimEnd();
      }).join('\n');
      const ok = await copyText(txt);
      toast(ok ? 'Diff copied!' : 'Copy failed');
    });
  }

  if ($('diffLink')) {
    $('diffLink').addEventListener('click', async () => {
      const a = diffA ? diffA.value : '';
      const b = diffB ? diffB.value : '';
      if (!a && !b) { toast('Nothing to share yet'); return; }
      const params = {};
      if (a && a.length <= 2000) params.a = a;
      if (b && b.length <= 2000) params.b = b;
      if (diffIgnoreCase && diffIgnoreCase.checked) params.ic = '1';
      if (diffIgnoreWs && diffIgnoreWs.checked) params.iw = '1';
      if (!params.a && !params.b) {
        // Clear any previous hash so Copy Link never shares stale text.
        clearHashParams();
        toast('Texts too long to share via URL');
        return;
      }
      // Diffs often hold configs/logs with secrets — warn before text lands in a URL.
      if (/password|passwd|secret|api[_-]?key|bearer\s+[A-Za-z0-9\-._~+/=]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+/.test(a + '\n' + b)) {
        toast('This looks like it contains secrets — share this link carefully');
      }
      writeHashParams(params);
      await copyShareLink();
    });
  }

  // Deep-link restore: #a=..&b=..&ic=1&iw=1 (auto-compares)
  try {
    const hp = readHashParams();
    let touched = false;
    if (typeof hp.a === 'string' && hp.a) {
      if (diffA) { diffA.value = hp.a.slice(0, DIFF_MAX_CHARS); touched = true; }
    }
    if (typeof hp.b === 'string' && hp.b) {
      if (diffB) { diffB.value = hp.b.slice(0, DIFF_MAX_CHARS); touched = true; }
    }
    if (hp.ic === '1' && diffIgnoreCase) {
      diffIgnoreCase.checked = true;
      touched = true;
    }
    if (hp.iw === '1' && diffIgnoreWs) {
      diffIgnoreWs.checked = true;
      touched = true;
    }
    if (touched) runDiff(true);
  } catch {
    // Ignore malformed deep links
  }
  if (diffA && diffB && diffOutput && !diffA.value && !diffB.value) {
    clearChildren(diffOutput);
    const hint = document.createElement('div');
    hint.className = 'field-hint padded-hint';
    hint.textContent = 'Paste two texts above and click Compare — the unified diff appears here.';
    diffOutput.appendChild(hint);
  }
}
