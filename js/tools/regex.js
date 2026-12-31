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
 * NaaB Tools — Regex Tester Tool Module
 * Live matching with highlighted hits, capture-group listing, and flags.
 * Pure matcher lives at module scope (exported for reuse); DOM wiring
 * stays inside init. Matching normally runs in a persistent module worker
 * (js/workers/regex-worker.js) with a hard timeout: a catastrophic pattern
 * can only hang that worker, which is terminated and respawned, never the
 * tab — so the worker path needs no risky/slow refusals. Where workers are
 * unavailable (file://, very old engines) the guarded inline matcher is
 * the fallback: pattern/text length caps, match count cap, an exec-step
 * budget bounding match *count*, plus nested-quantifier / slow-shape
 * heuristics that refuse catastrophic patterns on long text (a single
 * RegExp.exec can otherwise hang the tab before any step budget applies —
 * including via crafted multi-megabyte pastes).
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, showUndo, onCtrlEnter, attachFileDrop } from '../core/utils.js';

export const RX_MAX_PATTERN = 500;
export const RX_MAX_TEXT = 100000;
export const RX_MAX_MATCHES = 200;
export const RX_MAX_STEPS = 20000;
// Catastrophic-backtracking guard: measured (a+)+$ vs 25 chars hangs ~6s,
// (a|aa)+$ vs 40 chars hangs ~74s — a single exec() cannot be interrupted,
// so risky patterns are refused above this text length with a clear error.
export const RX_RISKY_TEXT = 20;
// Quadratic-scan guard: an unanchored pattern whose unbounded quantifier is
// followed by an atom that must match makes every failing start position walk
// to the end of the text — O(n^2) with no interruptible exec(). Measured on
// 100 KB of adversarial input: a+b 3.3s, .*x 4.0s, a.*b.*c 4.2s,
// (a|b)*c 13.7s; while \w+ and .+ stay ~1ms. A trailing '$' terminator
// counts as a required atom (a+$ backtracks from every start position on
// a failing tail). Such patterns are allowed only on modest text
// (worst case ~0.1s here).
export const RX_SLOW_TEXT = 20000;
// Matches shown in highlight/list are truncated so one 100 KB `.*` hit
// cannot become a 100 KB DOM node.
export const RX_DISPLAY_MAX = 200;
// Worker budget: a run that has not answered within this window is assumed
// stuck in catastrophic backtracking — the worker is terminated (the only
// way to interrupt a single exec()) and respawned for the next run.
export const RX_WORKER_TIMEOUT_MS = 2000;
const RX_FLAGS = ['g', 'i', 'm', 's', 'u', 'y', 'd', 'v'];

export function sanitizeFlags(flags) {
  const chars = String(flags || '').split('').filter((c, i, a) => RX_FLAGS.includes(c) && a.indexOf(c) === i);
  // u and v are mutually exclusive (RegExp throws with both) — keep the
  // first-listed of the pair and drop the other so crafted links degrade
  // gracefully instead of erroring.
  if (chars.includes('u') && chars.includes('v')) {
    const drop = String(flags || '').indexOf('u') < String(flags || '').indexOf('v') ? 'v' : 'u';
    return chars.filter((c) => c !== drop).join('');
  }
  return chars.join('');
}

// One escape sequence as a single atom. Beyond \xHH/\uHHHH/\p{...}/\k<name>
// this must keep \cX (control letter) and legacy octal (\01, \101, \77)
// whole: splitting \cA+ into \c + A+ (or \01+ into \0 + 1+) hid the
// quantified atom from the adjacency detectors, so '\cA+'.repeat(12)+'$'
// and '\01+'.repeat(12)+'$' hung the guarded fallback. Octal follows the
// legacy grammar (leading 0-3 allows 3 digits, 4-7 allows 2); in u/v mode
// octal is a syntax error, so treating it as one atom there is conservative.
const RX_ESCAPE_RE = /^\\(?:x[0-9a-fA-F]{2}|u\{[^}]*\}|u[0-9a-fA-F]{4}|[pP]\{[^}]*\}|k<[^>]+>|c[A-Za-z]|[0-3][0-7]{0,2}|[4-7][0-7]?|[\s\S])/;

// Character-class span. The parse depends on the v flag, so callers thread a
// mode ('plain' | 'v') through the whole guard:
//  - plain: the first unescaped ']' closes the class (a ']' right after '['
//    or '[^' is a literal member). '[&&[]', '[[]' and '[--[]' are complete
//    classes containing a literal '[' — reading them as nested v sets made
//    the scanner swallow the rest of the pattern, so '[&&[]+'.repeat(12)+'$'
//    (and the [[] / [--[] forms) escaped the guard entirely.
//  - v: set notation nests ([[a-z]&&[^e]] is ONE atom); stopping at the
//    first ']' split it into pieces the quantifier detectors could not see,
//    so [[a-z]&&[^e]]+[[a-z]&&[^e]]+$ escaped the guard. '[]' / '[^]' are
//    the empty / any-char classes, and \q{...} string literals may contain
//    ']' without closing the set.
function skipCharClass(str, i, mode = 'plain') {
  let j = i + 1;
  if (mode !== 'v') {
    if (str[j] === '^') j++;
    if (str[j] === ']') j++;
    while (j < str.length) {
      const c = str[j];
      if (c === '\\') { j += 2; continue; }
      if (c === ']') return j;
      j++;
    }
    return j;
  }
  if (str[j] === '^') j++;
  let depth = 1;
  while (j < str.length) {
    const c = str[j];
    if (c === '\\') {
      if (str[j + 1] === 'q' && str[j + 2] === '{') {
        let k = j + 3;
        while (k < str.length && str[k] !== '}') {
          if (str[k] === '\\') k += 2;
          else k++;
        }
        j = k >= str.length ? str.length : k + 1;
        continue;
      }
      j += 2;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']') {
      depth--;
      if (depth === 0) return j;
    }
    j++;
  }
  return j;
}

// Escape/class-aware group-span parser: returns [open, close] index pairs
// for real groups only (escaped parens and [...] contents never count).
// No lookbehind (Safari <16.4 would fail parsing the whole module).
function groupSpans(s, mode = 'plain') {
  const spans = [];
  const stack = [];
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { i = skipCharClass(str, i, mode); continue; }
    if (c === '(') stack.push(i);
    else if (c === ')' && stack.length) spans.push([stack.pop(), i]);
  }
  return spans;
}

// Group bodies are analysed without their prefix: (?:…) is a non-capturing
// group, not a body that starts with a quantifier. Treating the '?' in "(?:"
// as repetition flagged every non-capturing group — including obviously
// linear patterns such as (?:abc)+ — as catastrophic.
function groupBody(inner) {
  const b = String(inner);
  if (!b.startsWith('?')) return b;
  if (b.startsWith('?:') || b.startsWith('?=') || b.startsWith('?!')) return b.slice(2);
  if (b.startsWith('?<=') || b.startsWith('?<!')) return b.slice(3);
  // ES2025 inline modifier groups: (?i:...), (?ims-s:...), (?-i:...)
  const mod = /^\?[ims]*(?:-[ims]+)?:/i.exec(b);
  if (mod) return b.slice(mod[0].length);
  // Named capturing groups (?<name>...) including non-ASCII Unicode identifiers
  const named = /^\?<[^>]+>/.exec(b);
  return named ? b.slice(named[0].length) : b;
}

// Variable-repetition inside a group body: unescaped + * ? or {m,}/{m,n}
// outside character classes ([+], [a*b] are literals; escaped atoms followed
// by + like \\+ are real repeaters).
function hasInnerVariable(inner, mode = 'plain') {
  const s = String(inner);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { i = skipCharClass(s, i, mode); continue; }
    if (c === '+' || c === '*' || c === '?') return true;
    if (c === '{' && /^\{\s*\d+\s*,/.test(s.slice(i))) return true;
  }
  return false;
}

