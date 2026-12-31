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
 * NaaB Tools — Code Screenshot Generator Tool Module
 * Turns pasted code into a shareable PNG (window chrome, line numbers,
 * per-language highlighting) rendered on Canvas 2D and downloaded via
 * toBlob — 100% client-side, zero dependencies. Pure tokenizer and layout
 * helpers live at module scope (exported for reuse/test); only raster +
 * DOM wiring stays inside init.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, onCtrlEnter, attachFileDrop, truncateSafe } from '../core/utils.js';

export const SHOT_MAX_CHARS = 20000;
export const SHOT_MAX_LINES = 200;
export const SHOT_MAX_WIDTH = 1100;
// Wrapped-row guard: 200 source lines can wrap far beyond 200 rows.
export const SHOT_MAX_ROWS = 2000;

const KEYWORDS = {
  js: ['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'export', 'extends', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'return', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'async', 'await', 'static', 'true', 'false', 'null', 'undefined'],
  python: ['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield'],
  json: ['true', 'false', 'null'],
  bash: ['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'do', 'done', 'case', 'esac', 'function', 'return', 'exit', 'export', 'local', 'true', 'false', 'in'],
  sql: ['SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'ALTER', 'DROP', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'ON', 'GROUP', 'BY', 'ORDER', 'HAVING', 'LIMIT', 'AND', 'OR', 'NOT', 'NULL', 'AS', 'DISTINCT', 'UNION', 'ALL'],
};

export const SHOT_LANGS = ['js', 'python', 'html', 'css', 'json', 'bash', 'sql', 'plain'];

// Backdrop art, one per code theme (no user choice — curated to fit).
export const BACKDROP = {
  midnight: { from: '#1e293b', to: '#0f172a', glow: 'rgba(56,189,248,0.24)', glow2: 'rgba(14,165,233,0.16)' },
  paper: { from: '#D9E4F5', to: '#F7FAFD', glow: 'rgba(11,95,204,0.28)', glow2: 'rgba(11,95,204,0.18)' },
};

// Fixed studio defaults (deliberately not user options): airy padding,
// 15px type, 2x retina export.
export const SHOT_PAD_MULT = 2.0;
export const SHOT_FONT_PX = 15;
export const SHOT_EXPORT_SCALE = 2;
export const SHOT_MAX_PIXELS = 16000000;

// Comment/gutter colors meet WCAG AA (>= 4.5:1) against codeBg in both
// themes: Midnight #6E7F95 on #050811 = 4.89:1, Paper #667085 on #FFFFFF
// = 4.97:1 (the previous #64748B / #8A94A6 measured 4.21 / 3.06). The
// margin over 4.5 covers the gutter/sheen overlays painted over codeBg.
export const SHOT_THEMES = {
  midnight: {
    bg: '#0a0f19', gutter: '#6E7F95', plain: '#F1F5F9',
    keyword: '#F43F5E', str: '#38BDF8', comment: '#6E7F95', num: '#38BDF8',
    chromeBg: '#111827', dotR: '#FF5F57', dotY: '#FEBC2E', dotG: '#28C840', title: '#E2E8F0',
    grad: ['#1E293B', '#0F172A'], card: '#0A0F19', cardBorder: 'rgba(255,255,255,0.14)',
    codeBg: '#050811', gutterBg: 'rgba(255,255,255,0.015)', codeSheen: 'rgba(56,189,248,0.03)',
    chipBg: 'rgba(56,189,248,0.14)', chipText: '#38BDF8', foot: '#94A3B8', footSite: '#38BDF8',
  },
  paper: {
    bg: '#FBFCFD', gutter: '#667085', plain: '#131A24',
    keyword: '#0B5FCC', str: '#067A46', comment: '#667085', num: '#7C3AED',
    chromeBg: '#E8EEF4', dotR: '#FF5F57', dotY: '#FEBC2E', dotG: '#28C840', title: '#131A24',
    grad: ['#DCE7F7', '#F2F5F8'], card: '#FBFCFD', cardBorder: '#E2E8F0',
    codeBg: '#FFFFFF', gutterBg: 'rgba(15,23,42,0.025)', codeSheen: 'rgba(11,95,204,0.025)',
    chipBg: '#E8F0FE', chipText: '#0B5FCC', foot: '#64748B', footSite: '#0B5FCC',
  },
};

const LANG_LABELS = { js: 'JavaScript', python: 'Python', html: 'HTML', css: 'CSS', json: 'JSON', bash: 'Bash', sql: 'SQL', plain: 'Text' };

// Rounded-rect path with fallback for older canvas implementations
function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rad);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

// Pure tokenizer (testable): line -> [{ text, cls }] with cls in
// plain|keyword|string|comment|number. Single pass per line; unknown
// languages degrade to plain text, never throw. Lines past 2000 chars
// (minified blobs) skip pattern work entirely — highlighting them is
// pointless and unanchored scans could go quadratic.
export function tokenizeLine(line, lang, state = null) {
  const src = String(line == null ? '' : line);
  if (src.length > 2000) {
    // Keep block-comment state consistent for FOLLOWING lines: a long line
    // can close (or open) a comment even though it is rendered plain.
    if (state) {
      const closer = lang === 'html' ? '-->' : '*/';
      const opener = lang === 'html' ? '<!--' : '/*';
      const lastClose = src.lastIndexOf(closer);
      const lastOpen = src.lastIndexOf(opener);
      if (lastOpen !== -1 || lastClose !== -1) state.inComment = lastOpen > lastClose;
    }
    return [{ text: src, cls: 'plain' }];
  }
  const out = [];
  const push = (text, cls) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += text;
    else out.push({ text, cls });
  };
  if (lang === 'html') {
    let pos = 0;
    const n = src.length;
    if (state && state.inComment) {
      const end = src.indexOf('-->');
      if (end === -1) return [{ text: src, cls: 'comment' }];
      push(src.slice(0, end + 3), 'comment');
      state.inComment = false;
      pos = end + 3;
    }
    while (pos < n) {
      if (src.startsWith('<!--', pos)) {
        const end = src.indexOf('-->', pos + 4);
        if (end === -1) {
          push(src.slice(pos), 'comment');
          if (state) state.inComment = true;
          break;
        }
        push(src.slice(pos, end + 3), 'comment');
        pos = end + 3;
        continue;
      }
      if (src[pos] === '<') {
        const m = src.slice(pos).match(/^<\/?[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>/);
        if (m) {
          push(m[0], 'keyword');
          pos += m[0].length;
          continue;
        }
      }
      const nextComment = src.indexOf('<!--', pos);
      const nextTag = src.indexOf('<', pos + (src[pos] === '<' ? 1 : 0));
      let next = n;
      if (nextComment !== -1) next = Math.min(next, nextComment);
      if (nextTag !== -1) next = Math.min(next, nextTag);
      push(src.slice(pos, next), 'plain');
      pos = next;
    }
    return out.length ? out : [{ text: src, cls: 'plain' }];
  }
  if (lang === 'css') return tokenizeCss(src, state);
  // Plain text is never code: return it unhighlighted so prose containing
  // "//" is not tinted as a comment.
  if (!lang || lang === 'plain' || !KEYWORDS[lang]) return [{ text: src, cls: 'plain' }];
  const kws = KEYWORDS[lang] || [];
  if (lang === 'sql') return tokenizeGeneric(src, { kws, ci: true, slash: false, hash: false, dashdash: true, blockComment: true, dblQuote: true, state });
  if (lang === 'python' || lang === 'bash') return tokenizeGeneric(src, { kws, ci: false, slash: false, hash: true, dashdash: false, blockComment: false, dblQuote: false, state: null });
  return tokenizeGeneric(src, { kws, ci: false, slash: true, hash: false, dashdash: false, blockComment: true, dblQuote: false, state });
}

export function tokenizeLines(lines, lang) {
  const state = { inComment: false };
  return (Array.isArray(lines) ? lines : []).map((l) => tokenizeLine(l, lang, state));
}

// CSS never highlighted (keywords were hard-coded to []): at-rules,
// !important, hex colors and numbers now get colors; selectors and
// property names stay plain (a full CSS grammar is out of scope).
function tokenizeCss(src, state) {
  const out = [];
  const push = (text, cls) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += text;
    else out.push({ text, cls });
  };
  let i = 0;
  const n = src.length;
  if (state && state.inComment) {
    const end = src.indexOf('*/');
    if (end === -1) return [{ text: src, cls: 'comment' }];
    push(src.slice(0, end + 2), 'comment');
    state.inComment = false;
    i = end + 2;
  }
  while (i < n) {
    const rest = src.slice(i);
    if (rest.startsWith('/*')) {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) {
        push(rest, 'comment');
        if (state) state.inComment = true;
        break;
      }
      push(src.slice(i, end + 2), 'comment');
      i = end + 2;
      continue;
    }
    const q = rest[0];
    if (q === '"' || q === "'") {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === q) { j++; break; }
        j++;
      }
      push(src.slice(i, Math.min(j, n)), 'string');
      i = Math.min(j, n);
      continue;
    }
    const at = rest.match(/^@[A-Za-z-]+/);
    if (at) { push(at[0], 'keyword'); i += at[0].length; continue; }
    if (rest.length >= 10 && rest.slice(0, 10).toLowerCase() === '!important') { push(rest.slice(0, 10), 'keyword'); i += 10; continue; }
    const hex = rest.match(/^#[0-9a-fA-F]{3,8}\b/);
    if (hex) { push(hex[0], 'number'); i += hex[0].length; continue; }
    const num = rest.match(/^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:%|(?:px|r?em|vh|vw|vmin|vmax|s|ms|deg)\b)?)/);
    if (num && num[0] && /[0-9]/.test(num[0])) { push(num[0], 'number'); i += num[0].length; continue; }
    push(src[i], 'plain');
    i++;
  }
  return out.length ? out : [{ text: src, cls: 'plain' }];
}

