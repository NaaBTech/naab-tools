/**
 * NaaB Tools — behavioral regression suite (Node, no dependencies).
 * Executes the project's pure logic (validators, CIDR math, codecs, MD5/SHA-3,
 * AES-GCM roundtrips, JWT sign/verify, regex matcher + ReDoS guards, line/word
 * diff, dork query roundtrips, DoH outcome classification, code-screenshot
 * tokenizer/layout, unicode truncation, UUID shapes, fuzz roundtrips) against
 * known vectors + an independent OpenSSL reference.
 * Run: `node scripts/behavioral-tests.mjs` (exit 1 on failure).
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
import { hexEncode, hexDecode, rot13, baseNEncode, baseNDecode, detectFormat, urlDecode, encHtmlUnescape } from '../js/tools/encoder.js';
import { md5, md5RawBytes, hmacMd5, hmacMd5Bytes, sha3_pure, hmacSha3 } from '../js/tools/hash.js';
import { deriveAesKey, buildV1Payload, parseAesPayload, parseLegacyPayload, AES_DEFAULT_ITERATIONS, AES_SALT_LEN, AES_IV_LEN, AES_TAG_LEN, AES_MAX_PLAIN_BYTES, AES_MAX_CIPHER_BYTES } from '../js/tools/aes.js';
import { tsToUtc, tsToMs, SUPPORTED_JWT_ALGORITHMS, verifyJwtSignature, critHeaderError, collectJwtWarnings, hmacKeyByteLength, jwtKeyWarnings } from '../js/tools/jwt.js';
import { parseUnixTimestamp } from '../js/tools/ts.js';
import { truncateSafe, b64encode, b64decode, b64urlEncode, b64urlDecode, b64urlToBytes, attachFileDrop } from '../js/core/utils.js';
import { hasUnsafeIntegers, hasJsonOverflow, hasJsonNegativeZero, maxJsonDepth, findDuplicateKey, findJsonSyntaxError, jsonKeyOrderChanged } from '../js/tools/json.js';
import { findMatches, hasNestedQuantifier, hasSlowShape, sanitizeFlags, formatRegexCopyItem, formatRegexCopy, maxOptionalChainRun, RX_MAX_MATCHES, RX_SLOW_TEXT } from '../js/tools/regex.js';
import { diffLines, splitLines, wordDiff, formatDiffCopyLine, formatDiffCopy, DIFF_MAX_LINES } from '../js/tools/diff.js';
import { buildDorkQuery, parseDorkQuery, isUnstructuredDork, quoteIfNeeded } from '../js/tools/dork.js';
import { summarizeDohResults, parseHackertargetDoh, isPrivateIpTarget, normalizeDohAnswer, domainToAscii, extractIpGeoFields, readCappedText, providerFailureMessage } from '../js/tools/ipdns.js';
import { isValidContactEmail } from '../js/tools/contact.js';
import { tokenizeLine, tokenizeLines, layoutShot, strCols, SHOT_LANGS } from '../js/tools/codeshot.js';
import { formatOneUuid } from '../js/tools/uuid.js';
import { parseCron, explainCron, getNextCronRuns, cronNeverOccurs } from '../js/tools/crontab.js';
import { octalToSymbolic, symbolicToOctal, matrixToOctal, octalToMatrix, describePermissions, buildChmodCommand } from '../js/tools/chmod.js';
import { isValidIsoDate } from './iso-date.mjs';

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
eq('ipv6 uncompressed embedded ok', isIPv6('0:0:0:0:0:ffff:192.168.1.1'), true);
eq('ipv6 space before embedded rejected', isIPv6('::ffff: 1.2.3.4'), false);
eq('domain ok', isDomain('example.com'), true);
eq('domain trailing-dot FQDN', isDomain('example.com.'), true);
eq('domain _dmarc allowed (DNS)', isDomain('_dmarc.example.com'), true);
eq('hostname rejects underscore', isHostname('_dmarc.example.com'), false);
eq('hostname ok', isHostname('attacker.example.com'), true);
eq('hostname rejects unicode', isHostname('münchen.de'), false);
eq('hostname rejects single label', isHostname('intranet'), false);
eq('domain accepts unicode IDN', isDomain('münchen.de'), true);
eq('domain IDN punycode >63B rejected', isDomain('\u3042'.repeat(58) + '.com'), false);
eq('domain IDN short label ok', isDomain('\u3042'.repeat(20) + '.com'), true);
// HTML entity decode: WHATWG C1 remap, FFFD substitution, case-sensitive names.
eq('html C1 remap euro', encHtmlUnescape('&#128;'), '€');
eq('html C1 remap ldquo', encHtmlUnescape('&#147;'), '“');
eq('html surrogate becomes FFFD', encHtmlUnescape('&#xD800;'), '�');
eq('html out-of-range becomes FFFD', encHtmlUnescape('&#x110000;'), '�');
eq('html AMP uppercase decodes', encHtmlUnescape('&AMP;'), '&');
eq('html mixed-case stays literal', encHtmlUnescape('&Amp;'), '&Amp;');
eq('html nbsp is U+00A0', encHtmlUnescape('a&nbsp;b').charCodeAt(1), 0xA0);
eq('html named eacute/gamma/infin', encHtmlUnescape('&eacute;&gamma;&infin;'), 'éγ∞');
eq('html named ne/le/frac12/sup2', encHtmlUnescape('&ne;&le;&frac12;&sup2;'), '≠≤½²');
eq('html Tab/NewLine', encHtmlUnescape('a&Tab;b&NewLine;c'), 'a\tb\nc');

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
// Reserved non-unicast targets must never reach public lookup services.
eq('ipv4 multicast 224/4 blocked', isPrivateIpTarget('224.0.0.1'), true);
eq('ipv4 SSDP multicast blocked', isPrivateIpTarget('239.255.255.250'), true);
eq('ipv4 unicast 223/8 allowed', isPrivateIpTarget('223.255.255.255'), false);
eq('ipv6 all-nodes multicast blocked', isPrivateIpTarget('ff02::1'), true);
eq('ipv6 multicast blocked', isPrivateIpTarget('ff05::2'), true);
eq('ipv6 site-local blocked', isPrivateIpTarget('fec0::1'), true);
eq('ipv6 documentation 3fff::/20 blocked', isPrivateIpTarget('3fff::1'), true);
eq('ipv6 ORCHID blocked', isPrivateIpTarget('2001:10::1'), true);
eq('ipv6 ORCHIDv2 blocked', isPrivateIpTarget('2001:20::1'), true);
eq('ipv6 ipv4-compatible blocked', isPrivateIpTarget('::8.8.8.8'), true);
eq('ipv6 uncompressed loopback blocked', isPrivateIpTarget('0000:0000:0000:0000:0000:0000:0000:0001'), true);
eq('ipv6 uncompressed unspecified blocked', isPrivateIpTarget('0:0:0:0:0:0:0:0'), true);
eq('ipv6 uncompressed ipv4-mapped loopback hex blocked', isPrivateIpTarget('0:0:0:0:0:ffff:7f00:1'), true);
eq('ipv6 uncompressed ipv4-mapped private dotted blocked', isPrivateIpTarget('0:0:0:0:0:ffff:192.168.1.1'), true);
eq('ipv6 uncompressed ipv4-mapped public allowed', isPrivateIpTarget('0:0:0:0:0:ffff:8.8.8.8'), false);
eq('ipv6 zero-padded ULA blocked', isPrivateIpTarget('fd00:0000:0000:0000::1'), true);
eq('ipv6 zero-padded documentation blocked', isPrivateIpTarget('2001:0db8:0000::1'), true);
eq('nat64 embedded private blocked', isPrivateIpTarget('64:ff9b::7f00:1'), true);
eq('nat64 embedded public allowed', isPrivateIpTarget('64:ff9b::808:808'), false);
eq('nat64 local-use prefix blocked', isPrivateIpTarget('64:ff9b:1::1'), true);
eq('6to4 embedded private blocked', isPrivateIpTarget('2002:7f00:1::1'), true);
eq('6to4 embedded public allowed', isPrivateIpTarget('2002:808:808::1'), false);
eq('onion special-use blocked', isPrivateIpTarget('foo.onion'), true);
eq('localdomain blocked', isPrivateIpTarget('host.localdomain'), true);
eq('alt special-use blocked', isPrivateIpTarget('x.alt'), true);
eq('public ipv4 still allowed', isPrivateIpTarget('8.8.8.8'), false);
eq('public ipv6 still allowed', isPrivateIpTarget('2606:4700::1111'), false);
eq('ipv4-mapped public still allowed', isPrivateIpTarget('::ffff:8.8.8.8'), false);
// IDNA normalization bypass: the privacy gate must also run on the ASCII wire
// name, because fullwidth digits / U+3002 separators / soft hyphens normalize
// into a private IP or internal hostname after raw-string checks pass.
eq('idna fullwidth-digit private ipv4 blocked', isPrivateIpTarget(domainToAscii('192.168.1.１０')), true);
eq('idna ideographic-separator private ipv4 blocked', isPrivateIpTarget(domainToAscii('192.168.1.１。')), true);
eq('idna fullwidth loopback blocked', isPrivateIpTarget(domainToAscii('127.0.0.１２')), true);
eq('idna fullwidth localhost blocked', isPrivateIpTarget(domainToAscii('foo.ｌｏｃａｌｈｏｓｔ')), true);
eq('idna public domain still allowed', isPrivateIpTarget(domainToAscii('münchen.example.com')), false);
eq('idna public fullwidth ipv4 allowed', isPrivateIpTarget(domainToAscii('8.8.8.８')), false);

// --- codecs ---
for (const s of ['hello', 'سلام 😀', 'a'.repeat(1000)]) {
  eq('b64 rt len=' + s.length, b64decode(b64encode(s)), s);
  eq('hex rt len=' + s.length, hexDecode(hexEncode(s)), s);
  eq('bin rt len=' + s.length, baseNDecode(baseNEncode(s, 2), 2), s);
  eq('oct rt len=' + s.length, baseNDecode(baseNEncode(s, 8), 8), s);
  eq('dec rt len=' + s.length, baseNDecode(baseNEncode(s, 10), 10), s);
}
// A one-byte payload has no separator: "97" must decode back to "a".
for (const ch of ['a', 'Z', '0', '\u00e9']) {
  eq('dec single-byte rt ' + ch, baseNDecode(baseNEncode(ch, 10), 10), ch);
}
eq('dec bare token accepted', baseNDecode('97', 10), 'a');
eq('dec bare out-of-range rejected', (() => { try { baseNDecode('999', 10); return 'no-throw'; } catch { return 'threw'; } })(), 'threw');
eq('dec ambiguous bare run rejected', (() => { try { baseNDecode('72101', 10); return 'no-throw'; } catch { return 'threw'; } })(), 'threw');
eq('rot13 involution', rot13(rot13('Hello, World!')), 'Hello, World!');
// URL decoding is character-exact: stripping whitespace corrupted plain text.
eq('url decode preserves spaces', urlDecode('hello world'), 'hello world');
eq('url decode preserves newlines', urlDecode('a%0Ab'), 'a\nb');
eq('url decode entities', urlDecode('a%20b%2Bc%26d'), 'a b+c&d');
eq('url decode unicode', urlDecode('%E2%9C%93'), '✓');
try { urlDecode('%E0%A4%A'); fail++; console.log('FAIL url decode malformed escape must throw'); } catch { pass++; }
eq('detect b64url segment', detectFormat('eyJzdWIiOiIx-MjM0_In0abc')?.format, 'b64url');
eq('timestamp is not hex', detectFormat('1700000000'), null);

// --- strict sitemap dates (verify-deploy's actual helper) ---
for (const d of ['2026-02-28', '2024-02-29', '2026-11-10', '2000-02-29', '0000-02-29']) {
  eq('iso date valid ' + d, isValidIsoDate(d), true);
}
for (const d of [
  '2026-02-31', '2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31',
  '2026-01-00', '2025-02-29', '2100-02-29', '', '2026-2-28', '2026-02-8',
  '2026-02-28T00:00:00Z', '2026/02/28', ' 2026-02-28 ', 'abcd-ef-gh',
]) {
  eq('iso date invalid ' + JSON.stringify(d), isValidIsoDate(d), false);
}
for (const d of [null, undefined, 20260228, {}, []]) {
  eq('iso date rejects ' + String(d), isValidIsoDate(d), false);
}

// --- timestamp parser (shared by conversion and Copy) ---
eq('ts parse seconds', parseUnixTimestamp('1700000000').seconds, 1700000000);
eq('ts parse milliseconds', parseUnixTimestamp('1700000000000').seconds, 1700000000);
eq('ts parse microseconds', parseUnixTimestamp('1700000000000000').seconds, 1700000000);
eq('ts parse nanoseconds', parseUnixTimestamp('1700000000000000000').seconds, 1700000000);
eq('ts parse trims whitespace', parseUnixTimestamp(' 0 ').seconds, 0);
eq('ts parse negative millisecond floors', parseUnixTimestamp('-10000000001').seconds, -10000001);
eq('ts parse rejects empty', parseUnixTimestamp('  ').ok, false);
eq('ts parse rejects text', parseUnixTimestamp('12x').ok, false);
eq('ts parse rejects fraction', parseUnixTimestamp('1.5').ok, false);
eq('ts parse rejects 31 digits', parseUnixTimestamp('1'.repeat(31)).ok, false);
eq('ts parse rejects scaled overflow', parseUnixTimestamp('9000000000000000000000').ok, false);
// Nanosecond values up to the JS Date limit (+/-8.64e12 s) are accepted:
// 3.15576e21 ns ~= year 101,970 must not be rejected by the pre-scale cap.
eq('ts parse far-future ns accepted', parseUnixTimestamp('3155760000000000000000').seconds, 3155760000000);
{
  const ns = parseUnixTimestamp('1700000000000000000');
  eq('ts parsed date is exact', ns.date.toISOString(), '2023-11-14T22:13:20.000Z');
}

// --- json precision + duplicate keys ---
eq('bigint unsafe', hasUnsafeIntegers('{"id": 9007199254745993}'), true);
  eq('safe int ok', hasUnsafeIntegers('{"a": 42}'), false);
  eq('MAX_SAFE_INTEGER is safe', hasUnsafeIntegers('{"n": 9007199254740991}'), false);
  eq('MAX_SAFE_INTEGER + 1 unsafe', hasUnsafeIntegers('{"n": 9007199254740992}'), true);
  eq('negative MAX_SAFE_INTEGER is safe', hasUnsafeIntegers('{"n": -9007199254740991}'), false);
  eq('negative beyond safe unsafe', hasUnsafeIntegers('{"n": -9007199254740992}'), true);
  eq('17-digit unsafe', hasUnsafeIntegers('{"n": 10000000000000000}'), true);
  eq('leading zero 16-digit value safe', hasUnsafeIntegers('{"n": 09007199254740991}'), false);
  eq('string digits ignored', hasUnsafeIntegers('{"h": "9007199254745993"}'), false);
  eq('float ignored', hasUnsafeIntegers('{"a": 1.5}'), false);
  eq('exponent ignored', hasUnsafeIntegers('{"a": 9e99}'), false);
  // Whole-token scanning: fraction digits must not be rescanned as a plain
  // integer (false alarm), and float64-overflowing exponents are unsafe.
  eq('long fraction not unsafe', hasUnsafeIntegers('{"a": 0.12345678901234567890}'), false);
eq('json integer-key reorder detected', jsonKeyOrderChanged('{"b":1,"2":2,"a":3}', JSON.parse('{"b":1,"2":2,"a":3}')), true);
eq('json normal key order kept', jsonKeyOrderChanged('{"a":{"x":1},"b":2}', JSON.parse('{"a":{"x":1},"b":2}')), false);
  eq('overflow exponent unsafe', hasUnsafeIntegers('{"a": 1e999}'), true);
  eq('negative overflow unsafe', hasUnsafeIntegers('{"a": -1e999}'), true);
  eq('finite exponent safe', hasUnsafeIntegers('{"a": 1e308}'), false);
  eq('overflow kind flagged', hasJsonOverflow('{"a": 1e999}'), true);
  eq('bigint is not overflow kind', hasJsonOverflow('{"a": 9007199254740993}'), false);
  // Number-safety regressions: underflow to 0 and exponent-form integers
  // whose re-serialization changes the value corrupt silently on Copy.
  eq('underflow 1e-999 unsafe', hasUnsafeIntegers('{"a": 1e-999}'), true);
  eq('zero mantissa underflow safe', hasUnsafeIntegers('{"a": 0e-999}'), false);
  eq('exponent-form unsafe integer', hasUnsafeIntegers('9007199254740993e0'), true);
  eq('exponent-form safe integer', hasUnsafeIntegers('9007199254740991e0'), false);
  eq('decimal .0 unsafe integer', hasUnsafeIntegers('9007199254740993.0'), true);
  eq('subnormal min safe', hasUnsafeIntegers('{"a": 5e-324}'), false);
  eq('depth flat', maxJsonDepth('{"a":[1,2]}'), 2);
  eq('depth ignores brackets in strings', maxJsonDepth('{"a":"[[[["}'), 1);
  eq('depth deep nesting counted', maxJsonDepth('['.repeat(5000) + '1' + ']'.repeat(5000)), 5000);
  // --- correctness-audit regressions (tools) ---
  // BOM must round-trip through byte codecs (ignoreBOM decoder option).
  eq('bom b64 roundtrip', b64decode(b64encode('\uFEFFhi')), '\uFEFFhi');
  eq('bom hex roundtrip', hexDecode(hexEncode('\uFEFFhi')), '\uFEFFhi');
  eq('bom baseN roundtrip', baseNDecode(baseNEncode('\uFEFFhi', 2), 2), '\uFEFFhi');
  // Validators: punycode TLD hostname + maximal IPv6 zone id.
  eq('hostname punycode tld', isHostname('host.xn--p1ai'), true);
  eq('ipv6 max zone accepted', isIPv6('fe80::1%' + 'a'.repeat(64)), true);
  // CIDR classifier: multicast is special-range (parity with ipdns gate).
  eq('cidr multicast classified', isPrivateCidrTarget('224.0.0.1'), true);
  eq('cidr unicast 223 not classified', isPrivateCidrTarget('223.0.0.1'), false);
  // Crontab: value/step expands from the value; */1 is unrestricted (Vixie).
  eq('cron 5/15 expands', parseCron('5/15 * * * *').parsed.minutes.join(','), '5,20,35,50');
  eq('cron wrapped range step continues', parseCron('50-10/7 * * * *').parsed.minutes.join(','), '4,50,57');
  eq('cron explain star-list dom', explainCron('0 12 *,15 * 1'), 'At 12:00 (12:00 PM), on Monday.');
  eq('cron dom */1 dow restricted', getNextCronRuns('0 12 */1 * 1', new Date(2024, 0, 1, 0, 0), 3).map((d) => d.getDate()).join(','), '1,8,15');
  eq('cron dow */1 dom restricted', getNextCronRuns('0 12 15 * */1', new Date(2024, 0, 1, 0, 0), 2).map((d) => d.getDate()).join(','), '15,15');
  // Vixie star-flag: */2 is a star field AND-ed over its expanded set —
  // odd-day Mondays only; dow */2 alone is Sun/Tue/Thu/Sat, not daily.
  eq('cron dom */2 + Mon AND', getNextCronRuns('0 12 */2 * 1', new Date(2026, 0, 1, 0, 0), 4).map((d) => d.getDate()).join(','), '5,19,9,23');
  eq('cron dow */2 alone', getNextCronRuns('0 12 * * */2', new Date(2026, 0, 1, 0, 0), 5).map((d) => d.getDate()).join(','), '1,3,4,6,8');
  eq('cron explain OR semantics', explainCron('0 0 13 * 5'), 'At 00:00 (12:00 AM), on day 13 of the month, or on Friday (either day field matching is enough).');
  eq('cron constructor invalid not throw', parseCron('constructor').valid, false);
  eq('cron __proto__ invalid not throw', parseCron('__proto__').valid, false);
  eq('cron ?/2 dom star-led AND', getNextCronRuns('0 12 ?/2 * 1', new Date(2026, 0, 1, 0, 0), 2).map((d) => d.getDate()).join(','), '5,19');
  // Chmod command builder: validated octal + '--' before dash-led paths.
  eq('chmod cmd basic', buildChmodCommand('755', '/tmp/x'), 'chmod 755 /tmp/x');
  eq('chmod cmd numeric octal', buildChmodCommand(755, '/tmp/x'), 'chmod 755 /tmp/x');
  eq('chmod cmd dashdash', buildChmodCommand('755', '-R'), 'chmod 755 -- -R');
  { let chmodThrew = false; try { buildChmodCommand('999; rm -rf /', '/tmp/x'); } catch { chmodThrew = true; } ok('chmod cmd rejects bad octal', chmodThrew); }
  eq('chmod cmd empty path is no command', buildChmodCommand('755', ''), '');
  eq('chmod cmd absent path keeps default', buildChmodCommand('755'), 'chmod 755 /var/www/html');
  // DoH normalizer: object record data renders fields; data-less records
  // are not counted as answers.
  eq('doh caa object data', normalizeDohAnswer('CAA', { Status: 0, Answer: [{ data: { flags: 0, tag: 'issue', value: 'letsencrypt.org' } }] }).answers, '0 issue letsencrypt.org');
  eq('doh dataless not counted', normalizeDohAnswer('A', { Status: 0, Answer: [{ name: 'x', type: 1, TTL: 300 }] }).count, 0);
  // HackerTarget fallback keeps TXT values that merely start with "error".
  eq('hackertarget error txt kept', parseHackertargetDoh('TXT : error logging enabled').TXT[0], 'error logging enabled');
  eq('dup top', findDuplicateKey('{"a": 1, "a": 2}'), 'a');
  eq('no dup', findDuplicateKey('{"a": 1, "b": 2}'), null);
  eq('nested dup', findDuplicateKey('{"o": {"x": 1, "x": 2}}'), 'x');
  eq('array values ignored', findDuplicateKey('["a", "a"]'), null);
  eq('escaped key dup', findDuplicateKey('{"a": 1, "\\u0061": 2}'), 'a');
  eq('escaped slash dup', findDuplicateKey('{"a\\/b": 1, "a/b": 2}'), 'a/b');
  eq('escaped key distinct', findDuplicateKey('{"a": 1, "\\u0062": 2}'), null);
  eq('same key different objects ok', findDuplicateKey('{"o":{"x":1},"p":{"x":2}}'), null);
