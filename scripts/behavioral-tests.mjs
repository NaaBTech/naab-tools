/**
 * NaaB Tools — behavioral regression suite (Node, no dependencies).
 * Executes the project's pure logic (validators, CIDR math, codecs, MD5/SHA-3,
 * AES-GCM roundtrips, JWT sign/verify, unicode truncation, UUID shapes,
 * fuzz roundtrips) against known vectors + an independent
 * OpenSSL reference. Run: `node scripts/behavioral-tests.mjs` (exit 1 on failure).
 * Wired into CI after `node --check`. Pure modules only — no DOM needed.
 * Requires Node >= 18 (global WebCrypto + optional chaining).
 */
import { webcrypto } from 'node:crypto';
// Pre-Node19 has no global crypto: fall back to node:crypto's WebCrypto so
// the AES/UUID sections skip gracefully instead of throwing ReferenceError.
if (typeof globalThis.crypto === 'undefined') {
  try { globalThis.crypto = webcrypto; } catch { /* best-effort */ }
}
import { isIPv4, isIPv6, isDomain, isHostname } from '../js/core/validators.js';
import { ip2num, num2ip, cidrMask, isPrivateCidrTarget } from '../js/tools/cidr.js';
import { hexEncode, hexDecode, rot13, baseNEncode, baseNDecode, detectFormat } from '../js/tools/encoder.js';
import { md5, hmacMd5, sha3_pure } from '../js/tools/hash.js';
import { deriveAesKey, buildV1Payload, parseAesPayload, AES_DEFAULT_ITERATIONS, AES_SALT_LEN, AES_IV_LEN, AES_TAG_LEN } from '../js/tools/aes.js';
import { tsToUtc, tsToMs, SUPPORTED_JWT_ALGORITHMS, verifyJwtSignature } from '../js/tools/jwt.js';
import { truncateSafe, b64encode, b64decode, b64urlEncode, b64urlDecode } from '../js/core/utils.js';
import { hasUnsafeIntegers, findDuplicateKey } from '../js/tools/json.js';

