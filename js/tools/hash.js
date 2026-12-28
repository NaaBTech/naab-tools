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
 * NaaB Tools — Hash Generator & HMAC Tool Module
 * Supports MD5, SHA-1, SHA-256, SHA-512, HMAC, and NIST-compliant pure-JS SHA-3 (SHA3-256 / SHA3-512) fallback.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeMuted, strToUtf8BinStr, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';

// ---- MD5 Implementation ----
function md5SafeAdd(x, y) {
  const lsw = (x & 0xffff) + (y & 0xffff);
  const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
  return (msw << 16) | (lsw & 0xffff);
}
function md5BitRol(n, c) { return (n << c) | (n >>> (32 - c)); }
function md5Cmn(q, a, b, x, s, t) { return md5SafeAdd(md5BitRol(md5SafeAdd(md5SafeAdd(a, q), md5SafeAdd(x, t)), s), b); }
function md5Ff(a, b, c, d, x, s, t) { return md5Cmn((b & c) | (~b & d), a, b, x, s, t); }
function md5Gg(a, b, c, d, x, s, t) { return md5Cmn((b & d) | (c & ~d), a, b, x, s, t); }
function md5Hh(a, b, c, d, x, s, t) { return md5Cmn(b ^ c ^ d, a, b, x, s, t); }
function md5Ii(a, b, c, d, x, s, t) { return md5Cmn(c ^ (b | ~d), a, b, x, s, t); }

function md5Core(x, len) {
  x[len >> 5] |= 0x80 << len % 32;
  x[(((len + 64) >>> 9) << 4) + 14] = len;
  let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < x.length; i += 16) {
    const oa = a, ob = b, oc = c, od = d;
    a=md5Ff(a,b,c,d,x[i],7,-680876936); d=md5Ff(d,a,b,c,x[i+1],12,-389564586); c=md5Ff(c,d,a,b,x[i+2],17,606105819); b=md5Ff(b,c,d,a,x[i+3],22,-1044525330);
    a=md5Ff(a,b,c,d,x[i+4],7,-176418897); d=md5Ff(d,a,b,c,x[i+5],12,1200080426); c=md5Ff(c,d,a,b,x[i+6],17,-1473231341); b=md5Ff(b,c,d,a,x[i+7],22,-45705983);
    a=md5Ff(a,b,c,d,x[i+8],7,1770035416); d=md5Ff(d,a,b,c,x[i+9],12,-1958414417); c=md5Ff(c,d,a,b,x[i+10],17,-42063); b=md5Ff(b,c,d,a,x[i+11],22,-1990404162);
    a=md5Ff(a,b,c,d,x[i+12],7,1804603682); d=md5Ff(d,a,b,c,x[i+13],12,-40341101); c=md5Ff(c,d,a,b,x[i+14],17,-1502002290); b=md5Ff(b,c,d,a,x[i+15],22,1236535329);
    a=md5Gg(a,b,c,d,x[i+1],5,-165796510); d=md5Gg(d,a,b,c,x[i+6],9,-1069501632); c=md5Gg(c,d,a,b,x[i+11],14,643717713); b=md5Gg(b,c,d,a,x[i],20,-373897302);
    a=md5Gg(a,b,c,d,x[i+5],5,-701558691); d=md5Gg(d,a,b,c,x[i+10],9,38016083); c=md5Gg(c,d,a,b,x[i+15],14,-660478335); b=md5Gg(b,c,d,a,x[i+4],20,-405537848);
    a=md5Gg(a,b,c,d,x[i+9],5,568446438); d=md5Gg(d,a,b,c,x[i+14],9,-1019803690); c=md5Gg(c,d,a,b,x[i+3],14,-187363961); b=md5Gg(b,c,d,a,x[i+8],20,1163531501);
    a=md5Gg(a,b,c,d,x[i+13],5,-1444681467); d=md5Gg(d,a,b,c,x[i+2],9,-51403784); c=md5Gg(c,d,a,b,x[i+7],14,1735328473); b=md5Gg(b,c,d,a,x[i+12],20,-1926607734);
    a=md5Hh(a,b,c,d,x[i+5],4,-378558); d=md5Hh(d,a,b,c,x[i+8],11,-2022574463); c=md5Hh(c,d,a,b,x[i+11],16,1839030562); b=md5Hh(b,c,d,a,x[i+14],23,-35309556);
    a=md5Hh(a,b,c,d,x[i+1],4,-1530992060); d=md5Hh(d,a,b,c,x[i+4],11,1272893353); c=md5Hh(c,d,a,b,x[i+7],16,-155497632); b=md5Hh(b,c,d,a,x[i+10],23,-1094730640);
    a=md5Hh(a,b,c,d,x[i+13],4,681279174); d=md5Hh(d,a,b,c,x[i],11,-358537222); c=md5Hh(c,d,a,b,x[i+3],16,-722521979); b=md5Hh(b,c,d,a,x[i+6],23,76029189);
    a=md5Hh(a,b,c,d,x[i+9],4,-640364487); d=md5Hh(d,a,b,c,x[i+12],11,-421815835); c=md5Hh(c,d,a,b,x[i+15],16,530742520); b=md5Hh(b,c,d,a,x[i+2],23,-995338651);
    a=md5Ii(a,b,c,d,x[i],6,-198630844); d=md5Ii(d,a,b,c,x[i+7],10,1126891415); c=md5Ii(c,d,a,b,x[i+14],15,-1416354905); b=md5Ii(b,c,d,a,x[i+5],21,-57434055);
    a=md5Ii(a,b,c,d,x[i+12],6,1700485571); d=md5Ii(d,a,b,c,x[i+3],10,-1894986606); c=md5Ii(c,d,a,b,x[i+10],15,-1051523); b=md5Ii(b,c,d,a,x[i+1],21,-2054922799);
    a=md5Ii(a,b,c,d,x[i+8],6,1873313359); d=md5Ii(d,a,b,c,x[i+15],10,-30611744); c=md5Ii(c,d,a,b,x[i+6],15,-1560198380); b=md5Ii(b,c,d,a,x[i+13],21,1309151649);
    a=md5Ii(a,b,c,d,x[i+4],6,-145523070); d=md5Ii(d,a,b,c,x[i+11],10,-1120210379); c=md5Ii(c,d,a,b,x[i+2],15,718787259); b=md5Ii(b,c,d,a,x[i+9],21,-343485551);
    a=md5SafeAdd(a,oa); b=md5SafeAdd(b,ob); c=md5SafeAdd(c,oc); d=md5SafeAdd(d,od);
  }
  return [a, b, c, d];
}
function md5Rstr2binl(input) {
  if (input.length === 0) return [];
  const output = new Array(((input.length + 3) >> 2)).fill(0);
  const length8 = input.length * 8;
  for (let i = 0; i < length8; i += 8) output[i >> 5] |= (input.charCodeAt(i / 8) & 0xff) << i % 32;
  return output;
}
function md5Binl2rstr(input) {
  let output = '';
  for (let i = 0; i < input.length * 32; i += 8) output += String.fromCharCode((input[i >> 5] >>> i % 32) & 0xff);
  return output;
}
function md5Rstr2hex(input) {
  const hexTab = '0123456789abcdef';
  let output = '';
  for (let i = 0; i < input.length; i += 1) {
    const x = input.charCodeAt(i);
    output += hexTab.charAt((x >>> 4) & 0x0f) + hexTab.charAt(x & 0x0f);
  }
  return output;
}
export function md5(str) {
  const utf8 = strToUtf8BinStr(str);
  return md5Rstr2hex(md5Binl2rstr(md5Core(md5Rstr2binl(utf8), utf8.length * 8)));
}
// Byte-input normalizer for the pure helpers: accepts Uint8Array, ArrayBuffer,
// any ArrayBuffer view, or a plain byte array. Anything else (a string, an
// object) used to silently hash as EMPTY input — fail loudly instead.
function toByteArray(data, fnName) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (Array.isArray(data)) {
    for (const v of data) {
      if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error(`${fnName} expects byte values 0-255`);
    }
    return Uint8Array.from(data);
  }
  throw new Error(`${fnName} expects Uint8Array, ArrayBuffer, a typed array, or a byte array`);
}

