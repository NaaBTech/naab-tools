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

import { $, toast, copyText, escapeHtml } from '../core/utils.js';

/**
 * Converts an octal string (3 or 4 digits, e.g. "755" or "0755" or "1777") into a 10-char symbolic string
 * e.g. "-rwxr-xr-x"
 */
export function octalToSymbolic(octalStr) {
  let clean = String(octalStr || '').trim().replace(/^0+/, '');
  if (!clean) clean = '0';
  if (!/^[0-7]{1,4}$/.test(clean)) {
    throw new Error('Invalid octal format: must be 1 to 4 octal digits (0-7)');
  }

  // Pad to 4 digits: special, owner, group, others
  const padded = clean.padStart(4, '0');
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
  if (s.length === 10 && s[0] === '-') s = s.slice(1);
  if (s.length !== 9) {
    throw new Error('Invalid symbolic format: expected 9 characters (rwxr-xr-x) or 10 characters (-rwxr-xr-x)');
  }

  let special = 0;
  let owner = 0;
  let group = 0;
  let other = 0;

  // Owner
  if (s[0] === 'r') owner += 4;
  if (s[1] === 'w') owner += 2;
  if (s[2] === 'x') owner += 1;
  else if (s[2] === 's') { owner += 1; special += 4; }
  else if (s[2] === 'S') { special += 4; }

  // Group
  if (s[3] === 'r') group += 4;
  if (s[4] === 'w') group += 2;
  if (s[5] === 'x') group += 1;
  else if (s[5] === 's') { group += 1; special += 2; }
  else if (s[5] === 'S') { special += 2; }

  // Other
  if (s[6] === 'r') other += 4;
  if (s[7] === 'w') other += 2;
  if (s[8] === 'x') other += 1;
  else if (s[8] === 't') { other += 1; special += 1; }
  else if (s[8] === 'T') { special += 1; }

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
  let clean = String(octalStr || '').trim().replace(/^0+/, '');
  if (!clean) clean = '0';
  const padded = clean.padStart(4, '0');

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
    p = (path.path || '').trim() || '/var/www/html';
    rec = Boolean(path.recursive);
    verbose = Boolean(path.verbose);
  } else {
    p = (path || '').trim() || '/var/www/html';
    rec = Boolean(isRecursive);
  }

  const flags = [];
  if (rec) flags.push('-R');
  if (verbose) flags.push('-v');
  const flagStr = flags.length ? `${flags.join(' ')} ` : '';
  const oct = (octalStr || '755').trim();
  return `chmod ${flagStr}${oct} ${p}`;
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

  function updateAllFromOctal(octalVal) {
    try {
      const sym = octalToSymbolic(octalVal);
      const m = octalToMatrix(octalVal);
      setCheckboxesFromMatrix(m);
      if (symbolicInput) symbolicInput.value = sym;
      if (descOutput) descOutput.textContent = describePermissions(octalVal);

      const isRec = recursiveSwitch ? recursiveSwitch.checked : false;
      const path = pathInput ? pathInput.value : '';
      if (commandOutput) commandOutput.textContent = buildChmodCommand(octalVal, path, isRec);
    } catch {
      // Ignored during partial typing
    }
  }

  function onCheckboxChange() {
    const m = getMatrixFromCheckboxes();
    const oct = matrixToOctal(m);
    if (octalInput) octalInput.value = oct;
    updateAllFromOctal(oct);
  }

  Object.values(checkboxes).forEach((cb) => {
    if (cb) cb.addEventListener('change', onCheckboxChange);
  });

  if (octalInput) {
    octalInput.addEventListener('input', () => {
      const val = octalInput.value.trim();
      if (/^[0-7]{1,4}$/.test(val)) {
        updateAllFromOctal(val);
      }
    });
  }

  if (symbolicInput) {
    symbolicInput.addEventListener('input', () => {
      try {
        const oct = symbolicToOctal(symbolicInput.value);
        if (octalInput) octalInput.value = oct;
        updateAllFromOctal(oct);
      } catch {
        // Ignored during partial typing
      }
    });
  }

  if (pathInput) {
    pathInput.addEventListener('input', () => {
      const oct = octalInput ? octalInput.value : '755';
      const isRec = recursiveSwitch ? recursiveSwitch.checked : false;
      if (commandOutput) commandOutput.textContent = buildChmodCommand(oct, pathInput.value, isRec);
    });
  }

  if (recursiveSwitch) {
    recursiveSwitch.addEventListener('change', () => {
      const oct = octalInput ? octalInput.value : '755';
      const path = pathInput ? pathInput.value : '';
      if (commandOutput) commandOutput.textContent = buildChmodCommand(oct, path, recursiveSwitch.checked);
    });
  }

  // Presets
  document.querySelectorAll('[data-chmod-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-chmod-preset');
      if (val) {
        if (octalInput) octalInput.value = val;
        updateAllFromOctal(val);
        toast(`Preset ${val} applied`);
      }
    });
  });

  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      const cmd = commandOutput ? commandOutput.textContent : '';
      if (cmd) {
        copyText(cmd);
        toast('Command copied to clipboard');
      }
    });
  }

  // Initial trigger
  updateAllFromOctal(octalInput.value || '755');
}
