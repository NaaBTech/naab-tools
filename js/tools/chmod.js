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
 * NaaB Tools — Chmod Calculator Tool Module
 * Linux file permissions calculator with visual checkboxes, octal (755/644) and
 * symbolic (rwxr-xr-x) bidirectional conversion and terminal command generation.
 */

import { $, toast, copyText } from '../core/utils.js';

/**
 * Normalizes and validates a 1-to-4-digit octal permission string to 4 digits.
 */
function parseOctalDigits(octalStr) {
  const raw = String(octalStr ?? '').trim();
  if (!/^[0-7]{1,4}$/.test(raw)) {
    throw new Error('Invalid octal format: must be 1 to 4 octal digits (0-7)');
  }
  return raw.padStart(4, '0');
}

/**
 * Converts an octal string (3 or 4 digits, e.g. "755" or "0755" or "1777") into a 10-char symbolic string
 * e.g. "-rwxr-xr-x"
 */
export function octalToSymbolic(octalStr) {
  // Pad to 4 digits: special, owner, group, others
  const padded = parseOctalDigits(octalStr);
  const special = parseInt(padded[0], 10);
  const owner = parseInt(padded[1], 10);
  const group = parseInt(padded[2], 10);
  const other = parseInt(padded[3], 10);

  const suid = (special & 4) !== 0;
  const sgid = (special & 2) !== 0;
  const sticky = (special & 1) !== 0;

  function rwx(val, isSpecial, charS, charSNone) {
    const r = (val & 4) ? 'r' : '-';
    const w = (val & 2) ? 'w' : '-';
    let x = (val & 1) ? 'x' : '-';
    if (isSpecial) {
      x = (val & 1) ? charS : charSNone;
    }
    return `${r}${w}${x}`;
  }

  const uStr = rwx(owner, suid, 's', 'S');
  const gStr = rwx(group, sgid, 's', 'S');
  const oStr = rwx(other, sticky, 't', 'T');

  return `-${uStr}${gStr}${oStr}`;
}

/**
 * Converts a symbolic string (e.g. "-rwxr-xr-x" or "rwxr-xr-x") into a 3 or 4-digit octal string
 */
export function symbolicToOctal(symStr) {
  let s = String(symStr || '').trim();
  // ls appends '+' (ACL) or '@' (extended attributes) after the 10-char
  // mode (-rwxr-xr-x+, drwxr-xr-x@). Accept and ignore the marker: the
  // octal mode cannot represent it (the UI notes this when present).
  if (s.length === 11 && (s[10] === '+' || s[10] === '@')) {
    s = s.slice(0, 10);
  }
  if (s.length === 10 && (s[9] === '+' || s[9] === '@')) {
    throw new Error('Invalid symbolic format: a trailing +/@ marker follows the 10-character ls mode (e.g. -rwxr-xr-x+), including the file-type prefix');
  }
  if (s.length === 10) {
    if (!/^[-dlcbpsD]$/.test(s[0])) {
      throw new Error('Invalid file type prefix in symbolic format (expected -, d, l, c, b, p, s, or D)');
    }
    s = s.slice(1);
  }
  if (s.length !== 9) {
    throw new Error('Invalid symbolic format: expected 9 characters (rwxr-xr-x), 10 with a file-type prefix (-rwxr-xr-x), or 11 with a trailing +/@ ACL/xattr marker (-rwxr-xr-x+)');
  }

  const checkR = (ch) => {
    if (ch !== 'r' && ch !== '-') throw new Error(`Invalid symbolic permission character: '${ch}'`);
    return ch === 'r' ? 4 : 0;
  };
  const checkW = (ch) => {
    if (ch !== 'w' && ch !== '-') throw new Error(`Invalid symbolic permission character: '${ch}'`);
    return ch === 'w' ? 2 : 0;
  };

  let special = 0;
  let owner = checkR(s[0]) + checkW(s[1]);
  if (s[2] === 'x') owner += 1;
  else if (s[2] === 's') { owner += 1; special += 4; }
  else if (s[2] === 'S') { special += 4; }
  else if (s[2] !== '-') throw new Error(`Invalid owner execute character: '${s[2]}'`);

  let group = checkR(s[3]) + checkW(s[4]);
  if (s[5] === 'x') group += 1;
  else if (s[5] === 's') { group += 1; special += 2; }
  else if (s[5] === 'S') { special += 2; }
  else if (s[5] !== '-') throw new Error(`Invalid group execute character: '${s[5]}'`);

  let other = checkR(s[6]) + checkW(s[7]);
  if (s[8] === 'x') other += 1;
  else if (s[8] === 't') { other += 1; special += 1; }
  else if (s[8] === 'T') { special += 1; }
  else if (s[8] !== '-') throw new Error(`Invalid other execute character: '${s[8]}'`);

  if (special > 0) {
    return `${special}${owner}${group}${other}`;
  }
  return `${owner}${group}${other}`;
}

