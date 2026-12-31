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

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeMuted, makeSpinner, b64urlDecode, b64urlToBytes, bytesToB64, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';
import { findDuplicateKey } from './json.js';

// Object.hasOwn is ES2022 (Safari 15.4+); fall back for older engines so a
// missing intrinsic can't crash the whole module on a proto-name alg/crit.
const hasOwn = (o, k) => (Object.hasOwn ? Object.hasOwn(o, k) : Object.prototype.hasOwnProperty.call(o, k));

// Null-prototype record: alg values like "constructor"/"__proto__" must
// MISS the lookup instead of hitting Object.prototype members (which made
// the case-sensitive lookup report them as supported / return undefined).
export const SUPPORTED_JWT_ALGORITHMS = Object.freeze(Object.assign(Object.create(null), {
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
}));

const SUPPORTED_ALG_LIST = Object.keys(SUPPORTED_JWT_ALGORITHMS).join(', ');

// RFC 7515 §4.3 crit enforcement. Returns an error string, or null when the
// header has no crit. This tool implements NO critical extensions, so any
// well-formed crit is unsupported; malformed crit (non-array, empty,
// non-string entries, reserved names, names absent from the header) is a
// protocol violation. Either way verification must refuse: unknown crit
// extensions can change payload semantics the display would misreport.
const JWT_RESERVED_HEADER_PARAMS = new Set(['alg', 'cty', 'crit', 'jku', 'jwk', 'kid', 'typ', 'x5c', 'x5t', 'x5t#S256', 'x5u']);
export function critHeaderError(header) {
  if (!header || typeof header !== 'object' || !('crit' in header)) return null;
  const crit = header.crit;
  if (!Array.isArray(crit) || crit.length === 0) {
    return 'Invalid crit header: must be a non-empty array of strings (RFC 7515 §4.3).';
  }
  for (const name of crit) {
    if (typeof name !== 'string' || !name) return 'Invalid crit header: every entry must be a non-empty string.';
    if (JWT_RESERVED_HEADER_PARAMS.has(name)) return `Invalid crit header: "${name}" is a standard header parameter and must not be listed as critical.`;
    if (!hasOwn(header, name)) return `Invalid crit header: "${name}" is listed as critical but is not present in the header.`;
  }
  return `Unsupported critical extension(s) (${crit.join(', ')}) — this tool implements no crit extensions and refuses to verify a token whose semantics it cannot evaluate.`;
}


// Shared JWK policy for both asymmetric and oct (HMAC) keys: a key that
// declares a different alg, a non-signature use, or key_ops without
// "verify" must not be used to verify, whichever family it belongs to.
function validateJwkCommon(jwk, normalizedAlg) {
  if (jwk.key_ops !== undefined && jwk.key_ops !== null) {
    if (!Array.isArray(jwk.key_ops) || !jwk.key_ops.includes('verify')) {
      const ops = Array.isArray(jwk.key_ops) ? jwk.key_ops.join(', ') : String(jwk.key_ops);
      throw new Error(`JWK key_ops [${ops}] does not permit "verify".`);
    }
  }
  if (jwk.use !== undefined && jwk.use !== null && jwk.use !== 'sig') {
    throw new Error(`JWK use "${jwk.use}" does not permit signature verification (expected "sig").`);
  }
  if (jwk.alg !== undefined && jwk.alg !== null && jwk.alg !== normalizedAlg) {
    throw new Error(`JWK alg "${jwk.alg}" does not match token algorithm ${normalizedAlg}.`);
  }
}

// kid binding is exact and typed: RFC 7515/7517 kid is a string, so a
// non-string kid on either side (123, null, ["a"]) is malformed, never
// String()-coerced into a match ("123" header vs 123 JWK previously bound).
function assertKidBinding(jwkKid, headerKid) {
  if (headerKid !== undefined && typeof headerKid !== 'string') {
    throw new Error('Invalid kid header: "kid" must be a string (RFC 7515 §4.1.4).');
  }
  if (jwkKid !== undefined && typeof jwkKid !== 'string') {
    throw new Error('Invalid JWK kid: "kid" must be a string (RFC 7517 §4.5).');
  }
  if (jwkKid !== undefined && headerKid !== undefined && jwkKid !== headerKid) {
    throw new Error(`JWK kid "${jwkKid.slice(0, 64)}" does not match token header kid "${headerKid.slice(0, 64)}" — refusing to verify with a key identified for a different token.`);
  }
}

function isAsymmetricJwkEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const kty = String(entry.kty || '').toUpperCase();
  if (kty) return kty !== 'OCT';
  // RSA/EC public fields without kty are still a public key, not a secret.
  return !!((entry.n && entry.e) || (entry.x && entry.y));
}

