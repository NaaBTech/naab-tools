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
 * stays inside init. Guards: pattern/text length caps, match count cap,
 * an exec-step budget bounding match *count*, plus a nested-quantifier
 * heuristic that refuses catastrophic patterns on long text (a single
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
// (a|b)*c 13.7s; while \w+, .+ and a+$ stay ~1ms. Such patterns are allowed
// only on modest text (worst case ~0.1s here).
export const RX_SLOW_TEXT = 20000;
// Matches shown in highlight/list are truncated so one 100 KB `.*` hit
// cannot become a 100 KB DOM node.
export const RX_DISPLAY_MAX = 200;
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

function skipCharClass(str, i) {
  let j = i + 1;
  if (str[j] === '^') j++;
  if (str[j] === ']') j++;
  while (j < str.length && str[j] !== ']') {
    if (str[j] === '\\') j++;
    j++;
  }
  return j;
}

// Escape/class-aware group-span parser: returns [open, close] index pairs
// for real groups only (escaped parens and [...] contents never count).
// No lookbehind (Safari <16.4 would fail parsing the whole module).
function groupSpans(s) {
  const spans = [];
  const stack = [];
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { i = skipCharClass(str, i); continue; }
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
function hasInnerVariable(inner) {
  const s = String(inner);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { i = skipCharClass(s, i); continue; }
    if (c === '+' || c === '*' || c === '?') return true;
    if (c === '{' && /^\{\s*\d+\s*,/.test(s.slice(i))) return true;
  }
  return false;
}

// Escape/class-aware backreference scanner: only real unescaped \1..\9 outside
// [...] character classes count, so literal \\1+ or (a+)\\1 stay allowed.
function inspectBackrefs(s) {
  let hasBackref = false;
  let hasQuantifiedBackref = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '[') { i = skipCharClass(s, i); continue; }
    if (c === '\\') {
      const next = s[i + 1];
      if (next >= '1' && next <= '9') {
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

// Character-set predicate for a single atom, used to tell overlapping
// quantifiers (.*.* and a+a+a+b, genuinely catastrophic) from disjoint ones
// ([a-z]+[0-9]+ and [A-Za-z0-9]+\.[A-Za-z0-9]+, linear). Unknown or opaque
// constructs return an "any character" predicate, i.e. conservatively overlap.
function escapePredicate(atom) {
  const e = atom[1];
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
    default: return (c) => c === e;
  }
}

function classPredicate(atom) {
  let body = atom.slice(1, -1);
  let negate = false;
  if (body[0] === '^') { negate = true; body = body.slice(1); }
  const tests = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\') {
      const rest = body.slice(i);
      const longEsc = /^\\(?:x[0-9a-fA-F]{2}|u\{[^}]*\}|u[0-9a-fA-F]{4})/.exec(rest);
      const esc = longEsc ? longEsc[0] : body.slice(i, i + 2);
      tests.push(escapePredicate(esc));
      i += esc.length - 1;
      continue;
    }
    // Range (a-z) — a trailing '-' is a literal member.
    if (i + 2 < body.length && body[i + 1] === '-' && body[i + 2] !== '\\') {
      const from = ch;
      const to = body[i + 2];
      if (to >= from) tests.push((c) => c >= from && c <= to);
      i += 2;
      continue;
    }
    tests.push((c) => c === ch);
  }
  const test = (c) => tests.some((fn) => fn(c));
  return negate ? (c) => !test(c) : test;
}