/**
 * Converts matrix boolean flags to octal string
 */
export function matrixToOctal(m) {
  let special = 0;
  if (m.suid) special += 4;
  if (m.sgid) special += 2;
  if (m.sticky) special += 1;

  let u = 0;
  if (m.ur) u += 4;
  if (m.uw) u += 2;
  if (m.ux) u += 1;

  let g = 0;
  if (m.gr) g += 4;
  if (m.gw) g += 2;
  if (m.gx) g += 1;

  let o = 0;
  if (m.or) o += 4;
  if (m.ow) o += 2;
  if (m.ox) o += 1;

  if (special > 0) {
    return `${special}${u}${g}${o}`;
  }
  return `${u}${g}${o}`;
}

/**
 * Parses an octal string into matrix flags
 */
export function octalToMatrix(octalStr) {
  const padded = parseOctalDigits(octalStr);

  const special = parseInt(padded[0], 10);
  const u = parseInt(padded[1], 10);
  const g = parseInt(padded[2], 10);
  const o = parseInt(padded[3], 10);

  return {
    suid: (special & 4) !== 0,
    sgid: (special & 2) !== 0,
    sticky: (special & 1) !== 0,
    ur: (u & 4) !== 0,
    uw: (u & 2) !== 0,
    ux: (u & 1) !== 0,
    gr: (g & 4) !== 0,
    gw: (g & 2) !== 0,
    gx: (g & 1) !== 0,
    or: (o & 4) !== 0,
    ow: (o & 2) !== 0,
    ox: (o & 1) !== 0
  };
}

/**
 * Returns plain-English description of the permissions
 */
export function describePermissions(octalStr) {
  const m = octalToMatrix(octalStr);
  const parts = [];

  function desc(r, w, x, label) {
    const caps = [];
    if (r) caps.push('Read');
    if (w) caps.push('Write');
    if (x) caps.push('Execute');
    return `${label}: ${caps.length ? caps.join(', ') : 'No access'}`;
  }

  parts.push(desc(m.ur, m.uw, m.ux, 'Owner'));
  parts.push(desc(m.gr, m.gw, m.gx, 'Group'));
  parts.push(desc(m.or, m.ow, m.ox, 'Others'));

  if (m.suid || m.sgid || m.sticky) {
    const specials = [];
    if (m.suid) specials.push('SetUID');
    if (m.sgid) specials.push('SetGID');
    if (m.sticky) specials.push('Sticky bit');
    parts.push(`Special: ${specials.join(', ')}`);
  }

  return parts.join(' · ');
}

/**
 * Builds the full terminal command
 */