// Escape/class-aware backreference scanner: only real unescaped \1..\9 outside
// [...] character classes count, so literal \\1+ or (a+)\\1 stay allowed.
function inspectBackrefs(s, mode = 'plain') {
  let hasBackref = false;
  let hasQuantifiedBackref = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '[') { i = skipCharClass(s, i, mode); continue; }
    if (c === '\\') {
      const next = s[i + 1];
      // Named backreference \k<name> is a backref exactly like \1; the
      // scanner previously only recognised the numeric form, so
      // (?<x>a+)\k<x>$ escaped the guard entirely.
      const namedRef = next === 'k' ? /^\\k<[^>]+>/.exec(s.slice(i)) : null;
      if (namedRef) {
        hasBackref = true;
        const end = i + namedRef[0].length;
        if (/^\s*[+*{?]/.test(s.slice(end))) {
          hasQuantifiedBackref = true;
          break;
        }
        i = end - 1;
      } else if (next >= '1' && next <= '9') {
        hasBackref = true;
        let end = i + 2;
        while (end < s.length && s[end] >= '0' && s[end] <= '9') end++;
        if (/^\s*[+*{?]/.test(s.slice(end))) {
          hasQuantifiedBackref = true;
          break;
        }
      }
      i++;
    }
  }
  return { hasBackref, hasQuantifiedBackref };
}

// Repeat around a group that can actually loop more than once. '+', '*' and
// open {m,}/{m,n} loops are unbounded; '?' (0 or 1) cannot amplify. An exact
// {m} with m >= 2 also counts: (a+){2} splits a run of a's just like a+a+
// (measured seconds at 2,000 chars), even though (ab){2} stays linear — the
// inner-variable check downstream is what separates the two.
function isOuterQuant(s, closeIdx) {
  const rest = String(s).slice(closeIdx + 1);
  if (rest[0] === '+' || rest[0] === '*') return true;
  if (/^\{\s*\d+\s*,\s*\d*\s*\}/.test(rest)) return true;
  const exact = /^\{\s*(\d+)\s*\}/.exec(rest);
  return !!exact && Number(exact[1]) >= 2;
}

// The single character an escape atom denotes, or null for set-valued
// escapes (\d, \p{...}, backreferences). \cX is the control character
// (letter mod 32, so \cA and \ca are both U+0001); a digit escape is legacy
// octal (\01 = U+0001, \0 = NUL) — decoding these keeps \cA+ vs \x01+ and
// \01+ vs \x01+ visibly overlapping instead of comparing against 'c' / '0'.
function escapeCharValue(atom) {
  const e = atom[1];
  if (e === 'c' && /[A-Za-z]/.test(atom[2] || '')) {
    return String.fromCharCode(atom.charCodeAt(2) % 32);
  }
  if (/^[0-7]+$/.test(atom.slice(1))) {
    return String.fromCharCode(parseInt(atom.slice(1), 8) & 0xff);
  }
  switch (e) {
    case 'n': return '\n';
    case 'r': return '\r';
    case 't': return '\t';
    case 'f': return '\f';
    case 'v': return '\v';
    case 'b': return '\b';
    case 'x':
      return /^[0-9a-fA-F]{2}$/.test(atom.slice(2, 4))
        ? String.fromCharCode(parseInt(atom.slice(2, 4), 16)) : null;
    case 'u': {
      if (atom[2] === '{') {
        const cp = parseInt(atom.slice(3, -1), 16);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp) : null;
      }
      return /^[0-9a-fA-F]{4}$/.test(atom.slice(2, 6))
        ? String.fromCharCode(parseInt(atom.slice(2, 6), 16)) : null;
    }
    case 'd': case 'D': case 'w': case 'W': case 's': case 'S':
    case 'p': case 'P': case 'k': case 'B':
      return null;
    default:
      return e || null; // identity escape: \. \\ \/ \8 ...
  }
}

// Character-set predicate for a single atom, used to tell overlapping
// quantifiers (.*.* and a+a+a+b, genuinely catastrophic) from disjoint ones
// ([a-z]+[0-9]+ and [A-Za-z0-9]+\.[A-Za-z0-9]+, linear). Unknown or opaque
// constructs return an "any character" predicate, i.e. conservatively overlap.
function escapePredicate(atom) {
  const e = atom[1];
  const decoded = escapeCharValue(atom);
  if (decoded !== null && (e === 'c' || /^[0-7]$/.test(e || ''))) {
    return (c) => c === decoded;
  }
  const hex = (from, len) => {
    const h = atom.slice(from, from + len);
    return /^[0-9a-fA-F]+$/.test(h) ? String.fromCharCode(parseInt(h, 16)) : null;
  };
  switch (e) {
    case 'd': return (c) => c >= '0' && c <= '9';
    case 'D': return (c) => !(c >= '0' && c <= '9');
    case 'w': return (c) => /[A-Za-z0-9_]/.test(c);
    case 'W': return (c) => !/[A-Za-z0-9_]/.test(c);
    case 's': return (c) => /\s/.test(c);
    case 'S': return (c) => !/\s/.test(c);
    case 'n': return (c) => c === '\n';
    case 'r': return (c) => c === '\r';
    case 't': return (c) => c === '\t';
    case 'f': return (c) => c === '\f';
    case 'v': return (c) => c === '\v';
    case 'b': return (c) => c === '\b';
    case '0': return (c) => c === '\0';
    case 'x': {
      const ch = hex(2, 2);
      return ch ? (c) => c === ch : () => true;
    }
    case 'u': {
      if (atom[2] === '{') return () => true; // \u{…} — treat as opaque
      const ch = hex(2, 4);
      return ch ? (c) => c === ch : () => true;
    }
    case 'p':
    case 'P':
    case 'k':
      // Unicode property escape / named backreference: opaque, assume it
      // can match the character in question (conservative overlap).
      return () => true;
    default: return (c) => c === e;
  }
}

function classPredicate(atom, mode = 'plain') {
  // v-flag nested set ([[a-z]&&[^e]], [a--[b]], [\q{ab}]): too complex to
  // model exactly here; conservatively assume it can match anything
  // (overlap). In plain mode the same spellings are ordinary classes whose
  // members include '[', '&' and '-' ([&&[] = {&, [}, [--[] = range -..[),
  // so they are parsed member by member below — treating them as opaque
  // would flag disjoint neighbours like [&&[]+[0-9]+.
  if (mode === 'v' && (atom.startsWith('[[') || atom.startsWith('[^[') ||
      atom.includes('&&') || atom.includes('--') || atom.includes('\\q{'))) {
    return () => true;
  }
  let body = atom.slice(1, -1);
  let negate = false;
  if (body[0] === '^') { negate = true; body = body.slice(1); }
  // Tokenize into items first so ranges with escape endpoints
  // ([\x61-\x7a], [\cA-\cZ]) resolve to the characters they denote;
  // testing the endpoints alone missed every interior character.
  const items = [];
  for (let i = 0; i < body.length; ) {
    const cp = body.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    if (ch === '\\') {
      const m = RX_ESCAPE_RE.exec(body.slice(i));
      const esc = m ? m[0] : body.slice(i, i + 2);
      items.push({ ch: escapeCharValue(esc), pred: escapePredicate(esc), escaped: true });
      i += esc.length;
      continue;
    }
    items.push({ ch, pred: (c) => c === ch, escaped: false });
    i += ch.length;
  }
  const tests = [];
  for (let i = 0; i < items.length; i++) {
    // Range (a-z, \x61-\x7a): unescaped '-' between two single-char items.
    // A leading, trailing, or escaped '\-' is a literal member, as is one
    // next to a set escape ([\d-z] in plain mode is \d, '-', 'z').
    if (i + 2 < items.length && items[i].ch !== null &&
        items[i + 1].ch === '-' && !items[i + 1].escaped && items[i + 2].ch !== null) {
      const from = items[i].ch;
      const to = items[i + 2].ch;
      if (to >= from) tests.push((c) => c >= from && c <= to);
      i += 2;
      continue;
    }
    tests.push(items[i].pred);
  }
  const test = (c) => tests.some((fn) => fn(c));
  return negate ? (c) => !test(c) : test;
}

