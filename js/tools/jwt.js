/**
 * NaaB Tools — JWT Debugger Tool Module
 * Decodes header and payload, analyzes standard registered claims, calculates live countdown,
 * and detects algorithmic security vulnerabilities (e.g. alg:none, key confusion).
 */

import { $, toast, copyText, clearChildren, makeBadge, makeMuted, b64urlDecode, b64urlToBytes } from '../core/utils.js';

export const SUPPORTED_JWT_ALGORITHMS = Object.freeze({
  HS256: { type: 'HMAC', hash: 'SHA-256' },
  HS384: { type: 'HMAC', hash: 'SHA-384' },
  HS512: { type: 'HMAC', hash: 'SHA-512' },
  RS256: { type: 'RSA', hash: 'SHA-256' },
  RS384: { type: 'RSA', hash: 'SHA-384' },
  RS512: { type: 'RSA', hash: 'SHA-512' }
});

export async function verifyJwtSignature(token, secretOrKey, alg) {
  const parts = token.split('.');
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
    // Prevent Algorithm Confusion: user supplies an asymmetric PEM public key for a symmetric HMAC algorithm
    if (typeof secretOrKey === 'string' && /-----BEGIN\s+([A-Z\s]+)KEY/i.test(secretOrKey)) {
      throw new Error(`Algorithm Confusion Protection: Token specifies symmetric HMAC (${normalizedAlg}), but the provided key appears to be a PEM key. Symmetrical verification with a public key is a known security vulnerability.`);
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
    const cleanKey = secretOrKey.replace(/-----[^\n]+-----/g, '').replace(/\s+/g, '');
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

export function initJwtTool() {
  const jwtDecodeBtn = $('jwtDecodeBtn');
  if (!jwtDecodeBtn) return;

  let parsedHeader = null;
  let jwtTimer = null;
  function jwtClearTimer() {
    if (jwtTimer) {
      clearInterval(jwtTimer);
      jwtTimer = null;
    }
  }

  function tsToUtc(ts) {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return null;
    return new Date(ts * 1000).toUTCString();
  }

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
    const token = $('jwtInput').value.trim();
    const status = $('jwtStatus');
    $('jwtHeader').textContent = '—';
    $('jwtPayload').textContent = '—';
    $('jwtSig').textContent = '—';
    clearChildren(status);
    jwtResetMeta();
    jwtClearTimer();
    parsedHeader = null;

    if (!token) {
      status.appendChild(makeBadge('warn', 'Enter a JWT'));
      status.appendChild(document.createTextNode(' Paste a JWT token above and click Decode.'));
      return;
    }

    const parts = token.split('.');
    if (parts.length < 2) {
      status.appendChild(makeBadge('err', 'Invalid JWT'));
      status.appendChild(document.createTextNode(' Expected 3 parts separated by "."'));
      return;
    }

    let header = null;
    let payload = null;

    try {
      header = JSON.parse(b64urlDecode(parts[0]));
      parsedHeader = header;
      $('jwtHeader').textContent = prettyJson(header);
    } catch {
      $('jwtHeader').textContent = 'Could not decode header (invalid Base64URL/JSON)';
    }

    try {
      payload = JSON.parse(b64urlDecode(parts[1]));
      $('jwtPayload').textContent = prettyJson(payload);
    } catch {
      $('jwtPayload').textContent = 'Could not decode payload (invalid Base64URL/JSON)';
    }

    $('jwtSig').textContent = parts[2] || '(no signature)';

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
      const algLower = String(header.alg).toLowerCase();

      if (algLower === 'none') {
        const warn = document.createElement('div');
        warn.className = 'jwt-none-warn';
        warn.textContent = 'ALG:NONE VULNERABILITY — Token specifies algorithm "none" and requires no cryptographic signature. Never accept unsigned tokens in production.';
        aw.appendChild(warn);
      } else if (algLower.startsWith('hs')) {
        const warn = document.createElement('div');
        warn.className = 'badge warn';
        warn.style.display = 'block';
        warn.style.padding = '8px 12px';
        warn.style.marginBottom = '6px';
        warn.textContent = 'Algorithm Confusion Risk: Token uses HMAC (symmetric). Ensure backend verifies that public keys cannot be used as HMAC secrets.';
        aw.appendChild(warn);
      } else {
        aw.appendChild(makeBadge('ok', 'Algorithm ' + (header.alg || 'Unknown')));
        aw.appendChild(document.createTextNode(' Standard signature algorithm specified.'));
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

      // Timing claims: iat
      if (payload.iat != null && typeof payload.iat === 'number') {
        const iatUtc = tsToUtc(payload.iat);
        const iatDate = new Date(payload.iat * 1000);
        const now = Date.now();
        const badge = makeBadge(now >= iatDate.getTime() ? 'ok' : 'warn', now >= iatDate.getTime() ? 'VALID' : 'FUTURE');
        tc.appendChild(makeMetaRowNodes('Issued At (iat)', document.createTextNode(iatUtc + ' '), badge));
      } else {
        tc.appendChild(makeMetaRow('Issued At (iat)', '—'));
      }

      // Timing claims: nbf
      if (payload.nbf != null && typeof payload.nbf === 'number') {
        const nbfUtc = tsToUtc(payload.nbf);
        const nbfDate = new Date(payload.nbf * 1000);
        const now = Date.now();
        const badge = makeBadge(now >= nbfDate.getTime() ? 'ok' : 'warn', now >= nbfDate.getTime() ? 'VALID' : 'FUTURE');
        tc.appendChild(makeMetaRowNodes('Not Before (nbf)', document.createTextNode(nbfUtc + ' '), badge));
      } else {
        tc.appendChild(makeMetaRow('Not Before (nbf)', '—'));
      }

      // Expiry claim: exp
      if (payload.exp != null && typeof payload.exp === 'number') {
        const expDate = new Date(payload.exp * 1000);
        const countdown = document.createElement('span');
        countdown.id = 'jwtCountdown';
        tc.appendChild(makeMetaRowNodes('Expiry (exp)', document.createTextNode(expDate.toUTCString() + ' '), countdown));

        const updateCountdown = () => {
          const diff = expDate.getTime() - Date.now();
          clearChildren(countdown);
          if (diff <= 0) {
            const mins = Math.floor(Math.abs(diff) / 60000);
            const secs = Math.floor((Math.abs(diff) % 60000) / 1000);
            countdown.appendChild(makeBadge('err', 'EXPIRED'));
            countdown.appendChild(document.createTextNode(' Expired ' + mins + 'm ' + secs + 's ago'));
          } else {
            const mins = Math.floor(diff / 60000);
            const secs = Math.floor((diff % 60000) / 1000);
            countdown.appendChild(makeBadge('ok', 'VALID'));
            countdown.appendChild(document.createTextNode(' Expires in ' + mins + 'm ' + secs + 's'));
          }
        };
        updateCountdown();
        jwtTimer = setInterval(updateCountdown, 1000);
      } else {
        const badge = makeBadge('warn', 'NO EXP');
        tc.appendChild(makeMetaRowNodes('Expiry (exp)', badge, document.createTextNode(' Token does not specify an expiration claim.')));
      }
    }

    status.appendChild(makeBadge('ok', 'Decoded'));
    status.appendChild(document.createTextNode(' Token decoded successfully. Verify signature below.'));
  });

  const jwtVerifyBtn = $('jwtVerifyBtn');
  const jwtSecretKey = $('jwtSecretKey');
  const jwtVerifyStatus = $('jwtVerifyStatus');

  if (jwtVerifyBtn) {
    jwtVerifyBtn.addEventListener('click', async () => {
      const token = $('jwtInput').value.trim();
      const secret = jwtSecretKey ? jwtSecretKey.value.trim() : '';
      clearChildren(jwtVerifyStatus);

      if (!token) {
        toast('Please enter or decode a JWT token first');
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
        jwtVerifyStatus.appendChild(document.createTextNode(` Algorithm "${rawAlg}" is not supported. Supported: HS256, HS384, HS512, RS256, RS384, RS512.`));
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

      try {
        const isValid = await verifyJwtSignature(token, secret, normalizedAlg);
        clearChildren(jwtVerifyStatus);
        if (isValid) {
          jwtVerifyStatus.appendChild(makeBadge('ok', 'Signature Verified'));
          jwtVerifyStatus.appendChild(document.createTextNode(` Valid signature confirmed with ${normalizedAlg}.`));
        } else {
          jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Signature'));
          jwtVerifyStatus.appendChild(document.createTextNode(' Signature mismatch. Secret key or payload is incorrect.'));
        }
      } catch (err) {
        clearChildren(jwtVerifyStatus);
        jwtVerifyStatus.appendChild(makeBadge('err', 'Verification Failed'));
        jwtVerifyStatus.appendChild(document.createTextNode(' ' + err.message));
      }
    });
  }

  if ($('jwtSampleBtn')) {
    $('jwtSampleBtn').addEventListener('click', () => {
      // Classic jwt.io HS256 example (secret: "your-256-bit-secret").
      $('jwtInput').value = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      if (jwtSecretKey) jwtSecretKey.value = 'your-256-bit-secret';
      jwtDecodeBtn.click();
      toast('Sample HS256 token loaded — click Verify Signature');
      if (jwtSecretKey) jwtSecretKey.focus();
    });
  }

  if ($('jwtClear')) {
    $('jwtClear').addEventListener('click', () => {
      $('jwtInput').value = '';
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

  if ($('jwtCopyHeader')) {
    $('jwtCopyHeader').addEventListener('click', async () => {
      const ok = await copyText($('jwtHeader').textContent);
      toast(ok ? 'Copied!' : 'Failed');
    });
  }

  if ($('jwtCopyPayload')) {
    $('jwtCopyPayload').addEventListener('click', async () => {
      const ok = await copyText($('jwtPayload').textContent);
      toast(ok ? 'Copied!' : 'Failed');
    });
  }
}