// JSON.parse on current V8 omits "at position N"; the locator restores line/col.
{
  const je = findJsonSyntaxError;
  const missingValue = je('{"a": }');
  ok('json error missing value index', missingValue && missingValue.index === 6);
  ok('json error missing value message', missingValue && /Unexpected character '\}'/.test(missingValue.message));
  const objTrailing = je('{"a":1,}');
  ok('json error object trailing comma', objTrailing && objTrailing.index === 7 && /Trailing comma in object/.test(objTrailing.message));
  const arrTrailing = je('[1,]');
  ok('json error array trailing comma', arrTrailing && arrTrailing.index === 3 && /Trailing comma in array/.test(arrTrailing.message));
  const singleQuote = je("{'a':1}");
  ok('json error single-quoted key', singleQuote && singleQuote.index === 1 && /double quotes/.test(singleQuote.message));
  const unterminated = je('{"a": "x}');
  ok('json error unterminated string', unterminated && unterminated.index === 9 && /Unterminated string/.test(unterminated.message));
  const trailingData = je('{"a":1} extra');
  ok('json error trailing data', trailingData && trailingData.index === 8 && /Unexpected data/.test(trailingData.message));
  const badLiteral = je('{"a": tru}');
  ok('json error bad literal', badLiteral && badLiteral.index === 6);
  const multiline = je('{\n  "a": 1,\n  "b":\n}');
  ok('json error multiline points at closing brace', multiline && multiline.index === 19 && /Unexpected character '\}'/.test(multiline.message));
  eq('json locator valid document', je('{"a":[1,true,null,"x",-1.5e+3]}'), null);
  eq('json locator valid scalar', je(' 42 '), null);
  const emptyDoc = je('');
  ok('json error empty document', emptyDoc && emptyDoc.index === 0 && /Unexpected end of input/.test(emptyDoc.message));
  const deepTrailing = je('['.repeat(250) + '1' + ']'.repeat(250) + ',');
  ok('json error deep trailing data index', deepTrailing && deepTrailing.index === 501 && /Unexpected data/.test(deepTrailing.message));
}