function tokenizeGeneric(src, { kws, ci, slash, hash, dashdash, blockComment = true, dblQuote, state }) {
  const out = [];
  const push = (text, cls) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += text;
    else out.push({ text, cls });
  };
  const kwset = new Set(ci ? kws.map((k) => k.toLowerCase()) : kws);
  let i = 0;
  const n = src.length;
  if (state && state.inComment) {
    const end = src.indexOf('*/');
    if (end === -1) return [{ text: src, cls: 'comment' }];
    push(src.slice(0, end + 2), 'comment');
    state.inComment = false;
    i = end + 2;
  }
  while (i < n) {
    const rest = src.slice(i);
    if (slash && rest.startsWith('//')) { push(rest, 'comment'); break; }
    if (hash && rest.startsWith('#')) { push(rest, 'comment'); break; }
    if (dashdash && rest.startsWith('--')) { push(rest, 'comment'); break; }
    if (blockComment && rest.startsWith('/*')) {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) {
        push(rest, 'comment');
        if (state) state.inComment = true;
        break;
      }
      push(src.slice(i, end + 2), 'comment');
      i = end + 2;
      continue;
    }
    const q = rest[0];
    if (q === '"' || q === "'" || q === '`') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        // SQL doubles single quotes instead of backslash-escaping them:
        // only skip when the quote is actually doubled (lookahead)
        if (dblQuote && q === "'" && src[j] === "'" && src[j + 1] === "'") { j += 2; continue; }
        if (src[j] === q) { j++; break; }
        if (src[j] === '\n') break;
        j++;
      }
      push(src.slice(i, Math.min(j, n)), 'string');
      i = Math.min(j, n);
      continue;
    }
    const num = rest.match(/^(0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
    if (num) {
      push(num[0], 'number');
      i += num[0].length;
      continue;
    }
    const w = rest.match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
    if (w) {
      const key = ci ? w[0].toLowerCase() : w[0];
      push(w[0], kwset.has(key) ? 'keyword' : 'plain');
      i += w[0].length;
      continue;
    }
    push(src[i], 'plain');
    i++;
  }
  return out.length ? out : [{ text: src, cls: 'plain' }];
}

