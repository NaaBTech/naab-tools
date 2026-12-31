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
 * NaaB Tools — Subnet & CIDR Calculator Tool Module
 * IPv4 network math, RFC classification, and optional subdivision preview.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, renderTableSafe } from '../core/utils.js';

export function ip2num(ip) {
  if (typeof ip !== 'string') throw new Error('Invalid IPv4 address');
  const parts = ip.trim().split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d+$/.test(p) && +p >= 0 && +p <= 255 && !(p.length > 1 && p.startsWith('0')))) {
    throw new Error('Invalid IPv4 address');
  }
  return parts.reduce((acc, oct) => ((acc << 8) | parseInt(oct, 10)) >>> 0, 0);
}

export function num2ip(num) {
  if (!Number.isFinite(num) || num < 0 || num > 0xFFFFFFFF || !Number.isInteger(num)) {
    throw new Error('Number out of IPv4 range (0 – 4294967295)');
  }
  const n = num >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function cidrMask(p) {
  if (!Number.isInteger(p) || p < 0 || p > 32) throw new Error('Invalid prefix length (0-32)');
  return p === 0 ? 0 : (~0 << (32 - p)) >>> 0;
}

// Private-network classifier (RFC-1918/loopback/link-local/CGNAT/TEST-NET/reserved).
// Returns true for RFC-1918/loopback/link-local/CGNAT/TEST-NET/reserved targets.
export function isPrivateCidrTarget(addr) {
  const s = String(addr || '').trim();
  if (!s) return false;
  try {
    const n = ip2num(s);
    const o0 = (n >>> 24) & 255, o1 = (n >>> 16) & 255, o2 = (n >>> 8) & 255;
    if (o0 === 10 || o0 === 127 || (o0 === 172 && o1 >= 16 && o1 <= 31) || (o0 === 192 && o1 === 168)) return true;
    if (o0 === 169 && o1 === 254) return true; // link-local
    if (o0 >= 224 && o0 <= 239) return true; // multicast 224/4 (matches isPrivateIpTarget)
    if (o0 === 0 || o0 >= 240) return true; // reserved
    if (o0 === 100 && o1 >= 64 && o1 <= 127) return true; // CGNAT
    // TEST-NET documentation (RFC 5737 /24s) + benchmarking 198.18/15
    // (RFC 2544) + IETF special (192.0.0.0/24) and 6to4 relay (192.88.99.0/24).
    // Precise ranges only, so public 198.x/203.x addresses are never
    // misclassified (the display classifier likewise labels only the /24s
    // as documentation space).
    if ((o0 === 192 && o1 === 0 && (o2 === 0 || o2 === 2)) ||
        (o0 === 198 && ((o1 === 51 && o2 === 100) || o1 === 18 || o1 === 19)) ||
        (o0 === 203 && o1 === 0 && o2 === 113) ||
        (o0 === 192 && o1 === 88 && o2 === 99)) return true;
    if (s === '0.0.0.0' || s === '255.255.255.255') return true;
    return false;
  } catch { return false; }
}

export function initCidrTool() {
  const cidrCalcBtn = $('cidrCalc');
  if (!cidrCalcBtn) return;

  // Snapshot of the inputs the displayed report was calculated from; any
  // later edit marks it stale (note + Copy disabled) until recalculated,
  // so the old block's report is never copied as the new block's.
  let cidrLastSnapshot = null;
  let cidrStale = false;
  let cidrStaleEl = $('cidrStale');
  if (!cidrStaleEl && $('cidrResults')) {
    cidrStaleEl = document.createElement('div');
    cidrStaleEl.id = 'cidrStale';
    cidrStaleEl.className = 'stale-note is-hidden';
    cidrStaleEl.setAttribute('role', 'status');
    cidrStaleEl.textContent = 'The CIDR block or split prefix changed since this report was calculated — calculate again before using or copying it.';
    $('cidrResults').insertAdjacentElement('beforebegin', cidrStaleEl);
  }
  function setCidrStale(stale) {
    cidrStale = !!stale;
    if (cidrStaleEl) cidrStaleEl.classList.toggle('is-hidden', !cidrStale);
    for (const id of ['cidrResults', 'cidrSubnets']) {
      const el = $(id);
      if (el) el.classList.toggle('is-stale', cidrStale);
    }
    const b = $('cidrCopy');
    if (b) b.disabled = cidrStale;
  }
  function syncCidrStale() {
    if (!cidrLastSnapshot) { setCidrStale(false); return; }
    const cur = { input: ($('cidrInput')?.value || '').trim(), split: ($('cidrSplit')?.value || '').trim() };
    const res = $('cidrResults');
    const changed = cur.input !== cidrLastSnapshot.input || cur.split !== cidrLastSnapshot.split;
    setCidrStale(changed && !!res && !!res.querySelector('table'));
  }

  function renderCidrTable(rows) {
    const el = $('cidrResults');
    if (!el) return;
    clearChildren(el);
    el.appendChild(renderTableSafe(rows));
  }

  function renderSubdivisions(netNum, basePrefix, targetPrefix) {
    const out = $('cidrSubnets');
    if (!out) return;
    clearChildren(out);

    const diff = targetPrefix - basePrefix;
    // Guard before Math.pow: /0 -> /32 would claim 4B subnets (DoS-ish UI).
    if (diff > 16) {
      const bdg = makeBadge('err', 'Split too large');
      out.appendChild(bdg);
      out.appendChild(document.createTextNode(` Splitting /${basePrefix} to /${targetPrefix} would create ${(2 ** diff).toLocaleString('en-US')} subnets — choose a narrower range.`));
      return;
    }
    const count = Math.pow(2, diff);
    const blockSize = Math.pow(2, 32 - targetPrefix);
    const maxShow = 256;
    const showCount = Math.min(count, maxShow);

    const desc = document.createElement('div');
    desc.className = 'results-meta';
    desc.textContent = `${count.toLocaleString('en-US')} subnets of /${targetPrefix} · ${blockSize.toLocaleString('en-US')} addresses each${count > maxShow ? ` — showing first ${maxShow}` : ''}:`;
    out.appendChild(desc);

    const table = document.createElement('table');
    table.className = 'results subdiv-table';
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    ['#', 'Subnet', 'Usable range', 'Broadcast'].forEach((h) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = h;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (let i = 0; i < showCount; i++) {
      const sNet = (netNum + i * blockSize) >>> 0;
      const sBcast = (sNet + blockSize - 1) >>> 0;
      let sFirst, sLast;
      if (targetPrefix >= 32) { sFirst = sNet; sLast = sNet; }
      else if (targetPrefix === 31) { sFirst = sNet; sLast = sBcast; }
      else { sFirst = (sNet + 1) >>> 0; sLast = (sBcast - 1) >>> 0; }

      const tr = document.createElement('tr');
      const cells = [
        String(i + 1),
        `${num2ip(sNet)}/${targetPrefix}`,
        targetPrefix === 32 ? num2ip(sFirst) : `${num2ip(sFirst)} — ${num2ip(sLast)}`,
        targetPrefix >= 31 ? '—' : num2ip(sBcast)
      ];
      cells.forEach((c, idx) => {
        const td = document.createElement('td');
        td.textContent = c;
        if (idx === 1) td.className = 'subdiv-net';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    out.appendChild(table);
  }

  // skipFocus=true keeps programmatic runs from stealing focus
  function calculate(skipFocus = false) {
    const inputEl = $('cidrInput');
    const status = $('cidrStatus');
    if (!inputEl || !status) return;
    const raw = inputEl.value.trim();
    clearChildren(status);

    // Length guard: unbounded pastes would scan synchronously (other tools cap at MBs).
    if (raw.length > 2000) {
      resetCidrView();
      status.appendChild(makeBadge('err', 'Input too long'));
      status.appendChild(document.createTextNode(' CIDR input is limited to 2,000 characters.'));
      return;
    }

    // Strict: exactly one '/', numeric prefix only (rejects "24foo", "1/2/3", spaces)
    const slashCount = (raw.match(/\//g) || []).length;
    const [ipStrRaw, pStrRaw] = raw.split('/');
    const ipStr = (ipStrRaw || '').trim();
    const pStr = (pStrRaw || '').trim();
    if (!ipStr || pStrRaw === undefined || pStr === '' || slashCount !== 1) {
      resetCidrView();
      status.appendChild(makeBadge('warn', 'Use CIDR notation'));
      status.appendChild(document.createTextNode(' e.g. 192.168.1.0/24'));
      return;
    }

    if (!/^\d+$/.test(pStr)) {
      resetCidrView();
      status.appendChild(makeBadge('err', 'Invalid CIDR'));
      status.appendChild(document.createTextNode(' Prefix must be a number 0-32 (e.g. /24, not /24foo).'));
      return;
    }
    const p = parseInt(pStr, 10);
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ipStr) ||
        !ipStr.split('.').every((n) => +n >= 0 && +n <= 255 && !/^0\d/.test(n)) ||
        isNaN(p) || p < 0 || p > 32) {
      resetCidrView();
      status.appendChild(makeBadge('err', 'Invalid CIDR'));
      status.appendChild(document.createTextNode(' Use standard IPv4 notation like 192.168.1.0/24 (IPv6 is out of scope for this calculator).'));
      return;
    }

    let ipNum;
    try {
      ipNum = ip2num(ipStr);
    } catch {
      resetCidrView();
      status.appendChild(makeBadge('err', 'Invalid CIDR'));
      status.appendChild(document.createTextNode(' Use standard IPv4 notation like 192.168.1.0/24 (IPv6 is out of scope for this calculator).'));
      return;
    }
    const mask = cidrMask(p);
    const wildcard = ~mask >>> 0;
    const net = (ipNum & mask) >>> 0;
    const bcast = (net | wildcard) >>> 0;
    const totalHosts = p === 32 ? 1 : Math.pow(2, 32 - p);
    const usableHosts = p >= 31 ? (p === 31 ? 2 : 1) : Math.max(0, totalHosts - 2);
    const firstHost = p >= 31 ? net : (net + 1) >>> 0;
    const lastHost = p >= 31 ? bcast : (bcast - 1) >>> 0;

    let ipClass = 'Unknown';
    // Classify by the user-supplied address (not the masked network) so
    // e.g. 127.0.0.1/1 or 192.168.1.1/0 is not mislabeled "Reserved" just
    // because the network is 0.0.0.0 (same rule as ipType below).
    const firstOctet = (ipNum >>> 24) & 255;
    if (firstOctet === 0) ipClass = 'Reserved (0.0.0.0/8)';
    else if (firstOctet >= 1 && firstOctet <= 126) ipClass = 'Class A';
    else if (firstOctet === 127) ipClass = 'Loopback';
    else if (firstOctet >= 128 && firstOctet <= 191) ipClass = 'Class B';
    else if (firstOctet >= 192 && firstOctet <= 223) ipClass = 'Class C';
    else if (firstOctet >= 224 && firstOctet <= 239) ipClass = 'Class D (Multicast)';
    else if (firstOctet >= 240 && firstOctet <= 255) ipClass = 'Class E (Experimental)';

    let ipType = 'Public Internet';
    // Classify by the user-supplied address (not the masked network) so
    // e.g. 200.0.0.1/0 is not mislabeled "This network" just because net is 0.0.0.0.
    const a = (ipNum >>> 24) & 255;
    const b = (ipNum >>> 16) & 255;
    const c = (ipNum >>> 8) & 255;

    if (a === 0) ipType = 'This network (RFC 1122 - 0.0.0.0/8)';
    else if (a === 10) ipType = 'Private (RFC 1918 - 10.0.0.0/8)';
    else if (a === 172 && b >= 16 && b <= 31) ipType = 'Private (RFC 1918 - 172.16.0.0/12)';
    else if (a === 192 && b === 168) ipType = 'Private (RFC 1918 - 192.168.0.0/16)';
    else if (a === 127) ipType = 'Loopback (RFC 1122 - 127.0.0.0/8)';
    else if (a === 169 && b === 254) ipType = 'Link-Local (RFC 3927 - 169.254.0.0/16)';
    else if (a === 100 && b >= 64 && b <= 127) ipType = 'Carrier-Grade NAT (RFC 6598 - 100.64.0.0/10)';
    else if (a === 192 && b === 0 && c === 2) ipType = 'Documentation TEST-NET-1 (RFC 5737)';
    else if (a === 198 && b === 51 && c === 100) ipType = 'Documentation TEST-NET-2 (RFC 5737)';
    else if (a === 203 && b === 0 && c === 113) ipType = 'Documentation TEST-NET-3 (RFC 5737)';
    else if (a === 192 && b === 0 && c === 0) ipType = 'IETF Protocol Assignments (RFC 5736 - 192.0.0.0/24)';
    else if (a === 192 && b === 88 && c === 99) ipType = '6to4 Relay Anycast, deprecated (RFC 7526 - 192.88.99.0/24)';
    else if (a === 198 && b >= 18 && b <= 19) ipType = 'Benchmarking (RFC 2544 - 198.18.0.0/15)';
    else if (a >= 224 && a <= 239) ipType = 'Multicast (RFC 5771 - 224.0.0.0/4)';
    else if (a >= 240) ipType = 'Reserved / Future Use (RFC 1112)';

    const rows = [
      ['CIDR Block', `${num2ip(net)}/${p}`],
      ['IP Address', ipStr],
      ['Network Address', num2ip(net)],
      ['Broadcast Address', p >= 31 ? '— (point-to-point / host route)' : num2ip(bcast)],
      ['Subnet Mask', num2ip(mask)],
      ['Wildcard Mask', num2ip(wildcard)],
      ['Usable Host Range', usableHosts > 0 ? (p === 32 ? num2ip(firstHost) : `${num2ip(firstHost)} — ${num2ip(lastHost)}`) : '—'],
      ['Total Addresses', totalHosts.toLocaleString('en-US')],
      ['Usable Hosts', usableHosts.toLocaleString('en-US')],
      ['IP Class / Type', `${ipClass} · ${ipType}`],
      ['Binary Subnet Mask', mask.toString(2).padStart(32, '0').match(/.{8}/g).join('.')]
    ];

    renderCidrTable(rows);
    cidrLastSnapshot = { input: raw, split: ($('cidrSplit') && $('cidrSplit').value.trim()) || '' };
    setCidrStale(false);
    if ($('cidrCopy')) $('cidrCopy').style.display = 'inline-flex';
    status.appendChild(makeBadge('ok', 'Calculated'));
    status.appendChild(document.createTextNode(` ${num2ip(net)}/${p} · ${usableHosts.toLocaleString('en-US')} usable hosts`));
    if (!skipFocus) focusResult($('cidrResults'));

    // Optional subdivision preview (e.g. "26" or "/26").
    const splitRaw = ($('cidrSplit') && $('cidrSplit').value.trim()) || '';

    // Split validation rejects bad input before rendering subdivisions.
    const subOut = $('cidrSubnets');
    if (subOut) clearChildren(subOut);
    let splitValid = '';
    if (splitRaw) {
      // Strict like the main input: digits (and one optional leading "/")
      // only — parseInt would silently accept "26foo" or "26.5" as 26.
      if (!/^\/?\d+$/.test(splitRaw)) {
        const bdg = makeBadge('err', 'Invalid split prefix');
        subOut.appendChild(bdg);
        subOut.appendChild(document.createTextNode(' Use digits only, e.g. 26 or /26.'));
        return;
      }
      const targetP = parseInt(splitRaw.replace(/^\//, ''), 10);
      if (!Number.isFinite(targetP) || targetP < p || targetP > 32) {
        const bdg = makeBadge('err', 'Invalid split prefix');
        subOut.appendChild(bdg);
        subOut.appendChild(document.createTextNode(` Split prefix must be between /${p} and /32.`));
        return;
      }
      if (targetP === p) {
        const m = document.createElement('div');
        m.className = 'field-hint';
        m.textContent = 'Split prefix equals the network prefix — the network is already a single subnet.';
        subOut.appendChild(m);
        return;
      }
      splitValid = splitRaw;
    }
    if (splitValid) {
      const targetP = parseInt(splitValid.replace(/^\//, ''), 10);
      renderSubdivisions(net, p, targetP);
    }
  }

  cidrCalcBtn.addEventListener('click', () => calculate());

  function showCidrHint() {
    const el = $('cidrResults');
    if (!el) return;
    clearChildren(el);
    const hint = document.createElement('div');
    hint.className = 'field-hint';
    hint.textContent = 'Enter a CIDR block above and click Calculate Subnet — results appear here.';
    el.appendChild(hint);
  }

  // A failed calculation must not leave the previous success on screen:
  // stale tables + visible Copy buttons would export the old block's data
  // next to the new input's error badge.
  function resetCidrView() {
    cidrLastSnapshot = null;
    setCidrStale(false);
    showCidrHint();
    clearChildren($('cidrSubnets'));
    const b = $('cidrCopy');
    if (b) b.style.display = 'none';
  }

  if ($('cidrClear')) {
    $('cidrClear').addEventListener('click', () => {
      const inEl = $('cidrInput');
      if (!inEl) return;
      cidrLastSnapshot = null;
      setCidrStale(false);
      inEl.value = '192.168.1.0/24';
      if ($('cidrSplit')) $('cidrSplit').value = '';
      showCidrHint();
      clearChildren($('cidrSubnets'));
      clearChildren($('cidrStatus'));
      if ($('cidrCopy')) $('cidrCopy').style.display = 'none';
      inEl.focus();
    });
  }

  if ($('cidrCopy')) {
    $('cidrCopy').addEventListener('click', async () => {
      const resEl = $('cidrResults');
      // Only copy real, current results — never the hint text or a stale report
      if (cidrStale || !resEl || !resEl.querySelector('table')) {
        toast('Nothing to copy — click Calculate first');
        return;
      }
      const subEl = $('cidrSubnets');
      const subText = subEl && subEl.querySelector('table') ? (subEl.innerText || '') : '';
      const text = ((resEl.innerText || '') + (subText ? '\n' + subText : '')).trim();
      if (!text) {
        toast('Nothing to copy — click Calculate first');
        return;
      }
      toast(await copyText(text) ? 'CIDR report copied!' : 'Copy failed');
    });
  }

  const cidrInputEl = $('cidrInput');
  if (cidrInputEl) {
    cidrInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        calculate();
      }
    });
  }
  if ($('cidrSplit')) {
    $('cidrSplit').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        calculate();
      }
    });
  }

  for (const id of ['cidrInput', 'cidrSplit']) {
    const el = $(id);
    if (el) el.addEventListener('input', syncCidrStale);
  }

  // NOTE: no auto-calculate on load — results appear only after the user
  // clicks Calculate.
  showCidrHint();
}