// --- hash vectors (FIPS 202 / RFC 2202) ---
eq('md5("")', md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
eq('md5("abc")', md5('abc'), '900150983cd24fb0d6963f7d28e17f72');
{
  const nodeCrypto = await import('node:crypto');
  for (const len of [0, 1, 2, 3, 4, 5, 63, 64, 65, 1025]) {
    const buf = Uint8Array.from({ length: len }, (_, i) => (i * 31 + 7) & 0xff);
    eq(`md5RawBytes len=${len}`, md5RawBytes(buf), nodeCrypto.createHash('md5').update(buf).digest('hex'));
  }
}
eq('hmac-md5 RFC2202', hmacMd5('key', 'The quick brown fox jumps over the lazy dog'), '80070713463e7749b90c2dc24911e275');
eq('hmac-md5-bytes binary', hmacMd5Bytes(new Uint8Array([0x0b, 0x0b]), new Uint8Array([0x00, 0xff, 0xfe, 0x80])), '0d4aeb264291ba960155040bc834a49e');
{
  const h = (bytes) => sha3_pure(256, bytes); // returns lowercase hex
  eq('sha3-256("")', h(te.encode('')), 'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  eq('sha3-256("abc")', h(te.encode('abc')), '3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532');
  eq('sha3-256("hello")', h(te.encode('hello')), '3338be694f50c5f338814986cdf0686453a888b84f424d792af4b9202398f392');
  eq('sha3-256(fox)', h(te.encode('The quick brown fox jumps over the lazy dog')), '69070dda01975c8c120c3aada1b282394e7f032fa9cf32f4cb2259a0897dfc04');
  const nodeCrypto = await import('node:crypto');
  eq('hmac-sha3-256 short key', hmacSha3(256, 'secret-key', 'hello'), nodeCrypto.createHmac('sha3-256', 'secret-key').update('hello').digest('hex'));
  eq('hmac-sha3-512 short key', hmacSha3(512, 'secret-key', 'hello'), nodeCrypto.createHmac('sha3-512', 'secret-key').update('hello').digest('hex'));
  const longSha3Key = 'k'.repeat(200);
  eq('hmac-sha3-256 >136B key', hmacSha3(256, longSha3Key, 'msg'), nodeCrypto.createHmac('sha3-256', longSha3Key).update('msg').digest('hex'));
  eq('hmac-sha3-512 >72B key', hmacSha3(512, longSha3Key, 'msg'), nodeCrypto.createHmac('sha3-512', longSha3Key).update('msg').digest('hex'));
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
  // Legacy magic collision: a legacy salt starting with "NAL1" + the BE bytes
  // of an in-range iteration count is misread as v1 by parseAesPayload —
  // parseLegacyPayload (the decrypt retry path) must still slice it correctly
  // and the resulting fields must actually decrypt.
  {
    const s3 = new Uint8Array(AES_SALT_LEN);
    s3.set([0x4e, 0x41, 0x4c, 0x31], 0); // "NAL1"
    new DataView(s3.buffer).setUint32(4, AES_DEFAULT_ITERATIONS);
    const v3 = rndSalt(AES_IV_LEN);
    const k3 = await deriveAesKey('collision-pw', s3, AES_DEFAULT_ITERATIONS);
    const c3 = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: v3, tagLength: 128 }, k3, te.encode('collision text')));
    const blob = new Uint8Array([...s3, ...v3, ...c3]);
    eq('collision misdetected as v1', parseAesPayload(blob).version, 'v1');
    const leg = parseLegacyPayload(blob);
    eq('collision legacy salt intact', [...leg.salt].join(','), [...s3].join(','));
    const k4 = await deriveAesKey('collision-pw', leg.salt, leg.iterations);
    eq('collision legacy retry decrypts', td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: leg.iv, tagLength: 128 }, k4, leg.ct)), 'collision text');
  }
  // buildV1Payload refuses ciphertext shorter than the GCM tag instead of
  // minting a payload its own parser would reject.
  {
    let ctThrew = false;
    try { buildV1Payload(new Uint8Array(AES_SALT_LEN), new Uint8Array(AES_IV_LEN), new Uint8Array(4), AES_DEFAULT_ITERATIONS); } catch { ctThrew = true; }
    ok('aes buildV1Payload rejects short ct', ctThrew);
  }
  eq('aes cipher limit accommodates 1 MB v1 envelope', AES_MAX_CIPHER_BYTES, AES_MAX_PLAIN_BYTES + 8 + AES_SALT_LEN + AES_IV_LEN + AES_TAG_LEN);
  ok(
    'aes v1 payload built from 1 MB plaintext stays within cipher cap',
    buildV1Payload(
      new Uint8Array(AES_SALT_LEN),
      new Uint8Array(AES_IV_LEN),
      new Uint8Array(AES_MAX_PLAIN_BYTES + AES_TAG_LEN),
      AES_DEFAULT_ITERATIONS,
    ).length <= AES_MAX_CIPHER_BYTES,
  );
}

// --- JWT time + live HS256 ---
eq('tsToUtc(0)', tsToUtc(0), 'Thu, 01 Jan 1970 00:00:00 GMT');
eq('tsToMs(1)', tsToMs(1), 1000);
eq('tsToUtc absurd null', tsToUtc(99999999999999), null);
ok('12 algs supported', Object.keys(SUPPORTED_JWT_ALGORITHMS).length === 12);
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
  {
    const wsSig = nodeCrypto.createHmac('sha256', '   ').update(header + '.' + payload).digest();
    const wsToken = `${header}.${payload}.${b64u(wsSig)}`;
    eq('HS256 whitespace-only secret', await verifyJwtSignature(wsToken, '   ', 'HS256'), true);
  }
  // alg strictness + crit enforcement regressions: non-string/case-folded
  // alg and any crit header must refuse verification (RFC 7515 §4.1/§4.3).
  {
    let algThrew = false;
    try { await verifyJwtSignature(token, 'test-secret-123', ['HS256']); } catch { algThrew = true; }
    ok('jwt array alg rejected', algThrew);
    let caseThrew = false;
    try { await verifyJwtSignature(token, 'test-secret-123', 'hs256'); } catch { caseThrew = true; }
    ok('jwt lowercase alg rejected', caseThrew);
    const critHeader = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT', crit: ['exp2'], exp2: 1 }));
    const critSig = nodeCrypto.createHmac('sha256', 'test-secret-123').update(critHeader + '.' + payload).digest();
    let critThrew = false;
    try { await verifyJwtSignature(`${critHeader}.${payload}.${b64u(critSig)}`, 'test-secret-123', 'HS256'); } catch (e) { critThrew = /critical/i.test(e.message); }
    ok('jwt crit token refused', critThrew);
    eq('crit absent ok', critHeaderError({ alg: 'HS256' }), null);
    ok('crit non-array invalid', /non-empty array/.test(critHeaderError({ crit: 'b64' }) || ''));
    ok('crit empty invalid', /non-empty array/.test(critHeaderError({ crit: [] }) || ''));
    ok('crit reserved invalid', /standard header/.test(critHeaderError({ crit: ['alg'], alg: 'HS256' }) || ''));
    ok('crit missing param invalid', /not present/.test(critHeaderError({ crit: ['nope'] }) || ''));
    ok('crit toString not present (own-property)', /not present/.test(critHeaderError({ crit: ['toString'] }) || ''));
    // Prototype-pollution alg names must miss the lookup (null-prototype
    // record + hasOwn), not fall through every spec branch as undefined.
    for (const badAlg of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      let threw = false;
      try { await verifyJwtSignature(token, 'test-secret-123', badAlg); } catch { threw = true; }
      ok(`jwt prototype alg rejected: ${badAlg}`, threw);
    }
    let spacedThrew = false;
    try { await verifyJwtSignature(token, 'test-secret-123', ' HS256 '); } catch { spacedThrew = true; }
    ok('jwt whitespace alg rejected (exact match)', spacedThrew);
    // Duplicate-key header signed correctly must still refuse in the
    // exported verifier (parser-differential guard lives there, not UI-only).
    const dupHeader = b64u('{"alg":"none","alg":"HS256","typ":"JWT"}');
    const dupSig = nodeCrypto.createHmac('sha256', 'test-secret-123').update(dupHeader + '.' + payload).digest();
    let dupThrew = false;
    try { await verifyJwtSignature(`${dupHeader}.${payload}.${b64u(dupSig)}`, 'test-secret-123', 'HS256'); } catch (e) { dupThrew = /Duplicate header key/.test(e.message || ''); }
    ok('jwt duplicate header key refused by exported verifier', dupThrew);
    // Header alg must match the requested alg (alg-confusion surface):
    // an RS256-headed token HMAC-signed with the secret must not verify
    // when the caller asks for HS256.
    const rsHeader = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const rsSig = nodeCrypto.createHmac('sha256', 'test-secret-123').update(rsHeader + '.' + payload).digest();
    let mismatchThrew = false;
    try { await verifyJwtSignature(`${rsHeader}.${payload}.${b64u(rsSig)}`, 'test-secret-123', 'HS256'); } catch (e) { mismatchThrew = /Algorithm mismatch/.test(e.message || ''); }
    ok('jwt header/requested alg mismatch refused', mismatchThrew);
    // Correctly signed non-object payload is not a JWT.
    const arrPayload = b64u('[1,2,3]');
    const arrSig = nodeCrypto.createHmac('sha256', 'test-secret-123').update(header + '.' + arrPayload).digest();
    let arrThrew = false;
    try { await verifyJwtSignature(`${header}.${arrPayload}.${b64u(arrSig)}`, 'test-secret-123', 'HS256'); } catch (e) { arrThrew = /payload must be a JSON object/.test(e.message || ''); }
    ok('jwt non-object payload refused', arrThrew);
    // oct JWK: key is the decoded k value.
    const octJwk = JSON.stringify({ kty: 'oct', k: b64u(Buffer.from('test-secret-123')) });
    eq('jwt oct JWK self-verify', await verifyJwtSignature(token, octJwk, 'HS256'), true);
    // ssh-rsa public key pasted as HMAC secret is confusion, not a secret.
    let sshThrew = false;
    try { await verifyJwtSignature(token, 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC7 user@host', 'HS256'); } catch (e) { sshThrew = /Algorithm Confusion Protection/.test(e.message || ''); }
    ok('jwt ssh-rsa key rejected as HMAC secret', sshThrew);
    eq('tsToUtc string NumericDate invalid', tsToUtc('1893456000'), null);
  }

  // ES256 / ES384 (PEM + JWK)
  const ec256 = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecHeader = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT' }));
  const ecSig = nodeCrypto.sign('sha256', Buffer.from(`${ecHeader}.${payload}`), { key: ec256.privateKey, dsaEncoding: 'ieee-p1363' });
  const ecToken = `${ecHeader}.${payload}.${b64u(ecSig)}`;
  const ecPubPem = ec256.publicKey.export({ type: 'spki', format: 'pem' });
  const ecPubJwk = JSON.stringify(ec256.publicKey.export({ format: 'jwk' }));
  const ecPrivJwk = JSON.stringify(ec256.privateKey.export({ format: 'jwk' }));
  eq('ES256 PEM self-verify', await verifyJwtSignature(ecToken, ecPubPem, 'ES256'), true);
  eq('ES256 JWK self-verify', await verifyJwtSignature(ecToken, ecPubJwk, 'ES256'), true);
  let privJwkErr = false;
  try { await verifyJwtSignature(ecToken, ecPrivJwk, 'ES256'); } catch (e) { privJwkErr = /Private JWK rejected/.test(e.message); }
  ok('ES256 private JWK rejected like private PEM', privJwkErr);
  let confErr = false;
  try { await verifyJwtSignature(token, ecPubJwk, 'HS256'); } catch (e) { confErr = /Algorithm Confusion Protection/.test(e.message); }
  ok('HMAC rejects asymmetric EC JWK (alg confusion)', confErr);

  const ec384 = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
  const ec384Hdr = b64u(JSON.stringify({ alg: 'ES384', typ: 'JWT' }));
  const ec384Sig = nodeCrypto.sign('sha384', Buffer.from(`${ec384Hdr}.${payload}`), { key: ec384.privateKey, dsaEncoding: 'ieee-p1363' });
  const ec384Token = `${ec384Hdr}.${payload}.${b64u(ec384Sig)}`;
  eq('ES384 JWK self-verify', await verifyJwtSignature(ec384Token, JSON.stringify(ec384.publicKey.export({ format: 'jwk' })), 'ES384'), true);
  let curveMismatch = false;
  try { await verifyJwtSignature(ec384Token, ecPubJwk, 'ES384'); } catch (e) { curveMismatch = /curve/i.test(e.message); }
  ok('ES384 rejects P-256 JWK curve mismatch', curveMismatch);
  let jwkAlgCaseErr = false;
  const ecJwkLowerAlg = JSON.stringify({ ...ec256.publicKey.export({ format: 'jwk' }), alg: 'es256' });
  try { await verifyJwtSignature(ecToken, ecJwkLowerAlg, 'ES256'); } catch (e) { jwkAlgCaseErr = /does not match/i.test(e.message || ''); }
  ok('ES256 rejects lowercase JWK alg mismatch', jwkAlgCaseErr);

  // PS256 (RSA-PSS PEM + JWK)
  const rsa = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 0x10001 });
  const psHeader = b64u(JSON.stringify({ alg: 'PS256', typ: 'JWT' }));
  const psSig = nodeCrypto.sign('sha256', Buffer.from(`${psHeader}.${payload}`), {
    key: rsa.privateKey,
    padding: nodeCrypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: 32
  });
  const psToken = `${psHeader}.${payload}.${b64u(psSig)}`;
  eq('PS256 PEM self-verify', await verifyJwtSignature(psToken, rsa.publicKey.export({ type: 'spki', format: 'pem' }), 'PS256'), true);
  eq('PS256 JWK self-verify', await verifyJwtSignature(psToken, JSON.stringify(rsa.publicKey.export({ format: 'jwk' })), 'PS256'), true);

  // Single-line space-separated SPKI PEM (no newlines)
  const ecSingleLinePem = ecPubPem.replace(/\r?\n/g, ' ').trim();
  eq('ES256 single-line SPKI PEM verify', await verifyJwtSignature(ecToken, ecSingleLinePem, 'ES256'), true);

  // JWK "use": "enc" must be rejected for signature verification (RFC 7517 §4.2)
  let jwkUseErr = false;
  const ecJwkEncUse = JSON.stringify({ ...ec256.publicKey.export({ format: 'jwk' }), use: 'enc' });
  try { await verifyJwtSignature(ecToken, ecJwkEncUse, 'ES256'); } catch (e) { jwkUseErr = /use "enc"/i.test(e.message || ''); }
  ok('ES256 rejects JWK with use="enc"', jwkUseErr);

  // Algorithm Confusion Protection: raw Base64 EC P-256 SPKI DER & X.509 certificate PEM
  const ecSpkiDerB64 = ec256.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const rawEcHmacSig = nodeCrypto.createHmac('sha256', ecSpkiDerB64).update(`${header}.${payload}`).digest();
  const rawEcConfusionJwt = `${header}.${payload}.${b64u(rawEcHmacSig)}`;
  let rawEcConfErr = false;
  try { await verifyJwtSignature(rawEcConfusionJwt, ecSpkiDerB64, 'HS256'); } catch (e) { rawEcConfErr = /Algorithm Confusion Protection/.test(e.message || ''); }
  ok('HMAC rejects raw Base64 EC SPKI DER public key (alg confusion)', rawEcConfErr);

  const fakeCertPem = '-----BEGIN CERTIFICATE-----\n' + ecSpkiDerB64 + '\n-----END CERTIFICATE-----';
  const certHmacSig = nodeCrypto.createHmac('sha256', fakeCertPem).update(`${header}.${payload}`).digest();
  const certConfusionJwt = `${header}.${payload}.${b64u(certHmacSig)}`;
  let certConfErr = false;
  try { await verifyJwtSignature(certConfusionJwt, fakeCertPem, 'HS256'); } catch (e) { certConfErr = /Algorithm Confusion Protection/.test(e.message || ''); }
  ok('HMAC rejects X.509 CERTIFICATE PEM (alg confusion)', certConfErr);
}

