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
 * NaaB Tools — Encoder / Decoder Tool Module
 * Pure codecs live at module scope (exported for reuse); DOM wiring stays inside init.
 */

import { $, escapeHtml, toast, copyText, focusResult, clearChildren, b64encode, b64decode, b64urlEncode, b64urlDecode, stripBom, onCtrlEnter, attachFileDrop } from '../core/utils.js';

// HTML entity decode (pure codec, exported for tests)
export function encHtmlUnescape(s) {
  // HTML 4 named references (252) plus Tab/NewLine/apos, as code points.
  // The previous ~40-entry table left common entities (&eacute; &gamma;
  // &infin; &ne; &frac12; …) literal despite the "Named & Numeric" claim.
  // Names are case-SENSITIVE (only the uppercase forms in the table exist).
  const namedEntities = {
    AMP:38, LT:60, GT:62, QUOT:34, COPY:169, REG:174, TRADE:8482,
    AElig:198, Aacute:193, Acirc:194, Agrave:192, Alpha:913, Aring:197, Atilde:195, Auml:196,
    Beta:914, Ccedil:199, Chi:935, Dagger:8225, Delta:916, ETH:208, Eacute:201, Ecirc:202,
    Egrave:200, Epsilon:917, Eta:919, Euml:203, Gamma:915, Iacute:205, Icirc:206, Igrave:204,
    Iota:921, Iuml:207, Kappa:922, Lambda:923, Mu:924, NewLine:10, Ntilde:209, Nu:925,
    OElig:338, Oacute:211, Ocirc:212, Ograve:210, Omega:937, Omicron:927, Oslash:216, Otilde:213,
    Ouml:214, Phi:934, Pi:928, Prime:8243, Psi:936, Rho:929, Scaron:352, Sigma:931,
    THORN:222, Tab:9, Tau:932, Theta:920, Uacute:218, Ucirc:219, Ugrave:217, Upsilon:933,
    Uuml:220, Xi:926, Yacute:221, Yuml:376, Zeta:918, aacute:225, acirc:226, acute:180,
    aelig:230, agrave:224, alefsym:8501, alpha:945, amp:38, and:8743, ang:8736, apos:39,
    aring:229, asymp:8776, atilde:227, auml:228, bdquo:8222, beta:946, brvbar:166, bull:8226,
    cap:8745, ccedil:231, cedil:184, cent:162, chi:967, circ:710, clubs:9827, cong:8773,
    copy:169, crarr:8629, cup:8746, curren:164, dArr:8659, dagger:8224, darr:8595, deg:176,
    delta:948, diams:9830, divide:247, eacute:233, ecirc:234, egrave:232, empty:8709, emsp:8195,
    ensp:8194, epsilon:949, equiv:8801, eta:951, eth:240, euml:235, euro:8364, exist:8707,
    fnof:402, forall:8704, frac12:189, frac14:188, frac34:190, frasl:8260, gamma:947, ge:8805,
    gt:62, hArr:8660, harr:8596, hearts:9829, hellip:8230, iacute:237, icirc:238, iexcl:161,
    igrave:236, image:8465, infin:8734, int:8747, iota:953, iquest:191, isin:8712, iuml:239,
    kappa:954, lArr:8656, lambda:955, lang:9001, laquo:171, larr:8592, lceil:8968, ldquo:8220,
    le:8804, lfloor:8970, lowast:8727, loz:9674, lrm:8206, lsaquo:8249, lsquo:8216, lt:60,
    macr:175, mdash:8212, micro:181, middot:183, minus:8722, mu:956, nabla:8711, nbsp:160,
    ndash:8211, ne:8800, ni:8715, not:172, notin:8713, nsub:8836, ntilde:241, nu:957,
    oacute:243, ocirc:244, oelig:339, ograve:242, oline:8254, omega:969, omicron:959, oplus:8853,
    or:8744, ordf:170, ordm:186, oslash:248, otilde:245, otimes:8855, ouml:246, para:182,
    part:8706, permil:8240, perp:8869, phi:966, pi:960, piv:982, plusmn:177, pound:163,
    prime:8242, prod:8719, prop:8733, psi:968, quot:34, rArr:8658, radic:8730, rang:9002,
    raquo:187, rarr:8594, rceil:8969, rdquo:8221, real:8476, reg:174, rfloor:8971, rho:961,
    rlm:8207, rsaquo:8250, rsquo:8217, sbquo:8218, scaron:353, sdot:8901, sect:167, shy:173,
    sigma:963, sigmaf:962, sim:8764, spades:9824, sub:8834, sube:8838, sum:8721, sup:8835,
    sup1:185, sup2:178, sup3:179, supe:8839, szlig:223, tau:964, there4:8756, theta:952,
    thetasym:977, thinsp:8201, thorn:254, tilde:732, times:215, trade:8482, uArr:8657, uacute:250,
    uarr:8593, ucirc:251, ugrave:249, uml:168, upsih:978, upsilon:965, uuml:252, weierp:8472,
    xi:958, yacute:253, yen:165, yuml:255, zeta:950, zwj:8205, zwnj:8204,
    // HTML5 ASCII-punctuation named references (previously left literal):
    excl:33, num:35, dollar:36, percnt:37, lpar:40, rpar:41, ast:42, plus:43,
    comma:44, period:46, sol:47, colon:58, semi:59, equals:61, quest:63,
    commat:64, lsqb:91, bsol:92, rsqb:93, Hat:94, lowbar:95, grave:96,
    lcub:123, verbar:124, rcub:125,
    // ThickSpace is the one multi-code-point entry here (U+205F U+200A);
    // string values in this table are returned verbatim below.
    ThickSpace:'\u205F\u200A',
  };
  // WHATWG numeric-reference remapping for 0x80-0x9F (Windows-1252 table):
  // &#128; is €, not the invisible U+0080 control. Unlisted C1 values
  // (81, 8D, 8F, 90, 9D) pass through unchanged, per spec.
  const C1_REMAP = {
    0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026,
    0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160,
    0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019,
    0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153,
    0x9E: 0x017E, 0x9F: 0x0178,
  };

  // Semicolon-less legacy references: WHATWG allows a fixed legacy list
  // (e.g. &amp, &copy) without ';', but longest-match rules make most of it
  // ambiguous in running text (&notit; vs &notin;, &frac12x). Only the
  // unambiguous core below is decoded, and only when the next character
  // cannot continue a name or an attribute value ([0-9A-Za-z=] would make
  // it a different/longer reference); the rest of the legacy list is
  // intentionally left literal rather than guessed.
  // Single pass so a decoded '&' (e.g. &amp#60; -> &#60;) is never re-scanned.
  const LEGACY_NO_SEMICOLON = { amp:38, AMP:38, lt:60, LT:60, gt:62, GT:62, quot:34, QUOT:34, copy:169, COPY:169, reg:174, REG:174, nbsp:160 };
  return String(s).replace(/&(#[Xx][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);|&(amp|AMP|lt|LT|gt|GT|quot|QUOT|copy|COPY|reg|REG|nbsp)(?![0-9A-Za-z=;])/g, (match, entity, legacy) => {
    if (legacy !== undefined) return String.fromCodePoint(LEGACY_NO_SEMICOLON[legacy]);
    if (Object.prototype.hasOwnProperty.call(namedEntities, entity)) {
      const v = namedEntities[entity];
      return typeof v === 'string' ? v : String.fromCodePoint(v);
    }
    if (entity.startsWith('#')) {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const code = parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (Number.isNaN(code)) return match;
      // HTML mandates U+FFFD for 0, surrogates, and out-of-range references
      // (previously these were left literal, unlike browsers).
      if (code === 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) return '�';
      const mapped = C1_REMAP[code] !== undefined ? C1_REMAP[code] : code;
      try { return String.fromCodePoint(mapped); } catch { return '�'; }
    }
    return match;
  });
}

