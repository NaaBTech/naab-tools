/**
 * NaaB Tools — Core Download Module
 * Auto-wires `button[data-download]` elements: downloads the referenced
 * output element(s) as a timestamped .txt file, 100% client-side via Blob.
 *
 * Markup contract: data-download="id1 id2" (space-separated source ids),
 * data-filename="slug" (used in `naab-<slug>-YYYYMMDD-HHMMSS.txt`).
 * Optional data-download-ready="css selector" that must match before
 * downloading (e.g. "#cidrResults table" so hint placeholders never save).
 * Sources are skipped when they still show placeholders (`.empty` class,
 * empty text, or the "—" glyph), so an untouched tool toasts instead of
 * saving a junk file. `.sr-only` helpers are stripped from saved text.
 * Row values in `.hash-row`/`.ts-row` (and `.jwt-part`
 * sections) are prefixed with their visible label for a readable report.
 */

import { toast } from './utils.js';

function labelFor(el) {
  try {
    const row = el.parentElement;
    if (row) {
      const lab = row.querySelector('.label');
      if (lab && lab.textContent.trim()) return `${lab.textContent.trim()}: `;
    }
    const section = el.closest ? el.closest('.jwt-section') : null;
    if (section) {
      const h = section.querySelector('h2');
      if (h && h.textContent.trim()) return `${h.textContent.trim()}: `;
    }
  } catch { /* label is best-effort */ }
  return '';
}

function visibleText(el) {
  // Screen-reader-only helpers (e.g. diff row labels) and export-skipped
  // chrome (e.g. diff line-number gutters) must not leak into files
  try {
    if (typeof el.cloneNode === 'function') {
      const clone = el.cloneNode(true);
      const hidden = clone.querySelectorAll ? clone.querySelectorAll('.sr-only, [data-export="skip"]') : [];
      hidden.forEach((n) => { try { n.remove(); } catch { /* ignore */ } });
      return clone.innerText || clone.textContent || '';
    }
  } catch { /* fall through to direct read */ }
  return el.innerText || el.textContent || '';
}

function sourceText(el) {
  if (!el) return '';
  try {
    if (el.classList && el.classList.contains('empty')) return '';
  } catch { /* ignore */ }
  let v = '';
  try {
    const tag = String((el.tagName || '')).toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') v = el.value;
    else v = visibleText(el);
  } catch { return ''; }
  v = String(v).trim();
  if (!v || v === '—') return '';
  // Never download placeholder/status sentences as if they were results:
  // bare dash runs, progress notes and tool error/status texts. The trailing
  // word boundary keeps genuine results that merely START with such a word
  // (e.g. a decoded "Skipped-row-5") downloadable.
  if (/^[—–\-‐―\s]+$/u.test(v)) return '';
  if (/^(computing|unsupported|skipped|invalid json|json syntax error|invalid timestamp|enter digits|value too large|could not decode|\(no signature\)|\(empty query\))\b/i.test(v)) return '';
  return labelFor(el) + v;
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  try { document.body.appendChild(a); } catch { /* ignore */ }
  try { a.click(); } finally {
    try {
      if (a.parentNode) a.parentNode.removeChild(a);
    } catch { /* ignore */ }
    // Revoke on a tick so slow browsers finish reading the blob first
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1000);
  }
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function initDownload() {
  if (window.__naab_download_inited) return;
  window.__naab_download_inited = true;

  document.querySelectorAll('button[data-download]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ids = String(btn.dataset.download || '').split(/\s+/).filter(Boolean);
      let slug = String(btn.dataset.filename || 'result').replace(/[^a-z0-9-]+/gi, '-').toLowerCase().replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/g, '') || 'result';
      // Optional readiness gate (placeholder containers must hold real results)
      const readySel = btn.dataset.downloadReady;
      if (readySel) {
        let ready = null;
        try { ready = document.querySelector(readySel); } catch (err) { try { console.warn('[NaaB] bad download-ready selector:', readySel); } catch { /* ignore */ } }
        if (!ready) {
          toast('Nothing to download yet');
          return;
        }
      }
      const parts = [];
      for (const id of ids) {
        const t = sourceText(document.getElementById(id));
        if (t) parts.push(t);
      }
      if (!parts.length) {
        toast('Nothing to download yet');
        return;
      }
      downloadText(`naab-${slug}-${stamp()}.txt`, `${parts.join('\n')}\n`);
      toast('Downloaded!');
    });
  });
}