// --- base64 strictness ---
ok('b64 "==" rejected', (() => { try { b64decode('=='); return false; } catch { return true; } })());
ok('b64 "AAAA==" rejected', (() => { try { b64decode('AAAA=='); return false; } catch { return true; } })());
ok('b64 "AAAA=" rejected', (() => { try { b64decode('AAAA='); return false; } catch { return true; } })());
ok('b64 "YWI==" rejected', (() => { try { b64decode('YWI=='); return false; } catch { return true; } })());
ok('b64 "YW=" rejected', (() => { try { b64decode('YW='); return false; } catch { return true; } })());
ok('b64urlDecode "YW=" rejected', (() => { try { b64urlDecode('YW='); return false; } catch { return true; } })());
ok('b64urlToBytes "YW=" rejected', (() => { try { b64urlToBytes('YW='); return false; } catch { return true; } })());
eq('b64decode preserves unpadded compat ("YWI")', b64decode('YWI'), 'ab');
eq('detectFormat matches uppercase HTML hex entities', detectFormat('&#X1F600;')?.format, 'html');
ok('isPrivateIpTarget blocks Discard-Only 100::/64', isPrivateIpTarget('100::1'));
ok('isPrivateIpTarget blocks Benchmarking 2001:2::/48', isPrivateIpTarget('2001:2::1'));
ok('isPrivateIpTarget blocks Teredo private embedded IPv4', isPrivateIpTarget('2001:0:4136:e378:8000:63bf:3fff:fdd2'));
ok('isPrivateIpTarget allows Teredo public embedded IPv4', !isPrivateIpTarget('2001:0:4136:e378:8000:63bf:f7f7:f7f7'));
ok('hasNestedQuantifier catches ES2025 (?i:a+)+', hasNestedQuantifier('(?i:a+)+'));
ok('hasNestedQuantifier catches non-ASCII (?<café>a+)+', hasNestedQuantifier('(?<café>a+)+'));
ok('findMatches blocks (?i:a+)+$ ReDoS quickly', !!findMatches('(?i:a+)+$', '', 'a'.repeat(24) + '!').error);
eq('hasSlowShape allows linear foo+|bar alternation', hasSlowShape('foo+|bar'), false);
eq('hasSlowShape allows linear \\d+|\\w+ alternation', hasSlowShape('\\d+|\\w+'), false);
eq('hasSlowShape catches literal trailing space a+ ', hasSlowShape('a+ '), true);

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

// --- regex tester: matcher, flags, ReDoS guard (pure findMatches) ---
{
  eq('rx indexes', findMatches('a', 'g', 'aaa').matches.map((m) => m.index).join(','), '0,1,2');
  eq('rx no g -> first only', findMatches('a', '', 'aaa').matches.length, 1);
  eq('rx y flag sticky', findMatches('a', 'y', 'baa').matches.length, 0);
  eq('rx groups', findMatches('(\\d+)-(\\d+)', '', '12-34').matches[0].groups.join('|'), '12|34');
  eq('rx named group', findMatches('(?<y>\\d{4})', '', '2026').matches[0].named.y, '2026');
  eq('rx d-flag indices', JSON.stringify(findMatches('(?<y>\\d{2})', 'd', 'ab12').matches[0].indices), '[[2,4],[2,4]]');
  eq('rx no d flag indices', findMatches('a', '', 'a').matches[0].indices, null);
  // Zero-length matches must advance lastIndex (never loop forever) and stay ordered.
  const zero = findMatches('a*', 'g', 'bab');
  eq('rx zero-length count', zero.matches.length, 4);
  eq('rx zero-length order', zero.matches.map((m) => m.index).join(','), '0,1,2,3');
  eq('rx zero-length text', zero.matches[1].full, 'a');
  // u/v: a zero-length match must advance over a full surrogate pair, not
  // land inside it (V8 restarted at 0 and returned 200 identical matches).
  const astral = findMatches('(?:)', 'gu', '😀');
  eq('rx zero-length astral indexes', astral.matches.map((m) => m.index).join(','), '0,2');
  eq('rx zero-length astral not duplicated', astral.matches.length, 2);
  eq('rx zero-length non-u stays per code unit', findMatches('(?:)', 'g', '😀').matches.length, 3);
  eq('rx empty pattern rejected', findMatches('', 'g', 'x').ok, false);
  eq('rx invalid pattern reported', findMatches('([a-', '', 'x').ok, false);
  eq('rx pattern too long', findMatches('a'.repeat(501), '', 'a').ok, false);
  const many = findMatches('a', 'g', 'a'.repeat(500));
  eq('rx match cap', many.matches.length, RX_MAX_MATCHES);
  eq('rx match cap flagged', many.truncated, true);
  // Catastrophic backtracking guard: risky pattern refused on long text, allowed on short.
  eq('rx redos guarded', findMatches('(a+)+', '', 'a'.repeat(40)).ok, false);
  eq('rx redos short text ok', findMatches('a+', '', 'a'.repeat(40)).ok, true);
  eq('rx text too long', findMatches('a', 'g', 'a'.repeat(100001)).ok, false);
  // Quadratic-shape guard: unanchored quantifier followed by a required atom
  // can rescan the whole text from every position.
  const bigText = 'a'.repeat(RX_SLOW_TEXT + 1000);
  eq('slow shape .*x', hasSlowShape('.*x'), true);
  eq('slow shape (a|b)*c', hasSlowShape('(a|b)*c'), true);
  eq('slow shape a+b', hasSlowShape('a+b'), true);
  eq('slow shape a.*b.*c', hasSlowShape('a.*b.*c'), true);
  eq('slow shape wide classes', hasSlowShape('[a-z]+[0-9]+'), true);
  eq('slow shape end-anchored a+$ is slow', hasSlowShape('a+$'), true);
  eq('slow shape a+a?$ is slow', hasSlowShape('a+a?$'), true);
  eq('slow shape trailing quantifier is fine', hasSlowShape('\\w+'), false);
  eq('slow shape .+ is fine', hasSlowShape('.+'), false);
  eq('slow shape bounded repeat is fine', hasSlowShape('a{2,}'), false);
  eq('slow shape anchored is fine', hasSlowShape('^a+b'), false);
  eq('slow shape sticky is fine', hasSlowShape('.*x', 'y'), false);
  eq('slow shape optional tail is fine', hasSlowShape('a+(?:x)?'), false);
  eq('slow guard refuses large text', findMatches('.*x', 'g', bigText).ok, false);
  eq('slow guard refuses a+b on large text', findMatches('a+b', 'g', bigText).ok, false);
  eq('slow guard allows small text', findMatches('.*x', 'g', 'a'.repeat(500)).ok, true);
  eq('slow guard keeps \\w+ on large text', findMatches('\\w+', 'g', bigText).ok, true);
  eq('slow guard keeps .+ on large text', findMatches('.+', 'g', bigText).ok, true);
  eq('rx flags dedupe', sanitizeFlags('ggii'), 'gi');
  eq('rx flags drop unknown', sanitizeFlags('gxq'), 'g');
  eq('rx flags u/v exclusive (u first)', sanitizeFlags('guv'), 'gu');
  eq('rx flags v/u exclusive (v first)', sanitizeFlags('gvu'), 'gv');
  eq('nested (a+)+ flagged', hasNestedQuantifier('(a+)+'), true);
  eq('nested (.*)* flagged', hasNestedQuantifier('(.*)*'), true);
  eq('nested (a|aa)+ flagged', hasNestedQuantifier('(a|aa)+'), true);
  eq('nested (a|aa)+$ flagged', hasNestedQuantifier('(a|aa)+$'), true);
  const bs = String.fromCharCode(92);
  eq('nested (cat|dog)+ linear', hasNestedQuantifier('(cat|dog)+'), false);
  eq('nested (ab){2} exact repeat', hasNestedQuantifier('(ab){2}'), false);
  eq('nested bare backref linear', hasNestedQuantifier('(a)' + bs + '1'), false);
  eq('nested quantified backref', hasNestedQuantifier('(' + 'a' + ')' + bs + '1+'), true);
  // Guard-bypass regressions: escape atoms must match whole \xHH/\uHHHH
  // sequences, exact {m>=2} repeats of a variable body count as nested, and
  // a backreference next to a variable group is risky even unquantified.
  eq('nested hex-escape pair flagged', hasNestedQuantifier(String.raw`\x61+\x61+\x61+$`), true);
  eq('nested unicode-escape pair flagged', hasNestedQuantifier(String.raw`\u0061+\u0061+\u0061+$`), true);
  eq('nested hex-escape disjoint linear', hasNestedQuantifier(String.raw`\x61+\x62+$`), false);
  eq('nested (a+){2} exact repeat flagged', hasNestedQuantifier('(a+){2}$'), true);
  eq('nested backref with variable group flagged', hasNestedQuantifier('(a+)' + bs + '1$'), true);
  eq('rx hex-escape redos refused', findMatches(String.raw`\x61+\x61+\x61+$`, '', 'a'.repeat(40) + '!').ok, false);
  // Guard-bypass regressions (deep audit): lazy adjacent quantifiers must
  // count as a quantified pair, and a doubly-wrapped alternation group must
  // be unwrapped before branch analysis.
  eq('nested lazy pair flagged', hasNestedQuantifier('a*?a*?b'), true);
  eq('nested lazy {m,n} pair flagged', hasNestedQuantifier('a{1,3}?a{1,3}?b'), true);
  eq('rx lazy pair redos refused', findMatches('a*?a*?b', 'g', 'a'.repeat(4000) + '!').ok, false);
  eq('nested double-wrapped alt flagged', hasNestedQuantifier('((a|aa))+$'), true);
  eq('nested triple-wrapped alt flagged', hasNestedQuantifier('(((a|aa)))+$'), true);
  eq('nested double-wrapped disjoint linear', hasNestedQuantifier('((cat|dog))+$'), false);
  eq('rx double-wrapped redos refused', findMatches(['((a|aa)', ')+$'].join(''), '', 'a'.repeat(60) + '!').ok, false);
  // Optional-atom chains: exponential include/skip splits (a?a?a?…).
  eq('nested optional chain flagged', hasNestedQuantifier('a?'.repeat(25) + 'b'), true);
  eq('nested lazy optional chain flagged', hasNestedQuantifier('a??'.repeat(25) + 'b'), true);
  eq('nested {0,1} chain flagged', hasNestedQuantifier('a{0,1}'.repeat(10) + 'b'), true);
  eq('rx optional chain refused', findMatches('a?'.repeat(25) + 'b', 'g', 'a'.repeat(25)).ok, false);
  eq('nested two optionals allowed', hasNestedQuantifier('a?a?b'), false);
  eq('nested disjoint optionals allowed', hasNestedQuantifier('a?b?c?d'), false);
  // Guard-bypass regressions (deep audit): anchored body with a wildcard
  // middle, Unicode property escapes, v-flag nested class sets, named
  // backreferences, and grouped optional/adjacent quantifiers.
  eq('nested anchored wildcard body flagged', hasNestedQuantifier('(a.*b)+$'), true);
  eq('nested property-escape pair flagged', hasNestedQuantifier(String.raw`\p{L}+\p{L}+\p{L}+$`), true);
  eq('nested v-flag set pair flagged', hasNestedQuantifier('[[a-z]&&[^e]]+[[a-z]&&[^e]]+$'), true);
  eq('nested named backref with variable group flagged', hasNestedQuantifier(String.raw`(?<x>a+)\k<x>$`), true);
  eq('nested grouped optional chain flagged', hasNestedQuantifier('(a?)'.repeat(20) + 'b'), true);
  eq('nested grouped adjacent quantifiers flagged', hasNestedQuantifier('(a+)(a+)(a+)b'), true);
  eq('nested anchored disjoint body allowed', hasNestedQuantifier('(-[a-z0-9]+)*'), false);
  eq('rx anchored wildcard redos refused', findMatches(['(a.*', 'b)+$'].join(''), '', 'ab'.repeat(25) + '!').ok, false);
  // Escaped backslashes & character classes must not be misread as backrefs/quantifiers.
  eq('nested escaped-backslash literal 1+ allowed', hasNestedQuantifier(String.raw`\\1+`), false);
  eq('nested group + escaped-backslash 1 allowed', hasNestedQuantifier(String.raw`(a+)\\1`), false);
  eq('nested quantifier inside char class allowed', hasNestedQuantifier('([+])+'), false);
  eq('nested non-capturing prefix + backref allowed', hasNestedQuantifier('(?:a)(b)' + bs + '1'), false);
  eq('nested escaped-backslash quantifier inside group flagged', hasNestedQuantifier(String.raw`(\\+)+`), true);
  // Escaped closing brackets & hex escapes inside [...] and multi-branch ^ anchors.
  eq('nested escaped-bracket pair flagged', hasNestedQuantifier(String.raw`[\]]+[\]]+b`), true);
  eq('nested literal quantifiers inside escaped-bracket class allowed', hasNestedQuantifier(String.raw`[\]a+a+]`), false);
  eq('nested hex-escape classes disjoint', hasNestedQuantifier(String.raw`[\x61]+[\x62]+`), false);
  eq('slow multi-branch unanchored second branch flagged', hasSlowShape('^a+b|c+d', ''), true);
  eq('slow multi-branch both anchored allowed', hasSlowShape('^a+b|^c+d', ''), false);
  // Sticky semantics: 'y' without 'g' matches once (native), 'yg' iterates.
  eq('rx y-only single match', findMatches('a', 'y', 'aaa').matches.map((m) => m.index).join(','), '0');
  eq('rx yg iterates anchored', findMatches('a', 'yg', 'aaa').matches.map((m) => m.index).join(','), '0,1,2');
  ok('rx matches consume whole input', findMatches('a', 'g', 'banana').matches.map((m) => m.full).join('') === 'aaa');
  eq('rx copy item separates head and capture groups', formatRegexCopyItem('#1 0–4: beta', '$2=beta'), '#1 0–4: beta\n  $2=beta');
  eq('rx copy item without groups keeps single line', formatRegexCopyItem('#1 0–3: abc', ''), '#1 0–3: abc');
}