export function md5RawBytes(input) {
  const bytes = toByteArray(input, 'md5RawBytes');
  const len = bytes.length;
  const binl = len === 0 ? [] : new Array((len + 3) >> 2).fill(0);
  for (let i = 0; i < len; i++) {
    binl[i >> 2] |= bytes[i] << ((i & 3) * 8);
  }
  return md5Rstr2hex(md5Binl2rstr(md5Core(binl, len * 8)));
}
// Byte-level HMAC-MD5 (RFC 2104): file hashing must MAC the raw bytes —
// routing binary data through a UTF-8 string would corrupt or reject it.
export function hmacMd5Bytes(keyInput, dataInput) {
  const keyBytes = toByteArray(keyInput, 'hmacMd5Bytes');
  const dataBytes = toByteArray(dataInput, 'hmacMd5Bytes');
  const toBinl = (bytes) => {
    const binl = bytes.length === 0 ? [] : new Array((bytes.length + 3) >> 2).fill(0);
    for (let i = 0; i < bytes.length; i++) binl[i >> 2] |= bytes[i] << ((i & 3) * 8);
    return binl;
  };
  let bkey = toBinl(keyBytes);
  if (bkey.length > 16) bkey = md5Core(bkey, keyBytes.length * 8);
  const ipad = [], opad = [];
  for (let i = 0; i < 16; i++) {
    const k = bkey[i] || 0;
    ipad[i] = k ^ 0x36363636;
    opad[i] = k ^ 0x5c5c5c5c;
  }
  const inner = md5Core(ipad.concat(toBinl(dataBytes)), 512 + dataBytes.length * 8);
  const outer = md5Core(opad.concat(inner), 512 + 128);
  return md5Rstr2hex(md5Binl2rstr(outer));
}

export function hmacMd5(key, data) {
  const keyUtf8 = strToUtf8BinStr(key);
  const dataUtf8 = strToUtf8BinStr(data);
  let bkey = md5Rstr2binl(keyUtf8);
  if (bkey.length > 16) bkey = md5Core(bkey, keyUtf8.length * 8);
  const ipad = [], opad = [];
  for (let i = 0; i < 16; i++) {
    const k = bkey[i] || 0;
    ipad[i] = k ^ 0x36363636;
    opad[i] = k ^ 0x5c5c5c5c;
  }
  const inner = md5Core(ipad.concat(md5Rstr2binl(dataUtf8)), 512 + dataUtf8.length * 8);
  const outer = md5Core(opad.concat(inner), 512 + 128);
  return md5Rstr2hex(md5Binl2rstr(outer));
}