// Display columns: CJK wide/fullwidth blocks and emoji occupy ~2 latin
// widths on canvas, but layout used .length (UTF-16 units), so CJK lines
// wrapped late and overflowed the card. Wide code points count as 2.
const WIDE_RE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE4F\uFF00-\uFFEF\u{1F000}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u;
// Zero-width joiners / variation selectors / combining marks add no column
// of their own — they ride on the preceding base character.
const ZERO_WIDTH_RE = /[\u200D\uFE0E\uFE0F]|\p{M}/u;
let graphemeSegmenter = null;
let graphemeSegmenterTried = false;
// Split into grapheme clusters when Intl.Segmenter is available (family
// emoji, flags, skin tones and combining sequences are ONE cluster);
// fall back to code points on older engines.
function splitGraphemes(s) {
  const str = String(s);
  if (!graphemeSegmenterTried) {
    graphemeSegmenterTried = true;
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      }
    } catch { graphemeSegmenter = null; }
  }
  if (graphemeSegmenter) {
    try { return Array.from(graphemeSegmenter.segment(str), (part) => part.segment); }
    catch { /* fall through to code points */ }
  }
  return Array.from(str);
}
function graphemeCols(cluster) {
  let cols = 0;
  for (const ch of cluster) {
    if (ZERO_WIDTH_RE.test(ch)) continue;
    cols = Math.max(cols, WIDE_RE.test(ch) ? 2 : 1);
  }
  return cols || 1;
}
export function strCols(s) {
  let cols = 0;
  for (const cluster of splitGraphemes(s)) cols += graphemeCols(cluster);
  return cols;
}

