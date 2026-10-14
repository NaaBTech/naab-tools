/**
 * NaaB Tools — Code Screenshot Generator Tool Module
 * Turns pasted code into a shareable PNG (window chrome, line numbers,
 * per-language highlighting) rendered on Canvas 2D and downloaded via
 * toBlob — 100% client-side, zero dependencies. Pure tokenizer and layout
 * helpers live at module scope (exported for reuse/test); only raster +
 * DOM wiring stays inside init.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink, clearHashParams } from '../core/deeplink.js';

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
  midnight: { from: '#232A55', to: '#070912', glow: 'rgba(99,102,241,0.50)', glow2: 'rgba(34,211,238,0.28)' },
  paper: { from: '#D9E4F5', to: '#F7FAFD', glow: 'rgba(147,197,253,0.55)', glow2: 'rgba(125,211,252,0.45)' },
};

// Fixed studio defaults (deliberately not user options): airy padding,
// 15px type, 2x retina export.
export const SHOT_PAD_MULT = 2.0;
export const SHOT_FONT_PX = 15;
export const SHOT_EXPORT_SCALE = 2;
export const SHOT_MAX_PIXELS = 16000000;

export const SHOT_THEMES = {
    midnight: {
    bg: '#0D1117', gutter: '#8B949E', plain: '#E6EDF3',
    keyword: '#FF7B72', str: '#A5D6FF', comment: '#8B949E', num: '#79C0FF',
    chromeBg: '#161B22', dotR: '#FF5F57', dotY: '#FEBC2E', dotG: '#28C840', title: '#E6EDF3',
    grad: ['#1E1B4B', '#020617'], card: '#0D1117', cardBorder: 'rgba(255,255,255,0.10)',
    chipBg: 'rgba(45,212,255,0.14)', chipText: '#2DD4FF', foot: '#8B949E', footSite: '#2DD4FF',
  },
  paper: {
    bg: '#FFFFFF', gutter: '#9AA4B2', plain: '#0F172A',
    keyword: '#0B5FCC', str: '#067A46', comment: '#8A94A6', num: '#7C3AED',
    chromeBg: '#F1F5F9', dotR: '#FF5F57', dotY: '#FEBC2E', dotG: '#28C840', title: '#0F172A',
    grad: ['#DCE7F7', '#F8FAFC'], card: '#FFFFFF', cardBorder: '#E2E8F0',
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
export function tokenizeLine(line, lang) {
  const src = String(line == null ? '' : line);
  if (src.length > 2000) return [{ text: src, cls: 'plain' }];
  const out = [];
  const push = (text, cls) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += text;
    else out.push({ text, cls });
  };
  // HTML: tags vs comments vs text. The tag pattern is quote-aware so a
  // `>` inside an attribute value (e.g. <div title="a>b">) never splits
  // the tag early and spills markup into plain text. Each repetition consumes
  // either bare attribute text or one full quoted value, so multi-attribute
  // tags (e.g. <div class="a" id="b">) match as one keyword token.
  if (lang === 'html') {
    const re = /<!--[\s\S]*?-->|<\/?[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>/g;
    let pos = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (m.index > pos) push(src.slice(pos, m.index), 'plain');
      push(m[0], m[0].startsWith('<!--') ? 'comment' : 'keyword');
      pos = m.index + m[0].length;
    }
    push(src.slice(pos), 'plain');
    return out.length ? out : [{ text: src, cls: 'plain' }];
  }
  if (lang === 'css') return tokenizeCss(src);
  const kws = KEYWORDS[lang] || [];
  if (lang === 'sql') return tokenizeGeneric(src, { kws, ci: true, slash: false, hash: false, dashdash: true, dblQuote: true });
  if (lang === 'python' || lang === 'bash') return tokenizeGeneric(src, { kws, ci: false, slash: false, hash: true, dashdash: false, dblQuote: false });
  return tokenizeGeneric(src, { kws, ci: false, slash: true, hash: false, dashdash: false, dblQuote: false });
}

// CSS never highlighted (keywords were hard-coded to []): at-rules,
// !important, hex colors and numbers now get colors; selectors and
// property names stay plain (a full CSS grammar is out of scope).
function tokenizeCss(src) {
  const out = [];
  const push = (text, cls) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += text;
    else out.push({ text, cls });
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const rest = src.slice(i);
    if (rest.startsWith('/*')) {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) { push(rest, 'comment'); break; }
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
    if (rest.startsWith('!important')) { push('!important', 'keyword'); i += 10; continue; }
    const hex = rest.match(/^#[0-9a-fA-F]{3,8}\b/);
    if (hex) { push(hex[0], 'number'); i += hex[0].length; continue; }
    const num = rest.match(/^(-?\d+\.?\d*(?:[eE][+-]?\d+)?(?:px|r?em|%|vh|vw|vmin|vmax|s|ms|deg)?\b)/);
    if (num && num[0] && /[0-9]/.test(num[0])) { push(num[0], 'number'); i += num[0].length; continue; }
    push(src[i], 'plain');
    i++;
  }
  return out.length ? out : [{ text: src, cls: 'plain' }];
}

function tokenizeGeneric(src, { kws, ci, slash, hash, dashdash, dblQuote }) {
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
  while (i < n) {
    const rest = src.slice(i);
    if (slash && rest.startsWith('//')) { push(rest, 'comment'); break; }
    if (hash && rest.startsWith('#')) { push(rest, 'comment'); break; }
    if (dashdash && rest.startsWith('--')) { push(rest, 'comment'); break; }
    if (rest.startsWith('/*')) {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) { push(rest, 'comment'); break; }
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
    const num = rest.match(/^(0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?)/);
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
export function strCols(s) {
  let cols = 0;
  for (const ch of String(s)) cols += WIDE_RE.test(ch) ? 2 : 1;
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
          // Grow the chunk in code points until the column budget fills.
          const pts = Array.from(rest);
          let take = 0;
          let used = 0;
          while (take < pts.length && used + (WIDE_RE.test(pts[take]) ? 2 : 1) <= room) {
            used += WIDE_RE.test(pts[take]) ? 2 : 1;
            take++;
          }
          if (take === 0) take = 1; // room < widest char: force progress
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
  const shotFile = $('shotFile');
  const shotLines = $('shotLines');
  const shotChrome = $('shotChrome');
  const shotCanvas = $('shotCanvas');
  const shotStatus = $('shotStatus');

  const FONT_STACK = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';

  function currentOpts() {
    const lang = shotLang ? shotLang.value : 'plain';
    return {
      lang: SHOT_LANGS.includes(lang) ? lang : 'plain',
      theme: (shotTheme && SHOT_THEMES[shotTheme.value]) ? shotTheme.value : 'midnight',
      fontPx: SHOT_FONT_PX,
      file: shotFile ? shotFile.value.trim().slice(0, 60) : '',
      gutterOn: !shotLines || shotLines.checked !== false,
      chromeOn: !shotChrome || shotChrome.checked !== false,
    };
  }

  function render(skipFocus = false) {
    if (!shotCanvas || !shotCode) return false;
    const opts = currentOpts();
    const th = SHOT_THEMES[opts.theme];
    // Tabs never render consistently on canvas — expand to 4 spaces for
    // display only (copy/download/deep-link always use the raw text).
    const raw = String(shotCode.value || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '    ');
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
    const rows = layoutShot(lines.map((l) => tokenizeLine(l, opts.lang)), maxChars);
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
      // Room for the brand footer ("© 2026 NaaB Tools … naabtools.ir")
      Math.max(
        maxRowChars * charW + pad * 2 + gutterW,
        30 * charW
      )
    );
    const chromeH = opts.chromeOn ? Math.round(fontPx * 2.6) : 0;
    const footH = Math.round(fontPx * 2.1);
    const outer = Math.round(pad * SHOT_PAD_MULT);
    const radius = 10;
    const cardX = outer;
    const cardY = outer;
    const cardW = codeW;
    const cardH = chromeH + pad + rowsCapped.length * lineH + pad + footH;
    // Absolute row-count failsafe: refuse rather than OOM when even scale=1
    // would exceed a sane canvas (~460kpx height from 20k wrapped rows).
    if (rowsCapped.length * lineH > 60000) {
      clearChildren(shotStatus);
      shotStatus.appendChild(makeBadge('err', 'Image too tall'));
      shotStatus.appendChild(document.createTextNode(' Snippet renders taller than 60,000 px — shorten it or disable line numbers.'));
      return false;
    }
    let scale = SHOT_EXPORT_SCALE;
    let W = Math.ceil((cardX * 2 + cardW) * scale);
    let H = Math.ceil((cardY * 2 + cardH) * scale);
    // Pixel-budget guard: an enormous snippet at 3x could OOM the tab —
    // step down gracefully instead of crashing.
    while (scale > 1 && W * H > SHOT_MAX_PIXELS) {
      scale--;
      W = Math.ceil((cardX * 2 + cardW) * scale);
      H = Math.ceil((cardY * 2 + cardH) * scale);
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
    const fullW = cardX * 2 + cardW;
    const fullH = cardY * 2 + cardH;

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
      // Language chip, right-aligned with generous trailing pad.
      // Title draws only when the user named a file — never placeholder text.
      const chipText = (LANG_LABELS[opts.lang] || opts.lang).toUpperCase();
      ctx.font = `700 ${Math.round(fontPx * 0.72)}px ${FONT_STACK}`;
      const chipPadL = fontPx * 0.55;
      const chipPadR = fontPx * 0.95;
      const chipW = ctx.measureText(chipText).width + chipPadL + chipPadR;
      const chipH = fontPx * 1.35;
      const title = opts.file ? opts.file.slice(0, 48) : '';
      const titleX = cardX + pad * 0.8 + 3 * fontPx * 1.1 + 6;
      if (title) {
        const titleMaxW = cardX + cardW - pad * 0.8 - chipW - 10 - titleX;
        // Narrow card + wide chip can make room negative — hide the title
        // instead of forcing an 8-char overlap over the chip.
        if (titleMaxW > charW * 3) {
          const shown = title.slice(0, Math.floor(titleMaxW / (charW * 0.85)));
          if (shown) {
            ctx.fillStyle = th.title;
            ctx.font = `${Math.round(fontPx * 0.85)}px ${FONT_STACK}`;
            ctx.textBaseline = 'middle';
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
      ctx.textBaseline = 'middle';
      ctx.fillText(chipText, chipX + chipPadL, cy);
      ctx.font = `${fontPx}px ${FONT_STACK}`;
      y += chromeH;
    }
    ctx.textBaseline = 'alphabetic';
    const baseY = y + pad;
    rowsCapped.forEach((r, ri) => {
      const ly = baseY + ri * lineH + Math.round(lineH * 0.72);
      let x = cardX + pad;
      if (opts.gutterOn) {
        ctx.fillStyle = th.gutter;
        ctx.fillText(r.wrap ? '·' : String(r.line), x, ly);
        x += gutterW;
      }
      for (const p of r.parts) {
        ctx.fillStyle = th[p.cls] || th.plain;
        ctx.fillText(p.text, x, ly);
        x += ctx.measureText(p.text).width;
      }
    });

    // Brand footer inside the card
    const fy = y + pad + rowsCapped.length * lineH + pad;
    ctx.strokeStyle = th.cardBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + pad, fy);
    ctx.lineTo(cardX + cardW - pad, fy);
    ctx.stroke();
    ctx.font = `${Math.round(fontPx * 0.78)}px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    const fcy = fy + footH / 2 + 1;
    ctx.fillStyle = th.foot;
    ctx.fillText('© 2026 NaaB Tools', cardX + pad, fcy);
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
    // NOTE: no automatic URL sync — pasted code may itself be sensitive.
    // Sharing is explicit via the Copy Link button.
    if (rowsTruncated) {
      shotStatus.appendChild(makeBadge('warn', 'Truncated'));
      shotStatus.appendChild(document.createTextNode(` Showing first ${SHOT_MAX_ROWS} wrapped rows.`));
    }
    try {
      const langLabel = LANG_LABELS[opts.lang] || opts.lang;
      const themeLabel = opts.theme === 'paper' ? 'Paper' : 'Midnight';
      shotCanvas.setAttribute('aria-label', `Rendered code screenshot preview: ${lines.length} lines, ${rowsCapped.length} rows, ${langLabel}, ${themeLabel} theme`);
    } catch { /* label is best-effort */ }
    // skipFocus=true on option changes / deep-link restore so dropdown use
    // and page load never steal focus (explicit Render still moves it).
    if (!skipFocus) focusResult(shotCanvas);
    toast(rowsTruncated ? 'Preview rendered (truncated) — download the PNG below' : 'Preview rendered — download the PNG below');
    return true;
  }

  goBtn.addEventListener('click', () => { render(); });

  if ($('shotDownload')) {
    $('shotDownload').addEventListener('click', async () => {
      if (!render(true)) return;
      try {
        const blob = await new Promise((res, rej) => {
          shotCanvas.toBlob((b) => (b ? res(b) : rej(new Error('render failed'))), 'image/png');
        });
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

  if ($('shotCopyPng')) {
    $('shotCopyPng').addEventListener('click', async () => {
      if (!render(true)) return;
      try {
        if (typeof ClipboardItem === 'undefined') {
          toast('Image copy not supported here — use Download PNG');
          return;
        }
        const blob = await new Promise((res, rej) => {
          shotCanvas.toBlob((b) => (b ? res(b) : rej(new Error('render failed'))), 'image/png');
        });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('Image copied!');
      } catch {
        toast('Copy failed — use Download PNG');
      }
    });
  }

  if ($('shotCopy')) {
    $('shotCopy').addEventListener('click', async () => {
      if (!shotCode || !shotCode.value.trim()) {
        toast('Nothing to copy — paste code first');
        return;
      }
      toast(await copyText(shotCode.value) ? 'Code copied!' : 'Copy failed');
    });
  }

  if ($('shotClear')) {
    $('shotClear').addEventListener('click', () => {
      if (shotCode) {
        shotCode.value = '';
        shotCode.dispatchEvent(new Event('input', { bubbles: true }));
      }
      clearChildren(shotStatus);
      clearHashParams();
      // Clear the rendered canvas too: otherwise the old screenshot stays
      // visible (and right-click-saveable) for now-empty input.
      try {
        if (shotCanvas && typeof shotCanvas.getContext === 'function') {
          const ctx = shotCanvas.getContext('2d');
          if (ctx) ctx.clearRect(0, 0, shotCanvas.width, shotCanvas.height);
          shotCanvas.removeAttribute('aria-label');
        }
      } catch { /* canvas reset is best-effort */ }
      if (shotCode) shotCode.focus();
    });
  }

  if ($('shotLink')) {
    $('shotLink').addEventListener('click', async () => {
      const v = shotCode ? shotCode.value : '';
      if (!v.trim()) { toast('Nothing to share yet'); return; }
      // Snippets often embed secrets — warn before code lands in a URL.
      if (/password|passwd|secret|api[_-]?key|bearer\s+[A-Za-z0-9\-._~+/=]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+/.test(v)) {
        toast('This looks like it contains secrets — share this link carefully');
      }
      const o = currentOpts();
      const params = { lang: o.lang, theme: o.theme };
      if (o.file) params.file = o.file;
      if (v.length <= 4000) params.code = v;
      else {
        // Never share stale code, and say so: a link whose hash silently
        // omits the snippet (like diff/json warn) is data loss.
        clearHashParams();
        toast('Code too long to share via URL — link keeps settings only');
      }
      writeHashParams(params);
      await copyShareLink();
    });
  }

  // Suppress option-driven re-renders while a deep link is being restored
  // (values are set silently below, then rendered exactly once).
  let restoring = false;
  let shotRerenderTimer = null;
  for (const id of ['shotLang', 'shotTheme', 'shotLines', 'shotChrome']) {
    const el = $(id);
    if (!el) continue;
    const rerender = () => {
      if (restoring) return;
      if (shotCode && shotCode.value.trim()) {
        // Debounce: tokenize+layout+canvas is heavy (up to 20k chars/2000 rows);
        // rapid toggles otherwise jank. Matches encoder (150ms) pattern.
        if (shotRerenderTimer) clearTimeout(shotRerenderTimer);
        shotRerenderTimer = setTimeout(() => { shotRerenderTimer = null; render(true); }, 150);
      }
    };
    // Selects fire change (all browsers) and input (most) — listen to both.
    el.addEventListener('input', rerender);
    el.addEventListener('change', rerender);
  }

  // Deep-link restore: #code=..&lang=..&theme=..&file=..
  // Values are applied silently, then synced + rendered exactly once
  // (naive per-field dispatches would re-render up to 3 times).
  try {
    const hp = readHashParams();
    let touched = false;
    restoring = true;
    if (typeof hp.code === 'string' && hp.code) {
      shotCode.value = hp.code.slice(0, SHOT_MAX_CHARS);
      touched = true;
    }
    if (typeof hp.lang === 'string' && SHOT_LANGS.includes(hp.lang)) {
      shotLang.value = hp.lang;
      touched = true;
    }
    if (typeof hp.theme === 'string' && SHOT_THEMES[hp.theme]) {
      shotTheme.value = hp.theme;
      touched = true;
    }
    if (typeof hp.file === 'string' && hp.file) {
      shotFile.value = hp.file.slice(0, 60);
      touched = true;
    }
    if (touched) {
      // Sync custom dropdown labels + live counters (our own re-render
      // stays suppressed until restoring flips back below).
      for (const id of ['shotLang', 'shotTheme']) {
        const el = $(id);
        if (el) el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (shotCode) shotCode.dispatchEvent(new Event('input', { bubbles: true }));
    }
    restoring = false;
    // Legacy params (size/bg/pad) from older shared links are ignored —
    // studio defaults now apply to every render.
    if (touched) render(true);
  } catch {
    restoring = false;
    // Ignore malformed deep links
  }
}
