/**
 * NaaB Tools — Deep-link (URL hash) helpers
 *
 * Lets tool pages serialize shareable, non-sensitive state into location.hash
 * (e.g. #input=...&format=...) so a result can be bookmarked or shared.
 * Uses history.replaceState (no history spam) and never stores secrets:
 * passphrases, HMAC keys, tokens, ciphertexts and generated outputs are excluded.
 */

import { copyText, toast } from './utils.js';

// Keep shared URLs sane — longer payloads simply skip hash syncing
export const HASH_BUDGET = 4000;

// Defense-in-depth: even though every tool is supposed to exclude secrets,
// block them here too so a future tool can never leak a passphrase/key/token
// into browser history, server logs or a shared link by accident.
// Exact-match set + substring pattern so camelCase keys like hmacKey,
// jwtSecretKey, aesPass or apiKey can never slip through.
// NOTE: bare "auth" is intentionally NOT matched — it would strip innocent
// keys like "author". Auth secrets are covered by authtoken/authorization/apiKey.
const SENSITIVE_KEYS = new Set([
  'pass', 'passphrase', 'password', 'passwd', 'pwd', 'secret', 'key', 'hmac',
  'token', 'jwt', 'cipher', 'ciphertext', 'plaintext', 'private', 'privkey',
  'output', 'result', 'message', 'msg',
]);
const SENSITIVE_SUBSTR_RE = /(pass|passwd|pwd|secret|hmac|token|jwt|cipher|private|privkey|authtoken|authorization|api[_-]?key|eddsa|ecdsa|pem|jwk)/i;
const PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function readHashParams() {
  const out = {};
  let raw = '';
  try {
    raw = window.location.hash.replace(/^#/, '');
  } catch {
    return out;
  }
  if (!raw) return out;
  // DoS guard: crafted links with ~1M pairs would burn CPU on every tool init.
  // Cap total length and pair count before splitting/decoding.
  if (raw.length > 8192) raw = raw.slice(0, 8192);
  const pairs = raw.split('&');
  const MAX_PAIRS = 50;
  for (let i = 0; i < pairs.length && i < MAX_PAIRS; i++) {
    const pair = pairs[i];
    try {
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const k = decodeURIComponent(pair.slice(0, eq));
      if (!k || PROTO_KEYS.has(k)) continue;
      const v = decodeURIComponent(pair.slice(eq + 1));
      if (typeof v === 'string' && v.length > 8000) continue;
      out[k] = v;
    } catch {
      // Skip only the malformed pair — keep the remaining valid params
      continue;
    }
  }
  return out;
}

export function isSensitiveKey(k) {
  const s = String(k == null ? '' : k).toLowerCase();
  if (!s) return true;
  if (SENSITIVE_KEYS.has(s)) return true;
  if (PROTO_KEYS.has(k)) return true;
  return SENSITIVE_SUBSTR_RE.test(s);
}

export function writeHashParams(obj) {
  try {
    const parts = [];
    for (const k of Object.keys(obj)) {
      if (PROTO_KEYS.has(k)) continue;
      if (isSensitiveKey(k)) continue;
      const v = obj[k];
      if (v == null || v === '') continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
    }
    const h = parts.join('&');
    if (h.length > HASH_BUDGET) return false;
    const url = window.location.pathname + window.location.search + (h ? '#' + h : '');
    window.history.replaceState(null, '', url);
    return true;
  } catch {
    return false;
  }
}

export function clearHashParams() {
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    // Best-effort
  }
}

// Restore plain field values from hash params: { hashKey: elementId }.
// Fires input/change so enhanced controls (.csel) and live listeners follow.
// Values are truncated (defense-in-depth) so a crafted long hash cannot
// inject megabytes into a field even if a caller forgets to slice.
export function restoreInto(map) {
  const p = readHashParams();
  let applied = 0;
  for (const k of Object.keys(map)) {
    // Defense-in-depth: even though readHashParams drops __proto__ and
    // writeHashParams refuses secrets, never restore a sensitive or
    // prototype key into the DOM — a crafted link must not plant secrets.
    if (PROTO_KEYS.has(k) || isSensitiveKey(k)) continue;
    if (!Object.prototype.hasOwnProperty.call(p, k)) continue;
    const el = document.getElementById(map[k]);
    if (!el) continue;
    if (el.type === 'checkbox') {
      el.checked = p[k] === '1';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      el.value = String(p[k]).slice(0, 4000);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    applied++;
  }
  return { params: p, applied };
}

// Copy the current page URL (including any synced hash) as a share link
export async function copyShareLink() {
  const ok = await copyText(window.location.href);
  toast(ok ? 'Share link copied!' : 'Copy failed');
  return ok;
}
