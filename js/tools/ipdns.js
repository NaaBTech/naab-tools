/**
 * NaaB Tools — IP & DNS Lookup Tool Module
 * Multi-provider DoH DNS resolution and IP geolocation with resilient fallbacks.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeSpinner, renderTableSafe, isIPv4, isIPv6, isDomain } from '../core/utils.js';
import { readHashParams, writeHashParams, clearHashParams, copyShareLink } from '../core/deeplink.js';

// Private/reserved targets are never written to the URL hash (RFC 1918 /
// loopback / link-local / CGNAT / TEST-NET / IPv6 special ranges).
// Kept as a pure helper so both the auto hash-sync and the explicit
// Copy Link path enforce the same privacy rule.
export function isPrivateIpTarget(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return false;
  // IPv6 special ranges: loopback ::1, unspecified ::, ULA fc00::/7,
  // link-local fe80::/10, documentation 2001:db8::/32, IPv4-mapped private.
  if (isIPv6(s)) {
    const low = s.toLowerCase();
    if (low === '::1' || low === '::' || low === '::ffff:127.0.0.1') return true;
    if (low.startsWith('fc') || low.startsWith('fd')) return true; // fc00::/7 ULA
    const firstHextet = low.split(':')[0] || '';
    if (/^fe[89ab][0-9a-f]{0,2}$/i.test(firstHextet)) return true; // fe80::/10
    if (low.startsWith('2001:db8:')) return true; // documentation
    // IPv4-mapped/compatible: ::ffff:10.x, ::ffff:192.168.x, etc.
    const m = low.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return isPrivateIpTarget(m[1]);
    // Any other IPv6 containing a private IPv4 tail (e.g. ::10.0.0.1)
    const tail = low.match(/(\d+\.\d+\.\d+\.\d+)$/);
    if (tail && isIPv4(tail[1]) && isPrivateIpTarget(tail[1])) return true;
    return false;
  }
  if (!isIPv4(s)) return false;
  return (
    s.startsWith('10.') || s.startsWith('192.168.') || s.startsWith('127.') ||
    s.startsWith('169.254.') || /^172\.(1[6-9]|2\d|3[01])\./.test(s) || s === '0.0.0.0' ||
    // CGNAT shared space 100.64.0.0/10 (100.64–100.127)
    /^100\.(6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])\./.test(s) ||
    // TEST-NET documentation ranges (RFC 5737) + benchmarking + reserved
    s.startsWith('192.0.2.') || s.startsWith('198.51.100.') || s.startsWith('203.0.113.') ||
    s.startsWith('192.0.0.') || s.startsWith('192.88.99.') || s.startsWith('0.')
  );
}

// DNS response codes (DoH JSON "Status" field, RFC 8484 §4.2.1)
export const DNS_RCODE = Object.freeze({ NOERROR: 0, SERVFAIL: 2, NXDOMAIN: 3 });

// Pure (testable): parse HackerTarget "TYPE : data" fallback text.
export function parseHackertargetDoh(text) {
  const byType = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*:\s*(.+?)\s*$/);
    if (!m) continue;
    const v = m[2].trim();
    if (!v || /^error/i.test(m[1]) || /^error/i.test(v)) continue;
    const t = m[1].toUpperCase();
    (byType[t] = byType[t] || []).push(v);
  }
  return Object.keys(byType).length ? byType : null;
}

// Pure helper (testable): classify aggregate DoH results.
export function summarizeDohResults(rows) {
  const okRows = (Array.isArray(rows) ? rows : []).filter((r) => r && r.success);
  const totalRecords = okRows.reduce((a, r) => a + (Number.isFinite(r.count) ? r.count : 0), 0);
  if (okRows.length === 0) return { outcome: 'noresponse', totalRecords: 0 };
  if (totalRecords > 0) return { outcome: 'done', totalRecords };
  if (okRows.every((r) => r.dnsStatus === DNS_RCODE.NXDOMAIN)) {
    return { outcome: 'nxdomain', totalRecords: 0 };
  }
  if (okRows.every((r) => r.dnsStatus === DNS_RCODE.SERVFAIL)) {
    return { outcome: 'servfail', totalRecords: 0 };
  }
  // Mixed NOERROR-empty + NXDOMAIN/SERVFAIL (e.g. no MX but A exists as NXDOMAIN):
  // not proof of non-existence — report as done with 0 records so the table still shows.
  return { outcome: 'done', totalRecords };
}

export function initIpdnsTool() {
  const lookupBtn = $('lookupBtn');
  if (!lookupBtn) return;

  // Guard against out-of-order responses when the user fires several
  // lookups quickly: only the latest request may touch the DOM.
  let lookupSeq = 0;

  function setStatusEl(el, ...nodes) {
    if (!el) return;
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
    let lastErr = new Error('All service endpoints failed to respond');
    if (typeof AbortController === 'undefined') {
      // Very old browsers: single attempt without timeout support
      for (const url of urls) {
        try {
          const res = await fetch(url, options);
          if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
          return await res.json();
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    }
    for (const url of urls) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetch(url, { ...options, signal: ctrl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
          return await res.json();
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastErr = err && err.name === 'AbortError' ? new Error(`Request timed out after ${timeoutMs}ms (${new URL(url).hostname})`) : err;
        continue;
      }
    }
    throw lastErr;
  }

  // allowFocus=false on deep-link auto-run so page load never steals focus
  async function lookupIp(ip, allowFocus = true) {
    const mySeq = ++lookupSeq;
    const myIp = $('lookupMyIp');
    lookupBtn.disabled = true;
    if (myIp) myIp.disabled = true;
    setStatusSpinner('Looking up IP ' + ip + '...');

    const urls = [
      `https://ipwho.is/${encodeURIComponent(ip)}`,
      `https://freeipapi.com/api/json/${encodeURIComponent(ip)}`,
      `https://api.ipquery.io/${encodeURIComponent(ip)}`
    ];

    // Try providers sequentially: ipwho.is returns HTTP 200 with
    // {success:false} for private/reserved IPs or quota — fall through to
    // the next provider instead of failing the whole lookup.
    async function fetchIpWithFallback() {
      let lastErr = new Error('All IP endpoints failed to respond');
      for (const url of urls) {
        try {
          const data = await fetchWithFallback([url]);
          if (data && data.success === false) {
            lastErr = new Error(data.message || 'Lookup failed for this provider');
            continue;
          }
          // Some providers return HTTP 200 with an error-shaped JSON
          // (no IP field at all) — treat as failure and try the next one.
          if (!data || !(data.ip || data.ipAddress || data.query)) {
            lastErr = new Error('Lookup failed for this provider');
            continue;
          }
          return data;
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr;
    }

    try {
      const data = await fetchIpWithFallback();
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

      if (mySeq !== lookupSeq) return;
      renderLookupResults(rows);
      if ($('lookupCopy')) $('lookupCopy').style.display = 'inline-flex';
      if ($('lookupDownload')) $('lookupDownload').style.display = 'inline-flex';
      if ($('lookupPrint')) $('lookupPrint').style.display = 'inline-flex';
      if ($('lookupLink')) $('lookupLink').style.display = 'inline-flex';
      setStatusBadge('ok', 'Done');
    } catch (e) {
      if (mySeq !== lookupSeq) return;
      setStatusBadge('err', 'Error', e.message + ' (IP services may be unreachable)');
    } finally {
      lookupBtn.disabled = false;
      if (myIp) myIp.disabled = false;
      if (mySeq === lookupSeq && allowFocus) focusResult($('lookupResults'));
    }
  }

  // Race several DoH endpoints in parallel — the first valid JSON wins and
  // the rest are aborted. Far more resilient than sequential fallback when a
  // provider is filtered or slow (worst case is one timeout, not N).
  async function fetchDohRace(urls, timeoutMs = 6000) {
    const options = { headers: { Accept: 'application/dns-json' } };
    if (typeof Promise.any !== 'function' || typeof AbortController === 'undefined') {
      return fetchWithFallback(urls, options, timeoutMs);
    }
    const ctrls = [];
    try {
      const attempts = urls.map((url) => (async () => {
        const ctrl = new AbortController();
        ctrls.push(ctrl);
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetch(url, { ...options, signal: ctrl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.json();
        } finally {
          clearTimeout(timer);
        }
      })());
      return await Promise.any(attempts);
    } finally {
      ctrls.forEach((c) => { try { c.abort(); } catch { /* ignore */ } });
    }
  }

  function dohEndpoints(domain, t) {
    const q = `name=${encodeURIComponent(domain)}&type=${t}`;
    return [
      `https://cloudflare-dns.com/dns-query?${q}`,
      `https://dns.google/resolve?${q}`,
      // Quad9 speaks the same dns-json dialect for common types; kept as
      // third provider. The old https://1.1.1.1 IP-literal endpoint was
      // removed: it fails TLS/SNI + CORS in most browsers and only produced
      // dead requests inside the race.
      `https://dns.quad9.net/dns-query?${q}`,
    ];
  }

  // Last-resort fallback for networks where every DoH provider is filtered:
  // HackerTarget serves a full-zone DNS dump over plain HTTPS text (CORS
  // enabled). Free quota is limited (~50/day), so it runs ONLY after all
  // DoH queries failed — never raced on every lookup.
  async function tryHackertargetFallback(domain) {
    const url = `https://api.hackertarget.com/dnslookup/?q=${encodeURIComponent(domain)}`;
    let text = null;
    try {
      if (typeof AbortController !== 'undefined') {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 9000);
        try {
          const res = await fetch(url, { signal: ctrl.signal });
          if (!res.ok) return null;
          text = await res.text();
        } finally {
          clearTimeout(timer);
        }
      } else {
        const res = await fetch(url);
        if (!res.ok) return null;
        text = await res.text();
      }
    } catch {
      return null;
    }
    const byType = parseHackertargetDoh(text);
    if (!byType) return null;
    // This provider supplies A/AAAA/MX/NS/TXT/SOA — CAA/SRV stay unavailable.
    const wanted = ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CAA', 'SOA', 'SRV'];
    let totalRecords = 0;
    const rows = wanted.map((t) => {
      const arr = byType[t] || [];
      totalRecords += arr.length;
      return [t, arr.length ? arr.join('; ') : '—', arr.length];
    });
    if (totalRecords === 0) return null;
    return { rows, totalRecords };
  }

  async function lookupDomain(domain, allowFocus = true) {
    const mySeq = ++lookupSeq;
    const myIp = $('lookupMyIp');
    lookupBtn.disabled = true;
    if (myIp) myIp.disabled = true;
    const releaseButtons = () => {
      // Re-enable unless a newer lookup has already taken over the UI
      // (its own finally will manage the buttons then).
      if (mySeq === lookupSeq) {
        lookupBtn.disabled = false;
        if (myIp) myIp.disabled = false;
      }
    };
    setStatusSpinner('Resolving DNS for ' + domain + ' in parallel...');

    const types = ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CAA', 'SOA', 'SRV'];
    const t0 = performance.now();

    // Cap DNS concurrency to 4 simultaneous type-races (8 types × 3 providers
    // = 24 fetches at once would saturate slow/mobile networks). Two batches
    // of 4 keeps total time ~ one race timeout in the worst case.
    const queryOne = async (t) => {
      try {
        const data = await fetchDohRace(dohEndpoints(domain, t), 6000);
        const dnsStatus = (data && typeof data.Status === 'number') ? data.Status : -1;
        const answerArr = data && Array.isArray(data.Answer) ? data.Answer : [];
        const count = answerArr.length;
        // TXT records legitimately contain commas — join with '; ' to stay unambiguous.
        // Guard against non-string `data` (malicious/buggy DoH) — coerce safely.
        const answers = answerArr.map(a => (a && typeof a.data === 'string' ? a.data : String((a && a.data) ?? '')).trim()).filter(Boolean).join('; ') || '—';
        return { type: t, answers, count, success: true, dnsStatus };
      } catch {
        return { type: t, answers: '—', count: 0, success: false, dnsStatus: -1 };
      }
    };
    const queryPromises = [];
    for (let i = 0; i < types.length; i += 4) {
      const batch = types.slice(i, i + 4).map(queryOne);
      queryPromises.push(...batch);
      if (i + 4 < types.length) {
        // Let the first batch settle before firing the next — bounds peak
        // sockets without serializing the whole lookup.
        await Promise.allSettled(batch);
        if (mySeq !== lookupSeq) { releaseButtons(); return; }
      }
    }

    try {
      const results = await Promise.allSettled(queryPromises);
      if (mySeq !== lookupSeq) return;
      const parsed = results.map((res, idx) => (
        res.status === 'fulfilled' ? res.value : { type: types[idx], answers: '—', count: 0, success: false, dnsStatus: -1 }
      ));
      let rows = parsed.map((r) => [r.type, r.answers, r.count]);
      let { outcome, totalRecords } = summarizeDohResults(parsed);

      // Every DoH provider filtered → try the plain-HTTPS fallback API once.
      if (outcome === 'noresponse') {
        setStatusSpinner('DoH unreachable — trying fallback provider...');
        const fb = await tryHackertargetFallback(domain);
        if (mySeq !== lookupSeq) return;
        if (fb) {
          rows = fb.rows;
          totalRecords = fb.totalRecords;
          outcome = 'fallback';
        }
      }

      const elapsed = Math.round(performance.now() - t0);
      const el = $('lookupResults');
      clearChildren(el);

      const meta = document.createElement('div');
      meta.className = 'results-meta';
      if (outcome === 'done') {
        meta.textContent = `Parallel DoH resolution completed in ${elapsed} ms · Total records returned: ${totalRecords}`;
      } else if (outcome === 'fallback') {
        meta.textContent = `DNS resolved via fallback provider in ${elapsed} ms · Total records returned: ${totalRecords} (CAA/SRV not supplied by this provider).`;
      } else if (outcome === 'nxdomain') {
        meta.textContent = `DNS lookup completed in ${elapsed} ms · The domain does not exist (NXDOMAIN) — check the spelling.`;
      } else if (outcome === 'servfail') {
        meta.textContent = `DNS lookup completed in ${elapsed} ms · Servers refused the query (SERVFAIL) — try again later.`;
      } else {
        meta.textContent = `DNS lookup completed in ${elapsed} ms (all DNS providers unreachable — possibly blocked by adblocker, VPN, or network filtering; IP lookup uses separate providers and may still work).`;
      }
      el.appendChild(meta);

      el.appendChild(renderTableSafe(rows));

      if ($('lookupCopy')) $('lookupCopy').style.display = 'inline-flex';
      if ($('lookupDownload')) $('lookupDownload').style.display = 'inline-flex';
      if ($('lookupPrint')) $('lookupPrint').style.display = 'inline-flex';
      if ($('lookupLink')) $('lookupLink').style.display = 'inline-flex';
      if (outcome === 'done') setStatusBadge('ok', 'Done');
      else if (outcome === 'fallback') setStatusBadge('ok', 'Done', 'Fallback provider — CAA/SRV unavailable.');
      else if (outcome === 'nxdomain') setStatusBadge('warn', 'Not Found', 'Domain does not exist (NXDOMAIN).');
      else if (outcome === 'servfail') setStatusBadge('warn', 'Server Failure', 'DNS servers refused the query (SERVFAIL).');
      else setStatusBadge('warn', 'No Response', 'All DNS providers unreachable — check adblocker/VPN/network filtering.');
    } catch (e) {
      if (mySeq !== lookupSeq) return;
      setStatusBadge('err', 'Error', e.message);
    } finally {
      lookupBtn.disabled = false;
      if (myIp) myIp.disabled = false;
      if (mySeq === lookupSeq && allowFocus) focusResult($('lookupResults'));
    }
  }

  const _lookupInputEl = $('lookupInput');
  if (!_lookupInputEl) return;
  _lookupInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      lookupBtn.click();
    }
  });

  lookupBtn.addEventListener('click', () => {
    const inputEl = $('lookupInput');
    if (!inputEl) return;
    // Tolerate FQDN trailing dots ("example.com.") and stray slashes/spaces
    const v = inputEl.value.trim().replace(/\/+$/, '').replace(/\.+$/, '');
    if (!v) {
      setStatusEmpty('Enter an IP or domain', 'Enter an IP address or domain name above, then click Lookup.');
      return;
    }
    // Privacy: private/reserved IPs (192.168.x, 10.x, 127.x…) stay out of the
    // URL hash/history — they identify internal networks.
    // NOTE: no automatic URL sync — shared links are explicit via Copy Link.
    const isPrivateTarget = isPrivateIpTarget(v);
    if (isPrivateTarget) clearHashParams();
    if (isIPv4(v) || isIPv6(v)) { lookupIp(v); }
    else if (isDomain(v)) { lookupDomain(v); }
    else setStatusBadge('err', 'Invalid input', 'Not a valid IP address or domain name.');
  });

  if ($('lookupCopy')) {
    $('lookupCopy').addEventListener('click', async () => {
      const text = $('lookupResults').innerText;
      if (!text.trim()) {
        toast('Nothing to copy — run a lookup first');
        return;
      }
      toast(await copyText(text) ? 'Copied!' : 'Copy failed');
    });
  }

  if ($('lookupLink')) {
    $('lookupLink').addEventListener('click', async () => {
      const inputEl = $('lookupInput');
      const v = inputEl ? inputEl.value.trim() : '';
      if (!v) { toast('Nothing to share yet'); return; }
      if (isPrivateIpTarget(v)) {
        clearHashParams();
        toast('Private IP addresses are never included in share links');
        await copyShareLink();
        return;
      }
      writeHashParams({ q: v });
      await copyShareLink();
    });
  }

  // Fetch a single JSON endpoint with timeout (null on any failure).
  // Accepts an optional external AbortSignal so early-win races can cancel stragglers.
  async function tryFetchJson(url, timeoutMs = 5000, externalSignal) {
    if (typeof AbortController === 'undefined') {
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const onExternalAbort = () => { try { ctrl.abort(); } catch { /* ignore */ } };
      if (externalSignal) {
        if (externalSignal.aborted) { clearTimeout(timer); return null; }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
        if (!res.ok) return null;
        return await res.json();
      } finally {
        clearTimeout(timer);
        if (externalSignal) {
          try { externalSignal.removeEventListener('abort', onExternalAbort); } catch { /* ignore */ }
        }
      }
    } catch {
      return null;
    }
  }

  function extractIp(data) {
    if (!data || typeof data !== 'object') return null;
    const raw = data.ip || data.ipAddress || data.ip_address || data.query || null;
    if (typeof raw !== 'string') return null;
    const ip = raw.trim();
    return ip || null;
  }

  // Public-IP detection with IPv4 priority, fetched in parallel with
  // early return: as soon as any IPv4 is found we resolve without waiting
  // for the slowest provider (worst case is one timeout, not N).
  // Stragglers are aborted via a shared AbortController to save data.
  async function detectPublicIp() {
    const master = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const signal = master ? master.signal : undefined;
    const jobs = [
      tryFetchJson('https://api.ipify.org?format=json', 5000, signal),
      tryFetchJson('https://ipwho.is/', 6000, signal),
      tryFetchJson('https://freeipapi.com/api/json/', 6000, signal),
      tryFetchJson('https://api6.ipify.org?format=json', 5000, signal),
    ];
    const results = [];
    let settled = 0;
    let done = false;
    return new Promise((resolve, reject) => {
      jobs.forEach((job) => {
        Promise.resolve(job).then((data) => {
          if (done) return;
          results.push(data);
          const ip = extractIp(data);
          // IPv4 wins immediately — resolve early and abort stragglers
          if (ip && isIPv4(ip)) {
            done = true;
            try { if (master) master.abort(); } catch { /* ignore */ }
            resolve({ ip, version: 'IPv4' });
          }
        }).catch(() => {}).finally(() => {
          settled++;
          if (settled === jobs.length && !done) {
            // All done, no IPv4 found — look for any IPv6, else fail
            for (const data of results) {
              const ip = extractIp(data);
              if (ip && isIPv6(ip)) { done = true; resolve({ ip, version: 'IPv6' }); return; }
            }
            done = true;
            reject(new Error('All public-IP endpoints failed to respond'));
          }
        });
      });
    });
  }

  if ($('lookupMyIp')) {
    $('lookupMyIp').addEventListener('click', async () => {
      const btn = $('lookupMyIp');
      btn.disabled = true;
      lookupBtn.disabled = true;
      setStatusSpinner('Fetching your public IP (trying IPv4 first)...');

      try {
        const found = await detectPublicIp();
        $('lookupInput').value = found.ip;
        // NOTE: no automatic URL sync — shared links are explicit via Copy Link.
        toast(`Detected public ${found.version}: ${found.ip}`);
        await lookupIp(found.ip);
      } catch (e) {
        setStatusBadge('err', 'Error', 'Could not determine public IP: ' + e.message);
      } finally {
        btn.disabled = false;
        lookupBtn.disabled = false;
      }
    });
  }

  // Deep-link restore: #q=8.8.8.8 (auto-runs the lookup without stealing focus)
  try {
    const hp = readHashParams();
    if (typeof hp.q === 'string' && hp.q.trim() && hp.q.length <= 253) {
      const q = hp.q.trim().replace(/\/+$/, '').replace(/\.+$/, '');
      // Show the normalized value so input, lookup and URL always agree
      $('lookupInput').value = q;
      if (!q) return;
      writeHashParams({ q });
      if (isIPv4(q) || isIPv6(q)) lookupIp(q, false);
      else if (isDomain(q)) lookupDomain(q, false);
      else setStatusBadge('err', 'Invalid input', 'Not a valid IP address or domain name.');
    }
  } catch {
    // Ignore malformed deep links
  }
}
