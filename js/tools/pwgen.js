/**
 * NaaB Tools — Password Generator Tool Module
 * Cryptographically secure generation (CSPRNG + rejection sampling),
 * guaranteed per-set coverage, unbiased Fisher-Yates shuffle, Shannon entropy.
 * Generates ONLY on explicit button click (no auto-generate on load/typing).
 */

import { $, toast, copyText } from '../core/utils.js';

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
    if (max <= 0) return 0;
    if (max <= 256) {
      const range = 256 - (256 % max);
      const arr = new Uint8Array(1);
      let v;
      do {
        crypto.getRandomValues(arr);
        v = arr[0];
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

  function generatePassword() {
    const len = parseInt(pwLen.value, 10) || 16;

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
      pwOut.textContent = 'Select at least one character set above, then click Generate.';
      pwOut.classList.add('empty');
      resetEntropy();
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

    // Shannon entropy: H = L * log2(N). Green for Strong / Very Strong.
    const entropy = len * Math.log2(pool.length);
    const bits = Math.round(entropy);
    if (pwEntropyBits) pwEntropyBits.textContent = `(${bits} bits of entropy · pool of ${pool.length} chars)`;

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
  }

  pwGenBtn.addEventListener('click', generatePassword);

  // NOTE: intentionally no listeners on length/checkbox changes and no
  // initial generatePassword() call — output appears only after clicking
  // Generate, matching the healthy archive behavior.

  if ($('pwCopy')) {
    $('pwCopy').addEventListener('click', async () => {
      const v = pwOut.textContent;
      if (!v || pwOut.classList.contains('empty')) {
        toast('Nothing to copy — click Generate first');
        return;
      }
      const ok = await copyText(v);
      toast(ok ? 'Password copied!' : 'Copy failed');
    });
  }
}