// Pure layout (testable, no canvas): wraps token rows to maxCharsPerLine.
// Returns [{ parts, line, wrap }] where line is the 1-based source number
// and wrap marks continuation rows (gutter shows '·' for those).
export function layoutShot(tokenRows, maxCharsPerLine) {
  const rows = [];
  const cap = Math.max(20, maxCharsPerLine | 0);
  tokenRows.forEach((toks, li) => {
    const lineNo = li + 1;
    let acc = [];
    let accLen = 0;
    let started = false;
    const pushRow = (wrap) => {
      rows.push({ parts: acc, line: lineNo, wrap });
      acc = [];
      accLen = 0;
    };
    const list = toks.length ? toks : [{ text: '', cls: 'plain' }];
    for (const t of list) {
      if (!t.text) continue;
      const tCols = strCols(t.text);
      if (accLen + tCols > cap && accLen > 0) { pushRow(started); started = true; }
      if (tCols > cap) {
        let rest = t.text;
        let restCols = tCols;
        while (rest.length > 0 && restCols > 0) {
          const room = cap - accLen || cap;
          // Grow the chunk in grapheme clusters (never splitting a family
          // emoji or combining sequence) until the column budget fills.
          const pts = splitGraphemes(rest);
          let take = 0;
          let used = 0;
          while (take < pts.length && used + graphemeCols(pts[take]) <= room) {
            used += graphemeCols(pts[take]);
            take++;
          }
          if (take === 0) { take = 1; used = graphemeCols(pts[0]); } // room < widest cluster: force progress
          const chunk = pts.slice(0, take).join('');
          acc.push({ text: chunk, cls: t.cls });
          accLen += used;
          rest = pts.slice(take).join('');
          restCols = strCols(rest);
          if (rest) { pushRow(started); started = true; }
        }
      } else {
        acc.push({ text: t.text, cls: t.cls });
        accLen += tCols;
      }
    }
    if (acc.length || list.every((t) => !t.text)) pushRow(started);
  });
  return rows;
}