// ---- NIST-Compliant Pure-JS SHA-3 (FIPS 202 Keccak-f[1600]) ----
function sha3RawBytes(bits, dataBytes) {
  if (bits !== 256 && bits !== 512) {
    throw new Error('Unsupported SHA-3 output size (only 256 and 512 are supported)');
  }
  const bytes = toByteArray(dataBytes, 'sha3_pure');
  const rate = (1600 - bits * 2) / 8;
  const state = new BigUint64Array(25);

  const totalLen = bytes.length;
  const padLen = rate - (totalLen % rate);
  const padded = new Uint8Array(totalLen + padLen);
  padded.set(bytes, 0);
  if (padLen === 1) {
    padded[totalLen] = 0x86;
  } else {
    padded[totalLen] = 0x06;
    padded[padded.length - 1] = 0x80;
  }

  const RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
  ];

  function rotl(x, n) {
    n = BigInt(n % 64);
    if (n === 0n) return x;
    return ((x << n) | (x >> (64n - n))) & 0xffffffffffffffffn;
  }

  function keccakF() {
    const C = new BigUint64Array(5);
    const D = new BigUint64Array(5);
    const B = new BigUint64Array(25);

    for (let round = 0; round < 24; round++) {
      for (let x = 0; x < 5; x++) {
        C[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      }
      for (let x = 0; x < 5; x++) {
        D[x] = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x + 5 * y] ^= D[x];
        }
      }

      B[0] = state[0];
      let x = 1, y = 0;
      let current = state[1];
      for (let t = 0; t < 24; t++) {
        const X = y;
        const Y = (2 * x + 3 * y) % 5;
        const r = ((t + 1) * (t + 2) / 2) % 64;
        const temp = state[X + 5 * Y];
        B[X + 5 * Y] = rotl(current, r);
        current = temp;
        x = X;
        y = Y;
      }

      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x + 5 * y] = B[x + 5 * y] ^ ((~B[((x + 1) % 5) + 5 * y]) & B[((x + 2) % 5) + 5 * y]);
        }
      }

      state[0] ^= RC[round];
    }
  }

  const rateWords = rate / 8;
  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  for (let b = 0; b < padded.length; b += rate) {
    for (let i = 0; i < rateWords; i++) {
      state[i] ^= view.getBigUint64(b + i * 8, true);
    }
    keccakF();
  }

  const outBytes = new Uint8Array(bits / 8);
  let pos = 0;
  for (let i = 0; i < 25 && pos < outBytes.length; i++) {
    const w = state[i];
    for (let j = 0; j < 8 && pos < outBytes.length; j++) {
      outBytes[pos++] = Number((w >> BigInt(j * 8)) & 0xffn);
    }
  }
  return outBytes;
}