export function buildChmodCommand(octalStr, path = '/var/www/html', isRecursive = false) {
  let p = '/var/www/html';
  let rec = false;
  let verbose = false;

  if (typeof path === 'object' && path !== null) {
    // Absent path key keeps the default; an explicitly EMPTY path produces
    // no command at all (silently substituting /var/www/html when the user
    // cleared the field would target a directory they didn't choose).
    // Paths are NOT trimmed: leading/trailing spaces are legal filename
    // characters, and silently trimming would target a different file.
    p = path.path === undefined ? '/var/www/html' : String(path.path ?? '');
    rec = Boolean(path.recursive);
    verbose = Boolean(path.verbose);
  } else {
    p = String(path ?? '');
    rec = Boolean(isRecursive);
  }
  if (!p) return '';

  const flags = [];
  if (rec) flags.push('-R');
  if (verbose) flags.push('-v');
  const flagStr = flags.length ? `${flags.join(' ')} ` : '';
  // Validate like every other converter in this module: an unchecked octal
  // interpolated raw let '999; rm -rf /' become part of the command line.
  // The user's digit count is preserved ('755' stays '755', not '0755');
  // String() coercion also accepts numeric input instead of throwing on .trim.
  const oct = String(octalStr ?? '').trim() || '755';
  parseOctalDigits(oct);
  const inner = p.length >= 2 ? p.slice(1, -1) : '';
  // Accept pre-quoted paths only when their delimiters cannot break out or expand:
  // single quotes cannot contain `'`, and double quotes must not contain unescaped `"`, `$`, `` ` ``, `!` (interactive-shell history expansion), or trailing `\`.
  const isQuoted = p.length >= 2 && (
    (p.startsWith("'") && p.endsWith("'") && !inner.includes("'")) ||
    (p.startsWith('"') && p.endsWith('"') && !/(^|[^\\])(\\\\)*["$`!]/.test(inner) && !/(^|[^\\])(\\\\)*\\$/.test(inner))
  );
  const needsShellQuote = /[\s"'$`;&|()<>*?\[\]\\#~!{}]/.test(p) || p.startsWith('=');
  // A double-quoted path rejected only for `!` ("/tmp/a!b") is re-quoted
  // with single quotes around the INNER path — single-quoting the whole
  // input would make the double quotes literal filename characters.
  const requoteInner = !isQuoted && p.startsWith('"') && p.endsWith('"') && p.length >= 2 &&
    inner.includes('!') && !/(^|[^\\])(\\\\)*["$`]/.test(inner) && !inner.includes('\\');
  // Single quotes: nothing expands inside them — double quotes still allow
  // $/`/! history expansion.
  const target = requoteInner
    ? `'${inner.replace(/'/g, `'\\''`)}'`
    : ((needsShellQuote && !isQuoted) ? `'${p.replace(/'/g, `'\\''`)}'` : p);
  // A path starting with '-' would be parsed by chmod as its own option
  // (-R recursion, --reference=…) even when shell-quoted — the `--` separator
  // forces operand position. Check the effective (unquoted) path text.
  const effectivePath = (isQuoted || requoteInner) ? inner : p;
  const dashDash = effectivePath.startsWith('-') ? ' --' : '';
  return `chmod ${flagStr}${oct}${dashDash} ${target}`;
}

/**
 * Initializes the Chmod Calculator UI
 */
export function initChmodTool() {
  const octalInput = $('chmodOctal');
  if (!octalInput) return;

  const symbolicInput = $('chmodSymbolic');
  const pathInput = $('chmodPath');
  const recursiveSwitch = $('chmodRecursive');
  const commandOutput = $('chmodCommandOutput');
  const descOutput = $('chmodDesc');
  const copyBtn = $('chmodCopy');
  const errorBox = $('chmodError');
  let currentOctal = '755';
  // False while the octal/symbolic field is cleared or half-typed: the
  // visible command then belongs to the previous mode, so it is marked
  // stale and Copy stays disabled instead of exporting the old command.
  let modeValid = true;

  function setModeStale(stale) {
    modeValid = !stale;
    if (commandOutput) commandOutput.classList.toggle('is-stale', !!stale);
    if (copyBtn) copyBtn.disabled = !!stale || !(commandOutput && commandOutput.textContent);
  }

  function clearFieldErrors() {
    if (octalInput) octalInput.removeAttribute('aria-invalid');
    if (symbolicInput) symbolicInput.removeAttribute('aria-invalid');
    if (copyBtn) copyBtn.disabled = !modeValid || !(commandOutput && commandOutput.textContent);
    if (errorBox) {
      errorBox.textContent = '';
      errorBox.classList.add('is-hidden');
    }
  }

  function showFieldError(inputEl, msg) {
    if (inputEl) inputEl.setAttribute('aria-invalid', 'true');
    setModeStale(true);
    if (errorBox) {
      errorBox.textContent = msg;
      errorBox.classList.remove('is-hidden');
    }
  }

  const checkboxes = {
    ur: $('perm_ur'), uw: $('perm_uw'), ux: $('perm_ux'),
    gr: $('perm_gr'), gw: $('perm_gw'), gx: $('perm_gx'),
    or: $('perm_or'), ow: $('perm_ow'), ox: $('perm_ox'),
    suid: $('perm_suid'), sgid: $('perm_sgid'), sticky: $('perm_sticky')
  };

  function getMatrixFromCheckboxes() {
    return {
      ur: checkboxes.ur ? checkboxes.ur.checked : false,
      uw: checkboxes.uw ? checkboxes.uw.checked : false,
      ux: checkboxes.ux ? checkboxes.ux.checked : false,
      gr: checkboxes.gr ? checkboxes.gr.checked : false,
      gw: checkboxes.gw ? checkboxes.gw.checked : false,
      gx: checkboxes.gx ? checkboxes.gx.checked : false,
      or: checkboxes.or ? checkboxes.or.checked : false,
      ow: checkboxes.ow ? checkboxes.ow.checked : false,
      ox: checkboxes.ox ? checkboxes.ox.checked : false,
      suid: checkboxes.suid ? checkboxes.suid.checked : false,
      sgid: checkboxes.sgid ? checkboxes.sgid.checked : false,
      sticky: checkboxes.sticky ? checkboxes.sticky.checked : false
    };
  }

  function setCheckboxesFromMatrix(m) {
    Object.keys(checkboxes).forEach((key) => {
      if (checkboxes[key] && typeof m[key] === 'boolean') {
        checkboxes[key].checked = m[key];
      }
    });
  }

  function updateAllFromOctal(octalVal, source = 'octal') {
    try {
      const sym = octalToSymbolic(octalVal);
      const m = octalToMatrix(octalVal);
      currentOctal = octalVal.trim();
      modeValid = true;
      if (commandOutput) commandOutput.classList.remove('is-stale');
      clearFieldErrors();
      setCheckboxesFromMatrix(m);
      if (symbolicInput && source !== 'symbolic') symbolicInput.value = sym;
      if (octalInput && source === 'checkbox') octalInput.value = currentOctal;
      if (descOutput) descOutput.textContent = describePermissions(currentOctal);

      const isRec = recursiveSwitch ? recursiveSwitch.checked : false;
      const path = pathInput ? pathInput.value : '';
      const cmd = buildChmodCommand(currentOctal, path, isRec);
      if (commandOutput) commandOutput.textContent = cmd;
      if (copyBtn) copyBtn.disabled = !cmd || !modeValid;
    } catch {
      // Handled by caller validation
    }
  }

  function onCheckboxChange() {
    const m = getMatrixFromCheckboxes();
    const oct = matrixToOctal(m);
    if (octalInput) octalInput.value = oct;
    updateAllFromOctal(oct, 'checkbox');
  }

  Object.values(checkboxes).forEach((cb) => {
    if (cb) cb.addEventListener('change', onCheckboxChange);
  });

  if (octalInput) {
    octalInput.addEventListener('input', () => {
      const val = octalInput.value.trim();
      if (!val) {
        clearFieldErrors();
        setModeStale(true);
        return;
      }
      if (/^[0-7]{1,4}$/.test(val)) {
        updateAllFromOctal(val, 'octal');
      } else {
        showFieldError(octalInput, 'Invalid octal mode: enter 1 to 4 digits between 0 and 7 (e.g. 755 or 4755).');
      }
    });
  }

  if (symbolicInput) {
    symbolicInput.addEventListener('input', () => {
      const raw = symbolicInput.value.trim();
      if (!raw) {
        clearFieldErrors();
        setModeStale(true);
        return;
      }
      if (raw.length < 9) {
        if (!/^[-dlcbpsDrwxsStT]+$/.test(raw)) {
          showFieldError(symbolicInput, 'Invalid character in symbolic notation (expected -, d, l, r, w, x, s, or t).');
        } else {
          clearFieldErrors();
          setModeStale(true);
        }
        return;
      }
      try {
        const oct = symbolicToOctal(raw);
        if (octalInput) octalInput.value = oct;
        updateAllFromOctal(oct, 'symbolic');
        if (raw.length === 11 && (raw[10] === '+' || raw[10] === '@') && descOutput) {
          descOutput.textContent += ` · Note: trailing '${raw[10]}' (${raw[10] === '+' ? 'ACL' : 'extended attributes'}) is not represented in the octal mode.`;
        }
      } catch (err) {
        showFieldError(symbolicInput, err.message || 'Invalid symbolic permission string.');
      }
    });
  }

  if (pathInput) {
    pathInput.addEventListener('input', () => {
      const isRec = recursiveSwitch ? recursiveSwitch.checked : false;
      const cmd = buildChmodCommand(currentOctal, pathInput.value, isRec);
      if (commandOutput) commandOutput.textContent = cmd;
      if (copyBtn) copyBtn.disabled = !cmd || !modeValid;
    });
  }

  if (recursiveSwitch) {
    recursiveSwitch.addEventListener('change', () => {
      const path = pathInput ? pathInput.value : '';
      const cmd = buildChmodCommand(currentOctal, path, recursiveSwitch.checked);
      if (commandOutput) commandOutput.textContent = cmd;
      if (copyBtn) copyBtn.disabled = !cmd || !modeValid;
    });
  }

  // Presets
  document.querySelectorAll('[data-chmod-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-chmod-preset');
      if (val) {
        if (octalInput) octalInput.value = val;
        updateAllFromOctal(val, 'preset');
        toast(`Preset ${val} applied`);
      }
    });
  });

  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      if (!modeValid) { toast('Enter a valid mode first — the shown command is stale'); return; }
      const cmd = commandOutput ? commandOutput.textContent : '';
      if (cmd) {
        const ok = await copyText(cmd);
        toast(ok ? 'Command copied to clipboard' : 'Copy failed');
      }
    });
  }

  // Initial trigger — validate restored values cleanly instead of catching silently
  const initOct = (octalInput.value || '755').trim();
  if (/^[0-7]{1,4}$/.test(initOct)) {
    updateAllFromOctal(initOct, 'init');
  } else {
    showFieldError(octalInput, 'Invalid octal mode: enter 1 to 4 digits between 0 and 7 (e.g. 755 or 4755).');
  }
}