// --- diff: line splitting, LCS ops, word-level marks ---
{
  eq('split empty', JSON.stringify(splitLines('')), '[]');
  eq('split trailing newline drops phantom', JSON.stringify(splitLines('a\n')), '["a"]');
  eq('split crlf normalized', JSON.stringify(splitLines('a\r\nb')), '["a","b"]');
  eq('split lone cr normalized', JSON.stringify(splitLines('a\rb')), '["a","b"]');
  eq('split keeps interior blank', JSON.stringify(splitLines('a\n\nb')), '["a","","b"]');
  const same = diffLines(['a', 'b'], ['a', 'b']);
  ok('diff identical', same.ops.length === 2 && same.ops.every((o) => o.type === 'same'));
  const changed = diffLines(['a'], ['b']);
  eq('diff replace order', changed.ops.map((o) => o.type).join(','), 'del,add');
  eq('diff replace text', changed.ops.map((o) => o.text).join(','), 'a,b');
  const tail = diffLines(['a'], ['a', 'b']);
  eq('diff appended line', tail.ops.map((o) => o.type).join(','), 'same,add');
  eq('diff ignoreCase same', diffLines(['A'], ['a'], { ignoreCase: true }).ops[0].type, 'same');
  eq('diff ignoreCase off', diffLines(['A'], ['a']).ops[0].type, 'del');
  eq('diff ignoreWhitespace same', diffLines([' x  y '], ['x y'], { ignoreWhitespace: true }).ops[0].type, 'same');
  eq('diff keeps raw text', diffLines([' x  y '], ['x y'], { ignoreWhitespace: true }).ops[0].text, ' x  y ');
  eq('diff truncation flag', diffLines(new Array(DIFF_MAX_LINES + 1).fill('x'), []).truncated, true);
  eq('diff no truncation flag', diffLines(['x'], []).truncated, false);
  const wd = wordDiff('foo bar', 'foo baz');
  eq('wordDiff changedA', JSON.stringify([...wd.changedA]), '[2]');
  eq('wordDiff changedB', JSON.stringify([...wd.changedB]), '[2]');
  eq('wordDiff tokens', wd.tokensA.join(''), 'foo bar');
  const wsOnly = wordDiff('a b', 'a  b');
  ok('wordDiff ignores whitespace churn', wsOnly.changedA.size === 0 && wsOnly.changedB.size === 0);
  ok('wordDiff bails on huge lines', wordDiff('w '.repeat(300), 'x') === null);
  // Copy fidelity: trailing whitespace is content and must not be trimmed.
  eq('diff copy keeps del trailing spaces', formatDiffCopyLine('- ', 'old line   ', false), '- old line   ');
  eq('diff copy keeps add trailing spaces', formatDiffCopyLine('+ ', 'new line  ', false), '+ new line  ');
  eq('diff copy keeps same trailing spaces', formatDiffCopyLine(' ', 'same  ', false), 'same  ');
  eq('diff copy blank placeholder -> real blank + sign', formatDiffCopyLine('+ ', '(blank line)', true), '+ ');
  eq('diff copy same blank line', formatDiffCopyLine(' ', '', true), '');
  eq('diff copy del blank line', formatDiffCopyLine('- ', '', false), '- ');
}

// --- dork builder: quoting, negation, roundtrip ---
{
  eq('dork two fields', buildDorkQuery({ site: 'example.com', intitle: 'admin login' }), 'site:example.com intitle:"admin login"');
  eq('dork negation outside operator', buildDorkQuery({ site: '-example.com' }), '-site:example.com');
  eq('dork empty', buildDorkQuery({}), '');
  eq('dork keyword only', buildDorkQuery({ keyword: '  a   b  ' }), 'a b');
  eq('dork drops empty operator', buildDorkQuery({ site: '   ', inurl: 'admin' }), 'inurl:admin');
  eq('dork negated phrase', buildDorkQuery({ intitle: '-admin login' }), '-intitle:"admin login"');
  eq('quoteIfNeeded phrase', quoteIfNeeded('admin login'), '"admin login"');
  eq('quoteIfNeeded negation', quoteIfNeeded('-admin login'), '-"admin login"');
  eq('quoteIfNeeded single token', quoteIfNeeded('single'), 'single');
  const parsed = parseDorkQuery('site:a.com intitle:"admin login" foo');
  eq('parse site', parsed.site, 'a.com');
  eq('parse quoted operator', parsed.intitle, 'admin login');
  eq('parse keyword', parsed.keyword, 'foo');
  eq('parse negated operator', parseDorkQuery('-site:a.com').site, '-a.com');
  eq('parse repeated operator stays verbatim', parseDorkQuery('site:a.com site:b.com').keyword, 'site:b.com');
  eq('dork roundtrip', buildDorkQuery(parseDorkQuery('site:a.com -site:b.com foo')), 'site:a.com -site:b.com foo');
  eq('dork roundtrip quoted', buildDorkQuery(parseDorkQuery('intitle:"admin login" filetype:pdf')), 'intitle:"admin login" filetype:pdf');
  eq('unstructured grouping', isUnstructuredDork('a (b OR c)'), true);
  eq('unstructured extended op', isUnstructuredDork('ext:sql foo'), true);
  eq('unstructured boolean', isUnstructuredDork('a OR b'), true);
  eq('structured query is structured', isUnstructuredDork('site:a.com filetype:pdf foo'), false);
  eq('bare URL is not an operator', isUnstructuredDork('https://example.com/a'), false);
  eq('dork caps input', buildDorkQuery({ keyword: 'k'.repeat(20000) }).length, 10000);
}

