/**
 * NaaB Tools — Core Utilities Module
 * Safe DOM manipulation, storage wrappers, clipboard, toast, and encoding helpers.
 */

// Selector helper
export const $ = (id) => document.getElementById(id);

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
  } catch {
    // Storage quota or disabled in iframe/sandbox
  }
}

export function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage quota or disabled
  }
}

// Get root path relative to current page location
export function getRootPath() {
  return (document.body && document.body.dataset.root) ||
         (document.documentElement && document.documentElement.dataset.root) ||
         './';
}

// Escape HTML entities to prevent DOM XSS
export function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

// Toast notification
export function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3000);
}

// Robust async clipboard copy with fallback
export async function copyText(text) {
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
  ta.style.top = '0';
  ta.setAttribute('aria-hidden', 'true');
  ta.setAttribute('readonly', '');
  document.body.appendChild(ta);
  let ok = false;
  try {
    ta.select();
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    if (ta.parentNode) document.body.removeChild(ta);
  }
  return ok;
}

// DOM clearing helper
export function clearChildren(el) {
  if (el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
}

// Safe badge node builder
export function makeBadge(cls, text) {
  const s = document.createElement('span');
  s.className = 'badge ' + cls;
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
  rows.forEach(r => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.textContent = r[0];
    const td = document.createElement('td');
    td.textContent = r[1];
    tr.appendChild(th);
    tr.appendChild(td);
    if (r.length > 2 && r[2] !== undefined) {
      const td2 = document.createElement('td');
      td2.style.fontSize = '12px';
      td2.style.color = 'var(--text-dim)';
      td2.style.width = '5%';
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
  const bytes = bufOrBytes instanceof Uint8Array ? bufOrBytes : new Uint8Array(bufOrBytes);
  const CHUNK_SIZE = 8192;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    bin += String.fromCharCode.apply(null, chunk);
  }
  return btoa(bin);
}

export function b64decode(str) {
  const clean = str.replace(/\s+/g, '');
  if (!clean) return '';
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('Invalid Base64 format or malformed padding');
  try {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (err) {
    throw new Error('Invalid Base64 or malformed UTF-8 payload');
  }
}

export function strToUtf8BinStr(str) {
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
  let s = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return b64decode(s);
}

export function b64urlToBytes(str) {
  let s = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Invalid Base64URL');
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export * from './validators.js';

