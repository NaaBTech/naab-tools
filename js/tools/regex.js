/**
 * NaaB Tools — Regex Tester Tool Module
 * Live matching with highlighted hits, capture-group listing, and flags.
 * Pure matcher lives at module scope (exported for reuse); DOM wiring
 * stays inside init. Guards: pattern/text length caps, match count cap,
 * and an exec-step budget so hostile patterns cannot hang the tab.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink, clearHashParams } from '../core/deeplink.js';

export const RX_MAX_PATTERN = 500;
export const RX_MAX_TEXT = 100000;
export const RX_MAX_MATCHES = 200;
export const RX_MAX_STEPS = 20000;
const RX_FLAGS = ['g', 'i', 'm', 's', 'u', 'y', 'd'];

export function sanitizeFlags(flags) {
  return String(flags || '').split('').filter((c, i, a) => RX_FLAGS.includes(c) && a.indexOf(c) === i).join('');
}

// Pure matcher (testable): pattern + flags + text -> matches or error
export function findMatches(pattern, flags, text) {
  const pat = String(pattern == null ? '' : pattern);
  const src = String(text == null ? '' : text);
  if (!pat) return { ok: false, error: 'Pattern is empty' };
  if (pat.length > RX_MAX_PATTERN) return { ok: false, error: `Pattern too long (max ${RX_MAX_PATTERN} chars)` };
  if (src.length > RX_MAX_TEXT) return { ok: false, error: `Text too long (max ${RX_MAX_TEXT} chars)` };
  const fl = sanitizeFlags(flags);
  let re;
  try {
    re = new RegExp(pat, fl);
  } catch (e) {
    return { ok: false, error: 'Invalid pattern: ' + ((e && e.message) || 'check syntax') };
  }
  const matches = [];
  let truncated = false;
  if (!fl.includes('g') && !fl.includes('y')) {
    const m = re.exec(src);
    if (m) matches.push({ index: m.index, full: m[0], groups: m.slice(1), named: m.groups ? { ...m.groups } : null });
  } else {
    re.lastIndex = 0;
    let steps = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (++steps > RX_MAX_STEPS || matches.length >= RX_MAX_MATCHES) {
        truncated = true;
        break;
      }
      matches.push({ index: m.index, full: m[0], groups: m.slice(1), named: m.groups ? { ...m.groups } : null });
      // Zero-length matches would loop forever — always advance
      if (m[0] === '') {
        re.lastIndex++;
        if (re.lastIndex > src.length) break;
      }
      if (m.index === src.length && m[0] === '') break;
    }
  }
  return { ok: true, matches, truncated };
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
        head.textContent = `#${i + 1} at ${m.index}: ${m.full === '' ? '(empty match)' : m.full}`;
        li.appendChild(head);
        const gs = (m.groups || []).filter((g) => g !== undefined);
        const named = m.named && typeof m.named === 'object'
          ? Object.keys(m.named).filter((k) => m.named[k] !== undefined)
          : [];
        if (gs.length || named.length) {
          const gdiv = document.createElement('div');
          gdiv.className = 'rx-groups';
          const parts = gs.map((g, gi) => `$${gi + 1}=${g}`);
          for (const k of named) parts.push(`${k}=${m.named[k]}`);
          gdiv.textContent = parts.join(' · ');
          li.appendChild(gdiv);
        }
        list.appendChild(li);
      }
      rxResults.appendChild(list);
    }
  }

  // skipFocus=true on deep-link auto-run so page load never steals focus
  function runRegex(skipFocus = false) {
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
      rxStatus.appendChild(makeBadge('err', 'Invalid'));
      rxStatus.appendChild(document.createTextNode(' Fix the pattern and try again.'));
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      return;
    }
    renderHighlight(src, res.matches);
    rxStatus.appendChild(makeBadge(res.matches.length ? 'ok' : 'warn', res.matches.length ? 'Matched' : 'No matches'));
    if (res.truncated) rxStatus.appendChild(document.createTextNode(` Showing first ${RX_MAX_MATCHES} — refine the pattern or text.`));
    if (rxCount) rxCount.textContent = res.matches.length ? `(${res.matches.length})` : '';
    // NOTE: no automatic URL sync — patterns and test text may be sensitive.
    // Sharing is explicit via the Copy Link button.
    if (!skipFocus && rxResults) focusResult(rxResults);
  }

  rxTestBtn.addEventListener('click', () => runRegex());

  // Live re-test while typing (debounced) + on flag toggles
  let rxTimer = null;
  const scheduleLive = () => {
    clearTimeout(rxTimer);
    rxTimer = setTimeout(() => runRegex(true), 300);
  };
  if (rxPattern) rxPattern.addEventListener('input', scheduleLive);
  if (rxText) rxText.addEventListener('input', scheduleLive);
  for (const f of RX_FLAGS) {
    if (flagEls[f]) flagEls[f].addEventListener('change', () => runRegex(true));
  }

  if ($('rxClear')) {
    $('rxClear').addEventListener('click', () => {
      if (rxPattern) rxPattern.value = '';
      if (rxText) rxText.value = '';
      if (rxText) rxText.dispatchEvent(new Event('input', { bubbles: true }));
      for (const f of RX_FLAGS) {
        if (flagEls[f]) flagEls[f].checked = f === 'g';
      }
      clearChildren(rxStatus);
      clearChildren(rxError);
      if (rxCount) rxCount.textContent = '';
      renderHighlight('', []);
      clearHashParams();
      if (rxPattern) rxPattern.focus();
    });
  }

  if ($('rxCopy')) {
    $('rxCopy').addEventListener('click', async () => {
      const items = rxResults ? rxResults.querySelectorAll('.rx-item-head') : [];
      if (!items.length) {
        toast('Nothing to copy — run a test with matches first');
        return;
      }
      const txt = Array.from(items).map((el) => el.textContent).join('\n');
      const ok = await copyText(txt);
      toast(ok ? 'Matches copied!' : 'Copy failed');
    });
  }

  if ($('rxLink')) {
    $('rxLink').addEventListener('click', async () => {
      const pat = rxPattern ? rxPattern.value : '';
      if (!pat.trim()) { toast('Nothing to share yet'); return; }
      const tx = rxText ? rxText.value : '';
      const params = { pattern: pat, flags: readFlags() };
      if (tx && tx.length <= 2000) params.text = tx;
      writeHashParams(params);
      await copyShareLink();
    });
  }

  // Deep-link restore: #pattern=..&flags=..&text=.. (auto-tests)
  try {
    const hp = readHashParams();
    let touched = false;
    if (typeof hp.pattern === 'string' && hp.pattern) {
      rxPattern.value = hp.pattern.slice(0, RX_MAX_PATTERN);
      touched = true;
    }
    if (typeof hp.flags === 'string') {
      const fl = sanitizeFlags(hp.flags);
      for (const f of RX_FLAGS) {
        if (flagEls[f]) flagEls[f].checked = fl.includes(f);
      }
      touched = true;
    }
    if (typeof hp.text === 'string' && hp.text) {
      rxText.value = hp.text.slice(0, RX_MAX_TEXT);
      touched = true;
    }
    if (touched) runRegex(true);
  } catch {
    // Ignore malformed deep links
  }
}