// Strict oct JWK decoding: alg/use/key_ops policy (same as asymmetric),
// strict base64url "k" (standard-alphabet '+'/'/', whitespace, bad padding
// and non-canonical pad bits are rejected instead of silently tolerated).
function decodeOctJwk(jwk, normalizedAlg, headerKid) {
  validateJwkCommon(jwk, normalizedAlg);
  assertKidBinding(jwk.kid, headerKid);
  if (typeof jwk.k !== 'string' || !jwk.k) {
    throw new Error('Invalid oct JWK: missing base64url "k" key value.');
  }
  const k = jwk.k;
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(k)) {
    throw new Error('Invalid oct JWK: "k" is not strict base64url.');
  }
  const unpadded = k.replace(/=+$/, '');
  const pad = k.length - unpadded.length;
  if (unpadded.length % 4 === 1 || (pad > 0 && (k.length % 4 !== 0 || pad !== (4 - (unpadded.length % 4)) % 4))) {
    throw new Error('Invalid oct JWK: "k" has malformed base64url padding.');
  }
  let bytes;
  try {
    bytes = b64urlToBytes(k);
  } catch {
    throw new Error('Invalid oct JWK: "k" is not valid base64url.');
  }
  if (!bytes.length) throw new Error('Invalid oct JWK: "k" decodes to an empty key.');
  const recanon = bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (recanon !== unpadded) {
    throw new Error('Invalid oct JWK: "k" is non-canonical base64url (non-zero pad bits).');
  }
  return bytes;
}

// If the HMAC "secret" is actually a JWK / JWK Set, resolve it: asymmetric
// entries are algorithm confusion (including inside a {"keys":[...]} set,
// which previously slipped past the single-JWK check and verified as a
// literal JSON-text secret with no warning); a single oct entry supplies
// the raw key bytes. Returns null for ordinary literal secrets (including
// JSON-looking text that is not a JWK).
function resolveHmacJwkSecret(trimmed, normalizedAlg, headerKid) {
  if (!trimmed.startsWith('{')) return null;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  // Duplicate keys in pasted JWK/JWK-Set text: JSON.parse is last-wins, so
  // {"d":"AAAA","d":null} (or a duplicated kty/k) hides the first value
  // from every member check below. Reject when the text is JWK-shaped or
  // the duplicated name is a JWK member; ordinary JSON-looking literal
  // secrets with unrelated duplicate keys stay literal secrets.
  const dupKey = findDuplicateKey(trimmed);
  if (dupKey !== null) {
    const JWK_MEMBERS = new Set(['kty', 'use', 'key_ops', 'alg', 'kid', 'x5u', 'x5c', 'x5t', 'x5t#S256',
      'crv', 'x', 'y', 'd', 'n', 'e', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k', 'keys']);
    if (Array.isArray(parsed.keys) || parsed.kty !== undefined || isAsymmetricJwkEntry(parsed) || JWK_MEMBERS.has(dupKey)) {
      throw new Error(`Duplicate key "${dupKey}" in pasted JWK/JWK Set — refusing to verify with a key whose JSON reading is ambiguous.`);
    }
  }
  const confusion = (what) => new Error(
    `Algorithm Confusion Protection: Token specifies symmetric HMAC (${normalizedAlg}), but the provided key is ${what}. Symmetric verification with a public key is a known security vulnerability.`);
  if (Array.isArray(parsed.keys)) {
    for (const entry of parsed.keys) {
      if (isAsymmetricJwkEntry(entry)) {
        throw confusion(`a JWK Set containing an asymmetric "${entry.kty || 'RSA/EC'}" key`);
      }
    }
    if (parsed.keys.length !== 1) {
      throw new Error('Invalid JWK Set: must contain exactly 1 key for single-token verification — paste the matching JWK object.');
    }
    const entry = parsed.keys[0];
    if (!entry || typeof entry !== 'object' || String(entry.kty || '').toUpperCase() !== 'OCT') {
      throw new Error('Invalid JWK Set: the single entry is not an oct (symmetric) JWK.');
    }
    return decodeOctJwk(entry, normalizedAlg, headerKid);
  }
  if (isAsymmetricJwkEntry(parsed)) {
    throw confusion(parsed.kty
      ? `an asymmetric "${parsed.kty}" JWK`
      : 'an asymmetric JWK (missing kty)');
  }
  if (String(parsed.kty || '').toUpperCase() === 'OCT') {
    return decodeOctJwk(parsed, normalizedAlg, headerKid);
  }
  return null;
}

// Effective HMAC key length in BYTES for the weak-secret warning: an oct
// JWK's JSON text is long even when "k" decodes to a 3-byte key, so the
// warning must measure the decoded key, not the pasted string length.
export function hmacKeyByteLength(secretOrKey) {
  const secret = String(secretOrKey == null ? '' : secretOrKey);
  const trimmed = secret.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const entry = parsed && Array.isArray(parsed.keys) && parsed.keys.length === 1
        ? parsed.keys[0]
        : parsed;
      if (entry && typeof entry === 'object' &&
          String(entry.kty || '').toUpperCase() === 'OCT' && typeof entry.k === 'string') {
        return b64urlToBytes(entry.k).length;
      }
    } catch { /* fall through to literal length */ }
  }
  return new TextEncoder().encode(secret).length;
}