// --- ip/dns: DoH outcome classification, fallback parsing, privacy guard ---
{
  eq('doh noresponse', JSON.stringify(summarizeDohResults([])), '{"outcome":"noresponse","totalRecords":0}');
  eq('doh nxdomain', summarizeDohResults([{ success: true, count: 0, dnsStatus: 3 }]).outcome, 'nxdomain');
  eq('doh servfail', summarizeDohResults([{ success: true, count: 0, dnsStatus: 2 }]).outcome, 'servfail');
  eq('doh noerror empty', summarizeDohResults([{ success: true, count: 0, dnsStatus: 0 }]).outcome, 'done');
  eq('doh records win', summarizeDohResults([{ success: true, count: 2, dnsStatus: 0 }]).totalRecords, 2);
  eq('doh mixed statuses partial', summarizeDohResults([{ success: true, count: 0, dnsStatus: 0 }, { success: true, count: 0, dnsStatus: 3 }]).outcome, 'partial');
  eq('doh failures ignored', summarizeDohResults([{ success: false, count: 0, dnsStatus: -1 }]).outcome, 'noresponse');
  eq('doh bad count coerced', summarizeDohResults([{ success: true, count: '3', dnsStatus: 0 }]).totalRecords, 3);
  // Iran-network failure messaging: every all-providers-down message is
  // bilingual, names filtering/VPN/ad-blocker as the likely cause and
  // (for DNS) says the other tools keep working offline.
  for (const kind of ['dns', 'ip', 'public-ip']) {
    const msg = providerFailureMessage(kind);
    eq(`provider failure ${kind} bilingual`, /[\u0600-\u06FF]/.test(msg) && /unreachable/.test(msg), true);
    eq(`provider failure ${kind} names cause`, /filtering/.test(msg) && /VPN/.test(msg), true);
  }
  eq('provider failure dns offline note', providerFailureMessage('dns').includes('keep working offline'), true);
  eq('provider failure unknown kind falls back to ip', providerFailureMessage('bogus'), providerFailureMessage('ip'));
  // Provider-shape fixtures: these are the exact JSON envelopes dns.google,
  // Cloudflare and DNS.SB return. A provider that renames or drops a field must
  // degrade to a "partial" result, never throw and never fake a clean answer.
  {
    const googleA = { Status: 0, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name: 'example.com.', type: 1 }], Answer: [{ name: 'example.com.', type: 1, TTL: 3600, data: '93.184.216.34' }, { name: 'example.com.', type: 1, TTL: 3600, data: '93.184.216.35' }] };
    const row = normalizeDohAnswer('A', googleA);
    eq('doh google A count', row.count, 2);
    eq('doh google A joined', row.answers, '93.184.216.34; 93.184.216.35');
    eq('doh google A status', row.dnsStatus, 0);
    eq('doh google A row feeds classification', summarizeDohResults([row]).outcome, 'done');

    // NXDOMAIN: providers omit `Answer` entirely.
    const nx = normalizeDohAnswer('A', { Status: 3, TC: false, RD: true, RA: true });
    eq('doh nxdomain no answer', nx.count, 0);
    eq('doh nxdomain placeholder', nx.answers, '—');
    eq('doh nxdomain classified', summarizeDohResults([nx]).outcome, 'nxdomain');

    // A provider that answers 200 with a string instead of an array.
    const weird = normalizeDohAnswer('TXT', { Status: 0, Answer: 'v=spf1 -all' });
    eq('doh non-array Answer tolerated', weird.count, 0);
    eq('doh non-array Answer placeholder', weird.answers, '—');

    // Record objects with no usable data must be dropped, not rendered as
    // "undefined"; object payloads (CAA/SRV styles) render their fields
    // instead of "[object Object]", and data-less records are not counted.
    const mixed = normalizeDohAnswer('CAA', { Status: 0, Answer: [{ name: 'x.', type: 257 }, { name: 'x.', type: 257, data: { tag: 'issue', value: 'letsencrypt.org' } }, { name: 'x.', type: 257, data: 0 }] });
    eq('doh empty records dropped', mixed.answers.includes('undefined'), false);
    eq('doh object data renders fields', mixed.answers.includes('issue letsencrypt.org'), true);
    eq('doh object data not [object Object]', mixed.answers.includes('[object Object]'), false);
    eq('doh dataless records not counted', mixed.count, 2);
    eq('doh numeric data kept', mixed.answers.endsWith('0'), true);

    // Malformed envelopes: null, primitives, arrays — never throw.
    eq('doh null payload', normalizeDohAnswer('A', null).answers, '—');
    eq('doh string payload', normalizeDohAnswer('A', 'oops').count, 0);
    eq('doh array payload', normalizeDohAnswer('A', [1, 2]).count, 0);
    // A string `Status` is not coerced: unknown code must read as partial.
    eq('doh string Status not trusted', normalizeDohAnswer('A', { Status: '0', Answer: [] }).dnsStatus, -1);

    // Oversized TXT: per-record cap then whole-answer cap.
    const big = normalizeDohAnswer('TXT', { Status: 0, Answer: [{ data: 'x'.repeat(5000) }] });
    eq('doh per-record truncation', big.answers.length, 2000 + '… [truncated]'.length);
    const many = normalizeDohAnswer('TXT', { Status: 0, Answer: Array.from({ length: 8 }, () => ({ data: 'y'.repeat(1999) })) });
    eq('doh whole-answer truncation', many.answers.endsWith('… [truncated]'), true);
    eq('doh whole-answer cap', many.answers.length <= 8000 + '… [truncated]'.length, true);
  }
  const ht = parseHackertargetDoh('A : 1.2.3.4\nMX : 10 mail.example.com\nTXT : v=spf1 -all');
  eq('hackertarget A', ht.A.join(','), '1.2.3.4');
  eq('hackertarget MX', ht.MX[0], '10 mail.example.com');
  eq('hackertarget error lines dropped', parseHackertargetDoh('Error: API count exceeded'), null);
  eq('hackertarget empty', parseHackertargetDoh(''), null);
  eq('private 10/8', isPrivateIpTarget('10.1.2.3'), true);
  eq('private 192.168/16', isPrivateIpTarget('192.168.1.1'), true);
  eq('private 172.16/12 start', isPrivateIpTarget('172.16.0.1'), true);
  eq('public 172.32.0.1', isPrivateIpTarget('172.32.0.1'), false);
  eq('private loopback', isPrivateIpTarget('127.0.0.1'), true);
  eq('private CGNAT', isPrivateIpTarget('100.64.0.1'), true);
  eq('public 100.128.0.1', isPrivateIpTarget('100.128.0.1'), false);
  eq('private ::1', isPrivateIpTarget('::1'), true);
  eq('private fe80::/10', isPrivateIpTarget('fe80::1'), true);
  eq('private ULA', isPrivateIpTarget('fd12:3456::1'), true);
  eq('public IPv6', isPrivateIpTarget('2606:4700::1111'), false);
  eq('private IPv4-mapped', isPrivateIpTarget('::ffff:192.168.0.1'), true);
  eq('public IPv4-mapped', isPrivateIpTarget('::ffff:8.8.8.8'), false);
  eq('private hostname localhost', isPrivateIpTarget('localhost'), true);
  eq('private mDNS .local', isPrivateIpTarget('printer.local'), true);
  eq('private .internal TLD', isPrivateIpTarget('db.corp.internal'), true);
  eq('private .lan TLD', isPrivateIpTarget('nas.lan'), true);
  eq('private .test TLD', isPrivateIpTarget('shop.test'), true);
  eq('private .example TLD', isPrivateIpTarget('host.example'), true);
  eq('private single-label intranet', isPrivateIpTarget('intranet'), true);
  eq('private home.arpa subdomain', isPrivateIpTarget('router.home.arpa'), true);
  // Internal words in the middle of a public name are NOT internal: these were
  // previously rejected, so public domains could never be looked up.
  eq('public example.com allowed', isPrivateIpTarget('example.com'), false);
  eq('public test.com allowed', isPrivateIpTarget('test.com'), false);
  eq('public home.com allowed', isPrivateIpTarget('home.com'), false);
  eq('public corp.com allowed', isPrivateIpTarget('corp.com'), false);
  eq('public local.example.net allowed', isPrivateIpTarget('local.example.net'), false);
  eq('private wildcard-DNS rebind', isPrivateIpTarget('app.nip.io'), true);
  // DoH providers answer 400 for raw Unicode names, so IDNs must go out as
  // punycode while ASCII names pass through unchanged.
  eq('IDN to ascii', domainToAscii('مثال.ir'), 'xn--mgbh0fb.ir');
  eq('IDN mixed-case ascii lowercased', domainToAscii('Example.COM'), 'example.com');
  eq('IDN trailing dot stripped', domainToAscii('example.com.'), 'example.com');
  eq('IDN already ascii', domainToAscii('naabtools.ir'), 'naabtools.ir');
  eq('IDN empty', domainToAscii(''), '');
  eq('IDN umlaut', domainToAscii('münchen.de'), 'xn--mnchen-3ya.de');
  eq('public domain', isPrivateIpTarget('naabtools.ir'), false);
  eq('public trailing dot allowed', isPrivateIpTarget('example.com.'), false);
  eq('public IP 8.8.8.8', isPrivateIpTarget('8.8.8.8'), false);
  // IP geolocation schema extraction across all three fallback providers.
  {
    const ipwho = Object.fromEntries(extractIpGeoFields({ ip: '8.8.8.8', country: 'United States', country_code: 'US', connection: { isp: 'Google LLC', org: 'Google', asn: 15169 } }, '8.8.8.8'));
    eq('ipwho.is ISP', ipwho.ISP, 'Google LLC');
    eq('ipwho.is AS', ipwho.AS, '15169');
    const freeip = Object.fromEntries(extractIpGeoFields({ ipAddress: '8.8.8.8', countryName: 'United States of America', countryCode: 'US', regionName: 'California', cityName: 'Mountain View', zipCode: '94043', timeZone: 'America/Los_Angeles', asn: '15169', asnOrganization: 'GOOGLE' }, '8.8.8.8'));
    eq('freeipapi.com ISP', freeip.ISP, 'GOOGLE');
    eq('freeipapi.com Organization', freeip.Organization, 'GOOGLE');
    eq('freeipapi.com AS', freeip.AS, '15169');
    const ipquery = Object.fromEntries(extractIpGeoFields({ ip: '1.1.1.1', location: { country: 'Australia', country_code: 'AU', state: 'NSW', city: 'Sydney', timezone: 'Australia/Sydney' }, isp: { asn: 'AS13335', org: 'Cloudflare', isp: 'Cloudflare, Inc.' } }, '1.1.1.1'));
    eq('ipquery.io Country', ipquery.Country, 'Australia (AU)');
    eq('ipquery.io ISP', ipquery.ISP, 'Cloudflare, Inc.');
    eq('ipquery.io AS', ipquery.AS, 'AS13335');
  }
}

// --- code screenshot: tokenizer, display columns, layout ---
{
  eq('cols ascii', strCols('abc'), 3);
  eq('cols CJK wide', strCols('\u65e5\u672c'), 4);
  eq('cols emoji', strCols('\ud83d\ude00'), 2);
  // Lossless invariant: token classes must never drop or reorder characters.
  const samples = [
    ['const a = "x"; // hi', 'js'],
    ['def f(x):\n    return `t${x}`', 'python'],
    ['<div class="a" title="a>b">t</div>', 'html'],
    ['@media (min-width:10px) { color: #fff; }', 'css'],
    ['SELECT * FROM \'t\' WHERE x = \'it\'\'s\' -- note', 'sql'],
    ['echo "$HOME" # shell', 'bash'],
    ['{"a": [1, true, null]}', 'json'],
    ['plain prose with // slashes', 'plain'],
    ['unknown-lang()', 'cobol'],
  ];
  for (const [line, lang] of samples) {
    eq('tokenize lossless ' + lang, tokenizeLine(line, lang).map((t) => t.text).join(''), line);
  }
  const js = tokenizeLine('const a = "x"; // hi', 'js');
  eq('tok js keyword', js[0].cls, 'keyword');
  eq('tok js string', js.find((t) => t.cls === 'string').text, '"x"');
  eq('tok js comment', js.find((t) => t.cls === 'comment').text, '// hi');
  eq('tok py comment', tokenizeLine('def f(): # hi', 'python').find((t) => t.cls === 'comment').text, '# hi');
  eq('tok html quote-aware', tokenizeLine('<div title="a>b">t', 'html')[0].text, '<div title="a>b">');
  eq('tok css at-rule', tokenizeLine('@media x', 'css')[0].cls, 'keyword');
  eq('tok css hex', tokenizeLine('color: #fff', 'css').find((t) => t.cls === 'number').text, '#fff');
  ok('tok bash glob /* is not block comment', !tokenizeLine('ls /*', 'bash').some((t) => t.cls === 'comment'));
  ok('tok python /* is not block comment', !tokenizeLine('a = x /* y', 'python').some((t) => t.cls === 'comment'));
  ok('tok sql /* ... */ is block comment', tokenizeLine('SELECT /* note */ 1', 'sql').some((t) => t.cls === 'comment'));
  eq('tok plain has no keywords', tokenizeLine('const x', 'plain').length, 1);
  eq('tok unknown lang degrades', tokenizeLine('const x', 'cobol').length, 1);
  eq('tok long line unpainted', tokenizeLine('x'.repeat(2001), 'js').length, 1);
  // Multi-line block comment state across lines
  const mlJs = tokenizeLines(['/* start', '   middle */ const x = 1;'], 'js');
  eq('tokLines js line1 comment', mlJs[0][0].cls, 'comment');
  eq('tokLines js line2 close comment', mlJs[1][0].cls, 'comment');
  eq('tokLines js line2 keyword after close', mlJs[1].find((t) => t.text === 'const').cls, 'keyword');
  const mlCss = tokenizeLines(['/* banner', 'color: #fff */ body'], 'css');
  eq('tokLines css multiline comment', mlCss[1][0].cls, 'comment');
  const mlHtml = tokenizeLines(['<!-- open', 'mid --> <div>'], 'html');
  eq('tokLines html line1 comment', mlHtml[0][0].cls, 'comment');
  eq('tokLines html line2 close + tag', mlHtml[1].find((t) => t.text === '<div>').cls, 'keyword');
  ok('plain lang supported', SHOT_LANGS.includes('plain'));
  // Layout: cap is clamped to a 20-column floor, wrapping marks continuation rows.
  const wrap = layoutShot([[{ text: 'a'.repeat(25), cls: 'plain' }]], 20);
  eq('layout wrap rows', wrap.length, 2);
  eq('layout wrap split', wrap[0].parts.map((p) => p.text).join(''), 'a'.repeat(20));
  eq('layout wrap flag first', wrap[0].wrap, false);
  eq('layout wrap flag second', wrap[1].wrap, true);
  eq('layout row line numbers', wrap.map((r) => r.line).join(','), '1,1');
  eq('layout cap floor', layoutShot([[{ text: 'a'.repeat(15), cls: 'plain' }]], 1).length, 1);
  eq('layout two lines', layoutShot([[{ text: 'x', cls: 'plain' }], [{ text: 'y', cls: 'plain' }]], 20).map((r) => r.line).join(','), '1,2');
  const emptyLine = layoutShot([[{ text: '', cls: 'plain' }]], 20);
  ok('layout keeps blank line', emptyLine.length === 1 && emptyLine[0].parts.length === 0);
  // 11 wide chars = 22 display columns > the 20-column cap -> two rows.
  const wideWrap = layoutShot([[{ text: '\u65e5'.repeat(11), cls: 'plain' }]], 20);
  eq('layout wide-char wrap', wideWrap.length, 2);
  eq('layout wide-char split', wideWrap[0].parts.map((p) => p.text).join(''), '\u65e5'.repeat(10));
  eq('attachFileDrop export is function', typeof attachFileDrop, 'function');
}