export function hexEncode(s) {
  const bytes = new TextEncoder().encode(s);
  const CHUNK_SIZE = 8192;
  let res = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const end = Math.min(i + CHUNK_SIZE, bytes.length);
    let chunk = '';
    for (let j = i; j < end; j++) {
      chunk += bytes[j].toString(16).padStart(2, '0');
    }
    res += chunk;
  }
  return res;
}

export function hexDecode(s) {
  const clean = s.replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length % 2 !== 0) throw new Error('Hex string has odd length');
  if (!/^[0-9a-fA-F]*$/.test(clean)) throw new Error('Invalid hex characters');
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

// URL decoding is character-exact: whitespace is legitimate content here
// (encodeURIComponent leaves spaces as %20, but a plain "hello world" is still
// valid input). Stripping it turned "hello world" into "helloworld".
export function urlDecode(s) {
  return decodeURIComponent(String(s == null ? '' : s));
}

export function rot13(s) {
  return s.replace(/[a-zA-Z]/g, c => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
  });
}

export function baseNEncode(s, radix) {
  const bytes = new TextEncoder().encode(s);
  const padLen = radix === 2 ? 8 : (radix === 8 ? 3 : 0);
  return Array.from(bytes).map(b => {
    const val = b.toString(radix);
    return padLen ? val.padStart(padLen, '0') : val;
  }).join(' ');
}