// Non-fatal key warnings for the UI (verification itself returns a boolean,
// so warnings travel separately). RSA JWK moduli below 2048 bits verify
// fine cryptographically but must not pass silently. PEM modulus size is
// not parsed here — the JWK form is the one whose size is directly visible.
export function jwtKeyWarnings(secretOrKey) {
  const warnings = [];
  const trimmed = String(secretOrKey == null ? '' : secretOrKey).trim();
  if (!trimmed.startsWith('{')) return warnings;
  try {
    const parsed = JSON.parse(trimmed);
    const entry = parsed && Array.isArray(parsed.keys) && parsed.keys.length === 1
      ? parsed.keys[0]
      : parsed;
    if (entry && typeof entry === 'object' &&
        String(entry.kty || '').toUpperCase() === 'RSA' && typeof entry.n === 'string' && entry.n) {
      const nBytes = b64urlToBytes(entry.n);
      let first = 0;
      while (first < nBytes.length && nBytes[first] === 0) first++;
      if (first < nBytes.length) {
        const bits = (nBytes.length - first - 1) * 8 + (32 - Math.clz32(nBytes[first]));
        if (bits < 2048) {
          warnings.push(`Weak RSA key — modulus is ${bits} bits, below the 2048-bit minimum for new keys. Verification result stands, but this key should be retired.`);
        }
      }
    }
  } catch { /* warnings are best-effort; import errors surface separately */ }
  return warnings;
}