// --- UUID formatting options ---
{
  const raw = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
  eq('uuid format standard', formatOneUuid(raw, true, false), 'f47ac10b-58cc-4372-a567-0e02b2c3d479');
  eq('uuid format upper', formatOneUuid(raw, true, true), 'F47AC10B-58CC-4372-A567-0E02B2C3D479');
  eq('uuid format no-hyphens', formatOneUuid(raw, false, false), 'f47ac10b58cc4372a5670e02b2c3d479');
  eq('uuid format no-hyphens upper', formatOneUuid(raw, false, true), 'F47AC10B58CC4372A5670E02B2C3D479');
  const clean = 'f47ac10b58cc4372a5670e02b2c3d479';
  eq('uuid restore hyphens', formatOneUuid(clean, true, false), 'f47ac10b-58cc-4372-a567-0e02b2c3d479');
}

// --- crontab parser & explainer ---
{
  const p1 = parseCron('* * * * *');
  eq('cron * * * * * valid', p1.valid, true);
  eq('cron * * * * * explain', explainCron('* * * * *'), 'Every minute.');

  const p2 = parseCron('0 0 * * *');
  eq('cron 0 0 * * * valid', p2.valid, true);
  eq('cron 0 0 * * * explain', explainCron('0 0 * * *'), 'At 00:00 (12:00 AM).');

  const p3 = parseCron('*/5 * * * *');
  eq('cron */5 * * * * valid', p3.valid, true);
  eq('cron */5 * * * * explain', explainCron('*/5 * * * *'), 'Every 5 minutes.');
  eq('cron */1 * * * * singular', explainCron('*/1 * * * *'), 'Every minute.');
  eq('cron */15,30 * * * * not step-only', explainCron('*/15,30 * * * *'), 'At minute */15,30.');
  eq('cron 0 */2,6 * * * not step-only', explainCron('0 */2,6 * * *'), 'At minute 0 of hour */2,6.');

  const p4 = parseCron('@hourly');
  eq('cron @hourly valid', p4.valid, true);
  eq('cron @hourly explain', explainCron('@hourly'), 'Every hour, on the hour.');

  const p5 = parseCron('60 * * * *');
  eq('cron invalid minute', p5.valid, false);

  const p6 = parseCron('* * * *');
  eq('cron 4 fields invalid', p6.valid, false);

  for (const bad of ['5foo * * * *', '*/5bar * * * *', '1-5foo * * * *', '0 0 * JANUARY *']) {
    eq(`cron rejects trailing/unknown token: ${bad}`, parseCron(bad).valid, false);
  }

  const p7 = parseCron('0 12 * * 1-5');
  eq('cron weekdays explain', explainCron('0 12 * * 1-5'), 'At 12:00 (12:00 PM), on weekdays (Monday through Friday).');
  eq('cron step+range+dow explain', explainCron('*/15 9-17 * * 1-5'), 'Every 15 minutes, between 09:00 AM and 05:00 PM, on weekdays (Monday through Friday).');
  eq('cron list+range explain', explainCron('0,30 9-17 * * *'), 'At minute 0,30, between 09:00 AM and 05:00 PM.');
  eq('cron dow 7 explain', explainCron('0 0 * * 7'), 'At 00:00 (12:00 AM), on Sunday.');
  eq('cron dow list explain', explainCron('0 0 * * 1,5'), 'At 00:00 (12:00 AM), on day-of-week 1,5.');

  const pDowRange = parseCron('0 0 * * 5-7');
  eq('cron dow 5-7 valid', pDowRange.valid, true);
  eq('cron dow 5-7 parsed', JSON.stringify(pDowRange.parsed.dow), JSON.stringify([0, 5, 6]));

  const pDowWrap = parseCron('0 0 * * 6-1');
  eq('cron dow 6-1 valid', pDowWrap.valid, true);
  eq('cron dow 6-1 parsed', JSON.stringify(pDowWrap.parsed.dow), JSON.stringify([0, 1, 6]));

  const runs = getNextCronRuns('* * * * *', new Date('2026-01-01T00:00:00Z'), 3);
  eq('cron next runs count', runs.length, 3);
  eq('cron next runs step 1', runs[0].toISOString(), '2026-01-01T00:01:00.000Z');
  eq('cron next runs step 2', runs[1].toISOString(), '2026-01-01T00:02:00.000Z');
  eq('cron next runs step 3', runs[2].toISOString(), '2026-01-01T00:03:00.000Z');

  const annualRuns = getNextCronRuns('0 0 1 6 *', new Date('2026-01-01T00:00:00Z'), 5);
  eq('cron annual sparse schedule finds 5 runs', annualRuns.length, 5);
  eq('cron annual run 1 month/day', `${annualRuns[0].getMonth() + 1}-${annualRuns[0].getDate()}`, '6-1');
  eq('cron annual run 5 year', annualRuns[4].getFullYear(), 2030);

  const impossibleRuns = getNextCronRuns('0 0 31 2 *', new Date('2026-01-01T00:00:00Z'), 5);
  eq('cron impossible date returns empty', impossibleRuns.length, 0);
  eq('cron zero count returns empty', getNextCronRuns('* * * * *', new Date('2026-01-01T00:00:00Z'), 0).length, 0);
  eq('cron leap day finds 5 runs', getNextCronRuns('0 0 29 2 *', new Date('2026-01-01T00:00:00Z'), 5).length, 5);

  const qMarkRuns = getNextCronRuns('0 0 ? * MON', new Date('2026-01-01T00:00:00Z'), 3);
  eq('cron ? wildcard in dom restricts to dow only (3 runs)', qMarkRuns.length, 3);
  ok('cron ? wildcard in dom fires only on Mondays', qMarkRuns.every((d) => d.getDay() === 1));
  eq('cron ? wildcard explanation omits ? day-of-month', explainCron('0 0 ? * MON'), 'At 00:00 (12:00 AM), on Monday.');
  eq('cron rejects > 500 char expression', parseCron('1,'.repeat(300) + '1 * * * *').valid, false);
}

