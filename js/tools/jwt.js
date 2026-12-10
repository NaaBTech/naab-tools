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
 * NaaB Tools — JWT Debugger Tool Module
 * Decodes header and payload, analyzes standard registered claims, calculates live countdown,
 * and detects algorithmic security vulnerabilities (e.g. alg:none, key confusion).
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeMuted, makeSpinner, b64urlDecode, b64urlToBytes, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';

export const SUPPORTED_JWT_ALGORITHMS = Object.freeze({
  HS256: { type: 'HMAC', hash: 'SHA-256' },
  HS384: { type: 'HMAC', hash: 'SHA-384' },
  HS512: { type: 'HMAC', hash: 'SHA-512' },
  RS256: { type: 'RSA', name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
  RS384: { type: 'RSA', name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' },
  RS512: { type: 'RSA', name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
  PS256: { type: 'RSA', name: 'RSA-PSS', hash: 'SHA-256', saltLength: 32 },
  PS384: { type: 'RSA', name: 'RSA-PSS', hash: 'SHA-384', saltLength: 48 },
  PS512: { type: 'RSA', name: 'RSA-PSS', hash: 'SHA-512', saltLength: 64 },
  ES256: { type: 'ECDSA', hash: 'SHA-256', namedCurve: 'P-256', coordBytes: 32 },
  ES384: { type: 'ECDSA', hash: 'SHA-384', namedCurve: 'P-384', coordBytes: 48 },
  ES512: { type: 'ECDSA', hash: 'SHA-512', namedCurve: 'P-521', coordBytes: 66 }
});

const SUPPORTED_ALG_LIST = Object.keys(SUPPORTED_JWT_ALGORITHMS).join(', ');

async function importAsymmetricVerifyKey(secretOrKey, spec, normalizedAlg) {
  const trimmed = String(secretOrKey).trim();
  const importAlg = spec.type === 'ECDSA'
    ? { name: 'ECDSA', namedCurve: spec.namedCurve }
    : { name: spec.name, hash: spec.hash };
  const label = spec.type === 'ECDSA' ? `ECDSA (${spec.namedCurve})` : 'RSA';

  if (trimmed.startsWith('{')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(`Invalid JWK public key for ${normalizedAlg}: could not parse JSON.`);
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.keys)) {
      if (parsed.keys.length !== 1) {
        throw new Error('JWK Set must contain exactly 1 key for single-token verification — paste the matching JWK object.');
      }
      parsed = parsed.keys[0];
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid JWK public key for ${normalizedAlg}: expected a JSON object.`);
    }
    if (Array.isArray(parsed.key_ops) && !parsed.key_ops.includes('verify')) {
      throw new Error(`JWK key_ops [${parsed.key_ops.join(', ')}] does not permit "verify".`);
    }
    if (parsed.alg && String(parsed.alg).toUpperCase().trim() !== normalizedAlg) {
      throw new Error(`JWK alg "${parsed.alg}" does not match token algorithm ${normalizedAlg}.`);
    }
    const kty = String(parsed.kty || '').toUpperCase();
    let publicJwk;
    if (spec.type === 'RSA') {
      if (kty !== 'RSA' || typeof parsed.n !== 'string' || !parsed.n || typeof parsed.e !== 'string' || !parsed.e) {
        throw new Error(`${normalizedAlg} requires an RSA JWK with "kty": "RSA", "n", and "e".`);
      }
      publicJwk = { kty: 'RSA', n: parsed.n, e: parsed.e, ext: true };
    } else {
      if (kty !== 'EC' || typeof parsed.x !== 'string' || !parsed.x || typeof parsed.y !== 'string' || !parsed.y) {
        throw new Error(`${normalizedAlg} requires an EC JWK with "kty": "EC", "crv": "${spec.namedCurve}", "x", and "y".`);
      }
      if (parsed.crv !== spec.namedCurve) {
        throw new Error(`EC JWK curve "${parsed.crv || 'missing'}" does not match ${normalizedAlg} (expected ${spec.namedCurve}).`);
      }
      publicJwk = { kty: 'EC', crv: spec.namedCurve, x: parsed.x, y: parsed.y, ext: true };
    }
    try {
      return await crypto.subtle.importKey('jwk', publicJwk, importAlg, false, ['verify']);
    } catch (importErr) {
      throw new Error(`Failed to import ${label} JWK for ${normalizedAlg}. (${importErr.message})`);
    }
  }

  if (/-----BEGIN\s+[A-Z\s]*PRIVATE KEY-----/i.test(trimmed)) {
    throw new Error(`Public key required for signature verification — paste a public SPKI PEM (-----BEGIN PUBLIC KEY-----) or JWK instead of a private key.`);
  }

  const cleanKey = trimmed.replace(/-----[^\n]+-----/g, '').replace(/\s+/g, '');
  if (!cleanKey) {
    throw new Error(`${normalizedAlg} verification requires a ${label} public key in SPKI PEM (-----BEGIN PUBLIC KEY-----) or JWK JSON format.`);
  }

  let binaryDer;
  try {
    binaryDer = atob(cleanKey);
  } catch {
    throw new Error(`Invalid ${label} Public Key: Key data is not valid Base64/PEM or JWK JSON.`);
  }

  const keyBytes = new Uint8Array(binaryDer.length);
  for (let i = 0; i < binaryDer.length; i++) {
    keyBytes[i] = binaryDer.charCodeAt(i);
  }

  try {
    return await crypto.subtle.importKey('spki', keyBytes.buffer, importAlg, false, ['verify']);
  } catch (importErr) {
    throw new Error(`Failed to import ${label} Public Key for ${normalizedAlg}: Ensure the key is a valid SPKI SubjectPublicKeyInfo PEM or JWK. (${importErr.message})`);
  }
}

export async function verifyJwtSignature(token, secretOrKey, alg) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto is unavailable — use HTTPS or localhost (secure context) to verify signatures.');
  }
  // Only a truly empty secret is "missing": a whitespace-only secret is a
  // legitimate (if weak) HMAC key, and the UI preserves secret spaces
  // byte-for-byte — rejecting '   ' here made such tokens unverifiable.
  if (typeof secretOrKey !== 'string' || secretOrKey.length === 0) {
    throw new Error('A secret/key string is required to verify the signature.');
  }
  if (secretOrKey.length > 20000) {
    throw new Error('Secret/key too long (max 20000 chars) — paste a smaller key.');
  }
  // Pasted tokens often carry wrapping whitespace/newlines: strip them so
  // the signing input is byte-exact (decode path is equally liberal).
  const parts = String(token || '').replace(/\s+/g, '').split('.');
  if (parts.length !== 3) {
    throw new Error('JWT must have 3 parts (header.payload.signature) to verify signature');
  }

  const normalizedAlg = String(alg || '').toUpperCase().trim();
  const spec = SUPPORTED_JWT_ALGORITHMS[normalizedAlg];
  if (!spec) {
    throw new Error(`Unsupported or unrecognized algorithm "${alg}". Supported: ${SUPPORTED_ALG_LIST}.`);
  }

  const signingInput = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  const signatureBytes = b64urlToBytes(parts[2]);

  if (spec.type === 'HMAC') {
    // Prevent Algorithm Confusion: user supplies an asymmetric PEM or JWK public key for a symmetric HMAC algorithm.
    // Also catches raw base64 SPKI/DER keys (no PEM armor) that would otherwise bypass the PEM check.
    if (typeof secretOrKey === 'string') {
      const trimmed = secretOrKey.trim();
      if (/-----BEGIN\s+([A-Z\s]+)KEY/i.test(trimmed)) {
        throw new Error(`Algorithm Confusion Protection: Token specifies symmetric HMAC (${normalizedAlg}), but the provided key appears to be a PEM key. Symmetric verification with a public key is a known security vulnerability.`);
      }
      if (trimmed.startsWith('{')) {
        try {
          const maybeJwk = JSON.parse(trimmed);
          const kty = maybeJwk && typeof maybeJwk === 'object' ? String(maybeJwk.kty || '').toUpperCase() : '';
          if (kty && kty !== 'OCT') {
            throw new Error(`Algorithm Confusion Protection: Token specifies symmetric HMAC (${normalizedAlg}), but the provided key is an asymmetric "${maybeJwk.kty}" JWK. Symmetric verification with a public key is a known security vulnerability.`);
          }
        } catch (e) {
          if (e && /Algorithm Confusion Protection/.test(e.message)) throw e;
        }
      }
      // Heuristic (tight): only flag long base64 blobs that actually decode
      // to ASN.1 DER (first byte 0x30 SEQUENCE). A 200-char alphanumeric
      // password no longer trips this — only pasted SPKI/DER public keys do.
      // Threshold 300 chars (~225 bytes) catches RSA-2048 SPKI (~294B/392 chars)
      // and larger; whitespace is stripped first so wrapped PEM bodies cannot bypass.
      const b64chars = trimmed.replace(/\s+/g, '');
      if (b64chars.length >= 300 && /^[A-Za-z0-9+/=_-]+$/.test(b64chars)) {
        try {
          const probe = b64chars.replace(/-/g, '+').replace(/_/g, '/');
          let padded = probe.replace(/=+$/, '');
          while (padded.length % 4) padded += '=';
          const bin = atob(padded);
          if (bin.length > 50 && bin.charCodeAt(0) === 0x30) {
            throw new Error(`Algorithm Confusion Protection: The HMAC secret looks like a base64-encoded public key (${b64chars.length} chars, ASN.1 DER header). HMAC verification needs the raw shared secret, not an asymmetric public key.`);
          }
        } catch (e) {
          if (e && /Algorithm Confusion Protection/.test(e.message)) throw e;
          // Not decodable DER — treat as a normal (long) password, not a key.
        }
      }
    }

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secretOrKey),
      { name: 'HMAC', hash: spec.hash },
      false,
      ['verify']
    );

    return await crypto.subtle.verify('HMAC', cryptoKey, signatureBytes, signingInput);
  } else if (spec.type === 'RSA') {
    const cryptoKey = await importAsymmetricVerifyKey(secretOrKey, spec, normalizedAlg);
    const verifyAlg = spec.name === 'RSA-PSS'
      ? { name: 'RSA-PSS', saltLength: spec.saltLength }
      : 'RSASSA-PKCS1-v1_5';
    return await crypto.subtle.verify(verifyAlg, cryptoKey, signatureBytes, signingInput);
  } else if (spec.type === 'ECDSA') {
    const cryptoKey = await importAsymmetricVerifyKey(secretOrKey, spec, normalizedAlg);
    // JWS ES256/ES384/ES512 uses fixed-width IEEE P1363 (r || s) signatures.
    if (signatureBytes.length !== spec.coordBytes * 2) return false;
    return await crypto.subtle.verify({ name: 'ECDSA', hash: spec.hash }, cryptoKey, signatureBytes, signingInput);
  }
}

// JS Dates only span ±8.64e12 seconds — refuse out-of-range claims instead of
// showing a wrapped/absurd date (e.g. exp:99999999999 -> year 5138).
const JWT_TS_MAX = 8640000000000;
export function tsToUtc(ts) {
  const n = typeof ts === 'number' ? ts : (typeof ts === 'string' && /^-?\d+(\.\d+)?$/.test(ts.trim()) ? Number(ts.trim()) : NaN);
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n) > JWT_TS_MAX) return null;
  const d = new Date(n * 1000);
  if (isNaN(d.getTime())) return null;
  return d.toUTCString();
}

export function tsToMs(ts) {
  const n = typeof ts === 'number' ? ts : (typeof ts === 'string' && /^-?\d+(\.\d+)?$/.test(ts.trim()) ? Number(ts.trim()) : NaN);
  return Number.isFinite(n) ? n * 1000 : NaN;
}

export function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return 'an unknown amount of time';
  const abs = Math.abs(ms);
  const s = Math.floor(abs / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d >= 730) return `${(d / 365.25).toFixed(1)}y ${d % 365}d ${h}h`;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}

function isPlainJsonObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function initJwtTool() {
  if (window.__naab_jwt_inited) return;
  window.__naab_jwt_inited = true;
  const jwtDecodeBtn = $('jwtDecodeBtn');
  if (!jwtDecodeBtn) return;

  let jwtTimer = null;
  let jwtCountdownUpdate = null;
  // Signature verification is async. Decode/Clear or editing the token
  // invalidates in-flight verification so a late result cannot reappear
  // beside a different (or cleared) token.
  let jwtVerifySeq = 0;
  let jwtLastToken = null;
  const jwtStaleEl = $('jwtStale');
  const jwtVerifyCancelBtn = $('jwtVerifyCancel');
  const jwtCopyHeaderBtn = $('jwtCopyHeader');
  const jwtCopyPayloadBtn = $('jwtCopyPayload');
  const jwtCopySigBtn = $('jwtCopySig');
  const jwtClearBtn = $('jwtClear');
  function syncJwtActions() {
    const stale = !!jwtStaleEl && !jwtStaleEl.classList.contains('is-hidden');
    const token = ($('jwtInput')?.value || '').trim();
    const secret = ($('jwtSecretKey')?.value || '').trim();
    const header = $('jwtHeader')?.textContent || '—';
    if (jwtClearBtn) jwtClearBtn.disabled = !token && !secret && header === '—';
    if (jwtCopyHeaderBtn) jwtCopyHeaderBtn.disabled = stale || !isCopyableJwt(header);
    if (jwtCopyPayloadBtn) jwtCopyPayloadBtn.disabled = stale || !isCopyableJwt($('jwtPayload')?.textContent || '—');
    if (jwtCopySigBtn) jwtCopySigBtn.disabled = stale || !isCopyableJwt($('jwtSig')?.textContent || '—');
  }
  function setJwtStale(stale) {
    if (jwtStaleEl) jwtStaleEl.classList.toggle('is-hidden', !stale);
    syncJwtActions();
  }
  function syncJwtStale() {
    if (!jwtLastToken) { setJwtStale(false); return; }
    const token = ($('jwtInput')?.value || '').replace(/\s+/g, '');
    setJwtStale(token !== jwtLastToken);
  }
  function jwtClearTimer() {
    if (jwtTimer) {
      clearInterval(jwtTimer);
      jwtTimer = null;
    }
  }
  // Full stop: clears the interval AND drops the retained update callback.
  // Used when the countdown's DOM is discarded (new decode / Clear) so a
  // later tab hidden->visible cycle cannot resurrect a zombie interval on a
  // detached node. Background-tab pausing keeps using jwtClearTimer() so the
  // live countdown can resume.
  function jwtStopTimer() {
    jwtClearTimer();
    jwtCountdownUpdate = null;
  }
  function jwtStartTimer(updateFn) {
    jwtClearTimer();
    jwtCountdownUpdate = typeof updateFn === 'function' ? updateFn : null;
    if (jwtCountdownUpdate) jwtTimer = setInterval(jwtCountdownUpdate, 1000);
  }
  // Pause the expiry countdown in background tabs / on page hide, resume on visible
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      jwtClearTimer();
    } else if (jwtCountdownUpdate && !jwtTimer) {
      jwtCountdownUpdate();
      jwtTimer = setInterval(jwtCountdownUpdate, 1000);
    }
  });
  window.addEventListener('pagehide', jwtClearTimer);
  // Restart a live countdown after bfcache restore: pagehide stops the
  // interval and the init guard blocks re-init, so Back-navigation would
  // otherwise freeze the countdown. Dropped timers (decode/Clear) stay
  // dropped because jwtStopTimer nulls the callback.
  window.addEventListener('pageshow', () => {
    try {
      if (!document.hidden && jwtCountdownUpdate && !jwtTimer) {
        jwtCountdownUpdate();
        jwtTimer = setInterval(jwtCountdownUpdate, 1000);
      }
    } catch { /* timer restart is best-effort */ }
  });

  function prettyJson(obj) {
    return JSON.stringify(obj, null, 2);
  }

  function makeMetaRow(label, text) {
    const row = document.createElement('div');
    row.className = 'meta-row';
    const lab = document.createElement('span');
    lab.className = 'meta-label';
    lab.textContent = label;
    const val = document.createElement('span');
    val.className = 'meta-val';
    val.textContent = text;
    row.appendChild(lab);
    row.appendChild(val);
    return row;
  }

  function makeMetaRowNodes(label, ...nodes) {
    const row = document.createElement('div');
    row.className = 'meta-row';
    const lab = document.createElement('span');
    lab.className = 'meta-label';
    lab.textContent = label;
    const val = document.createElement('span');
    val.className = 'meta-val';
    for (const n of nodes) {
      if (n) val.appendChild(n);
    }
    row.appendChild(lab);
    row.appendChild(val);
    return row;
  }

  function jwtResetMeta() {
    const hc = $('jwtHeaderClaims');
    const tc = $('jwtTokenClaims');
    const aw = $('jwtAlgWarning');
    const vs = $('jwtVerifyStatus');
    clearChildren(hc);
    clearChildren(tc);
    clearChildren(aw);
    if (vs) clearChildren(vs);
    if (hc) hc.appendChild(makeMuted('Header claims appear here after decoding.'));
    if (tc) tc.appendChild(makeMuted('Issued At, Not Before, and Expiry appear here after decoding.'));
    if (aw) aw.appendChild(makeMuted('Algorithm warnings appear here after decoding.'));
  }

  function runJwtDecode({ skipFocus = false } = {}) {
    const inputEl = $('jwtInput');
    const status = $('jwtStatus');
    const hEl = $('jwtHeader');
    const pEl = $('jwtPayload');
    const sEl = $('jwtSig');
    if (!inputEl || !status || !hEl || !pEl || !sEl) return;
    jwtVerifySeq++;
    if (jwtVerifyBtn) jwtVerifyBtn.disabled = false;
    if (jwtVerifyCancelBtn) jwtVerifyCancelBtn.classList.add('is-hidden');
    if (jwtVerifyStatus) {
      clearChildren(jwtVerifyStatus);
      jwtVerifyStatus.setAttribute('aria-busy', 'false');
    }
    // Pasted tokens often wrap with newlines/spaces: strip ALL whitespace so
    // decode matches the verify path (which already strips it).
    const token = inputEl.value.replace(/\s+/g, '');
    hEl.textContent = '—';
    pEl.textContent = '—';
    sEl.textContent = '—';
    clearChildren(status);
    jwtResetMeta();
    jwtStopTimer();

    jwtLastToken = null;
    setJwtStale(false);
    if (!token) {
      status.appendChild(makeBadge('warn', 'Enter a JWT'));
      status.appendChild(document.createTextNode(' Paste a JWT above and click Decode Token.'));
      return;
    }

    // DoS guard: a multi-MB "JWT" would freeze b64-decode + JSON.parse + DOM.
    if (token.length > 100 * 1024) {
      status.appendChild(makeBadge('err', 'Token too large'));
      status.appendChild(document.createTextNode(' JWT exceeds 102,400 characters (100 KiB) — paste a smaller token.'));
      return;
    }

    const parts = token.split('.');
    if (parts.length !== 2 && parts.length !== 3) {
      status.appendChild(makeBadge('err', 'Invalid JWT'));
      status.appendChild(document.createTextNode(` Expected 3 parts separated by "." (got ${parts.length}) — the token is malformed.`));
      return;
    }

    let header = null;
    let payload = null;
    let headerOk = false;
    let payloadOk = false;

    try {
      header = JSON.parse(b64urlDecode(parts[0]));
      headerOk = true;
      $('jwtHeader').textContent = prettyJson(header);
    } catch {
      $('jwtHeader').textContent = 'Could not decode header (invalid Base64URL/JSON)';
    }

    try {
      payload = JSON.parse(b64urlDecode(parts[1]));
      payloadOk = true;
      $('jwtPayload').textContent = prettyJson(payload);
    } catch {
      $('jwtPayload').textContent = 'Could not decode payload (invalid Base64URL/JSON)';
    }

    $('jwtSig').textContent = parts[2] || '(no signature)';
    jwtLastToken = token;
    setJwtStale(false);

    if (parts.length === 2 || (parts.length === 3 && !parts[2])) {
      status.appendChild(makeBadge('warn', 'Missing signature'));
      status.appendChild(document.createTextNode(' Token signature is absent (unsecured) — anyone can forge this token.'));
    }

    const headerObj = headerOk && isPlainJsonObject(header) ? header : null;
    const payloadObj = payloadOk && isPlainJsonObject(payload) ? payload : null;

    if (headerObj) {
      const hc = $('jwtHeaderClaims');
      if (hc) {
        clearChildren(hc);
        hc.appendChild(makeMetaRow('Algorithm (alg)', String(headerObj.alg || '—').slice(0, 64)));
        hc.appendChild(makeMetaRow('Token Type (typ)', String(headerObj.typ || '—').slice(0, 64)));
        hc.appendChild(makeMetaRow('Key ID (kid)', headerObj.kid != null ? String(headerObj.kid).slice(0, 500) : '—'));
        if (headerObj.crit) {
          const critVals = Array.isArray(headerObj.crit) ? headerObj.crit.join(', ') : String(headerObj.crit);
          hc.appendChild(makeMetaRow('Critical (crit)', critVals.slice(0, 1000)));
        } else {
          hc.appendChild(makeMetaRow('Critical (crit)', '—'));
        }
      }

      // Security & Algorithm warnings
      const aw = $('jwtAlgWarning');
      if (aw) {
        clearChildren(aw);
        const rawAlg = headerObj.alg == null ? '' : String(headerObj.alg).trim();
        const algLower = rawAlg.toLowerCase();

        if (!rawAlg) {
          const warn = document.createElement('div');
          warn.className = 'jwt-none-warn';
          warn.textContent = 'Missing alg — token header has no "alg" field. A verifier cannot know how (or whether) to check the signature.';
          aw.appendChild(warn);
        } else if (algLower === 'none') {
          const warn = document.createElement('div');
          warn.className = 'jwt-none-warn';
          warn.textContent = 'Alg:none vulnerability — token specifies algorithm "none" and requires no cryptographic signature. Never accept unsigned tokens in production.';
          aw.appendChild(warn);
        } else if (SUPPORTED_JWT_ALGORITHMS[rawAlg.toUpperCase().trim()]) {
          // Supported algorithms first: HS256/384/512 are standard HMAC, not
          // "confusion risk" on their own — the confusion warning is for
          // unknown hs* variants that can't be verified here.
          if (algLower.startsWith('hs')) {
            aw.appendChild(makeBadge('ok', 'Algorithm ' + rawAlg));
            aw.appendChild(document.createTextNode(' Standard HMAC algorithm specified. Ensure backends never accept public keys as HMAC secrets.'));
          } else {
            aw.appendChild(makeBadge('ok', 'Algorithm ' + rawAlg));
            aw.appendChild(document.createTextNode(' Standard signature algorithm specified.'));
          }
        } else if (algLower.startsWith('hs')) {
          const warn = document.createElement('div');
          warn.className = 'badge warn';
          warn.textContent = 'Unsupported HMAC variant: this tool verifies HS256/HS384/HS512 only. Algorithm confusion risk — ensure backends never accept public keys as HMAC secrets.';
          aw.appendChild(warn);
        } else {
          const hint = /^(EdDSA|Ed25519|Ed448)$/i.test(rawAlg)
            ? ' EdDSA verification is not supported by this tool (decode-only).'
            : ' This tool can decode it, but signature verification is not supported.';
          aw.appendChild(makeBadge('warn', 'Unknown algorithm ' + (rawAlg || 'Unknown')));
          aw.appendChild(document.createTextNode(hint));
        }
        // kid is attacker-controlled metadata: values resembling filesystem
        // paths or shell metacharacters must never be trusted as key paths.
        if (headerObj.kid != null && /\.\.[\\/]|^[\\/]|[|;&$`'"\\]/.test(String(headerObj.kid))) {
          const warn = document.createElement('div');
          warn.className = 'jwt-none-warn';
          warn.textContent = 'Untrusted kid — this Key ID contains path or shell metacharacters (../, |, ;) and must never be used as a filesystem path or SQL fragment when resolving verification keys.';
          aw.appendChild(warn);
        }
      }
    } else if (headerOk) {
      const hc = $('jwtHeaderClaims');
      if (hc) { clearChildren(hc); hc.appendChild(makeMuted('Header is not a JSON object — no header claims to analyze.')); }
      const aw = $('jwtAlgWarning');
      if (aw) {
        clearChildren(aw);
        const warn = document.createElement('div');
        warn.className = 'jwt-none-warn';
        warn.textContent = 'Invalid header — JWT header must be a JSON object.';
        aw.appendChild(warn);
      }
    }

    if (payloadObj) {
      const tc = $('jwtTokenClaims');
      if (tc) {
        clearChildren(tc);

        // Registered claims: iss, sub, aud (truncated so a 90 KB string can't become a 90 KB DOM node)
        if (payloadObj.iss != null && String(payloadObj.iss) !== '') tc.appendChild(makeMetaRow('Issuer (iss)', String(payloadObj.iss).slice(0, 500)));
        if (payloadObj.sub != null && String(payloadObj.sub) !== '') tc.appendChild(makeMetaRow('Subject (sub)', String(payloadObj.sub).slice(0, 500)));
        if (payloadObj.aud != null) {
          const audVal = Array.isArray(payloadObj.aud) ? payloadObj.aud.join(', ') : String(payloadObj.aud);
          if (audVal !== '') tc.appendChild(makeMetaRow('Audience (aud)', audVal.slice(0, 1000)));
        }

        // Timing claims: iat (accept numeric strings too)
        if (payloadObj.iat != null && tsToUtc(payloadObj.iat) !== null) {
          const iatUtc = tsToUtc(payloadObj.iat);
          const iatMs = tsToMs(payloadObj.iat);
          const now = Date.now();
          const badge = makeBadge(now >= iatMs ? 'ok' : 'warn', now >= iatMs ? 'Valid' : 'Future');
          tc.appendChild(makeMetaRowNodes('Issued At (iat)', document.createTextNode(iatUtc + ' '), badge));
        } else if (payloadObj.iat != null) {
          tc.appendChild(makeMetaRowNodes('Issued At (iat)', document.createTextNode(String(payloadObj.iat).slice(0, 64) + ' '), makeBadge('err', 'Invalid')));
        } else {
          tc.appendChild(makeMetaRow('Issued At (iat)', '—'));
        }

        // Timing claims: nbf
        if (payloadObj.nbf != null && tsToUtc(payloadObj.nbf) !== null) {
          const nbfUtc = tsToUtc(payloadObj.nbf);
          const nbfMs = tsToMs(payloadObj.nbf);
          const now = Date.now();
          const badge = makeBadge(now >= nbfMs ? 'ok' : 'warn', now >= nbfMs ? 'Valid' : 'Future');
          tc.appendChild(makeMetaRowNodes('Not Before (nbf)', document.createTextNode(nbfUtc + ' '), badge));
        } else if (payloadObj.nbf != null) {
          tc.appendChild(makeMetaRowNodes('Not Before (nbf)', document.createTextNode(String(payloadObj.nbf).slice(0, 64) + ' '), makeBadge('err', 'Invalid')));
        } else {
          tc.appendChild(makeMetaRow('Not Before (nbf)', '—'));
        }

        // Expiry claim: exp
        if (payloadObj.exp != null && tsToUtc(payloadObj.exp) !== null) {
          const expMs = tsToMs(payloadObj.exp);
          const expDate = new Date(expMs);
          const countdown = document.createElement('span');
          countdown.id = 'jwtCountdown';
          tc.appendChild(makeMetaRowNodes('Expiry (exp)', document.createTextNode(expDate.toUTCString() + ' '), countdown));

          const updateCountdown = () => {
            const diff = expDate.getTime() - Date.now();
            clearChildren(countdown);
            if (diff <= 0) {
              countdown.appendChild(makeBadge('err', 'Expired'));
              countdown.appendChild(document.createTextNode(' Expired ' + fmtDuration(diff) + ' ago'));
            } else {
              countdown.appendChild(makeBadge('ok', 'Valid'));
              countdown.appendChild(document.createTextNode(' Expires in ' + fmtDuration(diff)));
            }
          };
          updateCountdown();
          jwtStartTimer(updateCountdown);
        } else if (payloadObj.exp != null) {
          // An exp claim exists but is not a usable timestamp — label it
          // Invalid (like iat/nbf above), not "No expiry".
          tc.appendChild(makeMetaRowNodes('Expiry (exp)', document.createTextNode(String(payloadObj.exp).slice(0, 64) + ' '), makeBadge('err', 'Invalid')));
        } else {
          const badge = makeBadge('warn', 'No expiry');
          tc.appendChild(makeMetaRowNodes('Expiry (exp)', badge, document.createTextNode(' Token does not specify an expiration claim.')));
        }
      }
    } else if (payloadOk) {
      const tc = $('jwtTokenClaims');
      if (tc) { clearChildren(tc); tc.appendChild(makeMuted('Payload is not a JSON object — no registered claims to analyze.')); }
    }

    if (!headerOk && !payloadOk) {
      status.appendChild(makeBadge('err', 'Decode failed'));
      status.appendChild(document.createTextNode(' Neither header nor payload is valid Base64URL/JSON — check the token.'));
    } else {
      status.appendChild(makeBadge('ok', 'Decoded'));
      status.appendChild(document.createTextNode(' Token decoded successfully. Verify signature below.'));
    }
    if (!skipFocus) focusResult(status);
  }

  jwtDecodeBtn.addEventListener('click', () => runJwtDecode());

  const jwtVerifyBtn = $('jwtVerifyBtn');
  const jwtSecretKey = $('jwtSecretKey');
  const jwtVerifyStatus = $('jwtVerifyStatus');

  // A retyped/pasted token or secret makes any previous verification result
  // irrelevant; an in-flight verification is invalidated at the same time.
  for (const el of [$('jwtInput'), jwtSecretKey]) {
    if (!el) continue;
    el.addEventListener('input', () => {
      jwtVerifySeq++;
      if (jwtVerifyBtn) jwtVerifyBtn.disabled = false;
      if (jwtVerifyCancelBtn) jwtVerifyCancelBtn.classList.add('is-hidden');
      if (jwtVerifyStatus) {
        clearChildren(jwtVerifyStatus);
        jwtVerifyStatus.setAttribute('aria-busy', 'false');
      }
      syncJwtStale();
    });
  }
  onCtrlEnter($('jwtInput'), () => jwtDecodeBtn.click());
  if (jwtSecretKey && jwtVerifyBtn) onCtrlEnter(jwtSecretKey, () => { if (!jwtVerifyBtn.disabled) jwtVerifyBtn.click(); });
  if (jwtVerifyCancelBtn) {
    jwtVerifyCancelBtn.addEventListener('click', () => {
      jwtVerifySeq++;
      if (jwtVerifyBtn) jwtVerifyBtn.disabled = false;
      jwtVerifyCancelBtn.classList.add('is-hidden');
      if (jwtVerifyStatus) {
        jwtVerifyStatus.setAttribute('aria-busy', 'false');
        clearChildren(jwtVerifyStatus);
        jwtVerifyStatus.appendChild(makeBadge('warn', 'Cancelled'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Verification cancelled.'));
      }
    });
  }

  if (jwtVerifyBtn) {
    jwtVerifyBtn.addEventListener('click', async () => {
      if (jwtVerifyBtn.disabled) return;
      const inputNode = $('jwtInput');
      if (!inputNode || !jwtVerifyStatus) {
        toast('Tool failed to initialize — please reload the page');
        return;
      }
      const token = inputNode.value.replace(/\s+/g, '');
      // NOTE: HMAC secrets are significant byte-for-byte — spaces matter.
      // Use the raw value for verification; only use trim() to detect "empty".
      const secretRaw = jwtSecretKey ? jwtSecretKey.value : '';
      const secret = secretRaw && secretRaw.trim() ? secretRaw : '';
      clearChildren(jwtVerifyStatus);

      if (!token) {
        toast('Enter a JWT first');
        if ($('jwtInput')) $('jwtInput').focus();
        return;
      }
      if (token.length > 100 * 1024) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Token too large'));
        jwtVerifyStatus.appendChild(document.createTextNode(' JWT exceeds 102,400 characters (100 KiB) — paste a smaller token.'));
        return;
      }

      // Always parse the header from the CURRENT input — a cached header
      // from an earlier Decode belongs to a different token once the text
      // changes, and verifying with a stale alg picks the wrong path.
      let activeHeader = null;
      {
        const parts = token.split('.');
        if (parts.length >= 2) {
          try {
            activeHeader = JSON.parse(b64urlDecode(parts[0]));
          } catch {
            activeHeader = null;
          }
        }
      }
      if (!isPlainJsonObject(activeHeader)) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Header'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Could not parse JWT header JSON object — click Decode Token first.'));
        return;
      }

      const rawAlg = activeHeader && activeHeader.alg;
      if (!rawAlg) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Missing Algorithm'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Token header does not specify an "alg" field.'));
        return;
      }

      const normalizedAlg = String(rawAlg).toUpperCase().trim();
      if (normalizedAlg === 'NONE') {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Insecure Algorithm'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Token specifies algorithm "none" and has no signature to verify.'));
        return;
      }

      const spec = SUPPORTED_JWT_ALGORITHMS[normalizedAlg];
      if (!spec) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Unsupported Algorithm'));
        const extra = /^(EdDSA|Ed25519|Ed448)$/i.test(String(rawAlg))
          ? ` Algorithm "${rawAlg}" needs EdDSA verification, which this tool does not support (decode-only). Supported: ${SUPPORTED_ALG_LIST}.`
          : ` Algorithm "${rawAlg}" is not supported. Supported: ${SUPPORTED_ALG_LIST}.`;
        jwtVerifyStatus.appendChild(document.createTextNode(extra));
        return;
      }

      if (!secret) {
        const isAsym = spec.type !== 'HMAC';
        jwtVerifyStatus.appendChild(makeBadge('warn', isAsym ? 'Public Key Required' : 'Secret Required'));
        jwtVerifyStatus.appendChild(document.createTextNode(isAsym ? ` Enter a public key (SPKI PEM or JWK JSON) above to verify ${normalizedAlg}.` : ` Enter HMAC shared secret above to verify ${normalizedAlg}.`));
        if (jwtSecretKey) jwtSecretKey.focus();
        return;
      }

      const verifyRun = ++jwtVerifySeq;
      jwtVerifyStatus.appendChild(makeSpinner('Verifying...'));

      // Short HMAC secrets are brute-forceable — warn after clearing spinner so
      // verification completion doesn't erase the warning badge.
      const isWeakHmac = spec.type === 'HMAC' && secret.length < 8;
      const appendWeakSecretWarning = () => {
        if (!isWeakHmac) return;
        jwtVerifyStatus.appendChild(document.createTextNode(' '));
        jwtVerifyStatus.appendChild(makeBadge('warn', 'Weak Secret'));
        jwtVerifyStatus.appendChild(document.createTextNode(' HMAC secret is shorter than 8 characters and can be brute-forced — use a longer, high-entropy secret.'));
      };

      jwtVerifyBtn.disabled = true;
      if (jwtVerifyCancelBtn) jwtVerifyCancelBtn.classList.remove('is-hidden');
      jwtVerifyStatus.setAttribute('aria-busy', 'true');
      try {
        const isValid = await verifyJwtSignature(token, secret, normalizedAlg);
        if (verifyRun !== jwtVerifySeq) return;
        clearChildren(jwtVerifyStatus);
        if (isValid) {
          // Signature validity is not token validity: surface exp/nbf state alongside
          // so an expired-but-correctly-signed token is never shown as fully valid.
          let timeNote = '';
          try {
            const payParts = token.split('.');
            if (payParts.length >= 2) {
              const pay = JSON.parse(b64urlDecode(payParts[1]));
              const now = Date.now();
              if (pay.exp != null) {
                const expMs = tsToMs(pay.exp);
                if (Number.isFinite(expMs) && now > expMs) timeNote = ' Note: token is expired (signature is correct but exp is in the past).';
              }
              if (!timeNote && pay.nbf != null) {
                const nbfMs = tsToMs(pay.nbf);
                if (Number.isFinite(nbfMs) && now < nbfMs) timeNote = ' Note: token is not yet valid (nbf is in the future).';
              }
            }
          } catch { /* time note is best-effort */ }
          jwtVerifyStatus.appendChild(makeBadge('ok', 'Signature Valid'));
          jwtVerifyStatus.appendChild(document.createTextNode(` Valid ${normalizedAlg} signature.${timeNote}`));
        } else {
          jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Signature'));
          jwtVerifyStatus.appendChild(document.createTextNode(' Signature mismatch. Secret key or payload is incorrect.'));
        }
        appendWeakSecretWarning();
      } catch (err) {
        if (verifyRun !== jwtVerifySeq) return;
        clearChildren(jwtVerifyStatus);
        jwtVerifyStatus.appendChild(makeBadge('err', 'Verification Failed'));
        jwtVerifyStatus.appendChild(document.createTextNode(' ' + err.message));
        appendWeakSecretWarning();
      } finally {
        if (verifyRun === jwtVerifySeq) {
          jwtVerifyBtn.disabled = false;
          if (jwtVerifyCancelBtn) jwtVerifyCancelBtn.classList.add('is-hidden');
          jwtVerifyStatus.setAttribute('aria-busy', 'false');
        }
      }
    });
  }

  if ($('jwtSampleBtn')) {
    $('jwtSampleBtn').addEventListener('click', () => {
      const inputNode = $('jwtInput');
      if (!inputNode) return;
      // Classic jwt.io HS256 example (secret: "your-256-bit-secret").
      // Loading only fills the fields; Decode remains an explicit action.
      inputNode.value = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      inputNode.dispatchEvent(new Event('input', { bubbles: true }));
      if (jwtSecretKey) {
        jwtSecretKey.value = 'your-256-bit-secret';
        jwtSecretKey.dispatchEvent(new Event('input', { bubbles: true }));
      }
      syncJwtActions();
      inputNode.focus();
      toast('Sample HS256 token loaded — click Decode Token');
    });
  }

  if ($('jwtClear')) {
    $('jwtClear').addEventListener('click', () => {
      const inputNode = $('jwtInput');
      const hEl = $('jwtHeader');
      const pEl = $('jwtPayload');
      const sEl = $('jwtSig');
      const snapshot = {
        token: inputNode ? inputNode.value : '',
        secret: jwtSecretKey ? jwtSecretKey.value : '',
        header: hEl ? hEl.textContent : '—',
        payload: pEl ? pEl.textContent : '—',
        sig: sEl ? sEl.textContent : '—',
        status: $('jwtStatus') ? $('jwtStatus').innerHTML : '',
        lastToken: jwtLastToken,
        wasDecoded: (!!hEl && hEl.textContent !== '—') || (!!pEl && pEl.textContent !== '—') || (!!sEl && sEl.textContent !== '—'),
        wasStale: !!jwtStaleEl && !jwtStaleEl.classList.contains('is-hidden'),
        verifyStatus: jwtVerifyStatus ? jwtVerifyStatus.innerHTML : '',
      };
      jwtVerifySeq++;
      if (jwtVerifyBtn) jwtVerifyBtn.disabled = false;
      if (jwtVerifyCancelBtn) jwtVerifyCancelBtn.classList.add('is-hidden');
      if (inputNode) {
        inputNode.value = '';
        inputNode.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (jwtSecretKey) jwtSecretKey.value = '';
      if (hEl) hEl.textContent = '—';
      if (pEl) pEl.textContent = '—';
      if (sEl) sEl.textContent = '—';
      clearChildren($('jwtStatus'));
      jwtResetMeta();
      jwtStopTimer();
      jwtLastToken = null;
      setJwtStale(false);
      if (snapshot.token || snapshot.secret || snapshot.wasDecoded) {
        showUndo('JWT fields cleared', () => {
          if (snapshot.wasDecoded) {
            if (snapshot.wasStale && snapshot.lastToken && inputNode) {
              inputNode.value = snapshot.lastToken;
              runJwtDecode({ skipFocus: true });
            } else if (!snapshot.wasStale && snapshot.token && inputNode) {
              inputNode.value = snapshot.token;
              runJwtDecode({ skipFocus: true });
            } else {
              if (hEl) hEl.textContent = snapshot.header;
              if (pEl) pEl.textContent = snapshot.payload;
              if (sEl) sEl.textContent = snapshot.sig;
              if ($('jwtStatus')) $('jwtStatus').innerHTML = snapshot.status;
              jwtLastToken = snapshot.lastToken;
            }
          }
          if (inputNode) {
            inputNode.value = snapshot.token;
            inputNode.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (jwtSecretKey) jwtSecretKey.value = snapshot.secret;
          if (!snapshot.wasStale && snapshot.verifyStatus && jwtVerifyStatus) {
            jwtVerifyStatus.innerHTML = snapshot.verifyStatus;
          }
          syncJwtStale();
          syncJwtActions();
          inputNode?.focus();
        });
      }
    });
  }

  // Skip placeholders and decode-error text (other tools guard the same way).
  // Uses a prefix list instead of matching the exact English error sentence,
  // so future wording changes cannot silently make errors copyable.
  const JWT_NON_COPYABLE_PREFIXES = ['—', '(no signature)', 'Could not decode'];
  const isCopyableJwt = (v) => {
    if (!v) return false;
    const t = String(v).trim();
    if (!t) return false;
    return !JWT_NON_COPYABLE_PREFIXES.some((p) => t === p || t.startsWith(p));
  };
  if ($('jwtCopyHeader')) {
    $('jwtCopyHeader').addEventListener('click', async () => {
      const hEl = $('jwtHeader');
      if (!hEl) return;
      const v = hEl.textContent;
      if (!isCopyableJwt(v)) { toast('Nothing to copy — decode a valid token first'); return; }
      const ok = await copyText(v);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }

  if ($('jwtCopyPayload')) {
    $('jwtCopyPayload').addEventListener('click', async () => {
      const pEl = $('jwtPayload');
      if (!pEl) return;
      const v = pEl.textContent;
      if (!isCopyableJwt(v)) { toast('Nothing to copy — decode a valid token first'); return; }
      const ok = await copyText(v);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }

  if (jwtCopySigBtn) {
    jwtCopySigBtn.addEventListener('click', async () => {
      const sEl = $('jwtSig');
      if (!sEl) return;
      const v = sEl.textContent;
      if (!isCopyableJwt(v)) { toast('Nothing to copy — decode a valid token first'); return; }
      const ok = await copyText(v);
      toast(ok ? 'Signature copied!' : 'Copy failed');
    });
  }
  if ($('jwtInput')) attachFileDrop($('jwtInput'));
  syncJwtActions();
}