// Canonical-base64url check per segment. Decoding stays tolerant (a
// debugger should show what liberal parsers see), but non-canonical
// segments — standard-alphabet '+'/'/' or non-zero trailing pad bits
// ('QR' where 'QQ' is canonical) — are flagged, since strict JWS
// stacks reject them. Mere '=' padding presence is not flagged.
export function hasNonCanonicalSegment(parts) {
  const segCanonical = (seg) => {
    try {
      const recanon = bytesToB64(b64urlToBytes(seg)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return recanon === seg.replace(/=+$/, '');
    } catch { return false; }
  };
  return (parts || []).some((seg) => !!seg && !segCanonical(seg));
}

// Header/payload security warnings shared by the Decode view and the
// verify-only path (verifying without decoding previously showed none of
// these, so an embedded-key or path-traversal-kid token could report a
// bare "Signature Valid"). Returns [{ cls, text }] in display order.
export function collectJwtWarnings(headerObj, payloadObj, parts, headerText, payloadText, { includeTimeClaims = false } = {}) {
  const warnings = [];
  if (!headerObj) return warnings;
  // kid is attacker-controlled metadata: values resembling filesystem
  // paths or shell metacharacters must never be trusted as key paths.
  if (headerObj.kid != null && /\.\.[\\/]|^[\\/]|[|;&$`'"\\]/.test(String(headerObj.kid))) {
    warnings.push({ cls: 'jwt-none-warn', text: 'Untrusted kid — this Key ID contains path or shell metacharacters (../, |, ;) and must never be used as a filesystem path or SQL fragment when resolving verification keys.' });
  }
  // Embedded-key headers: this tool never fetches jku/x5u or trusts
  // jwk/x5c, but a debugger should flag that the token carries its
  // own key material / key URL — backends must never trust either.
  const embedded = ['jku', 'x5u', 'jwk', 'x5c'].filter((k) => headerObj[k] != null);
  if (embedded.length) {
    warnings.push({ cls: 'jwt-none-warn', text: `Embedded key header (${embedded.join(', ')}) — the token carries its own key or key URL. This tool ignores it; a backend that trusts it accepts attacker-signed tokens.` });
  }
  if (headerObj.typ != null && String(headerObj.typ).toLowerCase() !== 'jwt') {
    warnings.push({ cls: 'jwt-none-warn', text: `Unusual typ "${String(headerObj.typ).slice(0, 40)}" — expected "JWT"; check the token is not a different JWS type being replayed here.` });
  }
  // crit: unknown/malformed critical extensions change payload semantics —
  // verification refuses them (RFC 7515 §4.3).
  const critErr = critHeaderError(headerObj);
  if (critErr) {
    warnings.push({ cls: 'jwt-none-warn', text: 'Critical header (crit) problem — ' + critErr });
  }
  // Duplicate JSON keys: JSON.parse kept only the last value, so other
  // parsers may read a different alg/claims than shown here.
  const dupHeaderKey = headerText ? findDuplicateKey(headerText) : null;
  if (dupHeaderKey !== null) {
    warnings.push({ cls: 'jwt-none-warn', text: `Duplicate header key "${dupHeaderKey}" — JSON.parse kept the last value; other parsers may disagree on this token.` });
  }
  const dupPayloadKey = payloadText ? findDuplicateKey(payloadText) : null;
  if (dupPayloadKey !== null) {
    warnings.push({ cls: 'jwt-none-warn', text: `Duplicate payload key "${dupPayloadKey}" — JSON.parse kept the last value; other parsers may disagree on this token.` });
  }
  if (hasNonCanonicalSegment(parts)) {
    warnings.push({ cls: 'badge warn', text: 'Non-canonical base64url — a segment uses the standard alphabet or non-zero pad bits; strict verifiers will reject this token.' });
  }
  if (includeTimeClaims && payloadObj) {
    // A non-number (or out-of-range) exp/nbf is malformed (RFC 7519
    // NumericDate): the signature can still verify, so say explicitly
    // that time-validity could not be established from these claims.
    for (const claim of ['exp', 'nbf']) {
      if (payloadObj[claim] != null && tsToUtc(payloadObj[claim]) === null) {
        warnings.push({ cls: 'badge warn', text: `Malformed ${claim} claim — expected a NumericDate (JSON number), got ${Array.isArray(payloadObj[claim]) ? 'array' : typeof payloadObj[claim]}; time-validity cannot be established from this claim.` });
      }
    }
  }
  return warnings;
}

async function importAsymmetricVerifyKey(secretOrKey, spec, normalizedAlg, headerKid) {
  const trimmed = String(secretOrKey).trim();
  const importAlg = spec.type === 'ECDSA'
    ? { name: 'ECDSA', namedCurve: spec.namedCurve }
    : { name: spec.name, hash: spec.hash };
  const label = spec.type === 'ECDSA' ? `ECDSA (${spec.namedCurve})` : 'RSA';

  if (trimmed.startsWith('{')) {
    // Duplicate keys are last-wins under JSON.parse: {"d":"AAAA","d":null}
    // would evade the private-member rejection below. Any JSON pasted here
    // is meant as a JWK/JWK Set, so reject duplicates outright.
    const dupKey = findDuplicateKey(trimmed);
    if (dupKey !== null) {
      throw new Error(`Duplicate key "${dupKey}" in pasted JWK/JWK Set — refusing to verify with a key whose JSON reading is ambiguous.`);
    }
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
    // Private JWK members are rejected like a private PEM: verification
    // needs only the public half, and silently stripping d/p/q/... would
    // normalize pasting private key material into a debugger.
    const privateMembers = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth']
      .filter((m) => hasOwn(parsed, m) && parsed[m] !== undefined && parsed[m] !== null);
    if (privateMembers.length) {
      throw new Error(`Private JWK rejected — the pasted JWK contains private member(s) (${privateMembers.join(', ')}). Paste the public JWK (kty/n/e or kty/crv/x/y only) for signature verification.`);
    }
    validateJwkCommon(parsed, normalizedAlg);
    // A JWK that names a different kid than the token header is the wrong
    // key for this token, however well-formed: refuse instead of reporting
    // a bare signature mismatch (or, worse, a match under the wrong key).
    assertKidBinding(parsed.kid, headerKid);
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

  // Match individual PEM header/footer markers non-greedily so single-line
  // space-separated PEM strings do not collapse the entire key body.
  const cleanKey = trimmed.replace(/-----\s*(?:BEGIN|END)\s+[^-]+?-----/gi, '').replace(/\s+/g, '');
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

  // alg is case-SENSITIVE and exact (RFC 7515 §4.1): "hs256", " HS256 " and
  // non-string alg values are all invalid — no trimming/coercion. hasOwn on
  // the null-prototype record keeps "constructor"/"__proto__" from matching.
  const normalizedAlg = typeof alg === 'string' ? alg : '';
  const spec = hasOwn(SUPPORTED_JWT_ALGORITHMS, normalizedAlg) ? SUPPORTED_JWT_ALGORITHMS[normalizedAlg] : undefined;
  if (!spec) {
    throw new Error(`Unsupported or unrecognized algorithm "${alg}". Supported: ${SUPPORTED_ALG_LIST}.`);
  }

  // Header strictness lives in the exported verifier itself (not only the
  // UI handler): decodable JSON object, no duplicate keys, crit rules —
  // a caller passing alg explicitly must not bypass them.
  let headerObj;
  let headerText;
  try {
    headerText = b64urlDecode(parts[0]);
    headerObj = JSON.parse(headerText);
  } catch {
    throw new Error('Invalid JWT header: could not decode the header segment (Base64URL/JSON).');
  }
  if (!isPlainJsonObject(headerObj)) {
    throw new Error('Invalid JWT header: header must be a JSON object.');
  }
  // The header alg must match the algorithm the caller asked to verify
  // with. Without this, a token whose header says RS256 but which is
  // HMAC-signed verifies as "HS256" — the exact alg-confusion surface
  // this verifier exists to close, for any caller passing a fixed alg.
  if (headerObj.alg !== normalizedAlg) {
    throw new Error(`Algorithm mismatch: token header alg is ${JSON.stringify(headerObj.alg ?? null)}, not ${normalizedAlg} — refusing to verify under a different algorithm than the token declares.`);
  }
  const critErr = critHeaderError(headerObj);
  if (critErr) throw new Error(critErr);
  // kid, when present, must be a string on every verification path (a
  // numeric/null kid must not silently bind to a JWK kid by coercion).
  if (headerObj.kid !== undefined && typeof headerObj.kid !== 'string') {
    throw new Error('Invalid kid header: "kid" must be a string (RFC 7515 §4.1.4).');
  }
  const dupHeaderKey = findDuplicateKey(headerText);
  if (dupHeaderKey !== null) {
    throw new Error(`Duplicate header key "${dupHeaderKey}" — refusing to verify a token whose JSON reading is ambiguous.`);
  }
  // Payload must be a JSON object (RFC 7519 claims set). A correctly
  // signed non-JSON / array payload is not a JWT and must not report
  // "Signature Valid" — the UI can reach Verify without Decode.
  let payloadText;
  let payloadObj;
  try {
    payloadText = b64urlDecode(parts[1]);
    payloadObj = JSON.parse(payloadText);
  } catch {
    throw new Error('Invalid JWT payload: could not decode the payload segment (Base64URL/JSON).');
  }
  if (!isPlainJsonObject(payloadObj)) {
    throw new Error('Invalid JWT payload: payload must be a JSON object (claims set).');
  }
  const dupPayloadKey = findDuplicateKey(payloadText);
  if (dupPayloadKey !== null) {
    throw new Error(`Duplicate payload key "${dupPayloadKey}" — refusing to verify a token whose JSON reading is ambiguous.`);
  }

  const signingInput = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  const signatureBytes = b64urlToBytes(parts[2]);

// Strict ASN.1 DER SEQUENCE structure check for pasted raw Base64 SPKI/PKCS#1
// public keys and X.509 certificates (covers EC P-256 91B through RSA-4096+).
function isAsn1DerPublicKey(bytes) {
  if (!bytes || bytes.length < 40 || bytes[0] !== 0x30) return false;
  const b1 = bytes[1];
  let len = 0;
  let hdr = 2;
  if (b1 < 0x80) {
    len = b1;
  } else {
    const numBytes = b1 & 0x7f;
    // Reject indefinite (0x80) and oversized length octets
    if (numBytes === 0 || numBytes > 4 || bytes.length < 2 + numBytes) return false;
    for (let i = 0; i < numBytes; i++) len = (len * 256) + bytes[2 + i];
    hdr = 2 + numBytes;
  }
  if (hdr + len !== bytes.length || hdr >= bytes.length) return false;
  const innerTag = bytes[hdr];
  // 0x30 = AlgorithmIdentifier SEQUENCE (SPKI/X.509), 0x02 = modulus INTEGER (PKCS#1 RSA)
  return innerTag === 0x30 || innerTag === 0x02;
}

  if (spec.type === 'HMAC') {
    let hmacKeyBytes = null; // set when an oct JWK supplies the raw key
    // Prevent Algorithm Confusion: user supplies an asymmetric PEM or JWK public key for a symmetric HMAC algorithm.
    // Also catches raw base64 SPKI/DER keys (no PEM armor) that would otherwise bypass the PEM check.
    if (typeof secretOrKey === 'string') {
      const trimmed = secretOrKey.trim();
      // OpenSSH public-key lines, including certificate and FIDO/security-key
      // variants (ssh-rsa-cert-v01@openssh.com, sk-ssh-ed25519@openssh.com,
      // sk-ecdsa-sha2-nistp256-cert-v01@openssh.com, ...): the plain
      // ssh-rsa/ssh-ed25519 check let those verify as HMAC secrets silently.
      if (/-----\s*BEGIN\s+(?:[A-Z0-9]+(?:\s+[A-Z0-9]+)*\s+KEY|CERTIFICATE|X509\s+CERTIFICATE)/i.test(trimmed) ||
          /^(?:ssh-[a-z0-9-]+(?:-cert-v01@openssh\.com)?|ecdsa-sha2-[a-z0-9]+(?:-cert-v01@openssh\.com)?|sk-(?:ssh-ed25519|ecdsa-sha2-nistp256)(?:-cert-v01)?@openssh\.com)\s+\S+/.test(trimmed)) {
        throw new Error(`Algorithm Confusion Protection: Token specifies symmetric HMAC (${normalizedAlg}), but the provided key appears to be a PEM key or certificate. Symmetric verification with a public key is a known security vulnerability.`);
      }
      // JWK / JWK Set secrets: asymmetric entries (single or inside
      // {"keys":[...]}) are confusion; a single oct entry supplies the
      // decoded key bytes. Ordinary JSON-looking secrets stay literal.
      hmacKeyBytes = resolveHmacJwkSecret(trimmed, normalizedAlg, headerObj.kid);
      // Check raw Base64/Base64URL SPKI/DER public keys of any curve/modulus
      // size (EC P-256 starts at ~124 chars / 91 bytes, RSA-1024 at ~216 chars).
      const b64chars = trimmed.replace(/\s+/g, '');
      if (b64chars.length >= 60 && /^[A-Za-z0-9+/=_-]+$/.test(b64chars)) {
        try {
          const der = b64urlToBytes(b64chars);
          if (isAsn1DerPublicKey(der)) {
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
      hmacKeyBytes || new TextEncoder().encode(secretOrKey),
      { name: 'HMAC', hash: spec.hash },
      false,
      ['verify']
    );

    return await crypto.subtle.verify('HMAC', cryptoKey, signatureBytes, signingInput);
  } else if (spec.type === 'RSA') {
    const cryptoKey = await importAsymmetricVerifyKey(secretOrKey, spec, normalizedAlg, headerObj.kid);
    const verifyAlg = spec.name === 'RSA-PSS'
      ? { name: 'RSA-PSS', saltLength: spec.saltLength }
      : 'RSASSA-PKCS1-v1_5';
    return await crypto.subtle.verify(verifyAlg, cryptoKey, signatureBytes, signingInput);
  } else if (spec.type === 'ECDSA') {
    const cryptoKey = await importAsymmetricVerifyKey(secretOrKey, spec, normalizedAlg, headerObj.kid);
    // JWS ES256/ES384/ES512 uses fixed-width IEEE P1363 (r || s) signatures.
    if (signatureBytes.length !== spec.coordBytes * 2) return false;
    return await crypto.subtle.verify({ name: 'ECDSA', hash: spec.hash }, cryptoKey, signatureBytes, signingInput);
  }
}

// JS Dates only span ±8.64e12 seconds — refuse out-of-range claims instead of
// showing a wrapped/absurd date (e.g. exp:99999999999 -> year 5138).
const JWT_TS_MAX = 8640000000000;
export function tsToUtc(ts) {
  // RFC 7519 NumericDate is a JSON number; a string exp/iat/nbf is
  // malformed and must surface as Invalid, not be honoured as a date.
  const n = typeof ts === 'number' ? ts : NaN;
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n) > JWT_TS_MAX) return null;
  const d = new Date(n * 1000);
  if (isNaN(d.getTime())) return null;
  return d.toUTCString();
}

export function tsToMs(ts) {
  const n = typeof ts === 'number' ? ts : NaN;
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
    const secret = $('jwtSecretKey')?.value || '';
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
    // Keep the decoded texts: JSON.parse is last-wins for duplicate keys, so
    // a header like {"alg":"none","alg":"HS256"} would otherwise decode and
    // verify as HS256 with no hint of the differential.
    let headerText = '';
    let payloadText = '';

    try {
      headerText = b64urlDecode(parts[0]);
      header = JSON.parse(headerText);
      headerOk = true;
      $('jwtHeader').textContent = prettyJson(header);
    } catch {
      $('jwtHeader').textContent = 'Could not decode header (invalid Base64URL/JSON)';
    }

    try {
      payloadText = b64urlDecode(parts[1]);
      payload = JSON.parse(payloadText);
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
        hc.appendChild(makeMetaRow('Algorithm (alg)', typeof headerObj.alg === 'string'
          ? headerObj.alg.slice(0, 64)
          : (headerObj.alg == null ? '—' : `(non-string ${Array.isArray(headerObj.alg) ? 'array' : typeof headerObj.alg})`)));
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
        const algIsString = typeof headerObj.alg === 'string';
        const rawAlg = algIsString ? headerObj.alg : '';
        const algLower = rawAlg.toLowerCase();

        if (!algIsString && headerObj.alg != null) {
          const warn = document.createElement('div');
          warn.className = 'jwt-none-warn';
          warn.textContent = 'Invalid alg — the "alg" header parameter must be a string (RFC 7515 §4.1); this token carries a non-string value that strict verifiers reject.';
          aw.appendChild(warn);
        } else if (!rawAlg) {
          const warn = document.createElement('div');
          warn.className = 'jwt-none-warn';
          warn.textContent = 'Missing alg — token header has no "alg" field. A verifier cannot know how (or whether) to check the signature.';
          aw.appendChild(warn);
        } else if (algLower === 'none') {
          const warn = document.createElement('div');
          warn.className = 'jwt-none-warn';
          warn.textContent = 'Alg:none vulnerability — token specifies algorithm "none" and requires no cryptographic signature. Never accept unsigned tokens in production.';
          aw.appendChild(warn);
        } else if (SUPPORTED_JWT_ALGORITHMS[rawAlg]) {
          // Supported algorithms first (exact, case-sensitive match): HS256/384/512
          // are standard HMAC, not "confusion risk" on their own — the confusion
          // warning is for unknown hs* variants that can't be verified here.
          if (algLower.startsWith('hs')) {
            aw.appendChild(makeBadge('ok', 'Algorithm ' + rawAlg));
            aw.appendChild(document.createTextNode(' Standard HMAC algorithm specified. Ensure backends never accept public keys as HMAC secrets.'));
          } else {
            aw.appendChild(makeBadge('ok', 'Algorithm ' + rawAlg));
            aw.appendChild(document.createTextNode(' Standard signature algorithm specified.'));
          }
        } else if (SUPPORTED_JWT_ALGORITHMS[rawAlg.toUpperCase()]) {
          // Right algorithm, wrong case: alg values are case-sensitive, so a
          // strict verifier rejects "hs256" even though the intent is obvious.
          const warn = document.createElement('div');
          warn.className = 'badge warn';
          warn.textContent = `Algorithm names are case-sensitive — "${rawAlg}" is not "${rawAlg.toUpperCase()}"; strict verifiers will reject this token.`;
          aw.appendChild(warn);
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
        // Shared with the verify-only path (collectJwtWarnings): dangerous
        // kid, embedded jku/x5u/jwk/x5c, unusual typ, crit, duplicate keys,
        // non-canonical base64url. Time-claim notes are verify-only here —
        // the token-claims panel already badges invalid exp/nbf/iat.
        for (const w of collectJwtWarnings(headerObj, payloadObj, parts, headerText, payloadText)) {
          const warn = document.createElement('div');
          warn.className = w.cls;
          warn.textContent = w.text;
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

        // Timing claims: iat (NumericDate must be a JSON number)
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
      // Only a truly empty secret is missing for HMAC; asymmetric PEM/JWK
      // inputs trim whitespace-only values to empty below once spec is known.
      const secretRaw = jwtSecretKey ? jwtSecretKey.value : '';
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
      let activeHeaderText = '';
      let activePayloadText = '';
      {
        const parts = token.split('.');
        if (parts.length >= 2) {
          try {
            activeHeaderText = b64urlDecode(parts[0]);
            activeHeader = JSON.parse(activeHeaderText);
          } catch {
            activeHeader = null;
          }
          try { activePayloadText = b64urlDecode(parts[1]); } catch { activePayloadText = ''; }
        }
      }
      if (!isPlainJsonObject(activeHeader)) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Header'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Could not parse JWT header JSON object — click Decode Token first.'));
        return;
      }

      // Duplicate keys are a parser-differential hazard ({"alg":"none",
      // "alg":"HS256"}): refuse rather than verify a reading other stacks
      // may not share.
      const dupHeaderKey = activeHeaderText ? findDuplicateKey(activeHeaderText) : null;
      const dupPayloadKey = activePayloadText ? findDuplicateKey(activePayloadText) : null;
      if (dupHeaderKey !== null || dupPayloadKey !== null) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Duplicate JSON Key'));
        jwtVerifyStatus.appendChild(document.createTextNode(` ${dupHeaderKey !== null ? 'Header' : 'Payload'} contains the duplicate key "${dupHeaderKey !== null ? dupHeaderKey : dupPayloadKey}" — refusing to verify a token whose JSON reading is ambiguous.`));
        return;
      }

      // crit extensions alter semantics this tool cannot evaluate (RFC 7515 §4.3).
      const critErr = critHeaderError(activeHeader);
      if (critErr) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Critical Header Problem'));
        jwtVerifyStatus.appendChild(document.createTextNode(' ' + critErr));
        return;
      }

      const rawAlg = activeHeader && activeHeader.alg;
      if (rawAlg != null && typeof rawAlg !== 'string') {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Algorithm'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Token header "alg" must be a string (RFC 7515 §4.1) — this token carries a non-string value.'));
        return;
      }
      if (!rawAlg || !String(rawAlg).trim()) {
        jwtVerifyStatus.appendChild(makeBadge('err', 'Missing Algorithm'));
        jwtVerifyStatus.appendChild(document.createTextNode(' Token header does not specify an "alg" field.'));
        return;
      }

      const normalizedAlg = String(rawAlg);
      if (normalizedAlg.toLowerCase() === 'none') {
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

      const secret = spec.type === 'HMAC' ? secretRaw : (secretRaw && secretRaw.trim() ? secretRaw : '');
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
      // verification completion doesn't erase the warning badge. Measured in
      // decoded key bytes: an oct JWK wrapping a 3-byte key is weak however
      // long its JSON text is.
      const isWeakHmac = spec.type === 'HMAC' && hmacKeyByteLength(secret) < 8;
      const appendWeakSecretWarning = () => {
        if (!isWeakHmac) return;
        jwtVerifyStatus.appendChild(document.createTextNode(' '));
        jwtVerifyStatus.appendChild(makeBadge('warn', 'Weak Secret'));
        jwtVerifyStatus.appendChild(document.createTextNode(' HMAC key is shorter than 8 bytes and can be brute-forced — use a longer, high-entropy secret.'));
      };
      // Verify-only must surface the same header warnings as Decode
      // (embedded jku/x5u/jwk/x5c, dangerous kid, unusual typ,
      // non-canonical base64url) plus malformed exp/nbf and weak-key
      // notes — a bare "Signature Valid" hid all of them.
      let activePayload = null;
      try { activePayload = JSON.parse(activePayloadText); } catch { activePayload = null; }
      const verifyWarnings = collectJwtWarnings(
        activeHeader,
        isPlainJsonObject(activePayload) ? activePayload : null,
        token.split('.'),
        activeHeaderText,
        activePayloadText,
        { includeTimeClaims: true }
      );
      for (const text of jwtKeyWarnings(secret)) {
        verifyWarnings.push({ cls: 'badge warn', text });
      }
      const appendVerifyWarnings = () => {
        for (const w of verifyWarnings) {
          const warn = document.createElement('div');
          warn.className = w.cls;
          warn.textContent = w.text;
          jwtVerifyStatus.appendChild(warn);
        }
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
              if (isPlainJsonObject(pay)) {
                if (pay.exp != null) {
                  const expMs = tsToMs(pay.exp);
                  if (Number.isFinite(expMs) && now > expMs) timeNote = ' Note: token is expired (signature is correct but exp is in the past).';
                }
                if (!timeNote && pay.nbf != null) {
                  const nbfMs = tsToMs(pay.nbf);
                  if (Number.isFinite(nbfMs) && now < nbfMs) timeNote = ' Note: token is not yet valid (nbf is in the future).';
                }
              }
            }
          } catch { /* time note is best-effort */ }
          jwtVerifyStatus.appendChild(makeBadge('ok', 'Signature Valid'));
          jwtVerifyStatus.appendChild(document.createTextNode(` Valid ${normalizedAlg} signature.${timeNote}`));
        } else {
          jwtVerifyStatus.appendChild(makeBadge('err', 'Invalid Signature'));
          jwtVerifyStatus.appendChild(document.createTextNode(' Signature mismatch. Secret key or payload is incorrect.'));
        }
        appendVerifyWarnings();
        appendWeakSecretWarning();
      } catch (err) {
        if (verifyRun !== jwtVerifySeq) return;
        clearChildren(jwtVerifyStatus);
        jwtVerifyStatus.appendChild(makeBadge('err', 'Verification Failed'));
        jwtVerifyStatus.appendChild(document.createTextNode(' ' + err.message));
        appendVerifyWarnings();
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
        wasVerifying: !!(jwtVerifyBtn && jwtVerifyBtn.disabled),
        verifyStatus: jwtVerifyStatus ? jwtVerifyStatus.innerHTML : '',
      };
      jwtVerifySeq++;
      if (jwtVerifyBtn) jwtVerifyBtn.disabled = false;
      if (jwtVerifyCancelBtn) jwtVerifyCancelBtn.classList.add('is-hidden');
      if (jwtVerifyStatus) jwtVerifyStatus.setAttribute('aria-busy', 'false');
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
          if (!snapshot.wasStale && !snapshot.wasVerifying && snapshot.verifyStatus && jwtVerifyStatus) {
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