// Unicode Simple Case Folding equivalence classes that toLowerCase()/toUpperCase()
// do not bridge bidirectionally (critical for /iu and /iv ReDoS guards).
const RX_CASE_FOLD_GROUPS = [
  ['k', 'K', '\u212a'], // Kelvin sign K
  ['s', 'S', '\u017f'], // Latin small letter long s ſ
  ['i', 'I', '\u0130', '\u0131'], // Turkish dotted/dotless I
  ['\u03b2', '\u0392', '\u03d0'], // beta
  ['\u03b5', '\u0395', '\u03f5'], // epsilon
  ['\u03b8', '\u0398', '\u03d1', '\u03f4'], // theta
  ['\u03b9', '\u0399', '\u0345', '\u1fbe'], // iota
  ['\u03ba', '\u039a', '\u03f0'], // kappa
  ['\u03bc', '\u039c', '\u00b5'], // mu / micro sign
  ['\u03c0', '\u03a0', '\u03d6'], // pi
  ['\u03c1', '\u03a1', '\u03f1'], // rho
  ['\u03c3', '\u03a3', '\u03c2'], // sigma / final sigma
  ['\u03c6', '\u03a6', '\u03d5'], // phi
  ['\u03c9', '\u03a9', '\u2126'], // omega / Ohm sign
  ['\u00e5', '\u00c5', '\u212b'], // Angstrom sign
];
const RX_CASE_FOLD_MAP = new Map();
for (const grp of RX_CASE_FOLD_GROUPS) {
  for (const ch of grp) RX_CASE_FOLD_MAP.set(ch, grp);
}
function caseFoldVariants(c) {
  const out = new Set([c, c.toLowerCase(), c.toUpperCase()]);
  for (const v of [...out]) {
    const grp = RX_CASE_FOLD_MAP.get(v);
    if (grp) for (const g of grp) out.add(g);
  }
  return [...out];
}

function charSetPredicate(atom, mode = 'plain') {
  const a = String(atom == null ? '' : atom);
  if (!a) return null;
  if (a === '.') return () => true;
  if (a[0] === '\\') return escapePredicate(a);
  if (a[0] === '[') return classPredicate(a, mode);
  if (a.length === 1) return (c) => c === a;
  return () => true; // group or unknown atom — assume any character
}

// Representative alphabet for set-intersection tests: ASCII (enough for the
// character classes regexes actually use) plus one wide, one CJK and one
// astral character to catch \S/negated classes.
const RX_ALPHABET = (() => {
  const chars = [];
  for (let c = 0; c < 128; c++) chars.push(String.fromCharCode(c));
  chars.push('é', 'あ', '😀', 'م');
  return chars;
})();

// Literal characters an atom names explicitly (the atom itself, class
// members and range endpoints, decoded hex/unicode escapes). These join the
// probe alphabet so a non-ASCII atom is visible to the overlap test: with
// the fixed ASCII alphabet alone, ā+ā+ā+$ and ā?ā?…b probed as "disjoint"
// (neither predicate matched any probe character) and hung the tab.
function atomProbeChars(atom, mode = 'plain') {
  const a = String(atom == null ? '' : atom);
  const out = [];
  const push = (ch) => { if (ch) out.push(ch); };
  if (!a || a === '.') return out;
  if (a[0] === '\\') {
    // Decoded single character (\x61, \u{1F600}, \cA, \01, \n, \.) so the
    // overlap probe can see exactly what the atom matches.
    const decoded = escapeCharValue(a);
    if (decoded) push(decoded);
    return out;
  }
  if (a[0] === '[') {
    // Class members and range endpoints (escapes decoded the same way);
    // negated classes are already visible via the ASCII alphabet.
    let body = a.slice(1, -1);
    if (body[0] === '^') return out;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === '\\') {
        const esc = RX_ESCAPE_RE.exec(body.slice(i));
        if (esc) { out.push(...atomProbeChars(esc[0], mode)); i += esc[0].length - 1; }
        continue;
      }
      if (ch !== '-') push(ch);
    }
    return out;
  }
  // Plain literal (one code point, possibly astral).
  push(String.fromCodePoint(a.codePointAt(0)));
  return out;
}

function atomsOverlap(a, b, mode = 'plain') {
  const pa = charSetPredicate(a, mode);
  const pb = charSetPredicate(b, mode);
  if (!pa || !pb) return true;
  // One restricted atom next to a wildcard is not ambiguous in practice: the
  // wildcard has to consume the tail and backtracks linearly (a+.+, .+a+,
  // \d+\s+.+ are all 0ms on 100 KB). Two wildcards (.*.*) stay flagged.
  if ((a === '.' && b !== '.') || (b === '.' && a !== '.')) return false;
  const probes = [...RX_ALPHABET, ...atomProbeChars(a, mode), ...atomProbeChars(b, mode)];
  let aMatchesAny = false;
  let bMatchesAny = false;
  for (const c of probes) {
    // Compare Unicode case-folding variants too (k/K/K Kelvin sign, s/S/ſ long s),
    // because under /iu and /iv JS matches them even though toLowerCase/toUpperCase miss them.
    const variants = caseFoldVariants(c);
    for (const u of variants) {
      if (pa(u)) aMatchesAny = true;
      if (pb(u)) bMatchesAny = true;
      for (const v of variants) {
        if (pa(u) && pb(v)) return true;
      }
    }
  }
  // A predicate that matches NO probe character names a set the probe
  // alphabet cannot see (an exotic range, a lone surrogate half, …) — it
  // cannot be proven disjoint, so overlap conservatively.
  if (!aMatchesAny || !bMatchesAny) return true;
  return false;
}

