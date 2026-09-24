/**
 * NaaB Tools — Subnet & CIDR Calculator Tool Module
 * IPv4 network math, RFC classification, and optional subdivision preview.
 */

import { $, toast, copyText, clearChildren, makeBadge, renderTableSafe } from '../core/utils.js';

export function initCidrTool() {
  const cidrCalcBtn = $('cidrCalc');
  if (!cidrCalcBtn) return;

  function ip2num(ip) {
    return ip.split('.').reduce((acc, oct) => ((acc << 8) | parseInt(oct, 10)) >>> 0, 0);
  }

  function num2ip(num) {
    return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join('.');
  }

  function cidrMask(p) {
    return p === 0 ? 0 : (~0 << (32 - p)) >>> 0;
  }

  function renderCidrTable(rows) {
    const el = $('cidrResults');
    clearChildren(el);
    el.appendChild(renderTableSafe(rows));
  }

  function renderSubdivisions(netNum, basePrefix, targetPrefix) {
    const out = $('cidrSubnets');
    clearChildren(out);
    if (!out) return;

    const count = Math.pow(2, targetPrefix - basePrefix);
    const blockSize = Math.pow(2, 32 - targetPrefix);
    const maxShow = 256;
    const showCount = Math.min(count, maxShow);

    const desc = document.createElement('div');
    desc.className = 'field-hint';
    desc.textContent = `${count.toLocaleString('en-US')} subnets of /${targetPrefix} · ${blockSize.toLocaleString('en-US')} addresses each${count > maxShow ? ` — showing first ${maxShow}` : ''}:`;
    out.appendChild(desc);

    const table = document.createElement('table');
    table.className = 'results subdiv-table';
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    ['#', 'Subnet', 'Usable range', 'Broadcast'].forEach((h) => {
      const th = document.createElement('th');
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
        if (idx === 1) td.style.fontWeight = '700';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    out.appendChild(table);
  }

  function calculate() {
    const raw = $('cidrInput').value.trim();
    const [ipStr, pStr] = raw.split('/');
    const status = $('cidrStatus');
    clearChildren(status);

    if (!ipStr || pStr === undefined || pStr === '') {
      status.appendChild(makeBadge('warn', 'Use CIDR notation'));
      status.appendChild(document.createTextNode(' e.g. 192.168.1.0/24'));
      return;
    }

    const p = parseInt(pStr, 10);
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ipStr) ||
        !ipStr.split('.').every((n) => +n >= 0 && +n <= 255 && !/^0\d/.test(n)) ||
        isNaN(p) || p < 0 || p > 32) {
      status.appendChild(makeBadge('err', 'Invalid CIDR'));
      status.appendChild(document.createTextNode(' Use standard IPv4 notation like 192.168.1.0/24.'));
      return;
    }

    const ipNum = ip2num(ipStr);
    const mask = cidrMask(p);
    const wildcard = ~mask >>> 0;
    const net = (ipNum & mask) >>> 0;
    const bcast = (net | wildcard) >>> 0;
    const totalHosts = p === 32 ? 1 : Math.pow(2, 32 - p);
    const usableHosts = p >= 31 ? (p === 31 ? 2 : 1) : Math.max(0, totalHosts - 2);
    const firstHost = p >= 31 ? net : (net + 1) >>> 0;
    const lastHost = p >= 31 ? bcast : (bcast - 1) >>> 0;

    let ipClass = 'Unknown';
    const firstOctet = (net >>> 24) & 255;
    if (firstOctet >= 1 && firstOctet <= 126) ipClass = 'Class A';
    else if (firstOctet === 127) ipClass = 'Loopback';
    else if (firstOctet >= 128 && firstOctet <= 191) ipClass = 'Class B';
    else if (firstOctet >= 192 && firstOctet <= 223) ipClass = 'Class C';
    else if (firstOctet >= 224 && firstOctet <= 239) ipClass = 'Class D (Multicast)';
    else if (firstOctet >= 240 && firstOctet <= 255) ipClass = 'Class E (Experimental)';

    let ipType = 'Public Internet';
    const a = firstOctet;
    const b = (net >>> 16) & 255;
    const c = (net >>> 8) & 255;

    if (a === 10) ipType = 'Private (RFC 1918 - 10.0.0.0/8)';
    else if (a === 172 && b >= 16 && b <= 31) ipType = 'Private (RFC 1918 - 172.16.0.0/12)';
    else if (a === 192 && b === 168) ipType = 'Private (RFC 1918 - 192.168.0.0/16)';
    else if (a === 127) ipType = 'Loopback (RFC 1122 - 127.0.0.0/8)';
    else if (a === 169 && b === 254) ipType = 'Link-Local (RFC 3927 - 169.254.0.0/16)';
    else if (a === 100 && b >= 64 && b <= 127) ipType = 'Carrier-Grade NAT (RFC 6598 - 100.64.0.0/10)';
    else if (a === 192 && b === 0 && c === 2) ipType = 'Documentation TEST-NET-1 (RFC 5737)';
    else if (a === 198 && b === 51 && c === 100) ipType = 'Documentation TEST-NET-2 (RFC 5737)';
    else if (a === 203 && b === 0 && c === 113) ipType = 'Documentation TEST-NET-3 (RFC 5737)';
    else if (a >= 224 && a <= 239) ipType = 'Multicast (RFC 5771 - 224.0.0.0/4)';
    else if (a >= 240) ipType = 'Reserved / Future Use (RFC 1112)';

    const rows = [
      ['CIDR Block', `${num2ip(net)}/${p}`],
      ['IP Address', ipStr],
      ['Network Address', num2ip(net)],
      ['Broadcast Address', p >= 31 ? '— (point-to-point / host route)' : num2ip(bcast)],
      ['Subnet Mask', num2ip(mask)],
      ['Wildcard Mask', num2ip(wildcard)],
      ['Usable Host Range', usableHosts > 0 ? `${num2ip(firstHost)} — ${num2ip(lastHost)}` : '—'],
      ['Total Addresses', totalHosts.toLocaleString('en-US')],
      ['Usable Hosts', usableHosts.toLocaleString('en-US')],
      ['IP Class / Type', `${ipClass} · ${ipType}`],
      ['Binary Subnet Mask', mask.toString(2).padStart(32, '0').match(/.{8}/g).join('.')]
    ];

    renderCidrTable(rows);
    if ($('cidrCopy')) $('cidrCopy').style.display = '';
    status.appendChild(makeBadge('ok', 'Calculated'));
    status.appendChild(document.createTextNode(` ${num2ip(net)}/${p} · ${usableHosts.toLocaleString('en-US')} usable hosts`));

    // Optional subdivision preview (e.g. "26" or "/26").
    const splitRaw = ($('cidrSplit') && $('cidrSplit').value.trim()) || '';
    const subOut = $('cidrSubnets');
    if (subOut) clearChildren(subOut);
    if (splitRaw) {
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
      renderSubdivisions(net, p, targetP);
    }
  }

  cidrCalcBtn.addEventListener('click', calculate);

  function showCidrHint() {
    const el = $('cidrResults');
    clearChildren(el);
    const hint = document.createElement('div');
    hint.className = 'field-hint';
    hint.style.padding = '4px 2px';
    hint.textContent = 'Enter a CIDR block above and click Calculate Subnet — results appear here.';
    el.appendChild(hint);
  }

  if ($('cidrClear')) {
    $('cidrClear').addEventListener('click', () => {
      $('cidrInput').value = '192.168.1.0/24';
      if ($('cidrSplit')) $('cidrSplit').value = '';
      showCidrHint();
      clearChildren($('cidrSubnets'));
      clearChildren($('cidrStatus'));
      if ($('cidrCopy')) $('cidrCopy').style.display = 'none';
      $('cidrInput').focus();
    });
  }

  if ($('cidrCopy')) {
    $('cidrCopy').addEventListener('click', async () => {
      const text = (($('cidrResults').innerText || '') + '\n' + (($('cidrSubnets') && $('cidrSubnets').innerText) || '')).trim();
      if (!text) {
        toast('Nothing to copy — click Calculate first');
        return;
      }
      toast(await copyText(text) ? 'CIDR report copied!' : 'Copy failed');
    });
  }

  $('cidrInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      calculate();
    }
  });
  if ($('cidrSplit')) {
    $('cidrSplit').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        calculate();
      }
    });
  }

  // NOTE: intentionally no auto-calculate on load — results appear only
  // after the user clicks Calculate (consistent with pwgen/uuid/revshell).
}