// --- chmod permissions calculator ---
{
  eq('chmod 755 to symbolic', octalToSymbolic('755'), '-rwxr-xr-x');
  eq('chmod 644 to symbolic', octalToSymbolic('644'), '-rw-r--r--');
  eq('chmod 777 to symbolic', octalToSymbolic('777'), '-rwxrwxrwx');
  eq('chmod 000 to symbolic', octalToSymbolic('000'), '----------');
  eq('chmod 1777 (sticky) to symbolic', octalToSymbolic('1777'), '-rwxrwxrwt');
  eq('chmod 4755 (setuid) to symbolic', octalToSymbolic('4755'), '-rwsr-xr-x');
  eq('chmod 2755 (setgid) to symbolic', octalToSymbolic('2755'), '-rwxr-sr-x');

  eq('chmod rwxr-xr-x to octal', symbolicToOctal('rwxr-xr-x'), '755');
  eq('chmod -rwxr-xr-x to octal', symbolicToOctal('-rwxr-xr-x'), '755');
  eq('chmod drwxr-xr-x (directory) to octal', symbolicToOctal('drwxr-xr-x'), '755');
  eq('chmod lrwxrwxrwx (symlink) to octal', symbolicToOctal('lrwxrwxrwx'), '777');
  eq('chmod rw-r--r-- to octal', symbolicToOctal('rw-r--r--'), '644');
  eq('chmod -rw-r--r-- to octal', symbolicToOctal('-rw-r--r--'), '644');
  eq('chmod rwxrwxrwt to octal', symbolicToOctal('rwxrwxrwt'), '1777');
  eq('chmod rwsr-xr-x to octal', symbolicToOctal('rwsr-xr-x'), '4755');
  eq('chmod rwxr-sr-x to octal', symbolicToOctal('rwxr-sr-x'), '2755');

  for (const badSym of ['123456789', '!@#$%^&*()', 'Xrwxr-xr-x', 'rwxr-xr-q', '-wwwr-xr-x']) {
    let threw = false;
    try { symbolicToOctal(badSym); } catch { threw = true; }
    ok(`chmod symbolic rejects invalid input: ${badSym}`, threw);
  }
  for (const badOct of ['', 'abc', '888', '00000', '12345']) {
    let threw = false;
    try { octalToMatrix(badOct); } catch { threw = true; }
    ok(`chmod octal rejects invalid input: ${JSON.stringify(badOct)}`, threw);
  }

  const m755 = octalToMatrix('755');
  eq('chmod 755 matrix ur', m755.ur, true);
  eq('chmod 755 matrix gw', m755.gw, false);
  eq('chmod 755 matrix ox', m755.ox, true);
  eq('chmod 755 roundtrip matrix to octal', matrixToOctal(m755), '755');

  const cmd1 = buildChmodCommand('755', { recursive: true, path: '/var/www' });
  eq('chmod build command recursive', cmd1, 'chmod -R 755 /var/www');

  const cmd2 = buildChmodCommand('644', { verbose: true, path: 'file.txt' });
  eq('chmod build command verbose', cmd2, 'chmod -v 644 file.txt');

  eq('chmod build command quotes spaced path', buildChmodCommand('644', { path: '/var/my app/index.html' }), "chmod 644 '/var/my app/index.html'");
  eq('chmod build command preserves quoted spaced path', buildChmodCommand('644', { path: '"/var/my app/index.html"' }), 'chmod 644 "/var/my app/index.html"');
  eq('chmod build command preserves safe single-quoted path', buildChmodCommand('644', { path: "'/var/my app/file.txt'" }), "chmod 644 '/var/my app/file.txt'");
  eq('chmod build command preserves escaped quote inside double quotes', buildChmodCommand('644', { path: '"/tmp/a\\"b"' }), 'chmod 644 "/tmp/a\\"b"');
  eq('chmod build command quotes semicolon injection path', buildChmodCommand('755', { path: '/tmp/a;whoami' }), "chmod 755 '/tmp/a;whoami'");
  eq('chmod build command single-quotes $ and backticks', buildChmodCommand('755', { path: '/tmp/$HOME/`id`' }), "chmod 755 '/tmp/$HOME/`id`'");
  eq('chmod build command catches spoofed double-quote breakout', buildChmodCommand('755', { path: '"/tmp/a"; whoami "' }), `chmod 755 '"/tmp/a"; whoami "'`);
  eq('chmod build command catches double-quoted $ expansion', buildChmodCommand('755', { path: '"/tmp/$HOME"' }), `chmod 755 '"/tmp/$HOME"'`);
  eq('chmod build command catches spoofed single-quote breakout', buildChmodCommand('755', { path: "'/tmp/a'; whoami '" }), "chmod 755 ''\\''/tmp/a'\\''; whoami '\\'''");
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

// --- round-2 regressions -----------------------------------------------------
{
  // JSON key-order scanner: linear on quote-heavy strings, no 200k blind spot.
  const quoteDoc = JSON.stringify({ a: '"'.repeat(16000) + ':'.repeat(16000), b: 1 });
  eq('json key order quote-heavy unchanged', jsonKeyOrderChanged(quoteDoc, JSON.parse(quoteDoc)), false);
  const manyKeys = '{' + Array.from({ length: 210000 }, (_, i) => `"k${i}":${i}`).join(',') + ',"b":1,"2":2}';
  eq('json key order >200k keys still detected', jsonKeyOrderChanged(manyKeys, JSON.parse(manyKeys)), true);
  eq('json unsafe 2e-324', hasUnsafeIntegers('[2e-324]'), true);
  eq('json safe 5e-324', hasUnsafeIntegers('[5e-324]'), false);
  eq('json unsafe 1.8e308', hasUnsafeIntegers('[1.8e308]'), true);
  // Encoder HTML5 entities + legacy forms.
  eq('encoder html5 entities', encHtmlUnescape('&sol;&Hat;&comma;'), '/^,');
  eq('encoder legacy amp', encHtmlUnescape('fish &amp chips'), 'fish & chips');
  eq('encoder ambiguous legacy untouched', encHtmlUnescape('&ampx &notit;'), '&ampx &notit;');
  // Regex fallback guard: round-2 bypass classes.
  for (const pat of ['ā?'.repeat(25) + 'b', 'ā+ā+ā+$', '[ā]+[ā]+b', '(?:a+)(?:a+)$', 'a+()a+$', 'a+\\ba+$', '(a+){1}(a+){1}$', '(a?b+)+$', 'a+(a)(?:\\1)+$']) {
    eq('regex guard round2 ' + pat.slice(0, 18), hasNestedQuantifier(pat), true);
  }
  eq('regex guard disjoint non-ascii ok', hasNestedQuantifier('ā+ē+$'), false);
  eq('regex guard bare backref ok', hasNestedQuantifier('(a)\\1'), false);
  eq('regex optional chain refused', findMatches('a?'.repeat(50) + 'b', 'g', 'a'.repeat(20)).ok, false);
  eq('regex maxOptionalChainRun', maxOptionalChainRun('a?'.repeat(50)), 50);
  // ipdns: SRv6 + ISATAP private, body-less capped reader.
  eq('ipdns 5f00 blocked', isPrivateIpTarget('5f00::1'), true);
  eq('ipdns isatap private blocked', isPrivateIpTarget('2606:4700::5efe:c0a8:101'), true);
  eq('ipdns isatap public allowed', isPrivateIpTarget('2606:4700::5efe:808:808'), false);
  eq('ipdns capped reader body-less', await readCappedText({ body: null, text: async () => 'hi' }), 'hi');
  // crontab full-set day field explanation matches daily next-runs.
  ok('cron full-set DOM explains every day', /every day/.test(explainCron('0 9 1-31 * 1')));
  ok('cron full-set DOW explains every day', /every day/.test(explainCron('0 9 15 * 0-6')));
  // chmod / dork / diff / contact / codeshot.
  eq('chmod bang path single-quoted', buildChmodCommand('755', '"/tmp/a!b"'), "chmod 755 '/tmp/a!b'");
  eq('dork site dashes normalized', buildDorkQuery({ site: '--foo.com' }), '-site:foo.com');
  eq('dork filetype dot normalized', buildDorkQuery({ filetype: '.pdf' }), 'filetype:pdf');
  ok('diff copy truncation marker', /truncated/i.test(formatDiffCopy(diffLines(['a'], ['a']), true)));
  eq('contact underscore domain rejected', isValidContactEmail('a@b_c.com'), false);
  eq('contact normal email ok', isValidContactEmail('a.b@example.com'), true);
  eq('codeshot family emoji cols', strCols('👨‍👩‍👧‍👦'), 2);
  // JWT round-2: confusion via JWK set / cert / sk keys, oct metadata, warnings.
  const nodeCrypto = await import('node:crypto');
  const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const hsHeader = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const hsPayload = b64u(JSON.stringify({ sub: 'x' }));
  const hsSign = (secret) => b64u(nodeCrypto.createHmac('sha256', secret).update(`${hsHeader}.${hsPayload}`).digest());
  for (const secret of ['{"keys":[{"kty":"RSA","n":"abc","e":"AQAB"}]}', 'ssh-rsa-cert-v01@openssh.com AAAA user@host', 'sk-ssh-ed25519@openssh.com AAAA user@host']) {
    let err = false;
    try { await verifyJwtSignature(`${hsHeader}.${hsPayload}.${hsSign(secret)}`, secret, 'HS256'); } catch (e) { err = /Algorithm Confusion/.test(e.message); }
    ok('jwt confusion round2 ' + secret.slice(0, 22), err);
  }
  const octSecret = 'round2-oct-secret';
  const octJwk = JSON.stringify({ keys: [{ kty: 'oct', k: b64u(Buffer.from(octSecret)) }] });
  eq('jwt single-oct JWK set verifies', await verifyJwtSignature(`${hsHeader}.${hsPayload}.${hsSign(octSecret)}`, octJwk, 'HS256'), true);
  eq('jwt hmacKeyByteLength oct', hmacKeyByteLength('{"kty":"oct","k":"YWJj"}'), 3);
  ok('jwt verify warnings collected', collectJwtWarnings({ typ: 'at+jwt', kid: '../../x', jku: 'https://e/k' }, { exp: 'tomorrow' }, ['QR', 'e30', 'x'], '{}', '{}', { includeTimeClaims: true }).length >= 5);
  eq('jwt key warnings plain secret none', jwtKeyWarnings('plain-secret-value').length, 0);
  // Deep-audit round-3 regressions
  eq('html unescape single-pass legacy', encHtmlUnescape('&amp#60;'), '&#60;');
  eq('html unescape single-pass hex legacy', encHtmlUnescape('&amp#x3c;'), '&#x3c;');
  eq('regex lookbehind + named group overlap guarded', findMatches('(?<=a+)(?<x>a+)$', '', 'a'.repeat(40) + '!').ok, false);
  eq('regex v-flag subtraction nested class guarded', findMatches('([[a-z]&&[^e]]|[[a-z]&&[^e]][[a-z]&&[^e]])+$', 'v', 'a'.repeat(30) + '!').ok, false);
  eq('contact email >254 rejected', isValidContactEmail('a'.repeat(64) + '@' + ('b'.repeat(60) + '.').repeat(4) + 'com'), false);
  eq('dork bare scheme site rejected', buildDorkQuery({ site: 'https://' }), '');
  eq('ipdns ISATAP U-bit private blocked', isPrivateIpTarget('2606:4700::0200:5efe:127.0.0.1'), true);
  eq('readCappedText truncate mode', await readCappedText(new Response('0123456789abcdef'), 10, { truncate: true }), '0123456789');
  {
    let unreadable = false;
    try { await readCappedText(null, 10); } catch (e) { unreadable = /unreadable/i.test(e.message); }
    ok('readCappedText null throws unreadable', unreadable);
  }
  {
    const kidHdr = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'k1' }));
    const octWrongKid = JSON.stringify({ kty: 'oct', kid: 'k2', k: b64u(Buffer.from(octSecret)) });
    const sig = b64u(nodeCrypto.createHmac('sha256', octSecret).update(`${kidHdr}.${hsPayload}`).digest());
    let mismatch = false;
    try { await verifyJwtSignature(`${kidHdr}.${hsPayload}.${sig}`, octWrongKid, 'HS256'); } catch (e) { mismatch = /kid/i.test(e.message); }
    ok('jwt oct JWK kid mismatch rejected', mismatch);
  }
  // Deep-audit round-4 regressions (2026-12-28)
  eq('ipdns Teredo private server blocked', isPrivateIpTarget('2001:0:c0a8:101:0:0:f7f7:f7f7'), true);
  eq('ipdns Teredo public allowed', isPrivateIpTarget('2001:0:808:808:0:0:f7f7:f7f7'), false);
  eq('dork site slash rejected', buildDorkQuery({ site: 'https:///' }), '');
  eq('dork site root rejected', buildDorkQuery({ site: '/' }), '');
  eq('dork site query rejected', buildDorkQuery({ site: 'https://?a=b' }), '');
  eq('dork site wildcard kept', buildDorkQuery({ site: '*.target.com' }), 'site:*.target.com');
  eq('contact symbol TLD rejected', isValidContactEmail('a@example.©©'), false);
  eq('domain symbol TLD rejected', isDomain('example.©©'), false);
  eq('domain double trailing dot rejected', isDomain('example.com..'), false);
  eq('domain single trailing dot ok', isDomain('example.com.'), true);
  eq('hostname double trailing dot rejected', isHostname('example.com..'), false);
  eq('hostname single trailing dot ok', isHostname('example.com.'), true);
  for (const pat of [' +'.repeat(12) + '$', '\\cA+'.repeat(12) + '$', '\\01+'.repeat(12) + '$',
                     '[&&[]+'.repeat(12) + '$', '[[]+'.repeat(12) + '$', '[--[]+'.repeat(12) + '$']) {
    eq('regex fallback bypass flagged ' + pat.slice(0, 8), hasNestedQuantifier(pat), true);
    eq('regex fallback bypass refused ' + pat.slice(0, 8), findMatches(pat, '', 'a'.repeat(40) + '!').ok, false);
  }
  eq('regex plain nested class allowed', hasNestedQuantifier('[[a]]+[[a]]+$', ''), false);
  eq('regex v nested class flagged', hasNestedQuantifier('[[a]]+[[a]]+$', 'v'), true);
  eq('regex space pattern matches', findMatches(' ', '', 'a b').matches.length, 1);
  ok('regex copy untruncated', formatRegexCopy([{ index: 0, full: 'x'.repeat(300), groups: [], named: null, indices: null }]).includes('x'.repeat(300)));
  eq('cron wrapped months include both ends', parseCron('0 0 * 12-1 *').parsed.months.join(','), '1,12');
  ok('cron wrapped minutes include end', parseCron('50-10 * * * *').parsed.minutes.includes(10));
  eq('cron question marks rejected outside day fields', parseCron('? ? ? ? ?').valid, false);
  eq('cron question mark in DOM ok', parseCron('0 0 ? * MON').valid, true);
  eq('cron step normalized in explanation', explainCron('*/01 * * * *'), 'Every minute.');
  ok('cron DOM step wording', /odd-numbered days/.test(explainCron('0 0 */2 * *')));
  eq('cron Feb 31 never occurs', cronNeverOccurs('0 0 31 2 *'), true);
  eq('cron Feb 29 occurs', cronNeverOccurs('0 0 29 2 *'), false);
  eq('cron OR-rule rescues Feb 31', cronNeverOccurs('0 0 31 2 1'), false);
  eq('json negative zero unsafe', hasUnsafeIntegers('-0'), true);
  eq('json negative zero exp unsafe', hasUnsafeIntegers('-0e5'), true);
  eq('json positive zero safe', hasUnsafeIntegers('0'), false);
  eq('json negative zero detector', hasJsonNegativeZero('[-0.0]'), true);
  eq('ts milliseconds preserved', parseUnixTimestamp('1700000000123').date.toISOString(), '2023-11-14T22:13:20.123Z');
  eq('chmod ACL suffix accepted', symbolicToOctal('-rwxr-xr-x+'), '755');
  eq('chmod xattr suffix accepted', symbolicToOctal('drwxr-xr-x@'), '755');
  {
    const kidHdr = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: '123' }));
    const sig = b64u(nodeCrypto.createHmac('sha256', octSecret).update(`${kidHdr}.${hsPayload}`).digest());
    const tok = `${kidHdr}.${hsPayload}.${sig}`;
    let numKid = false;
    try { await verifyJwtSignature(tok, JSON.stringify({ kty: 'oct', kid: 123, k: b64u(Buffer.from(octSecret)) }), 'HS256'); } catch (e) { numKid = /kid/i.test(e.message); }
    ok('jwt numeric JWK kid rejected', numKid);
    let dupK = false;
    try { await verifyJwtSignature(tok, `{"kty":"oct","k":"${b64u(Buffer.from(octSecret))}","k":"AAAA"}`, 'HS256'); } catch (e) { dupK = /[Dd]uplicate/.test(e.message); }
    ok('jwt duplicate oct k rejected', dupK);
    eq('jwt matching string kid verifies', await verifyJwtSignature(tok, JSON.stringify({ kty: 'oct', kid: '123', k: b64u(Buffer.from(octSecret)) }), 'HS256'), true);
  }
  // Round-4 deep-audit regressions
  eq('idn TLD combining marks India', isDomain('उदाहरण.भारत'), true);
  eq('idn TLD combining marks Sri Lanka', isDomain('ලංකා.ලංකා'), true);
  eq('regex case-fold Kelvin flagged', hasNestedQuantifier('(k[\\u212a]+)+$', 'iu'), true);
  eq('regex case-fold long-s flagged', hasNestedQuantifier('(s[\\u017f]+)+$', 'iu'), true);
  eq('regex multiline ^ slow shape flagged', hasSlowShape('^a+.*b', 'sm'), true);
  eq('regex escaped hyphen not range', hasNestedQuantifier('[a\\-z]+b+$', ''), false);
}

// --- performance guards: the heavy paths must stay linear ------------------
// Limits are deliberately loose (CI runners are slow and shared): a 200 KB
// paste that goes quadratic takes minutes, so only a real complexity
// regression can cross them. Timings are printed for the release log.
{
  const time = (fn) => {
    const t = process.hrtime.bigint();
    const out = fn();
    return { out, ms: Number(process.hrtime.bigint() - t) / 1e6 };
  };
  const lines = Array.from({ length: 6000 }, (_, i) => `const v${i} = "value ${i}"; // note ${i}`);
  const hl = time(() => lines.reduce((n, l) => n + tokenizeLine(l, 'js').length, 0));
  ok('perf tokenizer 6000 lines (~200KB) under 5s', hl.out > 6000 && hl.ms < 5000);
  const layout = time(() => layoutShot(lines.slice(0, 500).map((l) => tokenizeLine(l, 'js')), 80));
  ok('perf layout 500 lines under 5s', layout.out.length > 0 && layout.ms < 5000);
  const md = time(() => md5('a'.repeat(1 << 20)));
  ok('perf md5 1MB under 5s', /^[0-9a-f]{32}$/.test(md.out) && md.ms < 5000);
  const rx = time(() => findMatches(['(a', '+)+$'].join(''), '', 'a'.repeat(24) + '!'));
  ok('perf regex redos guard stays fast', rx.ms < 5000);
  console.log(`\nperf: tokenizer ${hl.ms.toFixed(0)}ms, layout ${layout.ms.toFixed(0)}ms, md5(1MB) ${md.ms.toFixed(0)}ms, redos ${rx.ms.toFixed(0)}ms`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
