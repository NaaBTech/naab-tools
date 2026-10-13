/**
 * NaaB Tools — Password Generator Tool Module
 * Cryptographically secure generation (CSPRNG + rejection sampling),
 * guaranteed per-set coverage, unbiased Fisher-Yates shuffle, Shannon entropy.
 * Generates ONLY on explicit button click (no auto-generate on load/typing).
 */

import { $, toast, copyText, focusResult } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink } from '../core/deeplink.js';

export function initPwgenTool() {
  const pwGenBtn = $('pwGenerate');
  if (!pwGenBtn) return;

  const pwLen = $('pwLength');
  const pwLenVal = $('pwLenVal');
  const pwUpper = $('pwUpper');
  const pwLower = $('pwLower');
  const pwNums = $('pwNumbers');
  const pwSyms = $('pwSymbols');
  const pwSim = $('pwExcludeSimilar');
  const pwOut = $('pwOutput');
  const pwEntropyFill = $('pwEntropyFill');
  const pwEntropyLabel = $('pwEntropyLabel');
  const pwEntropyBits = $('pwEntropyBits');

  const CHARS_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const CHARS_LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const CHARS_NUMS = '0123456789';
  const CHARS_SYMS = '!@#$%^&*()_+-=[]{}|;:,.<>?/~`';
  const SIMILAR_CHARS = 'iIlL1oO0';

  // Length slider only updates the numeric label — never auto-generates.
  if (pwLen && pwLenVal) {
    pwLen.addEventListener('input', () => {
      pwLenVal.textContent = pwLen.value;
    });
  }

  function secureRandomInt(max) {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Secure random generation is unavailable — use HTTPS or localhost (secure context).');
    }
    if (!Number.isInteger(max) || max <= 0) throw new Error('Generation failed — secure random is unavailable in this browser.');
    if (max <= 256) {
      const range = 256 - (256 % max);
      // Batch random bytes (up to 256 at once) instead of one syscall per char
      if (!secureRandomInt._buf || secureRandomInt._pos >= secureRandomInt._buf.length) {
        secureRandomInt._buf = new Uint8Array(256);
        crypto.getRandomValues(secureRandomInt._buf);
        secureRandomInt._pos = 0;
      }
      let v;
      do {
        if (secureRandomInt._pos >= secureRandomInt._buf.length) {
          crypto.getRandomValues(secureRandomInt._buf);
          secureRandomInt._pos = 0;
        }
        v = secureRandomInt._buf[secureRandomInt._pos++];
      } while (v >= range);
      return v % max;
    }
    const range32 = 4294967296 - (4294967296 % max);
    const arr32 = new Uint32Array(1);
    let v32;
    do {
      crypto.getRandomValues(arr32);
      v32 = arr32[0];
    } while (v32 >= range32);
    return v32 % max;
  }

  function cleanSet(s) {
    if (!pwSim || !pwSim.checked) return s;
    return s.split('').filter((c) => !SIMILAR_CHARS.includes(c)).join('');
  }

  function resetEntropy() {
    if (pwEntropyFill) {
      pwEntropyFill.className = 'entropy-fill';
      pwEntropyFill.style.width = '0%';
    }
    if (pwEntropyLabel) {
      pwEntropyLabel.className = 'entropy-label';
      pwEntropyLabel.textContent = '—';
    }
    if (pwEntropyBits) pwEntropyBits.textContent = '';
  }

  // Deep-link: share SETTINGS only — the generated password never enters the URL
  function syncPwHash(len) {
    writeHashParams({
      len,
      upper: pwUpper && pwUpper.checked ? '1' : '0',
      lower: pwLower && pwLower.checked ? '1' : '0',
      nums: pwNums && pwNums.checked ? '1' : '0',
      syms: pwSyms && pwSyms.checked ? '1' : '0',
      similar: pwSim && pwSim.checked ? '1' : '0',
    });
  }

  // skipFocus=true on deep-link auto-run so page load never steals focus
  function generatePassword(skipFocus = false) {
    // Defensive: HTML guarantees these nodes, but never crash if the DOM was edited
    if (!pwOut || !pwLen) {
      toast('Tool failed to initialize — please reload the page.');
      return;
    }
    try {
    let rawLen = String(pwLen.value).trim();
    let len = /^\d+$/.test(rawLen) ? parseInt(rawLen, 10) : 16;
    if (!Number.isFinite(len)) len = 16;
    // Clamp in JS too (DOM can be tampered to 1000000 and freeze the tab)
    len = Math.min(Math.max(len, 4), 256);
    if (pwLen) pwLen.value = String(len);
    if (pwLenVal) pwLenVal.textContent = String(len);

    let pool = '';
    const sets = [];
    if (pwUpper && pwUpper.checked) {
      const s = cleanSet(CHARS_UPPER);
      if (s) { pool += s; sets.push(s); }
    }
    if (pwLower && pwLower.checked) {
      const s = cleanSet(CHARS_LOWER);
      if (s) { pool += s; sets.push(s); }
    }
    if (pwNums && pwNums.checked) {
      const s = cleanSet(CHARS_NUMS);
      if (s) { pool += s; sets.push(s); }
    }
    if (pwSyms && pwSyms.checked) {
      const s = cleanSet(CHARS_SYMS);
      if (s) { pool += s; sets.push(s); }
    }

    if (!pool || sets.length === 0) {
      pwOut.textContent = 'Select at least one character set above, then click Generate Password.';
      pwOut.classList.add('empty');
      resetEntropy();
      return;
    }

    if (len < sets.length) {
      pwOut.textContent = `Length ${len} is shorter than the ${sets.length} selected character sets — increase length to at least ${sets.length} so every set can appear.`;
      pwOut.classList.add('empty');
      resetEntropy();
      toast(`Increase length to at least ${sets.length}`);
      return;
    }

    // 1. Fill from the full pool with unbiased rejection sampling.
    const result = [];
    for (let i = 0; i < len; i++) result.push(pool[secureRandomInt(pool.length)]);

    // 2. Guarantee at least one char from each selected set.
    for (let i = 0; i < sets.length && i < len; i++) {
      result[i] = sets[i][secureRandomInt(sets[i].length)];
    }

    // 3. Unbiased Fisher-Yates shuffle (CSPRNG).
    for (let i = result.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      const tmp = result[i];
      result[i] = result[j];
      result[j] = tmp;
    }

    pwOut.textContent = result.join('');
    pwOut.classList.remove('empty');

    // Shannon entropy (theoretical upper bound): H = L * log2(N).
    // Per-set coverage slightly reduces real entropy — label as approximate.
    const entropy = len * Math.log2(pool.length);
    const bits = Math.round(entropy);
    if (pwEntropyBits) pwEntropyBits.textContent = `(≈${bits} bits, theoretical max · pool of ${pool.length} chars)`;

    let cls, label, pct;
    if (entropy < 40) { cls = 'weak'; label = 'Weak'; pct = 25; }
    else if (entropy < 60) { cls = 'fair'; label = 'Fair'; pct = 50; }
    else if (entropy < 80) { cls = 'strong'; label = 'Strong'; pct = 75; }
    else { cls = 'vstrong'; label = 'Very Strong'; pct = 100; }

    if (pwEntropyFill) {
      pwEntropyFill.className = 'entropy-fill ' + cls;
      pwEntropyFill.style.width = pct + '%';
    }
    if (pwEntropyLabel) {
      pwEntropyLabel.className = 'entropy-label ' + cls;
      pwEntropyLabel.textContent = label;
    }

    // NOTE: no automatic URL sync — shared links are explicit via Copy Link
    // (settings only; the generated password never enters the URL).
    if (!skipFocus) focusResult(pwOut);
    } catch (e) {
      const msg = (e && e.message) ? e.message : 'Generation failed — secure random is unavailable in this browser.';
      if (pwOut) { pwOut.textContent = msg; pwOut.classList.add('empty'); }
      resetEntropy();
      toast(msg);
    }
  }

  pwGenBtn.addEventListener('click', () => generatePassword());

  // NOTE: intentionally no listeners on length/checkbox changes and no
  // initial generatePassword() call — output appears only after clicking
  // Generate.

  if ($('pwCopy')) {
    $('pwCopy').addEventListener('click', async () => {
      if (!pwOut) return;
      const v = pwOut.textContent;
      if (!v || pwOut.classList.contains('empty')) {
        toast('Nothing to copy — click Generate Password first');
        return;
      }
      const ok = await copyText(v);
      toast(ok ? 'Password copied!' : 'Copy failed');
    });
  }

  if ($('pwLink')) {
    $('pwLink').addEventListener('click', async () => {
      if (!pwOut || !pwLen) return;
      if (pwOut.classList.contains('empty')) {
        // Nothing valid yet — generate first (shares settings, never the password).
        // Skip focus: the user clicked a link button, not Generate.
        generatePassword(true);
        if (pwOut.classList.contains('empty')) return; // generatePassword already toasted the reason
      }
      // Explicit share: sync current settings clamped like generatePassword
      // (never the password), then copy
      const raw = String(pwLen.value).trim();
      const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : 16;
      syncPwHash(Math.min(Math.max(Number.isFinite(n) ? n : 16, 4), 256));
      await copyShareLink();
    });
  }

  // Deep-link restore: settings only (#len=..&upper=1...), then generate fresh
  try {
    const hp = readHashParams();
    if (hp.len || hp.upper || hp.lower || hp.nums || hp.syms || hp.similar) {
      const rawLen = String(hp.len || '').trim();
      const n = /^\d+$/.test(rawLen) ? parseInt(rawLen, 10) : NaN;
      if (Number.isFinite(n)) {
        const clamped = Math.min(Math.max(n, 4), 256);
        if (pwLen) pwLen.value = String(clamped);
        if (pwLenVal) pwLenVal.textContent = String(clamped);
      }
      const flags = [['upper', pwUpper], ['lower', pwLower], ['nums', pwNums], ['syms', pwSyms], ['similar', pwSim]];
      for (const [k, el] of flags) {
        if (el && (hp[k] === '1' || hp[k] === '0')) el.checked = hp[k] === '1';
      }
      generatePassword(true);
    }
  } catch {
    // Ignore malformed deep links
  }
}
