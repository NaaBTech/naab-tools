/**
 * NaaB Tools — JWT Debugger Tool Module
 * Decodes header and payload, analyzes standard registered claims, calculates live countdown,
 * and detects algorithmic security vulnerabilities (e.g. alg:none, key confusion).
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeMuted, b64urlDecode, b64urlToBytes } from '../core/utils.js';

export const SUPPORTED_JWT_ALGORITHMS = Object.freeze({
  HS256: { type: 'HMAC', hash: 'SHA-256' },
  HS384: { type: 'HMAC', hash: 'SHA-384' },
  HS512: { type: 'HMAC', hash: 'SHA-512' },
  RS256: { type: 'RSA', hash: 'SHA-256' },
  RS384: { type: 'RSA', hash: 'SHA-384' },
  RS512: { type: 'RSA', hash: 'SHA-512' }
});

export async function verifyJwtSignature(token, secretOrKey, alg) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto is unavailable — use HTTPS or localhost (secure context) to verify signatures.');
  }
  if (typeof secretOrKey !== 'string' || !secretOrKey.trim()) {
    throw new Error('A secret/key string is required to verify the signature.');
  }
  const parts = String(token || '').split('.');
  if (parts.length !== 3) {
    throw new Error('JWT must have 3 parts (header.payload.signature) to verify signature');
  }

  const normalizedAlg = String(alg || '').toUpperCase().trim();
  const spec = SUPPORTED_JWT_ALGORITHMS[normalizedAlg];
  if (!spec) {
    throw new Error(`Unsupported or unrecognized algorithm "${alg}". Supported: HS256, HS384, HS512, RS256, RS384, RS512.`);
  }

  const signingInput = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  const signatureBytes = b64urlToBytes(parts[2]);

  if (spec.type === 'HMAC') {
    // Prevent Algorithm Confusion: user supplies an asymmetric PEM public key for a symmetric HMAC algorithm.
    // Also catches raw base64 SPKI/DER keys (no PEM armor) that would otherwise bypass the PEM check.
    if (typeof secretOrKey === 'string') {
      const trimmed = secretOrKey.trim();
      if (/-----BEGIN\s+([A-Z\s]+)KEY/i.test(trimmed)) {
        throw new Error(`Algorithm Confusion Protection: Token specifies symmetric HMAC (${normalizedAlg}), but the provided key appears to be a PEM key. Symmetrical verification with a public key is a known security vulnerability.`);
      }
      // Heuristic (tight): only flag long base64 blobs that actually decode
      // to ASN.1 DER (first byte 0x30 SEQUENCE). A 200-char alphanumeric
      // password no longer trips this — only pasted SPKI/DER public keys do.
      // Threshold 512 chars (~384 bytes) avoids false positives on long
      // passphrases while still catching real DER/SPKI blobs.
      const b64chars = trimmed.replace(/\s+/g, '');
      if (b64chars.length >= 512 && /^[A-Za-z0-9+/=_-]+$/.test(b64chars) && !/\s/.test(trimmed)) {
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
    const cleanKey = String(secretOrKey).replace(/-----[^\n]+-----/g, '').replace(/\s+/g, '');
    if (!cleanKey) {
      throw new Error(`RSA verification requires an RSA Public Key in PEM format (-----BEGIN PUBLIC KEY-----).`);
    }

    let binaryDer;
    try {
      binaryDer = atob(cleanKey);
    } catch {
      throw new Error('Invalid RSA Public Key: Key data is not valid Base64/PEM format.');
    }

    const keyBytes = new Uint8Array(binaryDer.length);
    for (let i = 0; i < binaryDer.length; i++) {
      keyBytes[i] = binaryDer.charCodeAt(i);
    }

    let cryptoKey;
    try {
      cryptoKey = await crypto.subtle.importKey(
        'spki',
        keyBytes.buffer,
        { name: 'RSASSA-PKCS1-v1_5', hash: spec.hash },
        false,
        ['verify']
      );
    } catch (importErr) {
      throw new Error(`Failed to import RSA Public Key for ${normalizedAlg}: Ensure the key is a valid SPKI SubjectPublicKeyInfo PEM. (${importErr.message})`);
    }

    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signatureBytes, signingInput);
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

export function initJwtTool() {
  if (window.__naab_jwt_inited) return;
  window.__naab_jwt_inited = true;
  const jwtDecodeBtn = $('jwtDecodeBtn');
  if (!jwtDecodeBtn) return;

  let parsedHeader = null;
  let jwtTimer = null;
  let jwtCountdownUpdate = null;
  function jwtClearTimer() {
    if (jwtTimer) {
      clearInterval(jwtTimer);
      jwtTimer = null;
    }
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

  jwtDecodeBtn.addEventListener('click', () => {
    const inputEl = $('jwtInput');
    const status = $('jwtStatus');
    const hEl = $('jwtHeader');
    const pEl = $('jwtPayload');
    const sEl = $('jwtSig');
    if (!inputEl || !status || !hEl || !pEl || !sEl) return;
    const token = inputEl.value.trim();
    hEl.textContent = '—';
    pEl.textContent = '—';
    sEl.textContent = '—';
    clearChildren(status);
    jwtResetMeta();
    jwtClearTimer();
    parsedHeader = null;

    if (!token) {
      status.appendChild(makeBadge('warn', 'Enter a JWT'));
      status.appendChild(document.createTextNode(' Paste a JWT token above and click Decode Token.'));
      return;
    }

    // DoS guard: a multi-MB "JWT" would freeze b64-decode + JSON.parse + DOM.
    if (token.length > 100 * 1024) {
      status.appendChild(makeBadge('err', 'Token too large'));
      status.appendChild(document.createTextNode(' JWT exceeds 100 KB — paste a smaller token.'));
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
      parsedHeader = header;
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

    if (parts.length === 2 || (parts.length === 3 && !parts[2])) {
      status.appendChild(makeBadge('warn', 'Missing signature'));
      status.appendChild(document.createTextNode(' Token signature is absent (unsecured) — anyone can forge this token.'));
    }

    if (header) {
      const hc = $('jwtHeaderClaims');
      clearChildren(hc);
      hc.appendChild(makeMetaRow('Algorithm (alg)', String(header.alg || '—')));
      hc.appendChild(makeMetaRow('Token Type (typ)', String(header.typ || '—')));
      hc.appendChild(makeMetaRow('Key ID (kid)', header.kid != null ? String(header.kid) : '—'));
      if (header.crit) {
        const critVals = Array.isArray(header.crit) ? header.crit.join(', ') : String(header.crit);
        hc.appendChild(makeMetaRow('Critical (crit)', critVals));
      } else {
        hc.appendChild(makeMetaRow('Critical (crit)', '—'));
      }
    }

    // Security & Algorithm warnings
    if (header) {
      const aw = $('jwtAlgWarning');
      clearChildren(aw);
      const rawAlg = header.alg == null ? '' : String(header.alg).trim();
      const algLower = rawAlg.toLowerCase();

      if (!rawAlg) {
        const warn = document.createElement('div');
        warn.className = 'jwt-none-warn';
        warn.textContent = 'MISSING ALG — Token header has no "alg" field. A verifier cannot know how (or whether) to check the signature.';
        aw.appendChild(warn);
      } else if (algLower === 'none') {
        const warn = document.createElement('div');
        warn.className = 'jwt-none-warn';
        warn.textContent = 'ALG:NONE VULNERABILITY — Token specifies algorithm "none" and requires no cryptographic signature. Never accept unsigned tokens in production.';
        aw.appendChild(warn);
      } else if (algLower.startsWith('hs')) {
        const warn = document.createElement('div');
        warn.className = 'badge warn';
        warn.textContent = 'Algorithm Confusion Risk: Token uses HMAC (symmetric). Ensure backend verifies that public keys cannot be used as HMAC secrets.';
        aw.appendChild(warn);
      } else if (SUPPORTED_JWT_ALGORITHMS[rawAlg.toUpperCase().trim()]) {
        aw.appendChild(makeBadge('ok', 'Algorithm ' + rawAlg));
        aw.appendChild(document.createTextNode(' Standard signature algorithm specified.'));
      } else {
        const hint = /^(ES256|ES384|ES512|EdDSA|Ed25519|PS256|PS384|PS512)$/i.test(rawAlg)
          ? ' Elliptic-curve / EdDSA / PSS verification is not supported by this tool (decode-only).'
          : ' This tool can decode it, but signature verification is not supported.';
        aw.appendChild(makeBadge('warn', 'Unknown algorithm ' + (rawAlg || 'Unknown')));
        aw.appendChild(document.createTextNode(hint));
      }
    }

    if (payload) {
      const tc = $('jwtTokenClaims');
      clearChildren(tc);

      // Registered claims: iss, sub, aud
      if (payload.iss) tc.appendChild(makeMetaRow('Issuer (iss)', String(payload.iss)));
      if (payload.sub) tc.appendChild(makeMetaRow('Subject (sub)', String(payload.sub)));
      if (payload.aud) {
        const audVal = Array.isArray(payload.aud) ? payload.aud.join(', ') : String(payload.aud);
        tc.appendChild(makeMetaRow('Audience (aud)', audVal));
      }

      // Timing claims: iat (accept numeric strings too)
      if (payload.iat != null && tsToUtc(payload.iat) !== null) {
        const iatUtc = tsToUtc(payload.iat);
        const iatMs = tsToMs(payload.iat);
        const now = Date.now();
        const badge = makeBadge(now >= iatMs ? 'ok' : 'warn', now >= iatMs ? 'VALID' : 'FUTURE');
        tc.appendChild(makeMetaRowNodes('Issued At (iat)', document.createTextNode(iatUtc + ' '), badge));
      } else if (payload.iat != null) {
        tc.appendChild(makeMetaRowNodes('Issued At (iat)', document.createTextNode(String(payload.iat).slice(0, 64) + ' '), makeBadge('err', 'INVALID')));
      } else {
        tc.appendChild(makeMetaRow('Issued At (iat)', '—'));
      }

      // Timing claims: nbf
      if (payload.nbf != null && tsToUtc(payload.nbf) !== null) {
        const nbfUtc = tsToUtc(payload.nbf);
        const nbfMs = tsToMs(payload.nbf);
        const now = Date.now();
        const badge = makeBadge(now >= nbfMs ? 'ok' : 'warn', now >= nbfMs ? 'VALID' : 'FUTURE');
        tc.appendChild(makeMetaRowNodes('Not Before (nbf)', document.createTextNode(nbfUtc + ' '), badge));
      } else if (payload.nbf != null) {
        tc.appendChild(makeMetaRowNodes('Not Before (nbf)', document.createTextNode(String(payload.nbf).slice(0, 64) + ' '), makeBadge('err', 'INVALID')));
      } else {
        tc.appendChild(makeMetaRow('Not Before (nbf)', '—'));
      }

      // Expiry claim: exp
      if (payload.exp != null && tsToUtc(payload.exp) !== null) {
        const expMs = tsToMs(payload.exp);
        const expDate = new Date(expMs);
        const countdown = document.createElement('span');
        countdown.id = 'jwtCountdown';
        tc.appendChild(makeMetaRowNodes('Expiry (exp)', document.createTextNode(expDate.toUTCString() + ' '), countdown));

        const updateCountdown = () => {
          const diff = expDate.getTime() - Date.now();
          clearChildren(countdown);
          if (diff <= 0) {
            countdown.appendChild(makeBadge('err', 'EXPIRED'));
            countdown.appendChild(document.createTextNode(' Expired ' + fmtDuration(diff) + ' ago'));
          } else {
            countdown.appendChild(makeBadge('ok', 'VALID'));
            countdown.appendChild(document.createTextNode(' Expires in ' + fmtDuration(diff)));
          }
        };
        updateCountdown();
        jwtStartTimer(updateCountdown);
      } else {
        const badge = makeBadge('warn', 'NO EXP');
        tc.appendChild(makeMetaRowNodes('Expiry (exp)', badge, document.createTextNode(' Token does not specify an expiration claim.')));
      }
    }

    if (!headerOk && !payloadOk) {
      status.appendChild(makeBadge('err', 'Decode failed'));
      status.appendChild(document.createTextNode(' Neither header nor payload is valid Base64URL/JSON — check the token.'));
    } else {
      status.appendChild(makeBadge('ok', 'Decoded'));
      status.appendChild(document.createTextNode(' Token decoded successfully. Verify signature below.'));
    }
    focusResult(status);
  });

  const jwtVerifyBtn = $('jwtVerifyBtn');
  const jwtSecretKey = $('jwtSecretKey');
  const jwtVerifyStatus = $('jwtVerifyStatus');

  if (jwtVerifyBtn) {
    jwtVerifyBtn.addEventListener('click', async () => {
      if (jwtVerifyBtn.disabled) return;
      const token = $('jwtInput').value.trim();
      // NOTE: HMAC secrets are significant byte-for-byte — spaces matter.
      // Use the raw value for verification; only use trim() to detect "empty".
      const secretRaw = jwtSecretKey ? jwtSecretKey.value : '';
      const secret = secretRaw && secretRaw.trim() ? secretRaw : '';
      clearChildren(jwtVerifyStatus);

      if (!token) {
        toast('Enter a JWT token first');
        if ($('jwtInput')) $('jwtInput').focus();
        return;
      }

      // Automatically parse header if user clicked Verify Signature without clicking Decode first
      let activeHeader = parsedHeader;
      if (!activeHeader) {
        const parts = token.split('.');
        if (parts.length >= 2) {
          try {
            activeHeader = JSON.parse(b64urlDecode(parts[0]));
            parsedHeader = activeHeader;
          } catch {
            jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Header'));
            jwtVerifyStatus.appendChild(document.createTextNode(' Could not parse JWT header JSON.'));
            return;
          }
        } else {
          jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid JWT'));
          jwtVerifyStatus.appendChild(document.createTextNode(' Token must contain header.payload.signature.'));
          return;
        }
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

      if (!SUPPORTED_JWT_ALGORITHMS[normalizedAlg]) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Unsupported Algorithm'));
        const extra = /^(ES256|ES384|ES512|EdDSA|Ed25519|PS256|PS384|PS512)$/i.test(String(rawAlg))
          ? ` Algorithm "${rawAlg}" needs EC/EdDSA/PSS crypto which this offline tool does not verify (decode-only). Supported: HS256, HS384, HS512, RS256, RS384, RS512.`
          : ` Algorithm "${rawAlg}" is not supported. Supported: HS256, HS384, HS512, RS256, RS384, RS512.`;
        jwtVerifyStatus.appendChild(document.createTextNode(extra));
        return;
      }

      if (!secret) {
        const isRsa = normalizedAlg.startsWith('RS');
        jwtVerifyStatus.appendChild(makeBadge('warn', isRsa ? 'RSA Public Key Required' : 'Secret Required'));
        jwtVerifyStatus.appendChild(document.createTextNode(isRsa ? ` Enter RSA Public Key (PEM format) above to verify ${normalizedAlg}.` : ` Enter HMAC shared secret above to verify ${normalizedAlg}.`));
        if (jwtSecretKey) jwtSecretKey.focus();
        return;
      }

      jwtVerifyStatus.appendChild(makeBadge('warn', 'Verifying...'));

      jwtVerifyBtn.disabled = true;
      try {
        const isValid = await verifyJwtSignature(token, secret, normalizedAlg);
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
                if (Number.isFinite(expMs) && now > expMs) timeNote = ' Note: token is EXPIRED (signature is correct but exp is in the past).';
              }
              if (!timeNote && pay.nbf != null) {
                const nbfMs = tsToMs(pay.nbf);
                if (Number.isFinite(nbfMs) && now < nbfMs) timeNote = ' Note: token is not yet valid (nbf is in the future).';
              }
            }
          } catch { /* time note is best-effort */ }
          jwtVerifyStatus.appendChild(makeBadge('ok', 'Signature Verified'));
          jwtVerifyStatus.appendChild(document.createTextNode(` Valid signature confirmed with ${normalizedAlg}.${timeNote}`));
        } else {
          jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Signature'));
          jwtVerifyStatus.appendChild(document.createTextNode(' Signature mismatch. Secret key or payload is incorrect.'));
        }
      } catch (err) {
        clearChildren(jwtVerifyStatus);
        jwtVerifyStatus.appendChild(makeBadge('err', 'Verification Failed'));
        jwtVerifyStatus.appendChild(document.createTextNode(' ' + err.message));
      } finally {
        jwtVerifyBtn.disabled = false;
      }
    });
  }

  if ($('jwtSampleBtn')) {
    $('jwtSampleBtn').addEventListener('click', () => {
      // Classic jwt.io HS256 example (secret: "your-256-bit-secret").
      $('jwtInput').value = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      $('jwtInput').dispatchEvent(new Event('input', { bubbles: true }));
      if (jwtSecretKey) jwtSecretKey.value = 'your-256-bit-secret';
      jwtDecodeBtn.click();
      toast('Sample HS256 token loaded — click Verify Signature');
      if (jwtSecretKey) jwtSecretKey.focus();
    });
  }

  if ($('jwtClear')) {
    $('jwtClear').addEventListener('click', () => {
      $('jwtInput').value = '';
      $('jwtInput').dispatchEvent(new Event('input', { bubbles: true }));
      if (jwtSecretKey) jwtSecretKey.value = '';
      $('jwtHeader').textContent = '—';
      $('jwtPayload').textContent = '—';
      $('jwtSig').textContent = '—';
      clearChildren($('jwtStatus'));
      jwtResetMeta();
      jwtClearTimer();
      parsedHeader = null;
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
      const v = $('jwtHeader').textContent;
      if (!isCopyableJwt(v)) { toast('Nothing to copy — decode a valid token first'); return; }
      const ok = await copyText(v);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }

  if ($('jwtCopyPayload')) {
    $('jwtCopyPayload').addEventListener('click', async () => {
      const v = $('jwtPayload').textContent;
      if (!isCopyableJwt(v)) { toast('Nothing to copy — decode a valid token first'); return; }
      const ok = await copyText(v);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }
}

