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
 * NaaB Tools — Password Generator Tool Module
 * Cryptographically secure generation (CSPRNG + rejection sampling),
 * guaranteed per-set coverage, unbiased Fisher-Yates shuffle, Shannon entropy.
 * Generates ONLY on explicit button click (no auto-generate on load/typing).
 */

import { $, toast, copyText, focusResult } from '../core/utils.js';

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
  const pwCopyBtn = $('pwCopy');
  const pwEntropyFill = $('pwEntropyFill');
  const pwEntropyLabel = $('pwEntropyLabel');
  const pwEntropyBits = $('pwEntropyBits');

  function syncPwCopy() {
    const hasPassword = !!pwOut && !pwOut.classList.contains('empty') && !!pwOut.textContent.trim();
    if (!hasPassword && pwOut) pwOut.classList.remove('masked');
    if (pwCopyBtn) pwCopyBtn.disabled = !hasPassword;
    const maskBtn = $('pwMask');
    if (maskBtn) {
      maskBtn.disabled = !hasPassword;
      if (!hasPassword) {
        maskBtn.textContent = 'Hide';
        maskBtn.setAttribute('aria-pressed', 'false');
      }
    }
  }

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

  // skipFocus=true keeps programmatic runs from stealing focus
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
      syncPwCopy();
      resetEntropy();
      return;
    }

    if (len < sets.length) {
      pwOut.textContent = `Length ${len} is shorter than the ${sets.length} selected character sets — increase length to at least ${sets.length} so every set can appear.`;
      pwOut.classList.add('empty');
      syncPwCopy();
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

    syncPwCopy();
    // The generated password never leaves the page except via Copy.
    if (!skipFocus) focusResult(pwOut);
    } catch (e) {
      const msg = (e && e.message) ? e.message : 'Generation failed — secure random is unavailable in this browser.';
      if (pwOut) { pwOut.textContent = msg; pwOut.classList.add('empty'); }
      syncPwCopy();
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

  // Shoulder-surfing guard: mask/unmask the generated password (blur only —
  // copy/download still work from the underlying text).
  try {
    const copyBtn = $('pwCopy');
    if (copyBtn && pwOut && !document.getElementById('pwMask')) {
      const maskBtn = document.createElement('button');
      maskBtn.type = 'button';
      maskBtn.className = 'btn ghost';
      maskBtn.id = 'pwMask';
      maskBtn.setAttribute('aria-pressed', 'false');
      maskBtn.textContent = 'Hide';
      maskBtn.addEventListener('click', () => {
        const masked = pwOut.classList.toggle('masked');
        maskBtn.textContent = masked ? 'Show' : 'Hide';
        maskBtn.setAttribute('aria-pressed', String(masked));
      });
      copyBtn.insertAdjacentElement('afterend', maskBtn);
    }
  } catch { /* mask toggle is progressive enhancement */ }
  syncPwCopy();
}