export function baseNDecode(s, radix) {
  const raw = s.trim();
  if (!raw) return '';

  let tokens = [];
  if (/\s+/.test(raw)) {
    tokens = raw.split(/\s+/).filter(Boolean);
  } else if (radix === 2 && raw.length % 8 === 0 && /^[01]+$/.test(raw)) {
    // Contiguous binary (e.g. "01000001...") — only defined for base-2.
    tokens = raw.match(/.{8}/g) || [];
  } else if (radix === 8 && /^[0-7]+$/.test(raw) && raw.length % 3 === 0) {
    // Contiguous octal triplets (e.g. "101102") — each byte is exactly 3 oct digits.
    tokens = raw.match(/.{3}/g) || [];
  } else if (radix === 10 && /^\d{1,3}$/.test(raw)) {
    // A single byte has no separator: baseNEncode('a', 10) is "97", so the
    // decoder must accept 1-3 bare digits — only one byte can be meant.
    // Longer bare runs ("72101") stay ambiguous and are still rejected.
    tokens = [raw];
  } else {
    // Octal/decimal REQUIRE whitespace separation (a bare "72101" is ambiguous).
    if (radix !== 2) throw new Error(`Base-${radix} input must be space-separated bytes (e.g. "72 101")`);
    // Bare binary must be whole bytes — a truncated "101" is rejected, not silently decoded as 5
    if (/^[01]+$/.test(raw) && raw.length % 8 !== 0) {
      throw new Error('Binary input length must be a multiple of 8 bits (e.g. "01000001") or space-separated bytes');
    }
    tokens = [raw];
  }

  const validRegex = radix === 2 ? /^[01]+$/ : (radix === 8 ? /^[0-7]+$/ : /^\d+$/);
  const bytes = new Uint8Array(tokens.length);
  // For space-separated input, enforce sensible grouping per radix:
  // binary bytes must be whole 8-bit groups ("01000001"), octal/decimal
  // bytes may be 1-3 digits ("7 10 377" / "72 101"). This rejects truncated
  // bare "101" without rejecting valid short tokens like octal "7".
  if (/\s+/.test(raw)) {
    if (radix === 2) {
      for (const tok of tokens) {
        if (tok.length !== 8) {
          throw new Error(`Base-2 space-separated bytes must each be 8 bits (got "${tok}")`);
        }
      }
    } else if (radix === 8 || radix === 10) {
      for (const tok of tokens) {
        if (tok.length < 1 || tok.length > 3) {
          throw new Error(`Base-${radix} space-separated bytes must each be 1-3 digits (got "${tok}")`);
        }
      }
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!validRegex.test(tok)) {
      throw new Error(`Invalid base-${radix} token: "${tok}"`);
    }
    const val = parseInt(tok, radix);
    if (val > 255) {
      throw new Error(`Byte value out of range (0-255): "${tok}"`);
    }
    bytes[i] = val;
  }

  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

// Pure format guesser (testable): suggests a decode format for pasted text,
// or null when nothing matches confidently. Conservative on purpose —
// a suggestion is one click to apply, a wrong auto-run would be worse.
export function detectFormat(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > 2000) return null;
  if (/%[0-9A-Fa-f]{2}/.test(s)) return { format: 'url', label: 'URL-encoded' };
  if (/&(#\d{1,7}|#[xX][\da-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/.test(s)) return { format: 'html', label: 'HTML entities' };
  const nospace = s.replace(/\s+/g, '');
  if (nospace.length >= 16 && /^[01]+$/.test(nospace) && nospace.length % 8 === 0) return { format: 'bin', label: 'Binary' };
  // Hex hint needs at least one a–f letter: all-digit strings (timestamps,
  // decimals) are ambiguous and must not suggest Hex.
  if (nospace.length >= 8 && /^[0-9a-fA-F]+$/.test(nospace) && nospace.length % 2 === 0 && /[a-fA-F]/.test(nospace)) return { format: 'hex', label: 'Hexadecimal' };
  // Base64URL (- and _ instead of + and /, usually unpadded) — e.g. JWT segments.
  if (nospace.length >= 12 && /^[A-Za-z0-9\-_]*={0,2}$/.test(nospace) && /[-_]/.test(nospace) &&
      nospace.length % 4 !== 1 && !/\s/.test(s)) {
    return { format: 'b64url', label: 'Base64URL' };
  }
  if (nospace.length >= 12 && /^[A-Za-z0-9+/]*={0,2}$/.test(nospace) && nospace.length % 4 === 0 &&
      (/[+/=]/.test(nospace) || (/\d/.test(nospace) && nospace.length >= 20))) {
    return { format: 'b64', label: 'Base64' };
  }
  // Unpadded standard Base64 (padding stripped): single spaceless token,
  // mixed-case, valid unpadded length (%4 of 2 or 3). Suggestion only —
  // spaced-out prose is skipped so ordinary sentences never hint.
  if (nospace.length >= 12 && !/\s/.test(s) && /^[A-Za-z0-9+/]+$/.test(nospace) && nospace.length % 4 !== 1 &&
      /[A-Z]/.test(nospace) && /[a-z]/.test(nospace)) {
    return { format: 'b64', label: 'Base64' };
  }
  return null;
}

export function initEncoderTool() {
  const encInput = $('encInput');
  const encOutput = $('encOutput');
  const encFormatSel = $('encFormat');
  if (!encInput || !encOutput || !encFormatSel) return;

  const encCopyBtn = $('encCopy');
  const encSwapBtn = $('encSwap');
  const encBatchInput = $('encBatch');
  let encLiveMode = false;
  let encLastOp = null;
  let encSnapshot = null; // {input, op, batch} that produced current output
  let encLastDir = 'enc';
  let encSuppressLive = false;

  function encIsStale() {
    if (!encSnapshot || encOutput.classList.contains('empty')) return false;
    return encSnapshot.input !== encInput.value ||
      encSnapshot.op !== encOp(encLastDir) ||
      encSnapshot.batch !== !!(encBatchInput && encBatchInput.checked);
  }
  function syncEncActions() {
    const hasOutput = !!encOutput.textContent && !encOutput.classList.contains('empty');
    const stale = hasOutput && encIsStale();
    const note = $('encStale');
    if (note) note.classList.toggle('is-hidden', !stale);
    encOutput.classList.toggle('is-stale', stale);
    if (encCopyBtn) encCopyBtn.disabled = !hasOutput || stale;
    if (encSwapBtn) encSwapBtn.disabled = !hasOutput || stale;
  }

  const encOps = {
    b64enc: s => b64encode(s),
    // Normalize ALL whitespace (not just outer trim): wrapped Base64 with
    // interior newlines must decode like the JWT/hash paths already do.
    b64dec: s => b64decode(s),
    b64urlenc: s => b64urlEncode(s),
    // Strict alphabet for this codec: standard-alphabet '+'/'/' must not be
    // silently accepted as Base64URL (the forgiving utils decoder is shared
    // with the JWT debugger, where tolerance is the point).
    b64urldec: s => {
      const t = String(s || '').replace(/\s+/g, '');
      if (!/^[A-Za-z0-9_-]*={0,2}$/.test(t)) throw new Error('Invalid Base64URL characters');
      return b64urlDecode(s);
    },
    urlenc: s => encodeURIComponent(s),
    urldec: s => urlDecode(s),
    hexenc: s => hexEncode(s),
    hexdec: s => hexDecode(s),
    htmlenc: s => escapeHtml(s),
    htmldec: s => encHtmlUnescape(s),
    rot13: s => rot13(s),
    binenc: s => baseNEncode(s, 2),
    bindec: s => baseNDecode(s, 2),
    octenc: s => baseNEncode(s, 8),
    octdec: s => baseNDecode(s, 8),
    decenc: s => baseNEncode(s, 10),
    decdec: s => baseNDecode(s, 10),
  };

  function runEnc(op) {
    const rawInput = encInput.value;
    if (!rawInput) {
      encSnapshot = null;
      encOutput.textContent = 'Enter text above, then click Encode or Decode.';
      encOutput.classList.add('empty');
      syncEncActions();
      return;
    }
    if (!op || typeof encOps[op] !== 'function') {
      encOutput.textContent = 'Error: Unknown codec operation — please reselect the format.';
      encOutput.classList.add('empty');
      syncEncActions();
      return;
    }
    // Strip BOM pasted from files on decode paths (encode preserves it).
    const input = op.endsWith('dec') ? stripBom(rawInput) : rawInput;
    // Guard live-mode against multi-MB pastes freezing the UI. Length first:
    // UTF-8 bytes are never fewer than UTF-16 code units, so an input longer
    // than the byte cap is rejected without encoding it at all.
    if (input.length > 1024 * 1024) {
      encOutput.textContent = 'Error: Input too large (max 1 MB UTF-8). Split the input and try again.';
      encOutput.classList.add('empty');
      encSnapshot = null;
      syncEncActions();
      return;
    }
    // Measure UTF-8 bytes, not UTF-16 chars (emoji is ~4x larger in bytes).
    const byteLen = new TextEncoder().encode(input).length;
    if (byteLen > 1024 * 1024) {
      encOutput.textContent = 'Error: Input too large (max 1 MB UTF-8). Split the input and try again.';
      encOutput.classList.add('empty');
      encSnapshot = null;
      syncEncActions();
      return;
    }
    try {
      const isBatch = !!(encBatchInput && encBatchInput.checked);
      let out;
      if (isBatch && /[\r\n]/.test(input)) {
        const lines = input.replace(/\r\n?/g, '\n').split('\n');
        out = lines.map((line, idx) => {
          // Only truly empty lines pass through. Whitespace-only lines are
          // real content on the encode side ('   ' -> '202020'); leaving them
          // raw made a batch decode silently drop the spaces.
          if (line === '') return line;
          try {
            return encOps[op](line);
          } catch (err) {
            return `[Line ${idx + 1} Error: ${err.message}]`;
          }
        }).join('\n');
      } else {
        out = encOps[op](input);
      }
      encLastOp = op;
      encSnapshot = { input: rawInput, op, batch: isBatch };
      if (out === '') {
        // e.g. Hex-decoding whitespace-only input: an empty result is not a
        // result — show the placeholder (Copy stays disabled) instead of a
        // blank box that looks broken.
        encOutput.textContent = 'Output will appear here.';
        encOutput.classList.add('empty');
      } else {
        encOutput.textContent = out;
        encOutput.classList.remove('empty');
      }
    } catch (e) {
      encSnapshot = null;
      encOutput.textContent = 'Error: ' + e.message;
      encOutput.classList.add('empty');
    }
    syncEncActions();
  }

  function encOp(dir) {
    const fmt = encFormatSel.value;
    if (fmt === 'rot13') return 'rot13';
    return fmt + dir;
  }

  // Debounced live re-apply (150ms) — typing a large paste no longer freezes per keystroke
  let encLiveTimer = null;

  // skipFocus=true is kept for API compatibility (callers pass true on
  // programmatic runs so page load never steals focus)
  function runExplicit(dir, skipFocus = false) {
    clearTimeout(encLiveTimer);
    encLastDir = dir;
    runEnc(encOp(dir));
    if (!encOutput.classList.contains('empty')) {
      if (!skipFocus) focusResult(encOutput);
    }
  }

  if ($('encEncode')) $('encEncode').addEventListener('click', () => runExplicit('enc'));
  if ($('encDecode')) $('encDecode').addEventListener('click', () => runExplicit('dec'));
  if ($('encLive')) $('encLive').addEventListener('change', (e) => {
    encLiveMode = e.target.checked;
    // If live was enabled before any explicit run, there is no last op yet —
    // run immediately with the current format/dir so toggling live does something.
    if (encLiveMode) {
      if (encLastOp) runEnc(encOp(encLastDir));
      else if (encInput.value) runExplicit(encLastDir);
      else encLastOp = encOp(encLastDir);
    }
  });

  const scheduleLive = () => {
    if (encSuppressLive || !encLiveMode || !encLastOp) return;
    clearTimeout(encLiveTimer);
    encLiveTimer = setTimeout(() => runEnc(encOp(encLastDir)), 150);
  };
  encInput.addEventListener('input', () => { scheduleLive(); syncEncActions(); });
  encFormatSel.addEventListener('change', () => {
    if (encLiveMode && encLastOp) runEnc(encOp(encLastDir));
    syncEncActions();
  });
  if (encBatchInput) encBatchInput.addEventListener('change', syncEncActions);

  if ($('encSample')) {
    $('encSample').addEventListener('click', () => {
      // Load only: keep the currently selected format and direction. The user
      // explicitly clicks Encode or Decode afterwards.
      clearTimeout(encLiveTimer);
      encSuppressLive = true;
      encInput.value = 'NaaB Tools — private, browser-native utilities.';
      encInput.dispatchEvent(new Event('input', { bubbles: true }));
      encSuppressLive = false;
      encOutput.textContent = 'Output will appear here.';
      encOutput.classList.add('empty');
      encSnapshot = null;
      encLastOp = encLiveMode ? encOp(encLastDir) : null;
      syncEncActions();
      encInput.focus();
      toast('Example loaded — choose a format, then click Encode or Decode');
    });
  }

  if ($('encSwap')) {
    $('encSwap').addEventListener('click', () => {
      const outText = encOutput.textContent;
      const isEmpty = encOutput.classList.contains('empty');
      // Nothing valid to swap — swapping unstamped input into the output
      // would fake a result, so bail out untouched instead
      if (isEmpty) {
        toast('Nothing to swap — convert text first');
        return;
      }
      const tmp = encInput.value;
      encInput.value = outText;
      encInput.dispatchEvent(new Event('input', { bubbles: true }));
      // Never push an "Error: ..." string back into the input
      encOutput.textContent = tmp || 'Output will appear here.';
      encOutput.classList.toggle('empty', !tmp);
      encLastDir = (encLastDir === 'enc') ? 'dec' : 'enc';
      encLastOp = encOp(encLastDir);
      // Snapshot the swapped state (new input + flipped direction + batch):
      // the swapped output belongs to exactly this configuration, so any
      // later edit of input/format/batch marks it stale and disables
      // Copy/Swap. Nulling the snapshot (previous behavior) made stale
      // detection blind after a swap — edited input kept a copyable output
      // that no longer corresponded to anything on screen.
      encSnapshot = tmp ? {
        input: encInput.value,
        op: encLastOp,
        batch: !!(encBatchInput && encBatchInput.checked),
      } : null;
      syncEncActions();
      if (encLiveMode && encLastOp) scheduleLive();
    });
  }

  // Format guess hint: suggests (never auto-applies) a decode format
  const encDetect = $('encDetect');
  let encDetectTimer = null;
  let encDetectFormat = null;
  function refreshDetect() {
    if (!encDetect) return;
    const found = detectFormat(encInput.value);
    // Same suggestion as already rendered: keep the existing button node so a
    // focused "Decode as …" button is never destroyed under the keyboard user.
    if (found && found.format === encDetectFormat && encDetect.querySelector('button')) {
      encDetect.classList.remove('is-hidden');
      return;
    }
    const hadFocusInside = encDetect.contains(document.activeElement);
    clearChildren(encDetect);
    encDetectFormat = found ? found.format : null;
    if (!found) {
      encDetect.classList.add('is-hidden');
      if (hadFocusInside) encInput.focus({ preventScroll: true });
      return;
    }
    encDetect.appendChild(document.createTextNode(`Looks like ${found.label} — `));
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'btn ghost btn-xs';
    apply.textContent = `Decode as ${found.label}`;
    apply.addEventListener('click', () => {
      encFormatSel.value = found.format;
      encFormatSel.dispatchEvent(new Event('change', { bubbles: true }));
      runExplicit('dec');
      encDetect.classList.add('is-hidden');
      encInput.focus();
    });
    encDetect.appendChild(apply);
    encDetect.classList.remove('is-hidden');
    // The previous button (if focused) was just destroyed — land on its
    // replacement instead of dropping focus to <body>.
    if (hadFocusInside) {
      try { apply.focus({ preventScroll: true }); } catch { /* best-effort */ }
    }
  }
  encInput.addEventListener('input', () => {
    clearTimeout(encDetectTimer);
    encDetectTimer = setTimeout(refreshDetect, 250);
  });

  syncEncActions();

  if ($('encCopy')) {
    $('encCopy').addEventListener('click', async () => {
      const v = encOutput.textContent;
      // The 'empty' class is the single source of truth: valid output may
      // legitimately start with "Error:" (e.g. encoding that literal text).
      if (encOutput.classList.contains('empty') || !v) { toast('Nothing to copy — convert text first'); return; }
      const ok = await copyText(v);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }

  if (encBatchInput) {
    encBatchInput.addEventListener('change', () => {
      // Live mode only: with live off, toggling batch must not silently
      // re-run and overwrite the displayed (possibly just-swapped) output.
      // The snapshot/batch mismatch marks the output stale instead, and the
      // user re-runs explicitly. (The syncEncActions listener above already
      // refreshed the stale note / Copy state.)
      if (encLiveMode && encLastOp) runEnc(encOp(encLastDir));
    });
  }

  onCtrlEnter(encInput, () => runExplicit(encLastDir || 'enc'));
  attachFileDrop(encInput);
}
