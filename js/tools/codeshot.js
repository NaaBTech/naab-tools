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
  // HTML: tags vs comments vs text
  if (lang === 'html') {
    const re = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*?>/g;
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
  if (lang === 'css') return tokenizeGeneric(src, { kws: [], ci: false, slash: false, hash: false, dashdash: false, dblQuote: false });
  const kws = KEYWORDS[lang] || [];
  if (lang === 'sql') return tokenizeGeneric(src, { kws, ci: true, slash: false, hash: false, dashdash: true, dblQuote: true });
  if (lang === 'python' || lang === 'bash') return tokenizeGeneric(src, { kws, ci: false, slash: false, hash: true, dashdash: false, dblQuote: false });
  return tokenizeGeneric(src, { kws, ci: false, slash: true, hash: false, dashdash: false, dblQuote: false });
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
      if (accLen + t.text.length > cap && accLen > 0) { pushRow(started); started = true; }
      if (t.text.length > cap) {
        let rest = t.text;
        while (rest.length > 0) {
          const room = cap - accLen || cap;
          const chunk = rest.slice(0, room);
          acc.push({ text: chunk, cls: t.cls });
          accLen += chunk.length;
          rest = rest.slice(chunk.length);
          if (rest) { pushRow(started); started = true; }
        }
      } else {
        acc.push({ text: t.text, cls: t.cls });
        accLen += t.text.length;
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

  function render() {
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
      shotStatus.appendChild(makeBadge('err', 'Too large'));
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
      toast('Canvas is unavailable in this browser');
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
    const codeW = Math.min(
      SHOT_MAX_WIDTH,
      // Room for the brand footer ("© 2026 NaaB Tools … naabtools.ir")
      Math.max(
        Math.max(...rows.map((r) => r.parts.reduce((a, p) => a + p.text.length, 0)), 10) * charW + pad * 2 + gutterW,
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
    const cardH = chromeH + pad + rows.length * lineH + pad + footH;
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
    shotCanvas.width = W;
    shotCanvas.height = H;
    ctx.scale(scale, scale);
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
        const shown = title.slice(0, Math.max(8, Math.floor(titleMaxW / (charW * 0.85))));
        ctx.fillStyle = th.title;
        ctx.font = `${Math.round(fontPx * 0.85)}px ${FONT_STACK}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(shown, titleX, cy);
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
    rows.forEach((r, ri) => {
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
    const fy = y + pad + rows.length * lineH + pad;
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
    focusResult(shotCanvas);
    toast('Preview rendered — download the PNG below');
    return true;
  }

  goBtn.addEventListener('click', () => { render(); });

  if ($('shotDownload')) {
    $('shotDownload').addEventListener('click', async () => {
      if (!render()) return;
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
      if (!render()) return;
      try {
        if (typeof ClipboardItem === 'undefined') {
          toast('Image copy needs Chromium — use Download PNG');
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
      if (shotCode) shotCode.focus();
    });
  }

  if ($('shotLink')) {
    $('shotLink').addEventListener('click', async () => {
      const v = shotCode ? shotCode.value : '';
      if (!v.trim()) { toast('Nothing to share yet'); return; }
      const o = currentOpts();
      const params = { lang: o.lang, theme: o.theme };
      if (o.file) params.file = o.file;
      if (v.length <= 4000) params.code = v;
      else clearHashParams();
      writeHashParams(params);
      await copyShareLink();
    });
  }

  for (const id of ['shotLang', 'shotTheme', 'shotLines', 'shotChrome']) {
    const el = $(id);
    if (el) el.addEventListener('input', () => { if (shotCode && shotCode.value.trim()) render(); });
  }

  // Deep-link restore: #code=..&lang=..&theme=..&file=..
  try {
    const hp = readHashParams();
    let touched = false;
    if (typeof hp.code === 'string' && hp.code) {
      shotCode.value = hp.code.slice(0, SHOT_MAX_CHARS);
      shotCode.dispatchEvent(new Event('input', { bubbles: true }));
      touched = true;
    }
    if (typeof hp.lang === 'string' && SHOT_LANGS.includes(hp.lang)) {
      shotLang.value = hp.lang;
      shotLang.dispatchEvent(new Event('change', { bubbles: true }));
      touched = true;
    }
    if (typeof hp.theme === 'string' && SHOT_THEMES[hp.theme]) {
      shotTheme.value = hp.theme;
      shotTheme.dispatchEvent(new Event('change', { bubbles: true }));
      touched = true;
    }
    if (typeof hp.file === 'string' && hp.file) {
      shotFile.value = hp.file.slice(0, 60);
      touched = true;
    }
    // Legacy params (size/bg/pad) from older shared links are ignored —
    // studio defaults now apply to every render.
    if (touched) render();
  } catch {
    // Ignore malformed deep links
  }
}