function charSetPredicate(atom) {
  const a = String(atom == null ? '' : atom);
  if (!a) return null;
  if (a === '.') return () => true;
  if (a[0] === '\\') return escapePredicate(a);
  if (a[0] === '[') return classPredicate(a);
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

function atomsOverlap(a, b) {
  const pa = charSetPredicate(a);
  const pb = charSetPredicate(b);
  if (!pa || !pb) return true;
  // One restricted atom next to a wildcard is not ambiguous in practice: the
  // wildcard has to consume the tail and backtracks linearly (a+.+, .+a+,
  // \d+\s+.+ are all 0ms on 100 KB). Two wildcards (.*.*) stay flagged.
  if ((a === '.' && b !== '.') || (b === '.' && a !== '.')) return false;
  for (const c of RX_ALPHABET) {
    // Compare case variants too: the pattern may run with the i flag.
    const variants = [c, c.toLowerCase(), c.toUpperCase()];
    for (const u of variants) {
      for (const v of variants) {
        if (pa(u) && pb(v)) return true;
      }
    }
  }
  return false;
}

// Linear atom+quantifier scanner: walks escapes and [...] character classes as
// single atomic units so global quantifier/slow-shape checks can never step
// inside [...] (e.g. [a+a+] or [\]a+a+]) or split \x61/\u0061 escapes.
function scanRegexAtoms(s) {
  const tokens = [];
  const str = String(s || '');
  let i = 0;
  while (i < str.length) {
    const start = i;
    const c = str[i];
    let atom = '';
    if (c === '\\') {
      const m = /^\\(?:x[0-9a-fA-F]{2}|u\{[^}]*\}|u[0-9a-fA-F]{4}|[\s\S])/.exec(str.slice(i));
      if (!m) { i++; continue; }
      atom = m[0];
      i += atom.length;
    } else if (c === '[') {
      const close = skipCharClass(str, i);
      const endClass = Math.min(close + 1, str.length);
      atom = str.slice(i, endClass);
      i = endClass;
    } else if (c === ')') {
      atom = ')';
      i++;
    } else if (/[\s\\[\](){}|+*?]/.test(c)) {
      i++;
      continue;
    } else {
      atom = c;
      i++;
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
function hasOverlappingAdjacentQuantifiers(s) {
  const toks = scanRegexAtoms(s);
  for (let i = 1; i < toks.length; i++) {
    const prev = toks[i - 1];
    const cur = toks[i];
    if (prev.atom === ')' || cur.atom === ')') continue;
    if (cur.start === prev.end && prev.varQuant && cur.varQuant && atomsOverlap(prev.atom, cur.atom)) {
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
function hasOptionalChain(s) {
  const toks = scanRegexAtoms(s);
  let runFirstAtom = null;
  let runLastEnd = -1;
  let runLen = 0;
  for (const tok of toks) {
    if (tok.atom === ')' || !tok.optional) {
      runFirstAtom = null;
      runLen = 0;
      continue;
    }
    if (tok.start === runLastEnd && runFirstAtom !== null && atomsOverlap(runFirstAtom, tok.atom)) {
      runLen++;
    } else {
      runFirstAtom = tok.atom;
      runLen = 1;
    }
    runLastEnd = tok.end;
    if (runLen >= 3) return true;
  }
  return false;
}

// A body that starts with a plain literal which the rest of the body cannot
// match again has exactly one way to split between repetitions: (-[a-z0-9]+)*
// and (ab+)+ are linear. Classic (a+)+ is not anchored — its first atom is
// itself repeated, so the loop can split the same run of a's every way.
function bodyStartsAnchored(inner) {
  const b = groupBody(inner).trim();
  if (!b) return false;
  const first = b[0];
  if (first === '\\' || first === '[' || first === '.' || first === '(' ||
      first === '^' || first === '$' || first === '|' || first === '?') return false;
  const afterFirst = b.slice(1);
  // The anchor is repeated itself (a+, a*, a{2,}) — no fixed split point.
  if (afterFirst[0] === '+' || afterFirst[0] === '*') return false;
  if (/^\{\s*\d+\s*,\s*\d*\s*\}/.test(afterFirst)) return false;
  // Alternation can enter the loop through another branch.
  if (splitTopLevel(b).length > 1) return false;
  // The final consuming atom must exclude the anchor character.
  const last = /(\\.|\[(?:\\.|[^\]\\])*\]|\.|[^\s\\\[\](){}|+*?])\s*(?:[+*?]|\{\s*\d+(?:\s*,\s*\d*)?\s*\})?\s*$/.exec(b);
  if (!last) return false;
  const pred = charSetPredicate(last[1]);
  if (!pred) return false;
  return !pred(first) && !pred(first.toLowerCase()) && !pred(first.toUpperCase());
}

// Unwrap a body that is exactly one group, recursively: ((a|aa)) has body
// "(a|aa)", whose alternation sits at depth 1 and is invisible to the
// top-level split — yet ((a|aa))+$ backtracks exponentially (Fibonacci)
// exactly like (a|aa)+$. Only unwrap when the first group's close paren is
// the body's last character (so (a|aa)b is left alone).
function unwrapSingleGroup(body) {
  let b = String(body || '').trim();
  for (;;) {
    if (!b.startsWith('(') || !b.endsWith(')')) return b;
    let depth = 0;
    let end = -1;
    for (let i = 0; i < b.length; i++) {
      const c = b[i];
      if (c === '\\') { i++; continue; }
      if (c === '[') {
        let j = i + 1;
        if (b[j] === '^') j++;
        if (b[j] === ']') j++;
        while (j < b.length && b[j] !== ']') { if (b[j] === '\\') j++; j++; }
        i = j;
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
function splitTopLevel(inner) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '\\') { cur += c + (inner[i + 1] || ''); i++; continue; }
    if (c === '[') {
      let j = i + 1;
      if (inner[j] === '^') j++;
      if (inner[j] === ']') j++;
      while (j < inner.length && inner[j] !== ']') { if (inner[j] === '\\') j++; j++; }
      cur += inner.slice(i, j + 1);
      i = j;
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
export function hasNestedQuantifier(pat) {
  const s = String(pat == null ? '' : pat);
  const spans = groupSpans(s);
  for (const [l, r] of spans) {
    if (!isOuterQuant(s, r)) continue;
    const inner = s.slice(l + 1, r);
    // A literal-anchored body cannot split a run ambiguously.
    if (bodyStartsAnchored(inner)) continue;
    const body = groupBody(inner);
    // Variable repetition inside + quantifier outside: (a+)+, ((a+))+,
    // (a{2,})+, (a+|b)+ — each ambiguous split point doubles the search.
    if (hasInnerVariable(body)) return true;
    // Overlapping alternation under a quantifier: (a|aa)+, (\w|\d)*.
    // Unwrap redundant nestings first: ((a|aa))+$ must see the same branches.
    const branches = splitTopLevel(unwrapSingleGroup(body));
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
  const backref = inspectBackrefs(s);
  if (backref.hasQuantifiedBackref) return true;
  if (backref.hasBackref && spans.some(([l, r]) => hasInnerVariable(groupBody(s.slice(l + 1, r))))) return true;
  // Adjacent quantified atoms (a+a+a+b, .*.*). Only overlapping sets are
  // flagged: [a-z]+[0-9]+ and [\w-]+\.[\w-]+ are linear and must keep working.
  if (hasOverlappingAdjacentQuantifiers(s)) return true;
  // Optional-atom chains (a?a?a?…b): exponential via include/skip splits.
  return hasOptionalChain(s);
}

// True when some atom after `start` MUST match: atoms/groups whose own
// quantifier is optional (?, *, {0,...}) are skipped, as are anchors and a
// closing paren. Used to tell ".*" (cheap) from ".*x" (scans to end).
function hasRequiredAtomAfter(s, start) {
  let i = start;
  while (i < s.length) {
    const c = s[i];
    if (c === '|') return false;
    if (c === '$' || c === ')') { i++; continue; }
    if (c === '(') {
      // Skip the whole group, then judge it by its own quantifier.
      let depth = 0;
      let j = i;
      for (; j < s.length; j++) {
        if (s[j] === '\\') { j++; continue; }
        if (s[j] === '(') depth++;
        else if (s[j] === ')' && --depth === 0) break;
      }
      if (depth !== 0) return false; // unbalanced — leave to RegExp to reject
      i = j + 1;
      const q = s[i];
      if (q === '?' || q === '*') { i++; continue; }
      if (q === '{' && /^\{\s*0\s*[,}]/.test(s.slice(i))) { i++; continue; }
      return true;
    }
    // Plain atom (escape sequence, character class or single character).
    if (c === '\\') i += 2;
    else if (c === '[') {
      let j = i + 1;
      if (s[j] === '^') j++;
      if (s[j] === ']') j++;
      while (j < s.length && s[j] !== ']') { if (s[j] === '\\') j++; j++; }
      i = j + 1;
    } else i++;
    const q = s[i];
    if (q === '?' || q === '*') { i++; continue; }
    if (q === '{' && /^\{\s*0\s*[,}]/.test(s.slice(i))) { i++; continue; }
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
  if (String(flags || '').includes('y') || splitTopLevel(s).every((br) => br.trim().startsWith('^'))) return false;
  for (const tok of scanRegexAtoms(s)) {
    if (tok.varQuant && hasRequiredAtomAfter(s, tok.end)) return true;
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

// Pure matcher (testable): pattern + flags + text -> matches or error
export function findMatches(pattern, flags, text) {
  const pat = String(pattern == null ? '' : pattern);
  const src = String(text == null ? '' : text);
  if (!pat) return { ok: false, error: 'Pattern is empty' };
  if (pat.length > RX_MAX_PATTERN) return { ok: false, error: `Pattern too long (max ${RX_MAX_PATTERN} chars)` };
  if (src.length > RX_MAX_TEXT) return { ok: false, error: `Text too long (max ${RX_MAX_TEXT} chars)` };
  // Block paste-triggered ReDoS: risky patterns are fine on tiny
  // texts but a single exec() on longer input hangs the tab before any step
  // budget applies (measured: (a+)+$ vs 25 chars hangs ~6s, uninterruptible).
  if (src.length > RX_RISKY_TEXT && hasNestedQuantifier(pat)) {
    return { ok: false, error: `Risky pattern (nested/overlapping quantifier) with ${src.length.toLocaleString('en-US')}-char text — keep the text to 20 chars or fewer, or simplify the pattern (e.g. (a+)+ to (a+))` };
  }
  if (src.length > RX_SLOW_TEXT && hasSlowShape(pat, String(flags || ''))) {
    // kind:'slow' lets the UI say "valid but too slow for this text" instead
    // of "invalid pattern", which would send users hunting for a syntax error.
    return { ok: false, kind: 'slow', error: `This pattern can rescan the whole text from every position, so it is limited to ${RX_SLOW_TEXT.toLocaleString('en-US')}-char text (yours has ${src.length.toLocaleString('en-US')}) — shorten the text, or anchor the pattern with ^` };
  }
  const fl = sanitizeFlags(flags);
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

  function renderHighlight(src, matches) {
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

  function syncRxActions() {
    const hasMatches = !!(rxResults && rxResults.querySelector('.rx-list > li'));
    if ($('rxCopy')) $('rxCopy').disabled = !hasMatches;
    if ($('rxClear')) $('rxClear').disabled = !(rxPattern?.value || rxText?.value || hasMatches);
  }

  let rxTimer = null;
  let rxSuppressLive = false;

  // skipFocus=true keeps programmatic runs from stealing focus
  function runRegex(skipFocus = false) {
    clearTimeout(rxTimer);
    clearChildren(rxStatus);
    clearChildren(rxError);
    const pat = rxPattern ? rxPattern.value : '';
    const src = rxText ? rxText.value : '';
    if (!pat.trim()) {
      rxStatus.appendChild(makeBadge('warn', 'Empty pattern'));
      rxStatus.appendChild(document.createTextNode(' Enter a regular expression above.'));
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      return;
    }
    const res = findMatches(pat, readFlags(), src);
    if (!res.ok) {
      const err = document.createElement('div');
      err.className = 'json-error';
      err.textContent = res.error;
      rxError.appendChild(err);
      if (res.kind === 'slow') {
        rxStatus.appendChild(makeBadge('warn', 'Too slow for this text'));
        rxStatus.appendChild(document.createTextNode(' The pattern is valid, but it would rescan the whole text from every position — shorten the text or anchor the pattern.'));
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

  rxTestBtn.addEventListener('click', () => runRegex());

  if ($('rxSample')) {
    $('rxSample').addEventListener('click', () => {
      // Load only: keep the current flags and wait for Test Regex.
      clearTimeout(rxTimer);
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
      clearTimeout(rxTimer);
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
          else syncRxActions();
          (rxPattern || rxText)?.focus();
        });
      }
      if (rxPattern) rxPattern.focus();
    });
  }

  syncRxActions();

  if ($('rxCopy')) {
    $('rxCopy').addEventListener('click', async () => {
      const items = rxResults ? rxResults.querySelectorAll('.rx-list > li') : [];
      if (!items.length) {
        toast('Nothing to copy — run a test with matches first');
        return;
      }
      // Copy head + groups per match (with separator so head and groups never run together).
      const txt = Array.from(items).map((li) => {
        const head = li.querySelector('.rx-item-head')?.textContent;
        const groups = li.querySelector('.rx-groups')?.textContent;
        return formatRegexCopyItem(head, groups) || li.textContent;
      }).join('\n');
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
