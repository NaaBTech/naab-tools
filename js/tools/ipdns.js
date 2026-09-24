/**
 * NaaB Tools — IP & DNS Lookup Tool Module
 * Multi-provider DoH DNS resolution and IP geolocation with resilient fallbacks.
 */

import { $, toast, copyText, clearChildren, makeBadge, makeSpinner, renderTableSafe, isIPv4, isIPv6, isDomain } from '../core/utils.js';

export function initIpdnsTool() {
  const lookupBtn = $('lookupBtn');
  if (!lookupBtn) return;

  function setStatusEl(el, ...nodes) {
    clearChildren(el);
    for (const n of nodes) {
      if (n) el.appendChild(n);
    }
  }

  function setStatusSpinner(text) {
    setStatusEl($('lookupStatus'), makeSpinner(text));
  }

  function setStatusBadge(cls, badgeText, suffix) {
    const b = makeBadge(cls, badgeText);
    if (suffix) {
      setStatusEl($('lookupStatus'), b, document.createTextNode(' ' + suffix));
    } else {
      setStatusEl($('lookupStatus'), b);
    }
  }

  function setStatusEmpty(badgeText, hint) {
    const b = makeBadge('warn', badgeText);
    setStatusEl($('lookupStatus'), b, document.createTextNode(' ' + hint));
  }

  function renderLookupResults(rows) {
    const el = $('lookupResults');
    clearChildren(el);
    el.appendChild(renderTableSafe(rows));
  }

  async function fetchWithFallback(urls, options = {}, timeoutMs = 6000) {
    for (const url of urls) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetch(url, { ...options, signal: ctrl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.json();
        } finally {
          clearTimeout(timer);
        }
      } catch {
        continue;
      }
    }
    throw new Error('All service endpoints failed to respond');
  }

  async function lookupIp(ip) {
    const myIp = $('lookupMyIp');
    lookupBtn.disabled = true;
    if (myIp) myIp.disabled = true;
    setStatusSpinner('Looking up IP ' + ip + '...');

    const urls = [
      `https://ipwho.is/${encodeURIComponent(ip)}`,
      `https://freeipapi.com/api/json/${encodeURIComponent(ip)}`,
      `https://api.ipquery.io/${encodeURIComponent(ip)}`
    ];

    try {
      const data = await fetchWithFallback(urls);
      const loc = data.location || {};
      const conn = data.connection || data.isp || {};
      const tz = typeof data.timezone === 'object' && data.timezone ? (data.timezone.id || '—') : (data.timeZone || loc.timezone || data.timezone || '—');
      const ipVal = data.ip || data.ipAddress || data.query || ip;
      const countryCode = data.country_code || data.countryCode || loc.country_code;
      const countryName = data.country || data.countryName || loc.country || '—';
      const countryVal = countryCode ? `${countryName} (${countryCode})` : countryName;
      const regionVal = data.region || data.regionName || loc.state || '—';
      const cityVal = data.city || data.cityName || loc.city || '—';
      const zipVal = data.postal || data.zip || data.zipCode || loc.zipcode || '—';
      const latVal = data.latitude != null ? String(data.latitude) : (data.lat != null ? String(data.lat) : (loc.latitude != null ? String(loc.latitude) : '—'));
      const lonVal = data.longitude != null ? String(data.longitude) : (data.lon != null ? String(data.lon) : (loc.longitude != null ? String(loc.longitude) : '—'));
      const ispVal = typeof conn === 'object' ? (conn.isp || conn.org || '—') : (data.isp || '—');
      const orgVal = typeof conn === 'object' ? (conn.org || conn.isp || '—') : (data.org || '—');
      const asnVal = typeof conn === 'object' ? (conn.asn ? String(conn.asn) : '—') : (data.as || data.asn ? String(data.as || data.asn) : '—');

      const rows = [
        ['IP', ipVal],
        ['Country', countryVal],
        ['Region', regionVal],
        ['City', cityVal],
        ['ZIP', zipVal],
        ['Latitude', latVal],
        ['Longitude', lonVal],
        ['Timezone', tz],
        ['ISP', ispVal],
        ['Organization', orgVal],
        ['AS', asnVal]
      ];

      renderLookupResults(rows);
      if ($('lookupCopy')) $('lookupCopy').style.display = '';
      setStatusBadge('ok', 'Done');
    } catch (e) {
      setStatusBadge('err', 'Error', e.message + ' (IP services may be unreachable)');
    } finally {
      lookupBtn.disabled = false;
      if (myIp) myIp.disabled = false;
    }
  }

  async function lookupDomain(domain) {
    const myIp = $('lookupMyIp');
    lookupBtn.disabled = true;
    if (myIp) myIp.disabled = true;
    setStatusSpinner('Resolving DNS for ' + domain + ' in parallel...');

    const types = ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CAA', 'SOA', 'SRV'];
    const t0 = performance.now();

    const queryPromises = types.map(async (t) => {
      const endpoints = [
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${t}`,
        `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=${t}`
      ];
      try {
        const data = await fetchWithFallback(
          endpoints,
          { headers: { 'Accept': 'application/dns-json' } },
          4000
        );
        const answerArr = data && data.Answer ? data.Answer : [];
        const count = answerArr.length;
        const answers = answerArr.map(a => a.data).join(', ') || '—';
        return { type: t, answers, count, success: true };
      } catch {
        return { type: t, answers: '—', count: 0, success: false };
      }
    });

    try {
      const results = await Promise.allSettled(queryPromises);
      let totalRecords = 0;
      let successfulQueries = 0;
      const rows = [];

      results.forEach((res, idx) => {
        if (res.status === 'fulfilled' && res.value.success) {
          const r = res.value;
          successfulQueries++;
          totalRecords += r.count;
          rows.push([r.type, r.answers, r.count]);
        } else {
          rows.push([types[idx], '—', 0]);
        }
      });

      const elapsed = Math.round(performance.now() - t0);
      const el = $('lookupResults');
      clearChildren(el);

      const meta = document.createElement('div');
      meta.className = 'field-hint';
      meta.style.marginBottom = '10px';
      if (successfulQueries > 0) {
        meta.textContent = `Parallel DoH resolution completed in ${elapsed} ms · Total records returned: ${totalRecords}`;
      } else {
        meta.textContent = `DNS lookup completed in ${elapsed} ms (DoH endpoints unreachable or blocked by network/adblocker).`;
      }
      el.appendChild(meta);

      el.appendChild(renderTableSafe(rows));

      if ($('lookupCopy')) $('lookupCopy').style.display = '';
      setStatusBadge(successfulQueries > 0 ? 'ok' : 'warn', successfulQueries > 0 ? 'Done' : 'No Response');
    } catch (e) {
      setStatusBadge('err', 'Error', e.message);
    } finally {
      lookupBtn.disabled = false;
      if (myIp) myIp.disabled = false;
    }
  }

  $('lookupInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      lookupBtn.click();
    }
  });

  lookupBtn.addEventListener('click', () => {
    const v = $('lookupInput').value.trim();
    if (!v) {
      setStatusEmpty('Enter an IP or domain', 'Enter an IP address or domain name above, then click Lookup.');
      return;
    }
    if (isIPv4(v) || isIPv6(v)) lookupIp(v);
    else if (isDomain(v)) lookupDomain(v);
    else setStatusBadge('err', 'Invalid input', 'Not a valid IP address or domain name.');
  });

  if ($('lookupCopy')) {
    $('lookupCopy').addEventListener('click', async () => {
      const text = $('lookupResults').innerText;
      if (!text.trim()) {
        toast('Nothing to copy');
        return;
      }
      toast(await copyText(text) ? 'Copied!' : 'Copy failed');
    });
  }

  if ($('lookupMyIp')) {
    $('lookupMyIp').addEventListener('click', async () => {
      const btn = $('lookupMyIp');
      btn.disabled = true;
      lookupBtn.disabled = true;
      setStatusSpinner('Fetching your public IP...');

      const urls = [
        'https://api.ipify.org?format=json',
        'https://ipwho.is/',
        'https://freeipapi.com/api/json/'
      ];

      try {
        const data = await fetchWithFallback(urls);
        const ip = data.ip || data.ipAddress || data.ip_address || null;
        if (!ip) throw new Error('Could not parse IP address from response');
        $('lookupInput').value = ip;
        await lookupIp(ip);
      } catch (e) {
        setStatusBadge('err', 'Error', 'Could not determine public IP: ' + e.message);
      } finally {
        btn.disabled = false;
        lookupBtn.disabled = false;
      }
    });
  }
}