export function sha3_pure(bits, dataBytes) {
  return Array.from(sha3RawBytes(bits, dataBytes)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// RFC 2104 HMAC over Keccak sponge block rate (136 B for SHA3-256, 72 B for SHA3-512).
export function hmacSha3(bits, key, data) {
  if (bits !== 256 && bits !== 512) {
    throw new Error('Unsupported HMAC-SHA3 output size (only 256 and 512 are supported)');
  }
  const blockSize = (1600 - bits * 2) / 8;
  const enc = new TextEncoder();
  const asBytes = (v) => (typeof v === 'string' ? enc.encode(v) : toByteArray(v, 'hmacSha3'));
  let keyBytes = asBytes(key);
  const msgBytes = asBytes(data);
  if (keyBytes.length > blockSize) keyBytes = sha3RawBytes(bits, keyBytes);
  const inner = new Uint8Array(blockSize + msgBytes.length);
  const outer = new Uint8Array(blockSize + bits / 8);
  for (let i = 0; i < blockSize; i++) {
    const k = i < keyBytes.length ? keyBytes[i] : 0;
    inner[i] = k ^ 0x36;
    outer[i] = k ^ 0x5c;
  }
  inner.set(msgBytes, blockSize);
  outer.set(sha3RawBytes(bits, inner), blockSize);
  return Array.from(sha3RawBytes(bits, outer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function initHashTool() {
  const hashGenBtn = $('hashGenBtn');
  if (!hashGenBtn) return;

  // One active run owns the rows and the Generate button. Clear detaches it
  // immediately; late continuations see that they are no longer current and
  // cannot touch columns, toasts, or the button state of a newer run.
  const hashCancelBtn = $('hashCancel');
  let activeHashRun = null;
  let hashLastSnapshot = null;
  const hashStaleEl = $('hashStale');
  const hashClearBtn = $('hashClear');

  function hashCopyButtons() {
    return document.querySelectorAll('.hash-row .copy');
  }
  function hashHasResults() {
    return Array.from(document.querySelectorAll('.hash-row .val')).some((el) => {
      const v = (el.textContent || '').trim();
      return !!v && v !== '—' && !el.classList.contains('muted');
    });
  }
  function syncHashClear() {
    if (!hashClearBtn) return;
    const hasInput = !!($('hashInput')?.value || $('hmacKey')?.value);
    hashClearBtn.disabled = !hasInput && !hashHasResults() && !activeHashRun;
  }
  function setHashBusy(busy) {
    const results = $('hashResults');
    if (results) results.setAttribute('aria-busy', busy ? 'true' : 'false');
    cacheCopyDisabled(busy || !hashHasResults());
    syncHashClear();
  }
  function setHashStale(stale) {
    if (hashStaleEl) hashStaleEl.classList.toggle('is-hidden', !stale);
    const results = $('hashResults');
    if (results) results.classList.toggle('is-stale', !!stale);
    cacheCopyDisabled(!!stale || !hashHasResults());
    syncHashClear();
  }
  function cacheCopyDisabled(disabled) {
    hashCopyButtons().forEach((b) => {
      if (disabled) { b.disabled = true; return; }
      const target = b.getAttribute('data-copy');
      const valEl = target ? $(target) : null;
      const v = valEl ? (valEl.textContent || '').trim() : '';
      b.disabled = !v || v === '—' || valEl.classList.contains('muted');
    });
  }
  function syncHashStale() {
    if (!hashLastSnapshot) { setHashStale(false); return; }
    const input = $('hashInput')?.value || '';
    const key = $('hmacKey')?.value || '';
    setHashStale(input !== hashLastSnapshot.input || key !== hashLastSnapshot.key);
  }
  function setHashStatus(node) {
    const el = $('hashStatus');
    if (!el) return;
    clearChildren(el);
    if (node) el.appendChild(node);
  }

  const isActiveHashRun = (run) => !!run && activeHashRun === run;

  function hideHashCancel() {
    if (!hashCancelBtn) return;
    hashCancelBtn.classList.add('is-hidden');
    hashCancelBtn.onclick = null;
  }

  function beginHashRun(kind) {
    const run = { cancel: null, kind };
    activeHashRun = run;
    hashFile._busy = true;
    hashFile._cancel = null;
    hashGenBtn.disabled = true;
    hashLastSnapshot = null;
    setHashStale(false);
    setHashBusy(true);
    hideHashCancel();
    return run;
  }

  function setHashRunCancel(run, cancel) {
    if (!isActiveHashRun(run)) return;
    run.cancel = cancel;
    hashFile._cancel = cancel;
  }

  function showHashCancel(run, onCancel) {
    if (!isActiveHashRun(run) || !hashCancelBtn) return;
    hashCancelBtn.classList.remove('is-hidden');
    hashCancelBtn.onclick = () => { try { onCancel(); } catch { /* ignore */ } };
  }

  function finishHashRun(run) {
    if (!isActiveHashRun(run)) return;
    activeHashRun = null;
    hashFile._busy = false;
    hashFile._cancel = null;
    hashGenBtn.disabled = false;
    hideHashCancel();
    setHashBusy(false);
    syncHashStale();
  }

  function clearHashRun() {
    const run = activeHashRun;
    activeHashRun = null;
    hashFile._busy = false;
    hashFile._cancel = null;
    hashGenBtn.disabled = false;
    hideHashCancel();
    setHashBusy(false);
    hashLastSnapshot = null;
    setHashStale(false);
    if (run && run.cancel) {
      try { run.cancel(); } catch { /* best-effort */ }
    }
  }

  function resetHashRows() {
    Object.keys(hashIds).forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.textContent = '—';
      el.classList.add('muted');
    });
    hashLastSnapshot = null;
    setHashBusy(false);
    setHashStale(false);
  }

  // A text run's results describe the exact input/key captured at start. If
  // either field is edited while Web Crypto/worker work is pending, detach and
  // cancel the run instead of letting an old digest land beside the new text.
  function invalidateTextRunForEdit() {
    const run = activeHashRun;
    if (run && run.kind === 'text') {
      clearHashRun();
      resetHashRows();
      setHashStatus(makeMuted('Input changed — generate hashes again.'));
      toast('Hashing cancelled — input changed');
      return;
    }
    // A completed text result becomes stale as soon as its exact input or
    // HMAC key changes; Copy stays disabled until it is regenerated.
    syncHashStale();
  }

  function requireSubtle() {
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      throw new Error('Web Crypto is unavailable — use HTTPS or localhost (secure context) to compute SHA-1/SHA-256/SHA-512/HMAC.');
    }
  }

  async function sha(algo, data) {
    requireSubtle();
    const buf = new TextEncoder().encode(data);
    const hash = await crypto.subtle.digest(algo, buf);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function hmac(algo, key, data) {
    requireSubtle();
    const enc = new TextEncoder();
    const keyObj = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: algo }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', keyObj, enc.encode(data));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const hashIds = {
    'h-md5': 'MD5',
    'h-sha1': 'SHA-1',
    'h-sha256': 'SHA-256',
    'h-sha512': 'SHA-512',
    'h-sha3_256': 'SHA3-256',
    'h-sha3_512': 'SHA3-512'
  };
  const shaAlgos = { 'h-sha1': 'SHA-1', 'h-sha256': 'SHA-256', 'h-sha512': 'SHA-512' };
  // Pure-JS SHA-3 is ~1 MB/s: at the 1 MB text cap, computing SHA3-256 and
  // SHA3-512 on the main thread blocks the tab for ~2.7 s. Above this size the
  // tested worker does the heavy digests off-thread (and can be cancelled).
  const HASH_WORKER_MIN_BYTES = 256 * 1024;

  // skipFocus=true keeps programmatic runs from stealing focus
  async function generateHashes(skipFocus = false) {
    const hashInputEl = $('hashInput');
    const hmacKeyEl = $('hmacKey');
    const hashResultsEl = $('hashResults');
    if (!hashInputEl || !hmacKeyEl || !hashResultsEl) {
      toast('Tool failed to initialize — please reload the page.');
      return;
    }
    const input = hashInputEl.value;
    // Empty text hashes cleanly (the well-known empty-input digests, and
    // HMAC-of-empty with a key): the snapshot/stale/copy flow already
    // handles '' exactly like any other input, so no special case is
    // needed beyond noting it in the status line below.
    // Any active text or file run owns the result rows: starting another run
    // now would interleave both outputs.
    if (activeHashRun) {
      toast('Already hashing — please wait');
      return;
    }
    // Guard the tab against multi-MB pastes: pure-JS MD5/SHA-3 + 4 digests
    // would freeze/OOM (AES and Encoder already cap at 1 MB). Length first:
    // UTF-8 bytes are never fewer than UTF-16 code units, so oversize input
    // is rejected before it is encoded.
    if (input.length > 1024 * 1024) {
      toast('Input too large (max 1 MB UTF-8) — split it or hash a file instead');
      for (const id in hashIds) {
        const el = $(id);
        if (el) { el.textContent = '—'; el.classList.add('muted'); }
      }
      return;
    }
    const inputBytes = new TextEncoder().encode(input);
    if (inputBytes.length > 1024 * 1024) {
      toast('Input too large (max 1 MB UTF-8) — split it or hash a file instead');
      for (const id in hashIds) {
        const el = $(id);
        if (el) { el.textContent = '—'; el.classList.add('muted'); }
      }
      return;
    }
    const key = hmacKeyEl.value;
    if (key.length > 20000) {
      toast('HMAC key too long (max 20000 chars)');
      return;
    }
    const isHmac = key.length > 0;
    const shortHmacKey = isHmac && key.length < 8;
    const run = beginHashRun('text');
    setHashStatus(makeMuted(isHmac ? 'Computing HMAC digests…' : 'Computing digests…'));

    for (const id in hashIds) {
      const el = $(id);
      if (el) { el.textContent = 'computing...'; el.classList.add('muted'); }
    }

    try {
      const setHash = (id, text, muted) => {
        if (!isActiveHashRun(run)) return;
        const el = $(id);
        if (!el) return;
        el.textContent = text;
        el.classList.toggle('muted', !!muted);
      };
      if (isHmac) {
        for (const id in shaAlgos) {
          const v = await hmac(shaAlgos[id], key, input);
          if (!isActiveHashRun(run)) return;
          setHash(id, v, false);
        }
        // HMAC-MD5 + HMAC-SHA3 are pure-JS too: above the worker threshold run
        // them off-thread with the same cancellable handle as plain hashing,
        // instead of freezing the tab for seconds on a 1 MB text.
        if (inputBytes.length >= HASH_WORKER_MIN_BYTES) {
          let handle = null;
          let completed = false;
          try {
            handle = hashInWorker(inputBytes.buffer, 120000, new TextEncoder().encode(key).buffer);
            const cancel = () => { try { if (handle) handle.cancel(); } catch { /* ignore */ } };
            setHashRunCancel(run, cancel);
            showHashCancel(run, cancel);
            const res = await handle.promise;
            if (!isActiveHashRun(run)) return;
            setHash('h-md5', res.md5, false);
            setHash('h-sha3_256', res.sha3_256, false);
            setHash('h-sha3_512', res.sha3_512, false);
            completed = true;
          } catch (workerErr) {
            if (!isActiveHashRun(run)) return;
            if (workerErr && /cancelled by user/i.test(workerErr.message || '')) {
              for (const id in hashIds) {
                const el = $(id);
                if (el) { el.textContent = '—'; el.classList.add('muted'); }
              }
              setHashStatus(makeMuted('Hashing cancelled.'));
              toast('Hashing cancelled');
            } else {
              // Buffers were transferred/detached — re-encode for the fallback.
              setHash('h-md5', hmacMd5(key, input), false);
              const bytes = new TextEncoder().encode(input);
              setHash('h-sha3_256', hmacSha3(256, key, bytes), false);
              setHash('h-sha3_512', hmacSha3(512, key, bytes), false);
              completed = true;
            }
          } finally {
            if (isActiveHashRun(run)) {
              setHashRunCancel(run, null);
              hideHashCancel();
            }
          }
          if (!isActiveHashRun(run) || !completed) return;
        } else {
          setHash('h-md5', hmacMd5(key, input), false);
          setHash('h-sha3_256', hmacSha3(256, key, inputBytes), false);
          setHash('h-sha3_512', hmacSha3(512, key, inputBytes), false);
        }
      } else {
        for (const id in shaAlgos) {
          const v = await sha(shaAlgos[id], input);
          if (!isActiveHashRun(run)) return;
          setHash(id, v, false);
        }
        // Heavy pure-JS digests (MD5 + SHA-3) move to the worker for large
        // text, exactly like file hashing, so the tab never freezes for
        // seconds and the run can be cancelled. Small text stays inline:
        // worker start-up would cost more than the hashing itself.
        if (inputBytes.length >= HASH_WORKER_MIN_BYTES) {
          let handle = null;
          let completed = false;
          try {
            handle = hashInWorker(inputBytes.buffer, 120000);
            const cancel = () => { try { if (handle) handle.cancel(); } catch { /* ignore */ } };
            setHashRunCancel(run, cancel);
            showHashCancel(run, cancel);
            const res = await handle.promise;
            if (!isActiveHashRun(run)) return;
            setHash('h-md5', res.md5, false);
            setHash('h-sha3_256', res.sha3_256, false);
            setHash('h-sha3_512', res.sha3_512, false);
            completed = true;
          } catch (workerErr) {
            // Clear may have detached this run while the worker was aborting.
            if (!isActiveHashRun(run)) return;
            if (workerErr && /cancelled by user/i.test(workerErr.message || '')) {
              for (const id in hashIds) {
                const el = $(id);
                if (el) { el.textContent = '—'; el.classList.add('muted'); }
              }
              setHashStatus(makeMuted('Hashing cancelled.'));
              toast('Hashing cancelled');
            } else {
              // Worker unavailable/failed: compute inline. The transferred
              // buffer is detached, so re-encode the original string.
              setHash('h-md5', md5(input), false);
              const bytes = new TextEncoder().encode(input);
              setHash('h-sha3_256', sha3_pure(256, bytes), false);
              setHash('h-sha3_512', sha3_pure(512, bytes), false);
              completed = true;
            }
          } finally {
            if (isActiveHashRun(run)) {
              setHashRunCancel(run, null);
              hideHashCancel();
            }
          }
          if (!isActiveHashRun(run) || !completed) return;
        } else {
          setHash('h-md5', md5(input), false);
          const bytes = inputBytes;
          setHash('h-sha3_256', sha3_pure(256, bytes), false);
          setHash('h-sha3_512', sha3_pure(512, bytes), false);
        }
      }
      // NOTE: no automatic URL sync here — input text may itself be a secret
      // (e.g. hashing a password). Per-tool Copy is the only export path; the
      // topbar Share sends just the clean page URL.
      if (!isActiveHashRun(run)) return;
      hashLastSnapshot = { input, key };
      setHashStatus(makeMuted((isHmac ? 'HMAC digests generated.' : 'Digests generated.') + (input === '' ? ' (empty input)' : '')));
      if (shortHmacKey) {
        const st = $('hashStatus');
        if (st) {
          st.appendChild(makeBadge('warn', 'Short HMAC key'));
          st.appendChild(document.createTextNode(' Under 8 chars — use a longer secret.'));
        }
      }
      setHashStale(false);
      if (!skipFocus) focusResult(hashResultsEl);
      toast('Hashes generated');
    } catch (e) {
      if (!isActiveHashRun(run)) return;
      // Never leave stale "computing..." rows behind (e.g. WebCrypto
      // unavailable outside a secure context) — reset to placeholders.
      for (const id in hashIds) {
        const el = $(id);
        if (el) { el.textContent = '—'; el.classList.add('muted'); }
      }
      hashLastSnapshot = null;
      setHashStale(false);
      setHashStatus(makeMuted('Hash generation failed.'));
      toast('Hash error: ' + e.message);
    } finally {
      finishHashRun(run);
    }
  }

  hashGenBtn.addEventListener('click', () => generateHashes());

  if ($('hashSample')) {
    $('hashSample').addEventListener('click', () => {
      const hi = $('hashInput');
      const hk = $('hmacKey');
      if (!hi) return;
      if (activeHashRun) {
        clearHashRun();
        resetHashRows();
        setHashStatus(null);
      }
      hi.value = 'The quick brown fox jumps over the lazy dog';
      if (hk) hk.value = '';
      hi.dispatchEvent(new Event('input', { bubbles: true }));
      hi.focus();
      toast('Example loaded — click Generate Hashes');
    });
  }

  const eyeSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOffSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

  if ($('hashKeyToggle') && $('hmacKey')) {
    $('hashKeyToggle').addEventListener('click', () => {
      const key = $('hmacKey');
      const shown = key.type === 'text';
      key.type = shown ? 'password' : 'text';
      const btn = $('hashKeyToggle');
      btn.setAttribute('aria-pressed', shown ? 'false' : 'true');
      btn.setAttribute('aria-label', shown ? 'Show HMAC key' : 'Hide HMAC key');
      btn.innerHTML = shown ? eyeSvg : eyeOffSvg;
    });
  }

  onCtrlEnter($('hashInput'), () => { if (!hashGenBtn.disabled) hashGenBtn.click(); });
  onCtrlEnter($('hmacKey'), () => { if (!hashGenBtn.disabled) hashGenBtn.click(); });
  syncHashClear();
  cacheCopyDisabled(true);

  // Editing the text or HMAC key during a text run owns the newer input: the
  // old digest must not be written under it. File runs are intentionally not
  // cancelled here — their result belongs to the selected file, not the text.
  ['hashInput', 'hmacKey'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('input', () => { invalidateTextRunForEdit(); syncHashClear(); });
  });

  if ($('hashClear')) {
    $('hashClear').addEventListener('click', () => {
      const hi = $('hashInput');
      const hk = $('hmacKey');
      const wasBusy = !!activeHashRun;
      const snapshot = {
        input: hi ? hi.value : '',
        key: hk ? hk.value : '',
        lastSnapshot: hashLastSnapshot ? { ...hashLastSnapshot } : null,
        rows: Object.keys(hashIds).map((id) => {
          const el = $(id);
          return el ? { id, text: el.textContent, muted: el.classList.contains('muted') } : null;
        }).filter(Boolean),
        status: $('hashStatus') ? $('hashStatus').innerHTML : '',
      };
      const hasCompletedRows = snapshot.rows.some((r) => r.text !== '—' && r.text !== 'computing...');
      // Detach and, where possible, cancel the current run. Generate becomes
      // available immediately even if an uncancellable browser read continues.
      clearHashRun();
      resetHashRows();
      if (hi) {
        hi.value = '';
        hi.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (hk) hk.value = '';
      setHashStatus(null);
      syncHashClear();
      if (snapshot.input || snapshot.key || hasCompletedRows) {
        showUndo('Hash fields cleared', () => {
          if (hi) hi.value = snapshot.input;
          if (hk) hk.value = snapshot.key;
          if (wasBusy) {
            // Never restore "computing..." rows or a status from a run that is
            // no longer active; restore only the user's fields.
            resetHashRows();
            setHashStatus(null);
            hashLastSnapshot = null;
          } else {
            for (const row of snapshot.rows) {
              const el = $(row.id);
              if (!el) continue;
              el.textContent = row.text;
              el.classList.toggle('muted', row.muted);
            }
            if ($('hashStatus')) $('hashStatus').innerHTML = snapshot.status;
            // Restore the true digest snapshot (not the edited field values) so
            // rows that were already stale before Clear stay stale on Undo.
            hashLastSnapshot = hasCompletedRows ? snapshot.lastSnapshot : null;
          }
          setHashBusy(false);
          syncHashStale();
          if (hi) hi.dispatchEvent(new Event('input', { bubbles: true }));
          syncHashClear();
          hi?.focus();
        });
      }
    });
  }

  // File drag and drop
  const hashDropZone = $('hashDropZone');
  const hashFileInput = $('hashFileInput');

  // Heavy pure-JS digests (MD5 + SHA-3) run in a Web Worker so the tab stays
  // responsive. The buffer is transferred (zero-copy). Returns a
  // { promise, cancel } handle so a long file hash can be aborted by the
  // user (cancel terminates the worker and rejects with 'cancelled by user').
  function hashInWorker(buffer, timeoutMs = 120000, hmacKeyBuffer = null) {
    let cancelFn = null;
    const promise = new Promise((resolve, reject) => {
      let worker = null;
      let settled = false;
      let timer = null;
      try {
        worker = new Worker(new URL('../workers/hash-worker.js', import.meta.url), { type: 'module' });
      } catch (err) {
        reject(err);
        return;
      }
      const cleanup = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        try { worker.terminate(); } catch { /* ignore */ }
      };
      const done = (fn, arg) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(arg);
      };
      cancelFn = () => done(reject, new Error('cancelled by user'));
      timer = setTimeout(() => done(reject, new Error('hash worker timed out — file may be too large')), timeoutMs);
      worker.onerror = (e) => { done(reject, new Error((e && e.message) || 'hash worker failed')); };
      worker.onmessage = (e) => {
        const d = (e && e.data) || {};
        if (d.id !== 1) return;
        if (d.ok) done(resolve, d);
        else done(reject, new Error(d.error || 'hash worker failed'));
      };
      try {
        const msg = hmacKeyBuffer ? { id: 1, buffer, hmacKey: hmacKeyBuffer } : { id: 1, buffer };
        worker.postMessage(msg, hmacKeyBuffer ? [buffer, hmacKeyBuffer] : [buffer]);
      } catch (err) {
        done(reject, err);
      }
    });
    return {
      promise,
      cancel() { try { if (cancelFn) cancelFn(); } catch { /* ignore */ } }
    };
  }

  async function hashFile(file) {
    if (file.size > 100 * 1024 * 1024) {
      toast('File too large (max 100 MB)');
      return;
    }
    if (activeHashRun) {
      toast('Already hashing — please wait');
      return;
    }
    const hi = $('hashInput');
    const hk = $('hmacKey');
    // An entered HMAC key applies to the file too. Validate before
    // beginHashRun / clearing #hashInput so an oversize key never wipes input.
    const fileKey = hk ? hk.value : '';
    if (fileKey.length > 20000) {
      toast('HMAC key too long (max 20000 chars)');
      return;
    }
    const run = beginHashRun('file');
    const isStale = () => !isActiveHashRun(run);
    if (hi) {
      hi.value = '';
      hi.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const isFileHmac = fileKey.length > 0;
    hashLastSnapshot = null;
    setHashStale(false);
    setHashStatus(makeMuted((isFileHmac ? 'Computing HMAC of file: ' : 'Hashing file: ') + file.name));
    for (const id in hashIds) {
      const el = $(id);
      if (el) { el.textContent = 'computing...'; el.classList.add('muted'); }
    }
    try {
      const buf = await file.arrayBuffer();
      if (isStale()) return;
      requireSubtle();
      // Digest SHA-1/256/512 in parallel on the same buffer (independent ops).
      const shaEntries = Object.entries(shaAlgos);
      const shaResults = await Promise.all(
        shaEntries.map(async ([id, algo]) => {
          if (!isFileHmac) return [id, await crypto.subtle.digest(algo, buf)];
          const keyObj = await crypto.subtle.importKey(
            'raw', new TextEncoder().encode(fileKey), { name: 'HMAC', hash: algo }, false, ['sign']);
          return [id, await crypto.subtle.sign('HMAC', keyObj, buf)];
        })
      );
      if (isStale()) return;
      for (const [id, h] of shaResults) {
        const el = $(id);
        if (el) {
          el.textContent = Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
          el.classList.remove('muted');
        }
      }
      // Transfer the buffer to the worker (zero-copy, no pre-copy).
      // On worker failure the buffer is detached, so re-read the file
      // for the main-thread fallback instead of holding 2x memory upfront.
      const setBg = (id, t) => { const el = $(id); if (el) el.textContent = t; };
      const setDone = (id, t) => { const el = $(id); if (el) { el.textContent = t; el.classList.remove('muted'); } };
      const resetRows = () => {
        for (const id in hashIds) {
          const el = $(id);
          if (el) { el.textContent = '—'; el.classList.add('muted'); }
        }
      };
      // Cancel button: visible only while the worker job is in flight.
      // The handle is also exposed for hashClear so clearing mid-hash aborts
      // the worker instead of letting stale digests resurrect afterwards.
      let workerHandle = null;
      const hideCancel = () => {
        workerHandle = null;
        if (!isActiveHashRun(run)) return;
        hashFile._cancel = null;
        hideHashCancel();
      };
      try {
        setBg('h-md5', 'computing in background...');
        setBg('h-sha3_256', 'computing in background...');
        setBg('h-sha3_512', 'computing in background...');
        // Pure-JS SHA-3 runs at a few MB/s — scale the worker timeout with file size
        // but cap it so a hung worker can never block for hours.
        const mb = buf.byteLength / (1024 * 1024);
        const scaledTimeout = Math.min(600000, 120000 + mb * 15000);
        workerHandle = hashInWorker(buf, scaledTimeout,
          isFileHmac ? new TextEncoder().encode(fileKey).buffer : null);
        const cancel = () => { try { if (workerHandle) workerHandle.cancel(); } catch { /* ignore */ } };
        setHashRunCancel(run, cancel);
        showHashCancel(run, cancel);
        let res;
        try {
          res = await workerHandle.promise;
        } finally {
          hideCancel();
        }
        if (isStale()) return;
        setDone('h-md5', res.md5);
        setDone('h-sha3_256', res.sha3_256);
        setDone('h-sha3_512', res.sha3_512);
      } catch (e) {
        hideCancel();
        if (isStale()) return;
        if (e && /cancelled by user/i.test(e.message || '')) {
          // User abort: reset rows and stop — never run the main-thread
          // fallback after an explicit cancel (the outer finally clears busy).
          resetRows();
          setHashStatus(makeMuted('Hashing cancelled.'));
          toast('File hashing cancelled');
          return;
        }
        // Worker unavailable — fall back to the main thread. Pure-JS SHA-3
        // runs at a few MB/s, so it is skipped for large files to avoid
        // freezing the tab for tens of seconds. MD5 builds a full in-memory
        // string copy, so it is skipped for very large files to avoid OOM.
        if (file.size > 25 * 1024 * 1024) {
          setBg('h-sha3_256', 'Skipped for files > 25 MB to keep the page responsive.');
          setBg('h-sha3_512', 'Skipped for files > 25 MB to keep the page responsive.');
          setBg('h-md5', 'Skipped for files > 25 MB to keep the page responsive.');
        } else {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (isStale()) return;
          if (bytes.length > 10 * 1024 * 1024) {
            setBg('h-sha3_256', 'Skipped for files > 10 MB to keep the page responsive.');
            setBg('h-sha3_512', 'Skipped for files > 10 MB to keep the page responsive.');
          } else if (isFileHmac) {
            setDone('h-sha3_256', hmacSha3(256, fileKey, bytes));
            setDone('h-sha3_512', hmacSha3(512, fileKey, bytes));
          } else {
            setDone('h-sha3_256', sha3_pure(256, bytes));
            setDone('h-sha3_512', sha3_pure(512, bytes));
          }
          setDone('h-md5', isFileHmac
            ? hmacMd5Bytes(new TextEncoder().encode(fileKey), bytes)
            : md5RawBytes(bytes));
        }
      }
      if (isStale()) return;
      // File digests belong to the selected file; if text/key were edited or loaded
      // while the file hashed, syncHashStale() marks the output stale immediately.
      hashLastSnapshot = { input: '', key: fileKey };
      syncHashStale();
      setHashStatus(makeMuted((isFileHmac ? 'File HMAC computed: ' : 'File hashed: ') + file.name));
      // Same short-key warning as text mode: file HMACs with a brute-forceable
      // key previously completed with no warning at all.
      if (isFileHmac && fileKey.length < 8) {
        const st = $('hashStatus');
        if (st) {
          st.appendChild(makeBadge('warn', 'Short HMAC key'));
          st.appendChild(document.createTextNode(' Under 8 chars — use a longer secret.'));
        }
      }
      focusResult($('hashResults'));
      toast((isFileHmac ? 'File HMAC computed: ' : 'File hashed: ') + file.name);
    } catch (e) {
      if (isStale()) return;
      hashLastSnapshot = null;
      setHashStale(false);
      setHashStatus(makeMuted('File hash failed.'));
      toast('File hash error: ' + e.message);
      for (const id in hashIds) {
        const el = $(id);
        if (el) { el.textContent = '—'; el.classList.add('muted'); }
      }
    } finally {
      finishHashRun(run);
    }
  }
  // Explicit init: generateHashes checks the active run even before any file
  // was ever hashed — avoid relying on undefined-as-falsy via hoisting.
  hashFile._busy = false;

  if (hashDropZone && hashFileInput) {
    hashDropZone.addEventListener('click', () => {
      if (hashFile._busy) { toast('Already hashing — please wait'); return; }
      hashFileInput.click();
    });
    hashDropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (hashFile._busy) { toast('Already hashing — please wait'); return; }
        hashFileInput.click();
      }
    });
    hashDropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      hashDropZone.classList.add('dragover');
    });
    hashDropZone.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && hashDropZone.contains(e.relatedTarget)) return;
      hashDropZone.classList.remove('dragover');
    });
    hashDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      hashDropZone.classList.remove('dragover');
      if (hashFile._busy) { toast('Already hashing — please wait'); return; }
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        if (e.dataTransfer.files.length > 1) toast('Multiple files dropped — hashing the first one only');
        hashFile(e.dataTransfer.files[0]);
      }
    });
    hashFileInput.addEventListener('change', (e) => {
      if (e.target.files.length) {
        if (e.target.files.length > 1) toast('Multiple files selected — hashing the first one only');
        hashFile(e.target.files[0]);
        // Reset so re-selecting the SAME file fires change again: otherwise
        // a regenerated file re-selects silently and stale hashes look current.
        // The File object is already captured above, so clearing is safe.
        e.target.value = '';
      }
    });
  }

  // Copy buttons (ignore placeholder + in-progress states)
  document.querySelectorAll('.hash-row .copy').forEach(b => {
    b.addEventListener('click', async () => {
      const target = b.dataset.copy ? $(b.dataset.copy) : null;
      if (!target) return;
      const val = target.textContent;
      if (!val || val === '—' || /^computing/i.test(val) || /unsupported/i.test(val) || /skipped/i.test(val)) {
        toast('Nothing to copy yet — click Generate Hashes first');
        return;
      }
      const ok = await copyText(val);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  });

  // Compare hashes (constant-time to avoid early-exit timing signal)
  if ($('cmpBtn')) {
    $('cmpBtn').addEventListener('click', () => {
      const aEl = $('cmpA');
      const bEl = $('cmpB');
      const r = $('cmpResult');
      if (!aEl || !bEl || !r) return;
      const a = aEl.value.trim().toLowerCase();
      const b = bEl.value.trim().toLowerCase();
      clearChildren(r);
      if (!a || !b) {
        r.appendChild(makeMuted('Enter both hashes to compare.'));
        return;
      }
      let diff = a.length ^ b.length;
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
      }
      if (diff === 0) {
        r.appendChild(makeBadge('ok', 'Match'));
        r.appendChild(document.createTextNode(' The two hashes are identical.'));
      } else {
        r.appendChild(makeBadge('err', 'No match'));
        r.appendChild(document.createTextNode(' The hashes differ.'));
      }
    });
  }

  if ($('hashInput')) attachFileDrop($('hashInput'));
}