export function initCodeshotTool() {
  const goBtn = $('shotGo');
  if (!goBtn) return;

  const shotCode = $('shotCode');
  const shotLang = $('shotLang');
  const shotTheme = $('shotTheme');
  const shotRatio = $('shotRatio');
  const shotFile = $('shotFile');
  const shotLines = $('shotLines');
  const shotChrome = $('shotChrome');
  const shotCanvas = $('shotCanvas');
  const shotStatus = $('shotStatus');
  const shotDownloadBtn = $('shotDownload');
  const shotCopyPngBtn = $('shotCopyPng');
  const shotCopyBtn = $('shotCopy');
  const shotClearBtn = $('shotClear');
  let shotRendered = false;
  let shotRerenderTimer = null;
  // Render generation: bumped whenever the painted image stops being the
  // current one (edit, clear, option change, new render). Export captures
  // it before the async toBlob and aborts if it changed meanwhile, so a
  // slow encode can never download/copy a superseded screenshot.
  let shotRenderGen = 0;
  // Filename auto-fill tracking: each accepted drop updates the filename
  // unless the user typed their own (a value differing from the last
  // auto-filled name). Clearing the field re-enables auto-fill.
  let shotFileAutoName = '';
  let shotFileManual = !!(shotFile && shotFile.value.trim());
  if (shotFile) {
    shotFile.addEventListener('input', () => {
      shotFileManual = !!shotFile.value.trim() && shotFile.value !== shotFileAutoName;
    });
  }

  function cancelPendingRerender() {
    if (shotRerenderTimer) {
      clearTimeout(shotRerenderTimer);
      shotRerenderTimer = null;
    }
  }

  function clearShotPreview() {
    shotRenderGen++;
    cancelPendingRerender();
    // The status badges (Truncated / errors) describe the cleared image —
    // leaving them up next to a blank canvas is stale state.
    if (shotStatus) clearChildren(shotStatus);
    try {
      if (shotCanvas && typeof shotCanvas.getContext === 'function') {
        const ctx = shotCanvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, shotCanvas.width, shotCanvas.height);
        shotCanvas.setAttribute('aria-label', 'Code screenshot preview — click Render Preview to generate an image.');
      }
    } catch { /* canvas reset is best-effort */ }
    shotRendered = false;
    syncShotActions();
  }
  function syncShotActions() {
    const hasCode = !!(shotCode && shotCode.value.trim());
    if (goBtn) goBtn.disabled = !hasCode;
    if (shotCopyBtn) shotCopyBtn.disabled = !hasCode;
    if (shotClearBtn) shotClearBtn.disabled = !hasCode && !shotRendered;
    if (shotDownloadBtn) shotDownloadBtn.disabled = !shotRendered;
    if (shotCopyPngBtn) shotCopyPngBtn.disabled = !shotRendered;
  }

  const FONT_STACK = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';

  function currentOpts() {
    const lang = shotLang ? shotLang.value : 'plain';
    const ratio = shotRatio ? shotRatio.value : 'auto';
    return {
      lang: SHOT_LANGS.includes(lang) ? lang : 'plain',
      theme: (shotTheme && SHOT_THEMES[shotTheme.value]) ? shotTheme.value : 'midnight',
      fontPx: SHOT_FONT_PX,
      ratio: ['auto', '16:9', '1:1', '4:3'].includes(ratio) ? ratio : 'auto',
      file: shotFile ? shotFile.value.trim().slice(0, 60) : '',
      gutterOn: !shotLines || shotLines.checked !== false,
      chromeOn: !shotChrome || shotChrome.checked !== false,
    };
  }

  function render(skipFocus = false) {
    shotRenderGen++;
    cancelPendingRerender();
    if (!shotCanvas || !shotCode) return false;
    const opts = currentOpts();
    const th = SHOT_THEMES[opts.theme];
    // Tabs never render consistently on canvas — expand to 4 spaces for
    // display only (copy always uses the raw text).
    const raw = String(shotCode.value || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '    ');
    // Clear any previous painting first: every early return below must leave
    // no stale screenshot behind (right-click-save would grab it).
    try {
      const c2d = shotCanvas.getContext('2d');
      if (c2d) c2d.clearRect(0, 0, shotCanvas.width, shotCanvas.height);
      shotCanvas.setAttribute('aria-label', 'Code screenshot preview — click Render Preview to generate an image.');
    } catch { /* canvas reset is best-effort */ }
    shotRendered = false;
    syncShotActions();
    if (!raw.trim()) {
      clearChildren(shotStatus);
      shotStatus.appendChild(makeBadge('warn', 'Empty input'));
      shotStatus.appendChild(document.createTextNode(' Paste some code above, then click Render.'));
      return false;
    }
    if (raw.length > SHOT_MAX_CHARS) {
      clearChildren(shotStatus);
      shotStatus.appendChild(makeBadge('err', 'Input too large'));
      shotStatus.appendChild(document.createTextNode(` Keep snippets under ${SHOT_MAX_CHARS.toLocaleString('en-US')} chars.`));
      return false;
    }
    clearChildren(shotStatus);
    let lines = raw.split('\n');
    if (lines.length > SHOT_MAX_LINES) {
      lines = lines.slice(0, SHOT_MAX_LINES);
      shotStatus.appendChild(makeBadge('warn', 'Truncated'));
      shotStatus.appendChild(document.createTextNode(` Showing first ${SHOT_MAX_LINES} lines.`));
    }
    const ctx = shotCanvas.getContext('2d');
    if (!ctx) {
      toast('Preview unavailable in this browser — try another browser');
      return false;
    }
    const fontPx = opts.fontPx;
    ctx.font = `${fontPx}px ${FONT_STACK}`;
    const charW = ctx.measureText('M').width || fontPx * 0.6;
    const lineH = Math.round(fontPx * 1.55);
    const pad = Math.round(fontPx * 1.4);
    const gutterW = opts.gutterOn ? Math.round(String(lines.length).length * charW + 28) : 0;
    const maxChars = Math.max(20, Math.floor((SHOT_MAX_WIDTH - pad * 4 - gutterW) / charW));
    const rows = layoutShot(tokenizeLines(lines, opts.lang), maxChars);
    // Row-count guard: 200 source lines can wrap far beyond 200 rows and
    // OOM the tab even at scale=1.
    let rowsCapped = rows;
    let rowsTruncated = false;
    if (rows.length > SHOT_MAX_ROWS) {
      rowsCapped = rows.slice(0, SHOT_MAX_ROWS);
      rowsTruncated = true;
    }
    // Avoid spread over thousands of entries (arg-limit / stack risk).
    // Widths use display columns so CJK/emoji lines size the card correctly.
    let maxRowChars = 10;
    for (const r of rowsCapped) {
      let n = 0;
      for (const p of r.parts) n += strCols(p.text);
      if (n > maxRowChars) maxRowChars = n;
    }
    const codeW = Math.min(
      SHOT_MAX_WIDTH,
      // Room for the brand footer ("© NaaB Tools … naabtools.ir")
      Math.max(
        maxRowChars * charW + pad * 2 + gutterW,
        30 * charW
      )
    );
    const chromeH = opts.chromeOn ? Math.round(fontPx * 2.6) : 0;
    const footH = Math.round(fontPx * 2.1);
    const outer = Math.round(pad * SHOT_PAD_MULT);
    const radius = 14;
    let cardX = outer;
    let cardY = outer;
    const cardW = codeW;
    const cardH = chromeH + pad + rowsCapped.length * lineH + pad + footH;
    let fullW = cardX * 2 + cardW;
    let fullH = cardY * 2 + cardH;

    if (opts.ratio === '16:9') {
      const target = 16 / 9;
      if (fullW / fullH < target) {
        fullW = Math.round(fullH * target);
        cardX = Math.round((fullW - cardW) / 2);
      } else {
        fullH = Math.round(fullW / target);
        cardY = Math.round((fullH - cardH) / 2);
      }
    } else if (opts.ratio === '1:1') {
      const maxDim = Math.max(fullW, fullH);
      fullW = maxDim;
      fullH = maxDim;
      cardX = Math.round((fullW - cardW) / 2);
      cardY = Math.round((fullH - cardH) / 2);
    } else if (opts.ratio === '4:3') {
      const target = 4 / 3;
      if (fullW / fullH < target) {
        fullW = Math.round(fullH * target);
        cardX = Math.round((fullW - cardW) / 2);
      } else {
        fullH = Math.round(fullW / target);
        cardY = Math.round((fullH - cardH) / 2);
      }
    }
    // Absolute row-count failsafe: refuse rather than OOM when even scale=1
    // would exceed a sane canvas (~460kpx height from 20k wrapped rows).
    if (rowsCapped.length * lineH > 60000) {
      clearChildren(shotStatus);
      shotStatus.appendChild(makeBadge('err', 'Image too tall'));
      shotStatus.appendChild(document.createTextNode(' Snippet renders taller than 60,000 px — shorten it or disable line numbers.'));
      return false;
    }
    let scale = SHOT_EXPORT_SCALE;
    let W = Math.ceil(fullW * scale);
    let H = Math.ceil(fullH * scale);
    // Pixel-budget guard: an enormous snippet at 3x could OOM the tab —
    // step down gracefully instead of crashing.
    while (scale > 1 && W * H > SHOT_MAX_PIXELS) {
      scale--;
      W = Math.ceil(fullW * scale);
      H = Math.ceil(fullH * scale);
    }
    // Even at scale=1 the budget can be exceeded (tall 2000-row cards ≈54M px,
    // ~216MB RGBA — mobile Safari caps at ~16-32M). Refuse instead of OOM-crash.
    if (W * H > SHOT_MAX_PIXELS) {
      clearChildren(shotStatus);
      shotStatus.appendChild(makeBadge('err', 'Image too large'));
      shotStatus.appendChild(document.createTextNode(' Snippet needs too many pixels — shorten it or reduce line count.'));
      return false;
    }
    shotCanvas.width = W;
    shotCanvas.height = H;
    ctx.scale(scale, scale);
    // Setting canvas width/height resets context state (font -> 10px sans-serif).
    // Re-apply immediately — the chrome branch below re-sets it again, but the
    // chrome-OFF path would otherwise draw rows in the wrong font.
    ctx.font = `${fontPx}px ${FONT_STACK}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    // Backdrop: diagonal brand gradient + two soft glow orbs
    const bg = BACKDROP[opts.theme] || BACKDROP.midnight;
    const grad = ctx.createLinearGradient(0, 0, fullW, fullH);
    grad.addColorStop(0, bg.from);
    grad.addColorStop(1, bg.to);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, fullW, fullH);
    const orb = (x, y, r, color) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    orb(fullW * 0.18, fullH * 0.12, Math.max(fullW, fullH) * 0.42, bg.glow);
    orb(fullW * 0.85, fullH * 0.9, Math.max(fullW, fullH) * 0.38, bg.glow2);
    // Gentle vignette keeps the eye on the card instead of the backdrop edges.
    const vignette = ctx.createRadialGradient(fullW / 2, fullH / 2, Math.min(fullW, fullH) * 0.25, fullW / 2, fullH / 2, Math.max(fullW, fullH) * 0.72);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, fullW, fullH);

    // Card shadow: layered strokes (decorative). NOTE: do NOT use
    // shadowBlur together with a path fill here — some CPU renderers
    // then skip painting the shape itself. Strokes-only is bulletproof.
    try {
      for (let i = 10; i >= 1; i--) {
        rr(ctx, cardX, cardY, cardW, cardH, radius);
        ctx.strokeStyle = 'rgba(0,0,0,0.05)';
        ctx.lineWidth = i * 7;
        ctx.stroke();
      }
    } catch { /* shadow is decorative */ }

    // Clip everything below to the rounded card, then paint it opaque
    ctx.save();
    rr(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.clip();
    ctx.fillStyle = th.card;
    ctx.fillRect(cardX, cardY, cardW, cardH);

    let y = cardY;
    if (opts.chromeOn) {
      ctx.fillStyle = th.chromeBg;
      ctx.fillRect(cardX, y, cardW, chromeH);
      const cy = y + chromeH / 2;
      [th.dotR, th.dotY, th.dotG].forEach((c, i) => {
        ctx.beginPath();
        ctx.fillStyle = c;
        ctx.arc(cardX + pad * 0.8 + i * fontPx * 1.1, cy, fontPx * 0.32, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = th.title;
      ctx.font = `${Math.round(fontPx * 0.85)}px ${FONT_STACK}`;
      ctx.textBaseline = 'middle';
      // Language chip, right-aligned, centered horizontally and vertically
      // Title draws only when the user named a file — never placeholder text.
      const chipText = (LANG_LABELS[opts.lang] || opts.lang).toUpperCase();
      ctx.font = `700 ${Math.round(fontPx * 0.72)}px ${FONT_STACK}`;
      const textW = ctx.measureText(chipText).width;
      const chipPadX = Math.round(fontPx * 0.75);
      const chipW = Math.round(textW + chipPadX * 2);
      const chipH = Math.round(fontPx * 1.35);
      const title = opts.file ? truncateSafe(opts.file, 48) : '';
      const titleX = cardX + pad * 0.8 + 3 * fontPx * 1.1 + 6;
      if (title) {
        const titleMaxW = cardX + cardW - pad * 0.8 - chipW - 10 - titleX;
        // Narrow card + wide chip can make room negative — hide the title
        // instead of forcing an 8-char overlap over the chip.
        if (titleMaxW > charW * 3) {
          const shown = truncateSafe(title, Math.floor(titleMaxW / (charW * 0.85)));
          if (shown) {
            ctx.fillStyle = th.title;
            ctx.font = `${Math.round(fontPx * 0.85)}px ${FONT_STACK}`;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.fillText(shown, titleX, cy);
          }
        }
      }
      const chipX = cardX + cardW - pad * 0.8 - chipW;
      const chipY = cy - chipH / 2;
      ctx.fillStyle = th.chipBg;
      rr(ctx, chipX, chipY, chipW, chipH, chipH / 2);
      ctx.fill();
      ctx.fillStyle = th.chipText;
      ctx.font = `700 ${Math.round(fontPx * 0.72)}px ${FONT_STACK}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(chipText, chipX + chipW / 2, cy);
      ctx.textAlign = 'left';
      ctx.font = `${fontPx}px ${FONT_STACK}`;
      y += chromeH;
    }
    // A distinct code surface separates the text from the window chrome and
    // gives the export a more deliberate, editor-like hierarchy.
    const codeTop = y;
    const codeH = cardH - (codeTop - cardY) - footH;
    ctx.fillStyle = th.codeBg;
    ctx.fillRect(cardX, codeTop, cardW, codeH);
    if (codeH > 8) {
      const sheen = ctx.createLinearGradient(0, codeTop, 0, codeTop + Math.min(140, codeH));
      sheen.addColorStop(0, th.codeSheen);
      sheen.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(cardX, codeTop, cardW, Math.min(140, codeH));
    }
    if (opts.gutterOn && codeH > 0) {
      const gutterEdge = cardX + pad + gutterW - 8;
      ctx.fillStyle = th.gutterBg;
      ctx.fillRect(cardX, codeTop, gutterEdge - cardX, codeH);
      ctx.strokeStyle = th.cardBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gutterEdge + 0.5, codeTop + pad * 0.35);
      ctx.lineTo(gutterEdge + 0.5, codeTop + codeH - pad * 0.35);
      ctx.stroke();
    }
    ctx.textBaseline = 'alphabetic';
    const baseY = codeTop + pad;
    rowsCapped.forEach((r, ri) => {
      const ly = baseY + ri * lineH + Math.round(lineH * 0.72);
      let x = cardX + pad;
      if (opts.gutterOn) {
        ctx.fillStyle = th.gutter;
        ctx.textAlign = 'right';
        ctx.fillText(r.wrap ? '·' : String(r.line), cardX + pad + gutterW - 14, ly);
        ctx.textAlign = 'left';
        x += gutterW;
      }
      for (const p of r.parts) {
        ctx.fillStyle = th[p.cls] || th.plain;
        ctx.fillText(p.text, x, ly);
        x += ctx.measureText(p.text).width;
      }
    });

    // Brand footer inside the card
    const fy = codeTop + pad + rowsCapped.length * lineH + pad;
    ctx.strokeStyle = th.cardBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + pad, fy);
    ctx.lineTo(cardX + cardW - pad, fy);
    ctx.stroke();
    ctx.font = `${Math.round(fontPx * 0.78)}px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const fcy = fy + footH / 2 + 1;
    ctx.fillStyle = th.foot;
    ctx.fillText('© NaaB Tools', cardX + pad, fcy);
    const site = 'naabtools.ir';
    ctx.fillStyle = th.footSite;
    const siteW = ctx.measureText(site).width;
    ctx.fillText(site, cardX + cardW - pad - siteW, fcy);
    ctx.restore();

    // Crisp gradient hairline on top of everything (stroke-only, always safe)
    const edge = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    edge.addColorStop(0, th.chipText);
    edge.addColorStop(0.35, th.cardBorder);
    edge.addColorStop(1, th.cardBorder);
    rr(ctx, cardX + 0.5, cardY + 0.5, cardW - 1, cardH - 1, radius);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    // NOTE: pasted code may itself be sensitive — it never leaves the page.
    if (rowsTruncated) {
      shotStatus.appendChild(makeBadge('warn', 'Truncated'));
      shotStatus.appendChild(document.createTextNode(` Showing first ${SHOT_MAX_ROWS} wrapped rows.`));
    }
    try {
      const langLabel = LANG_LABELS[opts.lang] || opts.lang;
      const themeLabel = opts.theme === 'paper' ? 'Paper' : 'Midnight';
      shotCanvas.setAttribute('aria-label', `Rendered code screenshot preview: ${lines.length} lines, ${rowsCapped.length} rows, ${langLabel}, ${themeLabel} theme`);
    } catch { /* label is best-effort */ }
    shotRendered = true;
    syncShotActions();
    // skipFocus=true on option changes so dropdown use never steals focus
    // (explicit Render still moves it).
    if (!skipFocus) focusResult(shotCanvas);
    toast(rowsTruncated ? 'Preview rendered (truncated) — download the PNG below' : 'Preview rendered — download the PNG below');
    return true;
  }

  goBtn.addEventListener('click', () => { render(); });
  if (shotCode) shotCode.addEventListener('input', clearShotPreview);

  if (shotDownloadBtn) {
    shotDownloadBtn.addEventListener('click', async () => {
      if (!shotRendered) { toast('Render a preview first'); return; }
      const gen = shotRenderGen;
      try {
        const blob = await new Promise((res, rej) => {
          shotCanvas.toBlob((b) => (b ? res(b) : rej(new Error('render failed'))), 'image/png');
        });
        if (gen !== shotRenderGen || !shotRendered) {
          toast('Preview changed — render again before downloading');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `naab-codeshot-${Date.now()}.png`;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 4000);
        toast('PNG downloaded!');
      } catch {
        toast('Download failed');
      }
    });
  }

  if (shotCopyPngBtn) {
    shotCopyPngBtn.addEventListener('click', async () => {
      if (!shotRendered) { toast('Render a preview first'); return; }
      const gen = shotRenderGen;
      try {
        if (typeof ClipboardItem === 'undefined') {
          toast('Image copy not supported here — use Download PNG');
          return;
        }
        const blob = await new Promise((res, rej) => {
          shotCanvas.toBlob((b) => (b ? res(b) : rej(new Error('render failed'))), 'image/png');
        });
        if (gen !== shotRenderGen || !shotRendered) {
          toast('Preview changed — render again before copying');
          return;
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('Image copied!');
      } catch {
        toast('Copy failed — use Download PNG');
      }
    });
  }

  if (shotCopyBtn) {
    shotCopyBtn.addEventListener('click', async () => {
      if (!shotCode || !shotCode.value.trim()) {
        toast('Nothing to copy — paste code first');
        return;
      }
      toast(await copyText(shotCode.value) ? 'Code copied!' : 'Copy failed');
    });
  }

  if (shotClearBtn) {
    shotClearBtn.addEventListener('click', () => {
      if (shotFile) shotFile.value = '';
      shotFileAutoName = '';
      shotFileManual = false;
      if (shotCode) {
        shotCode.value = '';
        shotCode.dispatchEvent(new Event('input', { bubbles: true }));
      }
      clearChildren(shotStatus);
      clearShotPreview();
      if (shotCode) shotCode.focus();
    });
  }

  // Suppress option-driven re-renders while fields are set programmatically
  // (values are set silently, then rendered exactly once).
  for (const id of ['shotLang', 'shotTheme', 'shotRatio', 'shotLines', 'shotChrome', 'shotFile']) {
    const el = $(id);
    if (!el) continue;
    const rerender = () => {
      if (shotCode && shotCode.value.trim()) {
        // Any option change invalidates the current image actions until the
        // debounced re-render finishes (and any in-flight export of it).
        shotRenderGen++;
        shotRendered = false;
        syncShotActions();
        // Debounce: tokenize+layout+canvas is heavy (up to 20k chars/2000 rows);
        // rapid toggles otherwise jank. Matches encoder (150ms) pattern.
        cancelPendingRerender();
        shotRerenderTimer = setTimeout(() => { shotRerenderTimer = null; render(true); }, 150);
      }
    };
    // Selects fire change (all browsers) and input (most) — listen to both.
    el.addEventListener('input', rerender);
    el.addEventListener('change', rerender);
  }
  syncShotActions();

  if (shotCode) onCtrlEnter(shotCode, () => render());

  attachFileDrop(shotCode, (text, file) => {
    shotCode.value = text;
    // Every accepted drop names the shot after its file — unless the user
    // typed a filename of their own, which a drop must not clobber.
    if (shotFile && file && file.name && !shotFileManual) {
      shotFile.value = file.name;
      shotFileAutoName = file.name;
    }
    shotCode.dispatchEvent(new Event('input', { bubbles: true }));
    render();
  });
}
