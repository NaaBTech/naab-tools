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
 * NaaB Tools — AES Encrypt / Decrypt Tool Module
 * Symmetric AES-256-GCM authenticated encryption using PBKDF2-SHA-256 and Web Crypto API.
 *
 * Payload format v1 ("NAL1" magic + iteration count + salt + IV + ciphertext):
 * new ciphertexts are always v1; legacy magic-less payloads (16 B salt, 12 B IV,
 * 600,000 iterations) still decrypt for backward compatibility.
 * No plaintext, passphrase or ciphertext is ever written to the URL.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeSpinner, bytesToB64, normalizeB64Payload, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';

export const AES_V1_MAGIC = 'NAL1';
export const AES_DEFAULT_ITERATIONS = 600000;
export const AES_MIN_ITERATIONS = 50000; // decrypt-compat floor (legacy payloads); new encrypts always use DEFAULT (600k, OWASP)
export const AES_MAX_ITERATIONS = 1000000;
export const AES_SALT_LEN = 16;
export const AES_IV_LEN = 12;
export const AES_TAG_LEN = 16;
export const AES_MAX_PLAIN_BYTES = 1024 * 1024;
// Envelope ceiling matches a max-size plaintext plus v1 header + salt + IV + GCM tag (52 B)
// so a valid 1 MB encrypted payload always decrypts cleanly.
export const AES_MAX_CIPHER_BYTES = AES_MAX_PLAIN_BYTES + 8 + AES_SALT_LEN + AES_IV_LEN + AES_TAG_LEN;

// Passphrases are NFC-normalized before key derivation, so the same visible
// passphrase typed with composed vs decomposed accents (e.g. U+00E9 vs
// e + U+0301, which different keyboards/OSes produce) derives the same key.
// Ciphertexts created before this normalization with a non-NFC passphrase
// used the raw bytes; the decrypt path retries once with
// { normalize: false } on GCM failure (like the legacy-layout retry) so
// those payloads still open, while new encrypts always use the NFC form.
export async function deriveAesKey(passphrase, salt, iterations = AES_DEFAULT_ITERATIONS, { normalize = true } = {}) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto is unavailable — use HTTPS or localhost (secure context) for AES encryption.');
  }
  if (!(salt instanceof Uint8Array) && !(salt instanceof ArrayBuffer)) {
    throw new Error('Invalid salt: must be 16 bytes');
  }
  const saltBytes = salt instanceof Uint8Array ? salt : new Uint8Array(salt);
  if (saltBytes.length !== AES_SALT_LEN) {
    throw new Error('Invalid salt: must be 16 bytes');
  }
  if (typeof passphrase !== 'string' || !passphrase) {
    throw new Error('Passphrase required');
  }
  if (!Number.isInteger(iterations) || iterations < AES_MIN_ITERATIONS || iterations > AES_MAX_ITERATIONS) {
    throw new Error('PBKDF2 iterations must be 50,000–1,000,000.');
  }
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(normalize ? passphrase.normalize('NFC') : passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// Pure v1 serializer (testable): header + salt + iv + ciphertext
export function buildV1Payload(salt, iv, ct, iterations = AES_DEFAULT_ITERATIONS) {
  const s = salt instanceof Uint8Array ? salt : new Uint8Array(salt);
  const v = iv instanceof Uint8Array ? iv : new Uint8Array(iv);
  const c = ct instanceof Uint8Array ? ct : new Uint8Array(ct);
  if (s.length !== AES_SALT_LEN) throw new Error('Salt must be 16 bytes');
  if (v.length !== AES_IV_LEN) throw new Error('IV must be 12 bytes');
  // Ciphertext from WebCrypto always carries the 16-byte GCM tag (even an
  // empty plaintext yields a 16-byte ct) — refuse shorter inputs instead of
  // minting a payload parseAesPayload then rejects as too short.
  if (c.length < AES_TAG_LEN) throw new Error('Ciphertext must be at least 16 bytes (includes the GCM tag)');
  if (!Number.isInteger(iterations) || iterations < AES_MIN_ITERATIONS || iterations > AES_MAX_ITERATIONS) {
    throw new Error('PBKDF2 iterations must be 50,000–1,000,000.');
  }
  const header = new Uint8Array(8);
  for (let i = 0; i < 4; i++) header[i] = AES_V1_MAGIC.charCodeAt(i);
  new DataView(header.buffer).setUint32(4, iterations);
  const out = new Uint8Array(header.length + s.length + v.length + c.length);
  out.set(header, 0);
  out.set(s, header.length);
  out.set(v, header.length + s.length);
  out.set(c, header.length + s.length + v.length);
  return out;
}

// Pure legacy-layout parser (testable): salt‖iv‖ct at the fixed default
// iteration count. Exported separately because the v1/legacy boundary is
// inherently ambiguous — a legacy salt beginning with "NAL1" followed by
// in-range iteration bytes is indistinguishable from a v1 header at parse
// time (probability ~2^-32 for random salts, but deterministic for crafted
// known-salt payloads). The decrypt path retries with this layout after a
// v1 GCM failure, which is the only correct resolution.
export function parseLegacyPayload(combined) {
  const bytes = combined instanceof Uint8Array ? combined : new Uint8Array(combined);
  const minLen = AES_SALT_LEN + AES_IV_LEN + AES_TAG_LEN;
  if (bytes.length < minLen) {
    throw new Error('Ciphertext payload is too short: serialized format requires at least 44 bytes (16-byte salt, 12-byte IV, and 16-byte authentication tag).');
  }
  return {
    version: 'legacy',
    iterations: AES_DEFAULT_ITERATIONS,
    salt: bytes.slice(0, AES_SALT_LEN),
    iv: bytes.slice(AES_SALT_LEN, AES_SALT_LEN + AES_IV_LEN),
    ct: bytes.slice(AES_SALT_LEN + AES_IV_LEN),
  };
}

// Pure payload parser (testable): detects v1 vs legacy, validates shapes
export function parseAesPayload(combined) {
  const bytes = combined instanceof Uint8Array ? combined : new Uint8Array(combined);
  const isV1 = bytes.length >= 8 &&
    bytes[0] === AES_V1_MAGIC.charCodeAt(0) &&
    bytes[1] === AES_V1_MAGIC.charCodeAt(1) &&
    bytes[2] === AES_V1_MAGIC.charCodeAt(2) &&
    bytes[3] === AES_V1_MAGIC.charCodeAt(3);
  if (isV1) {
    const iterations = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4);
    if (!Number.isInteger(iterations) || iterations < AES_MIN_ITERATIONS || iterations > AES_MAX_ITERATIONS) {
      throw new Error('Ciphertext payload has an unsupported PBKDF2 iteration count — it may be corrupted or from an incompatible version.');
    }
    const minLen = 8 + AES_SALT_LEN + AES_IV_LEN + AES_TAG_LEN;
    if (bytes.length < minLen) {
      throw new Error('Ciphertext payload is too short: v1 format requires a header, 16-byte salt, 12-byte IV, and 16-byte authentication tag.');
    }
    return {
      version: 'v1',
      iterations,
      salt: bytes.slice(8, 8 + AES_SALT_LEN),
      iv: bytes.slice(8 + AES_SALT_LEN, 8 + AES_SALT_LEN + AES_IV_LEN),
      ct: bytes.slice(8 + AES_SALT_LEN + AES_IV_LEN),
    };
  }
  return parseLegacyPayload(bytes);
}