// Linear atom+quantifier scanner: walks escapes and [...] character classes as
// single atomic units so global quantifier/slow-shape checks can never step
// inside [...] (e.g. [a+a+] or [\]a+a+]) or split \x61/\u0061 escapes.
function scanRegexAtoms(s, mode = 'plain') {
  const tokens = [];
  const str = String(s || '');
  let i = 0;
  while (i < str.length) {
    const start = i;
    const c = str[i];
    let atom = '';
    if (c === '\\') {
      const m = RX_ESCAPE_RE.exec(str.slice(i));
      if (!m) { i++; continue; }
      atom = m[0];
      i += atom.length;
    } else if (c === '[') {
      const close = skipCharClass(str, i, mode);
      const endClass = Math.min(close + 1, str.length);
      atom = str.slice(i, endClass);
      i = endClass;
    } else if (c === '(') {
      // Group syntax is not an atom: skip the whole prefix ((?:, (?=, (?<name>,
      // (?ims-s:, …) so its ':'/'<'/'=' characters never become phantom
      // literal atoms separating the quantified atoms inside adjacent
      // groups — (?:a+)(?:a+)$ must read as a+ next to a+.
      // Put <= / <! before <[^>]+> so a lookbehind followed by a named group
      // ((?<=a+)(?<x>b+)) cannot greedily swallow the lookbehind body.
      const prefix = /^\(\?(?:[:=!]|<=|<!|<(?![=!])[^>]+>|[ims]*(?:-[ims]+)?:)/.exec(str.slice(i));
      i += prefix ? prefix[0].length : 1;
      continue;
    } else if (c === ')') {
      atom = ')';
      i++;
    } else if (/[|+*?]/.test(c)) {
      // Alternation and stray quantifiers are syntax, not atoms. Everything
      // else reaching here IS a literal atom — including whitespace and
      // '{'/'}' (JS has no x flag, and a '{' that is not a valid quantifier
      // is literal). Discarding whitespace hid ' +'.repeat(12)+'$' from
      // every detector: the quantified space atoms simply vanished.
      i++;
      continue;
    } else {
      // One code point per atom: an astral literal (😀) is a single atom,
      // not two surrogate halves the quantifier/overlap logic misreads.
      atom = String.fromCodePoint(str.codePointAt(i));
      i += atom.length;
    }
    const qMatch = /^(?:\{\s*\d+\s*(?:,\s*\d*\s*)?\}\??|[+*]\??|\?+)/.exec(str.slice(i));
    const quant = qMatch ? qMatch[0] : '';
    i += quant.length;
    const varQuant = /^(?:[+*]|\{\s*\d+\s*,\s*\d*\s*\})\??$/.test(quant);
    const optional = quant.startsWith('?') || /^\{\s*0\s*(?:,|\})/.test(quant);
    tokens.push({ atom, quant, varQuant, optional, start, end: i });
  }
  return tokens;
}

// Two quantified atoms back to back with overlapping character sets (a+a+a+b,
// .*.*): genuinely catastrophic even at a few thousand characters. The same
// shape with disjoint sets ([a-z]+[0-9]+, [\w-]+\.[\w-]+) is linear and safe.
// Two atoms separated only by zero-width or group syntax — (?:a+)(?:a+),
// a+()a+, a+\ba+, (a+){1}(a+){1} — are adjacent for backtracking purposes:
// the wrappers/assertions do not stop the split-point combinatorics (the
// group-separated pair hangs for over a minute at the slow-shape text
// limit, exactly like bare a+a+$, so it classifies with the risky shapes,
// not the merely-slow ones). The gap between the tokens may contain only
// group opens/closes (with prefixes and quantifiers), ^, $, \b and \B;
// anything else (alternation, a literal) breaks adjacency.
function gapIsGroupBoundary(s, from, to) {
  if (from === to) return true;
  // Single-pass linear scanner (zero backtracking): accepts only group
  // opens/closes (with prefixes and quantifiers), ^, $, \b and \B.
  let i = from;
  while (i < to) {
    const c = s[i];
    if (c === '^' || c === '$') { i++; continue; }
    if (c === '\\') {
      if (i + 1 < to && (s[i + 1] === 'b' || s[i + 1] === 'B')) { i += 2; continue; }
      return false;
    }
    if (c === ')') {
      i++;
      if (i >= to) continue;
      const q = s[i];
      if (q === '+' || q === '*') {
        i++;
        if (i < to && s[i] === '?') i++;
      } else if (q === '?') {
        i++;
        if (i < to && s[i] === '?') i++;
      } else if (q === '{') {
        let j = i + 1;
        while (j < to && /\s/.test(s[j])) j++;
        let digits = 0;
        while (j < to && s[j] >= '0' && s[j] <= '9') { j++; digits++; }
        if (!digits) continue;
        while (j < to && /\s/.test(s[j])) j++;
        if (j < to && s[j] === ',') {
          j++;
          while (j < to && /\s/.test(s[j])) j++;
          while (j < to && s[j] >= '0' && s[j] <= '9') j++;
          while (j < to && /\s/.test(s[j])) j++;
        }
        if (j < to && s[j] === '}') {
          i = j + 1;
          if (i < to && s[i] === '?') i++;
        }
      }
      continue;
    }
    if (c === '(') {
      i++;
      if (i >= to || s[i] !== '?') continue;
      const rest = s.slice(i + 1, to);
      const pm = /^(?:[:=!]|<=|<!|<(?![=!])[^>]+>|[ims]*(?:-[ims]+)?:)/.exec(rest);
      if (pm) i += 1 + pm[0].length;
      continue;
    }
    return false;
  }
  return true;
}

// Zero-width atoms never consume input, so they cannot separate two
// quantified atoms either (a+\ba+$ splits a run of a's just like a+a+$).
function isZeroWidthAtom(atom) {
  return atom === '^' || atom === '$' || atom === '\\b' || atom === '\\B';
}

function hasOverlappingAdjacentQuantifiers(s, mode = 'plain') {
  const toks = scanRegexAtoms(s, mode).filter((t) => t.atom !== ')' && !isZeroWidthAtom(t.atom));
  for (let i = 1; i < toks.length; i++) {
    const prev = toks[i - 1];
    const cur = toks[i];
    if (gapIsGroupBoundary(s, prev.end, cur.start) && prev.varQuant && cur.varQuant && atomsOverlap(prev.atom, cur.atom, mode)) {
      return true;
    }
  }
  return false;
}

// Chains of OPTIONAL atoms amplify combinatorially just like quantified
// pairs: a?a?a?…a?b against a run of a's explores 2^n include/skip splits
// (25 copies measured ~9s; 30 copies did not finish). The pair detector
// above deliberately excludes '?' (a single optional cannot loop), so
// detect RUNS: >=3 adjacent optional-quantified atoms (?(greedy/lazy) or
// {0,…}) whose atoms all overlap the run's first atom. Disjoint optionals
// (a?b?c?) and short runs (a?a?b) stay allowed.
// Longest run of adjacent overlapping optional atoms. Exported because the
// fallback allowance scales with it: 'a?'.repeat(50) + 'b' against a
// 20-char text explores sum_{i<=20} C(50,i) include/skip splits, so the
// flat "risky patterns allowed on <=20 chars" rule is not safe for long
// chains even on short text (see findMatches).
function maxOptionalChainRunMode(s, mode) {
  const str = String(s == null ? '' : s);
  const toks = scanRegexAtoms(str, mode).filter((t) => t.atom !== ')' && !isZeroWidthAtom(t.atom));
  let runFirstAtom = null;
  let runLastEnd = -1;
  let runLen = 0;
  let maxRun = 0;
  for (const tok of toks) {
    if (!tok.optional) {
      runFirstAtom = null;
      runLen = 0;
      continue;
    }
    if (runFirstAtom !== null && gapIsGroupBoundary(str, runLastEnd, tok.start) && atomsOverlap(runFirstAtom, tok.atom, mode)) {
      runLen++;
    } else {
      runFirstAtom = tok.atom;
      runLen = 1;
    }
    runLastEnd = tok.end;
    if (runLen > maxRun) maxRun = runLen;
  }
  return maxRun;
}

// Flag-aware entry point: with flags, only that interpretation is analysed
// (a plain '[[]+' class is not a v set, and vice versa). Without flags the
// caller does not know which parse will run, so both are analysed
// conservatively and the worse verdict wins.
export function maxOptionalChainRun(s, flags) {
  if (flags === undefined) {
    return Math.max(maxOptionalChainRunMode(s, 'plain'), maxOptionalChainRunMode(s, 'v'));
  }
  return maxOptionalChainRunMode(s, String(flags || '').includes('v') ? 'v' : 'plain');
}

function hasOptionalChain(s, mode) {
  return maxOptionalChainRunMode(s, mode) >= 3;
}

// A body that starts with a plain literal which the rest of the body cannot
// match again has exactly one way to split between repetitions: (-[a-z0-9]+)*
// and (ab+)+ are linear. Classic (a+)+ is not anchored — its first atom is
// itself repeated, so the loop can split the same run of a's every way.
function bodyStartsAnchored(inner, mode = 'plain') {
  // No trim: a leading space/tab is a literal anchor atom like any other
  // ('( -[a-z]+)*' splits deterministically), and trimming it made the
  // NEXT character pose as the anchor while the rest was never checked
  // against the whitespace actually consumed first.
  const b = groupBody(inner);
  if (!b) return false;
  const first = String.fromCodePoint(b.codePointAt(0));
  if (first === '\\' || first === '[' || first === '.' || first === '(' ||
      first === '^' || first === '$' || first === '|' || first === '?' ||
      first === '+' || first === '*') return false;
  const afterFirst = b.slice(first.length);
  // ANY quantifier on the anchor disqualifies it — repeated (a+, a*,
  // a{2,}) or merely optional (a?, a{0,1}, a{1}): in (a?b+)+$ the anchor
  // can be skipped, so iterations no longer start at a fixed split point
  // and the b+ runs split ambiguously.
  if (afterFirst[0] === '+' || afterFirst[0] === '*' || afterFirst[0] === '?') return false;
  if (/^\{\s*\d+\s*(?:,\s*\d*\s*)?\}/.test(afterFirst)) return false;
  // A backreference in the rest can match the anchor character regardless
  // of what the literal atoms exclude — no fixed split point either.
  if (inspectBackrefs(afterFirst, mode).hasBackref) return false;
  // Alternation can enter the loop through another branch.
  if (splitTopLevel(b, mode).length > 1) return false;
  // EVERY atom after the anchor must exclude the anchor character, not
  // just the final one: in (a.*b)+ the middle .* can consume the next
  // iteration's 'a', so the split point is ambiguous and backtracking
  // is exponential despite the body "starting anchored".
  const rest = scanRegexAtoms(afterFirst, mode).filter((t) => t.atom !== ')');
  if (!rest.length) return false;
  for (const tok of rest) {
    const pred = charSetPredicate(tok.atom, mode);
    if (!pred) return false;
    const variants = caseFoldVariants(first);
    if (variants.some((v) => pred(v))) return false;
  }
  return true;
}

// Unwrap a body that is exactly one group, recursively: ((a|aa)) has body
// "(a|aa)", whose alternation sits at depth 1 and is invisible to the
// top-level split — yet ((a|aa))+$ backtracks exponentially (Fibonacci)
// exactly like (a|aa)+$. Only unwrap when the first group's close paren is
// the body's last character (so (a|aa)b is left alone).
function unwrapSingleGroup(body, mode = 'plain') {
  let b = String(body || '').trim();
  for (;;) {
    if (!b.startsWith('(') || !b.endsWith(')')) return b;
    let depth = 0;
    let end = -1;
    for (let i = 0; i < b.length; i++) {
      const c = b[i];
      if (c === '\\') { i++; continue; }
      if (c === '[') {
        i = Math.min(skipCharClass(b, i, mode), b.length - 1);
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end !== b.length - 1) return b;
    b = groupBody(b.slice(1, -1)).trim();
  }
}

// Split a group body on top-level | only (nested groups/classes skipped).
function splitTopLevel(inner, mode = 'plain') {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '\\') { cur += c + (inner[i + 1] || ''); i++; continue; }
    if (c === '[') {
      const close = Math.min(skipCharClass(inner, i, mode), inner.length - 1);
      cur += inner.slice(i, close + 1);
      i = close;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

// First-token classifier for alternation branches: literals compare by
// value (case-insensitive); escapes, dots, sets and nested groups are opaque
// classes that conservatively overlap anything (e.g. \w covers \d).
function branchFirst(branch) {
  const b = String(branch || '').trim();
  if (!b) return '';
  const c = b[0];
  if (c === '\\') return 'CLASS:' + (b[1] || '').toLowerCase();
  if (c === '.' || c === '[' || c === '(') return 'CLASS:' + c;
  if (c === '^' && b.length > 1) return branchFirst(b.slice(1));
  return 'LIT:' + c.toLowerCase();
}

// Heuristic (testable): nested/overlapping quantifiers like (a+)+, (.*)*,
// (x+){2,}, ((a+))+ or (a|aa)+$ can cause exponential backtracking —
// a single exec() then hangs the tab and no per-match step budget can
// interrupt it. Deliberately narrow: disjoint alternation such as
// (cat|dog)+, exact repeats like (ab){2}, and bare backreferences such as
// (a)\1 are linear and never flagged. The depth parser sees through nesting
// and ignores escaped parens and character classes.
function hasNestedQuantifierMode(pat, mode) {
  const s = String(pat == null ? '' : pat);
  const spans = groupSpans(s, mode);
  for (const [l, r] of spans) {
    if (!isOuterQuant(s, r)) continue;
    const inner = s.slice(l + 1, r);
    // A literal-anchored body cannot split a run ambiguously.
    if (bodyStartsAnchored(inner, mode)) continue;
    const body = groupBody(inner);
    // Variable repetition inside + quantifier outside: (a+)+, ((a+))+,
    // (a{2,})+, (a+|b)+ — each ambiguous split point doubles the search.
    if (hasInnerVariable(body, mode)) return true;
    // Overlapping alternation under a quantifier: (a|aa)+, (\w|\d)*.
    // Unwrap redundant nestings first: ((a|aa))+$ must see the same branches.
    const branches = splitTopLevel(unwrapSingleGroup(body, mode), mode);
    if (branches.length > 1) {
      // An empty alternative matches empty and always overlaps.
      if (branches.some((b) => b.trim() === '')) return true;
      const firsts = branches.map((b) => branchFirst(b.trim()));
      for (let i = 0; i < firsts.length; i++) {
        for (let j = i + 1; j < firsts.length; j++) {
          const a = firsts[i];
          const b = firsts[j];
          if (!a || !b) continue;
          if (a === b || a.startsWith('CLASS:') || b.startsWith('CLASS:')) return true;
        }
      }
    }
  }
  // Quantified backreference (\1+), or a backreference combined with a
  // variable-repetition group anywhere: (a+)\1 (a bare (a)\1 is linear).
  // Escape/class-aware so \\1+ and (a+)\\1 (escaped backslash) stay allowed.
  const backref = inspectBackrefs(s, mode);
  if (backref.hasQuantifiedBackref) return true;
  if (backref.hasBackref && spans.some(([l, r]) => hasInnerVariable(groupBody(s.slice(l + 1, r)), mode))) return true;
  // A backreference inside a quantified group is a quantified backreference
  // with one wrapper: a+(a)(?:\1)+$ repeats \1 just like \1+ does, but the
  // direct scanner only sees ')' after the reference. Any quantifier suffix
  // on the group (including '?' and {1}) counts.
  if (backref.hasBackref && spans.some(([l, r]) => {
    const suffix = /^(?:[+*]\??|\?\??|\{\s*\d+\s*(?:,\s*\d*\s*)?\}\??)/.exec(s.slice(r + 1));
    return !!suffix && inspectBackrefs(groupBody(s.slice(l + 1, r)), mode).hasBackref;
  })) return true;
  // Adjacent quantified atoms (a+a+a+b, .*.*). Only overlapping sets are
  // flagged: [a-z]+[0-9]+ and [\w-]+\.[\w-]+ are linear and must keep working.
  if (hasOverlappingAdjacentQuantifiers(s, mode)) return true;
  // Optional-atom chains (a?a?a?…b): exponential via include/skip splits.
  return hasOptionalChain(s, mode);
}

// Flag-aware entry point (see maxOptionalChainRun): findMatches passes the
// sanitized flags so plain classes containing '[' ([&&[], [[] , [--[]) are
// judged as plain classes and v sets as v sets. Callers that pass no flags
// get both interpretations analysed conservatively.
export function hasNestedQuantifier(pat, flags) {
  if (flags === undefined) {
    return hasNestedQuantifierMode(pat, 'plain') || hasNestedQuantifierMode(pat, 'v');
  }
  return hasNestedQuantifierMode(pat, String(flags || '').includes('v') ? 'v' : 'plain');
}

// True when some atom after `start` MUST match: atoms/groups whose own
// quantifier is optional (?, *, {0,...}) are skipped, as are ^ and a
// closing paren. A trailing '$' IS a required terminator, not a free
// anchor: a+$ (and a+a?$) against a long run of a's followed by a
// non-matching character rescans/backtracks from every start position,
// exactly like a+b — it was previously skipped, so the shape read as
// cheap. Used to tell ".*" (cheap) from ".*x" (scans to end).
function hasRequiredAtomAfter(s, start, mode = 'plain') {
  let i = start;
  // Consume a quantifier at i; returns true when it makes its atom optional.
  const consumeQuantifier = () => {
    const q = /^(?:[+*]\??|\?\??|\{\s*\d+\s*(?:,\s*\d*\s*)?\}\??)/.exec(s.slice(i));
    if (!q) return false;
    i += q[0].length;
    return q[0][0] === '?' || q[0][0] === '*' || /^\{\s*0\s*(?:,|\})/.test(q[0]);
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '|') return false;
    if (c === '$') return true;
    if (c === ')' || c === '^') { i++; continue; }
    if (c === '(') {
      // Skip the whole group, then judge it by its own quantifier.
      let depth = 0;
      let j = i;
      for (; j < s.length; j++) {
        if (s[j] === '\\') { j++; continue; }
        if (s[j] === '[') { j = skipCharClass(s, j, mode); continue; }
        if (s[j] === '(') depth++;
        else if (s[j] === ')' && --depth === 0) break;
      }
      if (depth !== 0) return false; // unbalanced — leave to RegExp to reject
      i = j + 1;
      if (consumeQuantifier()) continue;
      return true;
    }
    // Plain atom (escape sequence, character class or single code point).
    if (c === '\\') {
      const esc = RX_ESCAPE_RE.exec(s.slice(i));
      const atom = esc ? esc[0] : s.slice(i, i + 2);
      i += atom.length;
      // Zero-width assertions consume nothing and are not required atoms.
      if (atom === '\\b' || atom === '\\B') continue;
    } else if (c === '[') {
      i = Math.min(skipCharClass(s, i, mode) + 1, s.length);
    } else {
      i += String.fromCodePoint(s.codePointAt(i)).length;
    }
    if (consumeQuantifier()) continue;
    return true;
  }
  return false;
}

// Heuristic (testable): pattern can scan to the end of the text from every
// start position. A leading "^" or the sticky "y" flag pins the start, so the
// scan happens once and the pattern stays linear.
export function hasSlowShape(pat, flags = '') {
  const s = String(pat == null ? '' : pat);
  if (!s) return false;
  const mode = String(flags || '').includes('v') ? 'v' : 'plain';
  // No trim on branches: ' ^a+b' starts with a literal space atom, so the
  // '^' is a mid-pattern assertion, not a start anchor. Under /m, '^' matches
  // every line start, so it no longer pins matching to a single position.
  const fl = String(flags || '');
  if (fl.includes('y') || (!fl.includes('m') && splitTopLevel(s, mode).every((br) => br.startsWith('^')))) return false;
  for (const tok of scanRegexAtoms(s, mode)) {
    if (tok.varQuant && hasRequiredAtomAfter(s, tok.end, mode)) return true;
  }
  return false;
}

// Advance past a zero-length match like the spec's AdvanceStringIndex: with
// the u/v flag, step over a whole surrogate pair. Plain lastIndex++ landed
// inside an astral character, where V8 restarts the match at the pair's first
// half — an empty pattern then re-matched index 0 until the 200-match cap.
function advanceStringIndex(src, i, fullUnicode) {
  if (!fullUnicode || i + 1 >= src.length) return i + 1;
  const first = src.charCodeAt(i);
  if (first >= 0xd800 && first <= 0xdbff) {
    const second = src.charCodeAt(i + 1);
    if (second >= 0xdc00 && second <= 0xdfff) return i + 2;
  }
  return i + 1;
}

// Pure matcher (testable): pattern + flags + text -> matches or error.
// options.guarded === false is the worker path: length/match/step caps
// still apply, but the risky/slow heuristics do not — a stuck exec() there
// is bounded by the caller's terminate-on-timeout, not by refusal. The
// default (guarded) path is the no-Worker fallback and keeps every refusal.
export function findMatches(pattern, flags, text, options = {}) {
  const pat = String(pattern == null ? '' : pattern);
  const src = String(text == null ? '' : text);
  const guarded = !options || options.guarded !== false;
  // Sanitized up front: the guards are flag-aware (the v flag changes how
  // character classes parse), so they must see the flags that will run.
  const fl = sanitizeFlags(flags);
  if (!pat) return { ok: false, error: 'Pattern is empty' };
  if (pat.length > RX_MAX_PATTERN) return { ok: false, error: `Pattern too long (max ${RX_MAX_PATTERN} chars)` };
  if (src.length > RX_MAX_TEXT) return { ok: false, error: `Text too long (max ${RX_MAX_TEXT} chars)` };
  // Optional-chain allowance scales with chain length, not just text
  // length: a run of n overlapping optionals against a k-char text explores
  // sum_{i<=k} C(n,i) include/skip splits, so 'a?'.repeat(50) + 'b' hangs
  // even on a 20-char text that the flat risky allowance would permit.
  // Refuse when the split estimate passes ~4M (a?22 on 22 chars is the
  // rough edge; short chains like a?a?a?b stay allowed on short text).
  if (guarded) {
    const chainRun = maxOptionalChainRun(pat, fl);
    if (chainRun >= 3) {
      const k = Math.min(chainRun, src.length);
      let term = 1;
      let splits = 1;
      for (let i = 1; i <= k; i++) {
        term *= (chainRun - i + 1) / i;
        splits += term;
        if (splits > 4194304) break;
      }
      if (splits > 4194304) {
        return { ok: false, error: `Risky pattern (${chainRun} optional atoms in a row) with ${src.length.toLocaleString('en-US')}-char text — shorten the text or the optional chain, or simplify the pattern` };
      }
    }
  }
  // Block paste-triggered ReDoS: risky patterns are fine on tiny
  // texts but a single exec() on longer input hangs the tab before any step
  // budget applies (measured: (a+)+$ vs 25 chars hangs ~6s, uninterruptible).
  if (guarded && src.length > RX_RISKY_TEXT && hasNestedQuantifier(pat, fl)) {
    return { ok: false, error: `Risky pattern (nested/overlapping quantifier) with ${src.length.toLocaleString('en-US')}-char text — keep the text to 20 chars or fewer, or simplify the pattern (e.g. (a+)+ to (a+))` };
  }
  if (guarded && src.length > RX_SLOW_TEXT && hasSlowShape(pat, fl)) {
    // kind:'slow' lets the UI say "valid but too slow for this text" instead
    // of "invalid pattern", which would send users hunting for a syntax error.
    return { ok: false, kind: 'slow', error: `This pattern can rescan the whole text from every position, so it is limited to ${RX_SLOW_TEXT.toLocaleString('en-US')}-char text (yours has ${src.length.toLocaleString('en-US')}) — shorten the text, or anchor the pattern with ^` };
  }
  let re;
  try {
    re = new RegExp(pat, fl);
  } catch (e) {
    return { ok: false, error: 'Invalid pattern: ' + ((e && e.message) || 'check syntax') };
  }
  const matches = [];
  let truncated = false;
  const fullUnicode = fl.includes('u') || fl.includes('v');
  const wantIndices = fl.includes('d');
  const pack = (m) => ({
    index: m.index,
    full: m[0],
    groups: m.slice(1),
    named: m.groups ? { ...m.groups } : null,
    // d-flag match indices ([start,end] per group); absent without the flag.
    indices: wantIndices && m.indices ? Array.from(m.indices, (r) => (r ? [r[0], r[1]] : null)) : null,
  });
  // Only 'g' iterates. Sticky 'y' alone matches once at lastIndex (native
  // semantics) — looping it returned every anchored match as if 'g' were set.
  if (!fl.includes('g')) {
    const m = re.exec(src);
    if (m) matches.push(pack(m));
  } else {
    re.lastIndex = 0;
    let steps = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (++steps > RX_MAX_STEPS || matches.length >= RX_MAX_MATCHES) {
        truncated = true;
        break;
      }
      matches.push(pack(m));
      // Zero-length matches would loop forever — always advance (by a whole
      // code point under u/v so astral characters are never split).
      if (m[0] === '') {
        re.lastIndex = advanceStringIndex(src, m.index, fullUnicode);
        if (re.lastIndex > src.length) break;
      }
      if (m.index === src.length && m[0] === '') break;
    }
  }
  return { ok: true, matches, truncated };
}

/** Format one matched item (head line plus optional capture groups) for clipboard copy. */
export function formatRegexCopyItem(head, groups) {
  const h = String(head || '');
  const g = String(groups || '');
  return h && g ? `${h}\n  ${g}` : (h || g);
}

// Pure (testable): full clipboard text from the retained result model.
// Copy must export the complete matches/groups/named values — reading the
// rendered list back exported the display truncation ('… [truncated]',
// '…') as if it were the match itself.
export function formatRegexCopy(matches) {
  return (Array.isArray(matches) ? matches : []).map((m, i) => {
    const end = m.index + m.full.length;
    const head = `#${i + 1} ${m.index}–${end}: ${m.full === '' ? '(empty match)' : m.full}`;
    const parts = [];
    (m.groups || []).forEach((g, gi) => {
      if (g !== undefined) parts.push(`$${gi + 1}=${g}`);
    });
    if (m.named && typeof m.named === 'object') {
      for (const k of Object.keys(m.named)) {
        if (m.named[k] !== undefined) parts.push(`${k}=${m.named[k]}`);
      }
    }
    if (m.indices) {
      const idx = m.indices
        .map((r, gi) => (r ? `$${gi}=${r[0]}–${r[1]}` : null))
        .filter(Boolean)
        .join(' ');
      if (idx) parts.push(`[${idx}]`);
    }
    return formatRegexCopyItem(head, parts.join(' · '));
  }).join('\n');
}

export function initRegexTool() {
  const rxTestBtn = $('rxTest');
  if (!rxTestBtn) return;

  const rxPattern = $('rxPattern');
  const rxText = $('rxText');
  const rxResults = $('rxResults');
  const rxStatus = $('rxStatus');
  const rxCount = $('rxCount');
  const rxError = $('rxError');

  const flagEls = {};
  for (const f of RX_FLAGS) {
    const el = $(`rxFlag${f.toUpperCase()}`);
    if (el) flagEls[f] = el;
  }
  const readFlags = () => RX_FLAGS.filter((f) => flagEls[f] && flagEls[f].checked).join('');

  // Retained result model for Copy: the rendered list truncates long
  // matches/groups for display, so Copy formats from this full-fidelity
  // copy instead of reading DOM text back. Cleared whenever the result is
  // invalidated (Clear/Sample/undo, empty pattern, error render).
  let rxLastMatches = null;

  function renderHighlight(src, matches) {
    rxLastMatches = matches && matches.length ? matches : null;
    clearChildren(rxResults);
    const pre = document.createElement('pre');
    pre.className = 'rx-highlight';
    let pos = 0;
    // Matches are ascending and non-overlapping by construction (exec order
    // with zero-length advance), so a single linear pass is correct.
    for (const m of matches) {
      if (m.index > pos) pre.appendChild(document.createTextNode(src.slice(pos, m.index)));
      const mark = document.createElement('mark');
      mark.className = 'rx-hit';
      // Full fidelity here: the highlight must reproduce src exactly, so the
      // mark keeps the whole hit (truncation lives in the match list below).
      mark.textContent = m.full === '' ? '(empty)' : m.full;
      pre.appendChild(mark);
      pos = m.index + m.full.length;
    }
    if (pos < src.length) pre.appendChild(document.createTextNode(src.slice(pos)));
    if (!matches.length) {
      // span (not div): <pre> only allows phrasing content — .field-hint
      // is display:block via CSS so rendering is identical and valid.
      const hint = document.createElement('span');
      hint.className = 'field-hint';
      hint.textContent = 'Matches with highlighted hits appear here.';
      pre.appendChild(hint);
    }
    rxResults.appendChild(pre);

    if (matches.length) {
      const list = document.createElement('ol');
      list.className = 'rx-list';
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        const li = document.createElement('li');
        const head = document.createElement('div');
        head.className = 'rx-item-head';
        const end = m.index + m.full.length;
        const shown = m.full === '' ? '(empty match)' : (m.full.length > RX_DISPLAY_MAX ? m.full.slice(0, RX_DISPLAY_MAX) + '… [truncated]' : m.full);
        head.textContent = `#${i + 1} ${m.index}–${end}: ${shown}`;
        li.appendChild(head);
        const parts = [];
        (m.groups || []).forEach((g, gi) => {
          if (g === undefined) return;
          const gv = String(g);
          parts.push(`$${gi + 1}=${gv.length > RX_DISPLAY_MAX ? gv.slice(0, RX_DISPLAY_MAX) + '…' : gv}`);
        });
        const named = m.named && typeof m.named === 'object'
          ? Object.keys(m.named).filter((k) => m.named[k] !== undefined)
          : [];
        for (const k of named) {
          const nv = String(m.named[k]);
          parts.push(`${k}=${nv.length > RX_DISPLAY_MAX ? nv.slice(0, RX_DISPLAY_MAX) + '…' : nv}`);
        }
        // d-flag indices: per-group [start,end] ranges the engine reported.
        if (m.indices) {
          const idx = m.indices
            .map((r, gi) => (r ? `$${gi}=${r[0]}–${r[1]}` : null))
            .filter(Boolean)
            .join(' ');
          if (idx) parts.push(`[${idx}]`);
        }
        if (parts.length) {
          const gdiv = document.createElement('div');
          gdiv.className = 'rx-groups';
          gdiv.textContent = parts.join(' · ');
          li.appendChild(gdiv);
        }
        list.appendChild(li);
      }
      rxResults.appendChild(list);
    }
    syncRxActions();
  }

  let rxTimer = null;
  let rxSuppressLive = false;
  // Every run owns a generation token (mirrors aesRunSeq): a newer run,
  // Clear, Sample or undo invalidates it, so a late worker result can
  // never repaint output the user has already replaced or cleared.
  let rxRunSeq = 0;
  let rxBusy = false;
  // Persistent worker, respawned after a timeout/supersede termination.
  // rxWorkerPending settles the in-flight run's promise when its worker is
  // terminated (terminate fires neither onmessage nor onerror).
  let rxWorker = null;
  let rxWorkerPending = null;
  let rxWorkerFailures = 0;
  let rxWorkerUnavailable = typeof Worker === 'undefined' ||
    (typeof location !== 'undefined' && location.protocol === 'file:');

  function syncRxActions() {
    const hasMatches = !!(rxLastMatches && rxLastMatches.length);
    // Copy is disabled while a run is in flight: the visible matches belong
    // to the previous pattern/text and must not be copied as current.
    if ($('rxCopy')) $('rxCopy').disabled = !hasMatches || rxBusy;
    if ($('rxClear')) $('rxClear').disabled = !(rxPattern?.value || rxText?.value || hasMatches || rxBusy);
  }

  function setRxBusy(busy) {
    rxBusy = !!busy;
    if (rxResults) rxResults.setAttribute('aria-busy', rxBusy ? 'true' : 'false');
    syncRxActions();
  }

  function terminateRxWorker(reason) {
    if (rxWorker) {
      try { rxWorker.terminate(); } catch { /* ignore */ }
      rxWorker = null;
    }
    if (rxWorkerPending) {
      const pending = rxWorkerPending;
      rxWorkerPending = null;
      pending.reject(Object.assign(new Error(reason), { code: reason }));
    }
  }

  // Invalidate any in-flight run without starting a new one (Clear, Sample,
  // undo-to-empty): bump the generation, kill a busy worker so it cannot
  // answer later, and release the busy state.
  function invalidateRxRun() {
    rxRunSeq++;
    rxLastMatches = null;
    clearTimeout(rxTimer);
    if (rxWorkerPending) terminateRxWorker('superseded');
    setRxBusy(false);
  }

  // One worker run. Resolves with the findMatches result; rejects with
  // code 'timeout' (worker terminated, respawn next run), 'superseded'
  // (a newer run/Clear took over — silent), or 'unavailable' (worker
  // could not start/answer — caller falls back to the guarded matcher).
  function runRegexInWorker(pat, flags, src, runId) {
    return new Promise((resolve, reject) => {
      if (!rxWorker) {
        try {
          rxWorker = new Worker(new URL('../workers/regex-worker.js', import.meta.url), { type: 'module' });
        } catch {
          reject(Object.assign(new Error('regex worker unavailable'), { code: 'unavailable' }));
          return;
        }
      }
      const worker = rxWorker;
      let settled = false;
      let busyTimer = null;
      const settle = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(busyTimer);
        if (rxWorkerPending && rxWorkerPending.runId === runId) rxWorkerPending = null;
        fn(arg);
      };
      const timer = setTimeout(() => {
        // Stuck in backtracking: terminate is the only interrupt. The
        // worker slot is cleared so the next run respawns a fresh one.
        if (rxWorker === worker) rxWorker = null;
        try { worker.terminate(); } catch { /* ignore */ }
        settle(reject, Object.assign(new Error('regex worker timed out'), { code: 'timeout' }));
      }, RX_WORKER_TIMEOUT_MS);
      // Busy badge only if the run outlives a blink — fast runs never flicker.
      busyTimer = setTimeout(() => {
        if (settled || runId !== rxRunSeq) return;
        clearChildren(rxStatus);
        rxStatus.appendChild(makeBadge('warn', 'Running…'));
        rxStatus.appendChild(document.createTextNode(' Matching in a background worker — edit or clear to cancel.'));
      }, 150);
      rxWorkerPending = {
        runId,
        reject: (err) => settle(reject, err),
      };
      worker.onmessage = (ev) => {
        const msg = ev && ev.data;
        if (!msg || msg.id !== runId) return;
        rxWorkerFailures = 0;
        if (msg.ok && msg.result) settle(resolve, msg.result);
        else settle(reject, Object.assign(new Error((msg && msg.error) || 'regex worker failed'), { code: 'worker-error' }));
      };
      worker.onerror = () => {
        // Load/compile failure (or a crash): drop the worker and let the
        // caller fall back to the guarded inline matcher for this run.
        if (rxWorker === worker) rxWorker = null;
        try { worker.terminate(); } catch { /* ignore */ }
        settle(reject, Object.assign(new Error('regex worker failed'), { code: 'unavailable' }));
      };
      try {
        worker.postMessage({ id: runId, pattern: pat, flags, text: src });
      } catch {
        if (rxWorker === worker) rxWorker = null;
        try { worker.terminate(); } catch { /* ignore */ }
        settle(reject, Object.assign(new Error('regex worker unavailable'), { code: 'unavailable' }));
      }
    });
  }

  function renderRegexResult(res, src, skipFocus) {
    clearChildren(rxStatus);
    clearChildren(rxError);
    if (!res.ok) {
      const err = document.createElement('div');
      err.className = 'json-error';
      err.textContent = res.error;
      rxError.appendChild(err);
      if (res.kind === 'slow') {
        rxStatus.appendChild(makeBadge('warn', 'Too slow for this text'));
        rxStatus.appendChild(document.createTextNode(' The pattern is valid, but it would rescan the whole text from every position — shorten the text or anchor the pattern.'));
      } else if (res.kind === 'timeout') {
        rxStatus.appendChild(makeBadge('err', 'Timed out'));
        rxStatus.appendChild(document.createTextNode(' The pattern took too long on this text and was stopped — simplify it (nested quantifiers backtrack exponentially) or shorten the text.'));
      } else {
        rxStatus.appendChild(makeBadge('err', 'Invalid pattern'));
        rxStatus.appendChild(document.createTextNode(' Fix the pattern and try again.'));
      }
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      return;
    }
    renderHighlight(src, res.matches);
    rxStatus.appendChild(makeBadge(res.matches.length ? 'ok' : 'warn', res.matches.length ? 'Matched' : 'No matches'));
    if (res.truncated) rxStatus.appendChild(document.createTextNode(` Showing first ${RX_MAX_MATCHES} matches — refine the pattern or text.`));
    if (rxCount) rxCount.textContent = res.matches.length ? `${res.matches.length} matches` : '';
    // NOTE: no automatic URL sync — patterns and test text may be sensitive.
    // Per-tool Copy is the only export path; the topbar Share sends just the
    // clean page URL.
    if (!skipFocus && rxResults) focusResult(rxResults);
  }

  // skipFocus=true keeps programmatic runs from stealing focus
  async function runRegex(skipFocus = false) {
    clearTimeout(rxTimer);
    const runId = ++rxRunSeq;
    // A busy worker is stuck on a superseded pattern/text: terminate and
    // respawn rather than queue behind it (its result would be discarded
    // as stale anyway, and it may never finish).
    if (rxWorkerPending) terminateRxWorker('superseded');
    const pat = rxPattern ? rxPattern.value : '';
    const src = rxText ? rxText.value : '';
    if (pat === '') {
      setRxBusy(false);
      clearChildren(rxStatus);
      clearChildren(rxError);
      rxStatus.appendChild(makeBadge('warn', 'Empty pattern'));
      rxStatus.appendChild(document.createTextNode(' Enter a regular expression above.'));
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      return;
    }
    // Length caps are cheap and synchronous — no worker round-trip needed.
    if (pat.length > RX_MAX_PATTERN || src.length > RX_MAX_TEXT) {
      setRxBusy(false);
      renderRegexResult(findMatches(pat, readFlags(), src), src, skipFocus);
      return;
    }
    if (rxWorkerUnavailable) {
      // No-Worker fallback (file://, old engines): guarded inline matcher.
      setRxBusy(false);
      renderRegexResult(findMatches(pat, readFlags(), src), src, skipFocus);
      return;
    }
    setRxBusy(true);
    let res;
    try {
      res = await runRegexInWorker(pat, readFlags(), src, runId);
    } catch (err) {
      if (runId !== rxRunSeq || (err && err.code === 'superseded')) return; // newer run owns the UI
      if (err && err.code === 'timeout') {
        setRxBusy(false);
        renderRegexResult({
          ok: false,
          kind: 'timeout',
          error: `Pattern timed out after ${RX_WORKER_TIMEOUT_MS / 1000}s on this text — it was stopped in the background worker, so the tab stayed responsive. Simplify the pattern or shorten the text.`,
        }, src, skipFocus);
        return;
      }
      // Worker unavailable/failed: guarded inline fallback for this run.
      // Repeated failures (e.g. module workers blocked) stop retrying; a
      // structured { ok: false } reply from a healthy worker does not.
      if (!err || err.code === 'unavailable') {
        rxWorkerFailures++;
        if (rxWorkerFailures >= 2) rxWorkerUnavailable = true;
      }
      setRxBusy(false);
      renderRegexResult(findMatches(pat, readFlags(), src), src, skipFocus);
      return;
    }
    if (runId !== rxRunSeq) return; // stale result — discard
    setRxBusy(false);
    renderRegexResult(res, src, skipFocus);
  }

  rxTestBtn.addEventListener('click', () => runRegex());

  if ($('rxSample')) {
    $('rxSample').addEventListener('click', () => {
      // Load only: keep the current flags and wait for Test Regex.
      invalidateRxRun();
      rxSuppressLive = true;
      if (rxPattern) rxPattern.value = '\\b[\\w.+-]+@[\\w-]+\\.[\\w.]+\\b';
      if (rxText) {
        rxText.value = 'Contact support@naabtools.ir or security@example.com for help.';
        rxText.dispatchEvent(new Event('input', { bubbles: true }));
      }
      rxSuppressLive = false;
      clearChildren(rxStatus);
      clearChildren(rxError);
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      syncRxActions();
      toast('Example loaded — click Test Regex');
      rxText?.focus();
    });
  }

  // Live re-test while typing (debounced) + on flag toggles
  const scheduleLive = () => {
    if (rxSuppressLive) return;
    clearTimeout(rxTimer);
    rxTimer = setTimeout(() => runRegex(true), 300);
  };
  if (rxPattern) rxPattern.addEventListener('input', scheduleLive);
  if (rxText) rxText.addEventListener('input', scheduleLive);
  for (const f of RX_FLAGS) {
    if (!flagEls[f]) continue;
    flagEls[f].addEventListener('change', () => {
      // u and v are mutually exclusive (RegExp throws with both). Enforce it in
      // the UI too: checking one clears the other, so the ticked boxes always
      // match the flags actually applied instead of v being silently dropped.
      if ((f === 'u' || f === 'v') && flagEls[f].checked) {
        const other = f === 'u' ? 'v' : 'u';
        if (flagEls[other]) flagEls[other].checked = false;
      }
      runRegex(true);
    });
  }

  if ($('rxClear')) {
    $('rxClear').addEventListener('click', () => {
      invalidateRxRun();
      const snapshot = {
        pattern: rxPattern ? rxPattern.value : '',
        text: rxText ? rxText.value : '',
        flags: Object.fromEntries(RX_FLAGS.map((f) => [f, !!(flagEls[f] && flagEls[f].checked)]))
      };
      if (rxPattern) rxPattern.value = '';
      if (rxText) rxText.value = '';
      if (rxText) rxText.dispatchEvent(new Event('input', { bubbles: true }));
      clearTimeout(rxTimer);
      for (const f of RX_FLAGS) {
        if (flagEls[f]) flagEls[f].checked = f === 'g';
      }
      clearChildren(rxStatus);
      clearChildren(rxError);
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      syncRxActions();
      const hadFlags = RX_FLAGS.some((f) => snapshot.flags[f] !== (f === 'g'));
      if (snapshot.pattern || snapshot.text || hadFlags) {
        showUndo('Regex fields cleared', () => {
          rxSuppressLive = true;
          try {
            if (rxPattern) {
              rxPattern.value = snapshot.pattern;
              rxPattern.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (rxText) {
              rxText.value = snapshot.text;
              rxText.dispatchEvent(new Event('input', { bubbles: true }));
            }
          } finally {
            rxSuppressLive = false;
          }
          clearTimeout(rxTimer);
          for (const f of RX_FLAGS) {
            if (flagEls[f]) flagEls[f].checked = !!snapshot.flags[f];
          }
          if (snapshot.pattern) runRegex(true);
          else { invalidateRxRun(); syncRxActions(); }
          (rxPattern || rxText)?.focus();
        });
      }
      if (rxPattern) rxPattern.focus();
    });
  }

  syncRxActions();

  if ($('rxCopy')) {
    $('rxCopy').addEventListener('click', async () => {
      if (rxBusy) { toast('Matching in progress — wait for the current run'); return; }
      if (!rxLastMatches || !rxLastMatches.length) {
        toast('Nothing to copy — run a test with matches first');
        return;
      }
      // Full untruncated matches/groups/named from the result model — the
      // visible list is display-truncated and must not be copied as-is.
      const txt = formatRegexCopy(rxLastMatches);
      const ok = await copyText(txt);
      toast(ok ? 'Matches copied!' : 'Copy failed');
    });
  }

  if (rxPattern) onCtrlEnter(rxPattern, () => runRegex());
  if (rxText) {
    onCtrlEnter(rxText, () => runRegex());
    attachFileDrop(rxText);
  }
}