let pass = 0, fail = 0;
function eq(name, got, want) {
  if (got === want) pass++;
  else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(String(got)).slice(0, 120)} want ${JSON.stringify(String(want)).slice(0, 120)}`); }
}
function ok(name, cond) { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } }
const te = new TextEncoder(), td = new TextDecoder('utf-8', { fatal: true });

// --- validators ---
eq('ipv4 ok', isIPv4('192.168.1.1'), true);
eq('ipv4 leading-zero rejected', isIPv4('192.168.001.001'), false);
eq('ipv4 out of range', isIPv4('999.1.1.1'), false);
eq('ipv6 loopback', isIPv6('::1'), true);
eq('ipv6 with zone', isIPv6('fe80::1%eth0'), true);
eq('ipv6 RFC6874 encoded zone', isIPv6('fe80::1%25eth0'), true);
eq('ipv6 empty zone rejected', isIPv6('fe80::1%'), false);
eq('ipv6 empty %25 zone rejected', isIPv6('fe80::1%25'), false);
eq('ipv6 truncated rejected', isIPv6('fe80:1'), false);
eq('ipv6 embedded leading-zero rejected', isIPv6('::ffff:1.2.3.04'), false);
eq('ipv6 embedded ok', isIPv6('::ffff:1.2.3.4'), true);
eq('domain ok', isDomain('example.com'), true);
eq('domain trailing-dot FQDN', isDomain('example.com.'), true);
eq('domain _dmarc allowed (DNS)', isDomain('_dmarc.example.com'), true);
eq('hostname rejects underscore', isHostname('_dmarc.example.com'), false);
eq('hostname ok', isHostname('attacker.example.com'), true);
eq('hostname rejects unicode', isHostname('münchen.de'), false);
eq('hostname rejects single label', isHostname('intranet'), false);
eq('domain accepts unicode IDN', isDomain('münchen.de'), true);

// --- cidr ---
eq('ip2num', ip2num('192.168.1.0'), 3232235776);
eq('num2ip roundtrip', num2ip(ip2num('10.0.0.1')), '10.0.0.1');
eq('cidrMask /24', cidrMask(24) >>> 0, 0xFFFFFF00);
eq('private 10.x', isPrivateCidrTarget('10.5.6.7'), true);
eq('TEST-NET-2 exact private', isPrivateCidrTarget('198.51.100.23'), true);
eq('near TEST-NET-2 public', isPrivateCidrTarget('198.51.101.1'), false);
eq('TEST-NET-3 exact private', isPrivateCidrTarget('203.0.113.9'), true);
eq('near TEST-NET-3 public', isPrivateCidrTarget('203.0.114.1'), false);
eq('benchmark 198.19.x private', isPrivateCidrTarget('198.19.0.1'), true);
eq('198.20.x public', isPrivateCidrTarget('198.20.0.1'), false);
eq('8.8.8.8 public', isPrivateCidrTarget('8.8.8.8'), false);
eq('TEST-NET-1 exact private', isPrivateCidrTarget('192.0.2.1'), true);
eq('near TEST-NET-1 public', isPrivateCidrTarget('192.0.32.1'), false);
eq('benchmark 198.18.x private', isPrivateCidrTarget('198.18.0.1'), true);

// --- codecs ---
for (const s of ['hello', 'سلام 😀', 'a'.repeat(1000)]) {
  eq('b64 rt len=' + s.length, b64decode(b64encode(s)), s);
  eq('hex rt len=' + s.length, hexDecode(hexEncode(s)), s);
  eq('bin rt len=' + s.length, baseNDecode(baseNEncode(s, 2), 2), s);
}
eq('rot13 involution', rot13(rot13('Hello, World!')), 'Hello, World!');
eq('detect b64url segment', detectFormat('eyJzdWIiOiIx-MjM0_In0abc')?.format, 'b64url');
eq('timestamp is not hex', detectFormat('1700000000'), null);

// --- json precision + duplicate keys ---
eq('bigint unsafe', hasUnsafeIntegers('{"id": 9007199254745993}'), true);
eq('safe int ok', hasUnsafeIntegers('{"a": 42}'), false);
eq('string digits ignored', hasUnsafeIntegers('{"h": "9007199254745993"}'), false);
eq('float ignored', hasUnsafeIntegers('{"a": 1.5}'), false);
eq('dup top', findDuplicateKey('{"a": 1, "a": 2}'), 'a');
eq('no dup', findDuplicateKey('{"a": 1, "b": 2}'), null);
eq('nested dup', findDuplicateKey('{"o": {"x": 1, "x": 2}}'), 'x');
eq('array values ignored', findDuplicateKey('["a", "a"]'), null);

// --- hash vectors (FIPS 202 / RFC 2202) ---
eq('md5("")', md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
eq('md5("abc")', md5('abc'), '900150983cd24fb0d6963f7d28e17f72');
eq('hmac-md5 RFC2202', hmacMd5('key', 'The quick brown fox jumps over the lazy dog'), '80070713463e7749b90c2dc24911e275');
{
  const h = (bytes) => sha3_pure(256, bytes); // returns lowercase hex
  eq('sha3-256("")', h(te.encode('')), 'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  eq('sha3-256("abc")', h(te.encode('abc')), '3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532');
  eq('sha3-256("hello")', h(te.encode('hello')), '3338be694f50c5f338814986cdf0686453a888b84f424d792af4b9202398f392');
  eq('sha3-256(fox)', h(te.encode('The quick brown fox jumps over the lazy dog')), '69070dda01975c8c120c3aada1b282394e7f032fa9cf32f4cb2259a0897dfc04');
}

// --- AES-GCM live roundtrips (WebCrypto) ---
{
  const rndSalt = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; };
  for (const msg of ['hello', 'سلام دنیا 🔐', 'x'.repeat(5000)]) {
    const salt = rndSalt(AES_SALT_LEN), iv = rndSalt(AES_IV_LEN);
    const key = await deriveAesKey('correct horse battery staple 🌱', salt, AES_DEFAULT_ITERATIONS);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: AES_TAG_LEN * 8 }, key, te.encode(msg)));
    const parsed = parseAesPayload(buildV1Payload(salt, iv, ct, AES_DEFAULT_ITERATIONS));
    eq('aes version len=' + msg.length, parsed.version, 'v1');
    const k2 = await deriveAesKey('correct horse battery staple 🌱', parsed.salt, parsed.iterations);
    eq('aes roundtrip len=' + msg.length, td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: parsed.iv, tagLength: AES_TAG_LEN * 8 }, k2, parsed.ct)), msg);
  }
  const salt = rndSalt(AES_SALT_LEN), iv = rndSalt(AES_IV_LEN);
  const key = await deriveAesKey('pw', salt, AES_DEFAULT_ITERATIONS);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, te.encode('secret')));
  const tampered = Uint8Array.from(ct); tampered[0] ^= 1;
  let threw = false;
  try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, tampered); } catch { threw = true; }
  ok('aes tamper rejected by GCM tag', threw);
  const wrong = await deriveAesKey('wrong', salt, AES_DEFAULT_ITERATIONS);
  threw = false;
  try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, wrong, ct); } catch { threw = true; }
  ok('aes wrong passphrase fails', threw);
  for (const bad of [1000, 2000000]) {
    threw = false;
    try { await deriveAesKey('p', rndSalt(16), bad); } catch { threw = true; }
    ok('aes iteration bound ' + bad, threw);
  }
  // legacy magic-less payload
  {
    const s2 = rndSalt(AES_SALT_LEN), v2 = rndSalt(AES_IV_LEN);
    const k = await deriveAesKey('legacy-pw', s2, AES_DEFAULT_ITERATIONS);
    const c2 = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: v2, tagLength: 128 }, k, te.encode('old format')));
    const parsed = parseAesPayload(new Uint8Array([...s2, ...v2, ...c2]));
    eq('legacy version', parsed.version, 'legacy');
    const k2 = await deriveAesKey('legacy-pw', parsed.salt, parsed.iterations);
    eq('legacy roundtrip', td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: parsed.iv, tagLength: 128 }, k2, parsed.ct)), 'old format');
  }
}

// --- JWT time + live HS256 ---
eq('tsToUtc(0)', tsToUtc(0), 'Thu, 01 Jan 1970 00:00:00 GMT');
eq('tsToMs(1)', tsToMs(1), 1000);
eq('tsToUtc absurd null', tsToUtc(99999999999999), null);
ok('6 algs supported', Object.keys(SUPPORTED_JWT_ALGORITHMS).length === 6);
{
  const nodeCrypto = await import('node:crypto');
  const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ sub: '123', exp: Math.floor(Date.now() / 1000) + 3600 }));
  const sig = nodeCrypto.createHmac('sha256', 'test-secret-123').update(header + '.' + payload).digest();
  const token = `${header}.${payload}.${b64u(sig)}`;
  eq('HS256 self-verify', await verifyJwtSignature(token, 'test-secret-123', 'HS256'), true);
  eq('HS256 wrong secret', await verifyJwtSignature(token, 'wrong-secret', 'HS256'), false);
  eq('HS256 whitespace-wrapped', await verifyJwtSignature(token.slice(0, 20) + '\n' + token.slice(20), 'test-secret-123', 'HS256'), true);
}

// --- base64 strictness ---
ok('b64 "==" rejected', (() => { try { b64decode('=='); return false; } catch { return true; } })());

// --- unicode truncation ---
{
  const zwj = '👨‍👩‍👧‍👦x'.repeat(10);
  const cut = truncateSafe(zwj, 10);
  const loneRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  ok('truncateSafe ZWJ intact', cut.length <= 12 && !loneRe.test(cut) && [...cut].length <= 10);
  eq('truncateSafe negative budget', truncateSafe('hello', -5), '');
  eq('truncateSafe zero budget', truncateSafe('hello', 0), '');
  eq('b64url emoji rt', b64urlDecode(b64urlEncode('🔐 test')), '🔐 test');
  let threw = false;
  try { b64decode('Y'); } catch { threw = true; }
  ok('b64decode rejects len%4==1', threw);
  for (let i = 0; i < 200; i++) {
    const s = String.fromCodePoint(0x1F600 + (i % 80)).repeat(1 + (i % 5));
    for (let k = 0; k <= s.length; k++) {
      if (loneRe.test(truncateSafe(s, k))) { fail++; console.log(`FAIL lone surrogate k=${k}`); break; }
    }
    pass++;
  }
}

// --- UUID shapes (smoke: WebCrypto-backed generation) ---
{
  const v4re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const batch = Array.from({ length: 200 }, () => crypto.randomUUID());
  ok('randomUUID v4 shape x200', batch.every((u) => v4re.test(u)));
  ok('randomUUID unique x200', new Set(batch).size === 200);
}

// --- fuzz: malformed adversarial strings (lone surrogates must never throw;
// truncation must not TEAR a valid pair — pre-existing lone surrogates in the
// input are preserved as-is, never amplified) ---
{
  const malformed = ['\uD800', '\uDC00', 'a\uD800b', '\uD800\uD800', '\uDC00\uD800', 'x\uDFFFy'];
  for (const s of malformed) {
    let threw = false, out = '';
    try { out = truncateSafe(s, 2); } catch { threw = true; }
    ok('malformed trunc no-throw len=' + s.length, threw === false);
    ok('malformed trunc bounded', out.length <= s.length);
  }
  // Well-formed pairs must never be torn by truncation.
  const pair = 'a\uD83D\uDE00b';
  let torn = false;
  for (let k = 0; k <= pair.length; k++) {
    const t = truncateSafe(pair, k);
    if (/[\uD800-\uDBFF]$/.test(t) && t.length < pair.length) {
      const next = pair[t.length];
      if (next >= '\uDC00' && next <= '\uDFFF') torn = true;
    }
  }
  ok('well-formed pair never torn', !torn);
}

// --- fuzz: well-formed adversarial strings (code points, never torn surrogates) ---
{
  const rnd = (() => { let s = 0x12345678; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; })();
  const cps = [];
  for (const p of ['abcXYZ019', 'سلامدنیا', '😀🔐👨‍👩‍👧‍👦', '日本語テスト', '𐀀￿', '\x00\x01\x02ÿþ', ' \t\n', '!"#$%&\'()*'])
    for (const ch of p) cps.push(ch);
  const loneRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  for (let i = 0; i < 300; i++) {
    let s = '';
    const len = Math.floor(rnd() * 60);
    for (let j = 0; j < len; j++) s += cps[Math.floor(rnd() * cps.length)];
    eq('fuzz b64 #' + i, b64decode(b64encode(s)), s);
    eq('fuzz hex #' + i, hexDecode(hexEncode(s)), s);
    eq('fuzz bin #' + i, baseNDecode(baseNEncode(s, 2), 2), s);
    ok('fuzz trunc-safe #' + i, !loneRe.test(truncateSafe(s, Math.floor(rnd() * (s.length + 2)))));
  }
}

// --- fuzz: IPv4 algebra + mask complements ---
{
  const rnd = (() => { let s = 0x87654321; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; })();
  for (let i = 0; i < 500; i++) {
    const ip = `${Math.floor(rnd() * 256)}.${Math.floor(rnd() * 256)}.${Math.floor(rnd() * 256)}.${Math.floor(rnd() * 256)}`;
    eq('fuzz ip rt #' + i, num2ip(ip2num(ip)), ip);
  }
  for (let p = 0; p <= 32; p++) {
    const m = cidrMask(p) >>> 0, w = (~cidrMask(p)) >>> 0;
    ok(`mask/wildcard /${p}`, ((m | w) >>> 0) === 0xFFFFFFFF);
    ok(`mask popcount /${p}`, m.toString(2).replace(/0/g, '').length === p);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