export function initAesTool() {
  const aesGoBtn = $('aesGo');
  if (!aesGoBtn) return;

  // Every operation owns a generation token. Clear, a mode switch, or a newer
  // run invalidates it so a late PBKDF2/decrypt result cannot repopulate
  // output the user has already cleared or re-scoped.
  let aesRunSeq = 0;
  let aesLastSnapshot = null;
  let lastAesMeta = null;
  let activeAesWorker = null;
  // Settle callback for the in-flight worker task: terminateAesWorker must
  // reject its promise, otherwise terminate (which fires neither onmessage
  // nor onerror) strands every awaiting handler until the page is reloaded.
  let activeAesSettle = null;
  const aesStaleEl = $('aesStale');
  const aesCopyBtn = $('aesCopy');
  const aesCancelBtn = $('aesCancel');
  const aesClearBtn = $('aesClear');

  function terminateAesWorker() {
    if (activeAesWorker) {
      try { activeAesWorker.terminate(); } catch { /* ignore */ }
      activeAesWorker = null;
    }
    if (activeAesSettle) {
      const settle = activeAesSettle;
      activeAesSettle = null;
      settle();
    }
  }

  function runAesWorkerTask(task, transfers, onPhase, runId) {
    if (typeof Worker === 'undefined') return Promise.resolve(null);
    let worker;
    try {
      worker = new Worker(new URL('../workers/aes-worker.js', import.meta.url), { type: 'module' });
    } catch {
      return Promise.resolve(null);
    }
    terminateAesWorker();
    activeAesWorker = worker;
    return new Promise((resolve, reject) => {
      let settled = false;
      const settleCancelled = () => {
        if (settled) return;
        settled = true;
        reject(new Error('AES worker cancelled'));
      };
      activeAesSettle = settleCancelled;
      const cleanup = () => {
        if (activeAesSettle === settleCancelled) activeAesSettle = null;
        if (activeAesWorker === worker) activeAesWorker = null;
        try { worker.terminate(); } catch { /* ignore */ }
      };
      worker.onmessage = (ev) => {
        if (settled) return;
        const msg = ev && ev.data;
        if (!msg || msg.id !== runId) return;
        if (msg.phase) {
          if (runId === aesRunSeq && typeof onPhase === 'function') onPhase(msg.phase);
          return;
        }
        settled = true;
        cleanup();
        if (msg.ok) resolve(new Uint8Array(msg.buffer));
        else reject(new Error(msg.error || 'AES worker failed'));
      };
      worker.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        // Fall back to main-thread Web Crypto when the module worker cannot load/compile.
        resolve(null);
      };
      try {
        worker.postMessage({ ...task, id: runId }, transfers);
      } catch {
        // Uncloneable task: settle as unavailable so callers take the
        // main-thread fallback instead of hanging on a silent worker.
        if (!settled) { settled = true; cleanup(); resolve(null); }
      }
    });
  }

  function syncAesActions() {
    const out = $('aesOutput');
    const hasResult = !!out && !out.classList.contains('empty') && !!out.textContent.trim();
    const hasInput = !!($('aesInput')?.value || $('aesPass')?.value);
    const hasMeta = !!($('aesMeta')?.textContent.trim() || $('aesStatus')?.textContent.trim());
    const stale = !!aesStaleEl && !aesStaleEl.classList.contains('is-hidden');
    const busy = !!out && out.getAttribute('aria-busy') === 'true';
    if (aesClearBtn) aesClearBtn.disabled = !hasResult && !hasInput && !hasMeta;
    if (aesCopyBtn) aesCopyBtn.disabled = !hasResult || stale || busy;
  }

  function setAesBusy(busy) {
    const out = $('aesOutput');
    if (out) out.setAttribute('aria-busy', busy ? 'true' : 'false');
    if (aesCancelBtn) aesCancelBtn.classList.toggle('is-hidden', !busy);
    if (aesCopyBtn) aesCopyBtn.disabled = busy || out?.classList.contains('empty');
    syncAesActions();
  }

  function setAesStale(stale) {
    if (aesStaleEl) aesStaleEl.classList.toggle('is-hidden', !stale);
    const out = $('aesOutput');
    if (out) out.classList.toggle('is-stale', !!stale);
    if (aesCopyBtn) aesCopyBtn.disabled = !!stale || !out || out.classList.contains('empty');
    syncAesActions();
  }

  function syncAesStale() {
    if (!aesLastSnapshot) { setAesStale(false); return; }
    const mode = $('aesMode')?.value === 'decrypt' ? 'decrypt' : 'encrypt';
    const pass = $('aesPass')?.value || '';
    const input = $('aesInput')?.value || '';
    const out = $('aesOutput');
    const changed = mode !== aesLastSnapshot.mode || pass !== aesLastSnapshot.pass || input !== aesLastSnapshot.input;
    setAesStale(!!changed && !!out && !out.classList.contains('empty'));
  }

  function invalidateAesRun() {
    aesRunSeq++;
    terminateAesWorker();
    aesGoBtn.disabled = false;
    setAesBusy(false);
  }
  function cancelAesRun(reason) {
    if (!aesGoBtn.disabled) return false;
    invalidateAesRun();
    aesLastSnapshot = null;
    const out = $('aesOutput');
    if (out) {
      out.textContent = 'Output will appear here.';
      out.classList.add('empty');
      out.classList.remove('is-stale');
      out.setAttribute('aria-busy', 'false');
    }
    clearAesMeta();
    setAesStale(false);
    const status = $('aesStatus');
    if (status) {
      clearChildren(status);
      status.appendChild(makeBadge('warn', 'Cancelled'));
      status.appendChild(document.createTextNode(' ' + reason));
    }
    return true;
  }

  function bufToB64(buf) {
    return bytesToB64(buf);
  }

  function b64ToBuf(b64) {
    const raw = String(b64 || '');
    // Reject oversize ciphertext by length BEFORE normalize/atob allocate a
    // decoded copy of a multi-MB paste. Non-whitespace characters are counted
    // in place (no stripped copy); whitespace wrapping stays legal.
    const maxB64Chars = 4 * Math.ceil((AES_MAX_CIPHER_BYTES + 2) / 3);
    if (raw.length > maxB64Chars + Math.max(1024, maxB64Chars >> 3)) {
      throw new Error('Ciphertext too large — decoded payload would exceed the 1 MB plaintext limit.');
    }
    let nonWs = 0;
    for (let i = 0; i < raw.length; i++) {
      if (raw.charCodeAt(i) > 0x20) nonWs++;
    }
    if (!nonWs) throw new Error('Ciphertext cannot be empty');
    if (nonWs > maxB64Chars) {
      throw new Error('Ciphertext too large — decoded payload would exceed the 1 MB plaintext limit.');
    }
    const clean = normalizeB64Payload(raw, true);
    if (!clean) throw new Error('Invalid Base64 format');
    try {
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    } catch {
      throw new Error('Invalid Base64 format');
    }
  }

  function renderAesMeta(saltBytes, ivBytes, formatLabel) {
    const meta = $('aesMeta');
    if (!meta) return;
    lastAesMeta = { salt: saltBytes, iv: ivBytes, label: formatLabel };
    clearChildren(meta);
    const pairs = [
      ['Format', formatLabel, false],
      ['Salt (16 B, Base64)', bufToB64(saltBytes), true],
      ['IV (12 B, Base64)', bufToB64(ivBytes), true]
    ];
    for (const [label, val, copyable] of pairs) {
      const row = document.createElement('div');
      row.className = 'meta-row';
      const lab = document.createElement('span');
      lab.className = 'meta-label';
      lab.textContent = label;
      const valSpan = document.createElement('span');
      valSpan.className = 'meta-val';
      valSpan.textContent = val;
      row.appendChild(lab);
      row.appendChild(valSpan);
      if (copyable) {
        const cp = document.createElement('button');
        cp.type = 'button';
        cp.className = 'btn';
        cp.textContent = 'Copy';
        // Two identical "Copy" buttons (salt + IV) need distinct names for
        // screen-reader users and voice control.
        cp.setAttribute('aria-label', 'Copy ' + label.split(' (')[0]);
        cp.addEventListener('click', async () => {
          toast(await copyText(val) ? label.split(' (')[0] + ' copied!' : 'Copy failed');
        });
        row.appendChild(cp);
      }
      meta.appendChild(row);
    }
  }

  function clearAesMeta() {
    lastAesMeta = null;
    const meta = $('aesMeta');
    if (meta) clearChildren(meta);
  }

  aesGoBtn.addEventListener('click', async () => {
    const modeEl = $('aesMode');
    const passEl = $('aesPass');
    const inputEl = $('aesInput');
    const out = $('aesOutput');
    const status = $('aesStatus');
    // Defensive: IDs are verified in HTML, but never crash on a missing node
    if (!modeEl || !passEl || !inputEl || !out || !status) {
      toast('Tool failed to initialize — please reload the page.');
      return;
    }
    const mode = modeEl.value === 'encrypt' ? 'encrypt' : 'decrypt';
    const pass = passEl.value;
    const input = inputEl.value;

    clearChildren(status);
    clearAesMeta();
    // Clear stale output on every validation failure: an old ciphertext must
    // never linger next to an error badge (copy would export it as current).
    const failOut = () => { out.textContent = 'Output will appear here.'; out.classList.add('empty'); };
    if (!pass) {
      failOut();
      status.appendChild(makeBadge('err', 'Passphrase required'));
      status.appendChild(document.createTextNode(' Enter a passphrase above, then click Execute Operation.'));
      return;
    }
    // Built on demand: every phase rebuilds #aesStatus (spinner, then result),
    // so a warning node created once here would be detached and never seen.
    const appendPassWarning = (parent) => {
      if (mode === 'encrypt' && pass.length < 8) {
        parent.appendChild(makeBadge('warn', 'Weak passphrase'));
        parent.appendChild(document.createTextNode(' Passphrase is shorter than 8 characters — use a longer, high-entropy passphrase for real protection.'));
      }
    };
    appendPassWarning(status);
    if (!input) {
      failOut();
      status.appendChild(makeBadge('err', 'Input required'));
      status.appendChild(document.createTextNode(
        mode === 'encrypt'
          ? ' Enter text to encrypt above, then click Execute Operation.'
          : ' Paste ciphertext to decrypt above, then click Execute Operation.'
      ));
      return;
    }
    // Guard the tab against multi-MB pastes + 600k PBKDF2 freezing the UI.
    // Length first, encode second: UTF-8 bytes are never fewer than UTF-16
    // code units, so encrypt input longer than the byte cap is rejected
    // without UTF-8-encoding it; decrypt input is length-checked inside
    // b64ToBuf before atob (Base64 inflates ~33%, so a raw-text cap at the
    // plaintext limit would reject payloads this tool itself produced).
    if (mode === 'encrypt' && input.length > AES_MAX_PLAIN_BYTES) {
      failOut();
      status.appendChild(makeBadge('err', 'Input too large'));
      status.appendChild(document.createTextNode(' Input exceeds 1 MB (UTF-8) — split it and try again.'));
      return;
    }
    if (mode === 'encrypt' && new TextEncoder().encode(input).length > AES_MAX_PLAIN_BYTES) {
      // Measure UTF-8 bytes (not UTF-16 chars): emoji input is ~4x larger.
      failOut();
      status.appendChild(makeBadge('err', 'Input too large'));
      status.appendChild(document.createTextNode(' Input exceeds 1 MB (UTF-8) — split it and try again.'));
      return;
    }
    if (pass.length > 1024) {
      failOut();
      status.appendChild(makeBadge('err', 'Passphrase too long'));
      status.appendChild(document.createTextNode(' Passphrase is limited to 1024 characters.'));
      return;
    }

    const runId = ++aesRunSeq;
    aesGoBtn.disabled = true;
    aesLastSnapshot = null;
    setAesStale(false);
    setAesBusy(true);
    // Keep the 'empty' marker (and its copy guard) until fresh output lands:
    // PBKDF2 runs ~seconds, and a stale ciphertext must never be copyable
    // as current while the spinner runs.
    out.classList.add('empty');
    clearChildren(status);
    status.appendChild(makeSpinner('Deriving key (PBKDF2-SHA-256)…'));

    try {
      if (typeof crypto === 'undefined' || !crypto.getRandomValues || !crypto.subtle) {
        throw new Error('Web Crypto API is unavailable in this browser/context — use a secure context (HTTPS or localhost).');
      }
      if (mode === 'encrypt') {
        const salt = crypto.getRandomValues(new Uint8Array(AES_SALT_LEN));
        const iv = crypto.getRandomValues(new Uint8Array(AES_IV_LEN));
        const inputBytes = new TextEncoder().encode(input);
        let combined = await runAesWorkerTask(
          { mode: 'encrypt', pass, salt, iv, iterations: AES_DEFAULT_ITERATIONS, inputBuffer: inputBytes.buffer },
          [inputBytes.buffer],
          (phase) => {
            if (phase === 'encrypting') {
              clearChildren(status);
              status.appendChild(makeSpinner('Encrypting…'));
            }
          },
          runId
        );
        if (runId !== aesRunSeq) return;
        if (!combined) {
          const key = await deriveAesKey(pass, salt, AES_DEFAULT_ITERATIONS);
          if (runId !== aesRunSeq) return;
          clearChildren(status);
          status.appendChild(makeSpinner('Encrypting…'));
          const ct = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv, tagLength: AES_TAG_LEN * 8 },
            key,
            new TextEncoder().encode(input)
          );
          if (runId !== aesRunSeq) return;
          combined = buildV1Payload(salt, iv, new Uint8Array(ct), AES_DEFAULT_ITERATIONS);
        }
        out.textContent = bufToB64(combined);
        out.classList.remove('empty');
        clearChildren(status);
        status.appendChild(makeBadge('ok', 'Encrypted · AES-256-GCM · v1'));
        status.appendChild(document.createTextNode(' Encrypted with AES-256-GCM. Salt and IV shown below.'));
        appendPassWarning(status);
        renderAesMeta(salt, iv, `NAL1 · PBKDF2-SHA-256 ${AES_DEFAULT_ITERATIONS.toLocaleString('en-US')}×`);
        aesLastSnapshot = { mode, pass, input };
        setAesStale(false);
        focusResult(out);
      } else {
        let rawBytes;
        try {
          rawBytes = b64ToBuf(input);
        } catch (e) {
          if (e && /too large/i.test(e.message || '')) throw e;
          throw new Error('Invalid Base64 ciphertext — check the pasted payload.');
        }
        if (rawBytes.length > AES_MAX_CIPHER_BYTES) {
          throw new Error('Decoded payload exceeds the 1 MB plaintext limit — split it and try again.');
        }
        let parsed = null;
        let parseError = null;
        try {
          parsed = parseAesPayload(rawBytes);
        } catch (e) {
          parseError = e;
        }
        // Same rebuild problem as the passphrase warning: this note must be
        // re-created for the derivation phase AND for the success message,
        // otherwise the success clearChildren hides it completely.
        const appendKdfNote = (parent, p) => {
          if (p.iterations > AES_DEFAULT_ITERATIONS) {
            parent.appendChild(makeBadge('warn', 'High iteration count'));
            parent.appendChild(document.createTextNode(` Payload uses ${p.iterations.toLocaleString('en-US')}× PBKDF2 — key derivation may take several seconds.`));
          } else if (p.iterations < AES_DEFAULT_ITERATIONS) {
            parent.appendChild(makeBadge('warn', 'Weak key derivation'));
            parent.appendChild(document.createTextNode(` Payload uses only ${p.iterations.toLocaleString('en-US')}× PBKDF2 (below the ${AES_DEFAULT_ITERATIONS.toLocaleString('en-US')}× default) — brute-force resistance is reduced.`));
          }
        };
        // One decrypt attempt (worker first, main-thread fallback). Resolves
        // null only when the run was superseded mid-attempt; GCM failures
        // reject so the caller can apply the legacy-retry policy below.
        const tryDecrypt = async (p, normalizePass = true) => {
          const ctCopy = new Uint8Array(p.ct);
          let ptLocal = await runAesWorkerTask(
            { mode: 'decrypt', pass, passNormalize: normalizePass, salt: p.salt, iv: p.iv, iterations: p.iterations, ctBuffer: ctCopy.buffer },
            [ctCopy.buffer],
            (phase) => {
              if (phase === 'decrypting') {
                clearChildren(status);
                status.appendChild(makeSpinner('Decrypting…'));
              }
            },
            runId
          );
          if (runId !== aesRunSeq) return null;
          if (!ptLocal) {
            const key = await deriveAesKey(pass, p.salt, p.iterations, { normalize: normalizePass });
            if (runId !== aesRunSeq) return null;
            clearChildren(status);
            status.appendChild(makeSpinner('Decrypting…'));
            const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: p.iv, tagLength: AES_TAG_LEN * 8 }, key, p.ct);
            ptLocal = new Uint8Array(buf);
          }
          return ptLocal;
        };
        // Decrypt attempts, in order. Two independent legacy ambiguities can
        // each require a retry after GCM failure:
        //  1. Layout: a genuine legacy payload whose salt starts with "NAL1"
        //     + in-range iteration bytes is misread as v1 (or rejected as a
        //     bogus v1 header) — retry with the legacy layout. Legacy floor
        //     is 44 B (no header), so a 44-51 B legacy payload rejected as
        //     too-short v1 must still be allowed the retry.
        //  2. Passphrase form: payloads encrypted before NFC normalization
        //     with a decomposed passphrase used the raw bytes — retry with
        //     the unnormalized passphrase (only when it differs from NFC).
        // A wrong passphrase pays the extra derivations — the only cost.
        const passNeedsNormRetry = pass.normalize('NFC') !== pass;
        const attempts = [];
        if (parsed) {
          attempts.push({ p: parsed, normalize: true, label: ' Deriving key…' });
          if (passNeedsNormRetry) {
            attempts.push({ p: parsed, normalize: false, label: ' Deriving key (legacy passphrase form retry)…' });
          }
        }
        const mayRetryLegacy = (parsed && parsed.version === 'v1') ||
          (parseError && rawBytes.length >= AES_SALT_LEN + AES_IV_LEN + AES_TAG_LEN);
        if (mayRetryLegacy) {
          let legacy = null;
          try { legacy = parseLegacyPayload(rawBytes); } catch { legacy = null; }
          if (legacy) {
            attempts.push({ p: legacy, normalize: true, label: ' Deriving key (legacy format retry)…' });
            if (passNeedsNormRetry) {
              attempts.push({ p: legacy, normalize: false, label: ' Deriving key (legacy format + passphrase form retry)…' });
            }
          }
        }
        if (!attempts.length) throw parseError;
        let active = null;
        let pt = null;
        let usedLegacyPassForm = false;
        for (const attempt of attempts) {
          clearChildren(status);
          appendKdfNote(status, attempt.p);
          status.appendChild(makeSpinner(attempt.label));
          try {
            pt = await tryDecrypt(attempt.p, attempt.normalize);
          } catch {
            if (runId !== aesRunSeq) return;
            pt = null;
            continue;
          }
          if (runId !== aesRunSeq) return;
          if (pt) {
            active = attempt.p;
            usedLegacyPassForm = !attempt.normalize;
            break;
          }
        }
        if (!pt) {
          // Parse errors with no viable attempt keep their specific message
          // (handled above); GCM failures get the uniform friendly text
          // (no oracle detail about which attempt came closest).
          throw new Error('Decryption failed: wrong passphrase or corrupted ciphertext.');
        }
        if (runId !== aesRunSeq) return;
        // AES-GCM here encrypts UTF-8 text only — binary payloads are out of scope for this tool.
        try {
          out.textContent = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(pt);
          out.classList.remove('empty');
        } catch {
          throw new Error('Decryption produced non-UTF-8 bytes — this tool only supports UTF-8 text payloads.');
        }
        clearChildren(status);
        status.appendChild(makeBadge('ok', 'Decrypted'));
        status.appendChild(document.createTextNode(` Decrypted and verified · format ${active.version} · PBKDF2 ${active.iterations.toLocaleString('en-US')}×.`));
        appendKdfNote(status, active);
        if (usedLegacyPassForm) {
          status.appendChild(document.createTextNode(' '));
          status.appendChild(makeBadge('warn', 'Legacy passphrase form'));
          status.appendChild(document.createTextNode(' This payload was encrypted before passphrase NFC normalization — re-encrypt it so the same passphrase opens it on every keyboard/OS.'));
        }
        renderAesMeta(active.salt, active.iv, active.version === 'v1' ? `NAL1 · PBKDF2-SHA-256 ${active.iterations.toLocaleString('en-US')}×` : `Legacy · PBKDF2-SHA-256 ${AES_DEFAULT_ITERATIONS.toLocaleString('en-US')}×`);
        aesLastSnapshot = { mode, pass, input };
        setAesStale(false);
        focusResult(out);
      }
    } catch (e) {
      if (runId !== aesRunSeq) return;
      out.textContent = '';
      out.classList.add('empty');
      out.classList.remove('is-stale');
      aesLastSnapshot = null;
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Error'));
      status.appendChild(document.createTextNode(' ' + e.message));
    } finally {
      if (runId === aesRunSeq) {
        aesGoBtn.disabled = false;
        setAesBusy(false);
        setAesStale(false);
        // syncAesActions owns the final Copy state: a successfully decrypted
        // EMPTY plaintext has no 'empty' class but also no copyable text —
        // the direct class-based assignment here used to re-enable Copy.
        syncAesActions();
      }
    }
  });

  // Switching modes invalidates any previous output — clear it (keeping the
  // input, so encrypt -> switch -> Run is still one smooth flow) so a stale
  // ciphertext can never be mistaken for, or copied as, the other mode's result
  if ($('aesMode')) {
    $('aesMode').addEventListener('change', () => {
      invalidateAesRun();
      aesLastSnapshot = null;
      const o = $('aesOutput');
      const st = $('aesStatus');
      if (o) { o.textContent = 'Output will appear here.'; o.classList.add('empty'); o.classList.remove('is-stale'); }
      if (st) clearChildren(st);
      clearAesMeta();
      setAesStale(false);
    });
  }

  if ($('aesClear')) {
    $('aesClear').addEventListener('click', () => {
      const inEl = $('aesInput');
      const outEl = $('aesOutput');
      if (!inEl || !outEl) return;
      const wasBusy = !!aesGoBtn.disabled;
      const snapshot = {
        mode: $('aesMode') ? $('aesMode').value : 'encrypt',
        input: inEl.value,
        pass: $('aesPass') ? $('aesPass').value : '',
        out: outEl.textContent,
        outClass: outEl.className,
        status: $('aesStatus') ? $('aesStatus').innerHTML : '',
        metaData: lastAesMeta,
        wasEmpty: outEl.classList.contains('empty'),
        lastSnapshot: aesLastSnapshot ? { ...aesLastSnapshot } : null,
      };
      invalidateAesRun();
      aesLastSnapshot = null;
      inEl.value = '';
      inEl.dispatchEvent(new Event('input', { bubbles: true }));
      outEl.textContent = 'Output will appear here.';
      outEl.classList.add('empty');
      outEl.classList.remove('is-stale');
      // Clear is a privacy boundary too: never leave the passphrase behind
      // for the next user of this tab (hash/jwt clear their secrets the same way).
      const passEl = $('aesPass');
      if (passEl) passEl.value = '';
      const stEl = $('aesStatus');
      if (stEl) clearChildren(stEl);
      clearAesMeta();
      setAesStale(false);
      if (snapshot.input || snapshot.pass || !snapshot.wasEmpty || snapshot.metaData) {
        showUndo('AES fields cleared', () => {
          const modeEl = $('aesMode');
          if (modeEl && modeEl.value !== snapshot.mode) {
            modeEl.value = snapshot.mode;
            modeEl.dispatchEvent(new Event('change', { bubbles: true }));
          }
          inEl.value = snapshot.input;
          if ($('aesPass')) $('aesPass').value = snapshot.pass;
          if (wasBusy) {
            // Never restore a spinner from a run that is no longer active.
            outEl.textContent = 'Output will appear here.';
            outEl.className = 'output empty';
            outEl.setAttribute('aria-busy', 'false');
            if ($('aesStatus')) clearChildren($('aesStatus'));
            clearAesMeta();
            aesLastSnapshot = null;
            setAesStale(false);
          } else {
            outEl.textContent = snapshot.out;
            outEl.className = snapshot.outClass || 'output';
            if ($('aesStatus')) $('aesStatus').innerHTML = snapshot.status;
            if (snapshot.metaData) {
              renderAesMeta(snapshot.metaData.salt, snapshot.metaData.iv, snapshot.metaData.label);
            } else {
              clearAesMeta();
            }
            aesLastSnapshot = snapshot.wasEmpty ? null : snapshot.lastSnapshot;
          }
          setAesBusy(false);
          inEl.dispatchEvent(new Event('input', { bubbles: true }));
          inEl.focus();
        });
      }
      inEl.focus();
    });
  }

  if (aesCancelBtn) {
    aesCancelBtn.addEventListener('click', () => {
      cancelAesRun('Cancelled by user. Adjust the inputs and run again.');
      $('aesInput')?.focus();
    });
  }

  // Editing either field changes the operation's input. Cancel an active run
  // instead of letting it finish against the previous snapshot.
  for (const id of ['aesInput', 'aesPass']) {
    const el = $(id);
    if (el) el.addEventListener('input', () => {
      cancelAesRun('Input or passphrase changed — run the operation again.');
      syncAesStale();
      syncAesActions();
    });
  }

  onCtrlEnter($('aesInput'), () => { if (!aesGoBtn.disabled) aesGoBtn.click(); });
  onCtrlEnter($('aesPass'), () => { if (!aesGoBtn.disabled) aesGoBtn.click(); });
  syncAesActions();

  if ($('aesCopy')) {
    $('aesCopy').addEventListener('click', async () => {
      const outEl = $('aesOutput');
      if (!outEl) return;
      const t = outEl.textContent;
      if (!t || t === 'Output will appear here.' || outEl.classList.contains('empty')) {
        toast('Nothing to copy — encrypt or decrypt first');
        return;
      }
      toast(await copyText(t) ? 'Copied!' : 'Copy failed');
    });
  }

  if ($('aesSample')) {
    $('aesSample').addEventListener('click', () => {
      const inputEl = $('aesInput');
      const passEl = $('aesPass');
      if (!inputEl || !passEl) return;
      // Load only: preserve the current Encrypt/Decrypt mode and wait for the
      // user to press Execute Operation.
      inputEl.value = 'Hello from NaaB Tools 👋';
      passEl.value = 'demo-passphrase-123';
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      passEl.dispatchEvent(new Event('input', { bubbles: true }));
      const o = $('aesOutput');
      if (o) { o.textContent = 'Output will appear here.'; o.classList.add('empty'); o.classList.remove('is-stale'); }
      clearChildren($('aesStatus'));
      clearAesMeta();
      aesLastSnapshot = null;
      setAesStale(false);
      inputEl.focus();
      toast('Example loaded — click Execute Operation');
    });
  }

  // Passphrase eye toggle
  const aesPassInput = $('aesPass');
  const aesPassToggleBtn = $('aesPassToggle');
  const eyeSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOffSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

  if (aesPassToggleBtn && aesPassInput) {
    aesPassToggleBtn.addEventListener('click', () => {
      const show = aesPassInput.type === 'password';
      aesPassInput.type = show ? 'text' : 'password';
      aesPassToggleBtn.setAttribute('aria-pressed', String(show));
      aesPassToggleBtn.setAttribute('aria-label', show ? 'Hide passphrase' : 'Show passphrase');
      aesPassToggleBtn.innerHTML = show ? eyeOffSvg : eyeSvg;
    });
  }

  // CapsLock warning: a wrong-case passphrase silently fails GCM auth, so
  // surface the keyboard state while typing (progressive enhancement only).
  try {
    if (aesPassInput && typeof KeyboardEvent !== 'undefined' && !document.getElementById('aesCapsHint')) {
      const capsHint = document.createElement('div');
      capsHint.className = 'field-hint is-hidden';
      capsHint.id = 'aesCapsHint';
      capsHint.setAttribute('aria-live', 'polite');
      capsHint.textContent = 'CapsLock is on — passphrases are case-sensitive.';
      (aesPassInput.closest('.pw-field') || aesPassInput).insertAdjacentElement('afterend', capsHint);
      const syncCaps = (e) => {
        let on = false;
        try { on = !!(e && typeof e.getModifierState === 'function' && e.getModifierState('CapsLock')); } catch { /* ignore */ }
        capsHint.classList.toggle('is-hidden', !on);
      };
      aesPassInput.addEventListener('keydown', syncCaps);
      aesPassInput.addEventListener('keyup', syncCaps);
      aesPassInput.addEventListener('blur', () => capsHint.classList.add('is-hidden'));
    }
  } catch { /* caps hint is best-effort */ }

  attachFileDrop($('aesInput'));
}
