/**
 * NaaB Tools — Core Validators Module (ES Module)
 * Reusable validation and sanitization helpers for network, crypto, and data inputs.
 */

export function isIPv4(str) {
  if (typeof str !== 'string') return false;
  const parts = str.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every(part => {
    if (!/^\d+$/.test(part)) return false;
    if (part.length > 1 && part.startsWith('0')) return false; // no leading zeros
    const n = parseInt(part, 10);
    return Number.isFinite(n) && n >= 0 && n <= 255;
  });
}

export function isIPv6(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  // ReDoS/CPU guard: IPv6 text form never exceeds ~45 chars (+ zone id); reject huge inputs before the big regex
  if (!s || s.length > 100) return false;
  // Standard RFC 4291 / RFC 5952 IPv6 regex pattern
  const ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
  return ipv6Regex.test(s);
}

export function isDomain(str) {
  if (typeof str !== 'string') return false;
  // Normalize a trailing-dot FQDN (example.com.) before validation
  const s = str.trim().toLowerCase().replace(/\.+$/, '');
  if (!s || s.length > 253 || /\s/.test(s)) return false;
  // Reject purely numeric dotted strings (they are IPs, not domains)
  if (/^[0-9.]+$/.test(s)) return false;
  // Allow single-label 'localhost'; otherwise require at least one dot + valid TLD
  if (s === 'localhost') return true;
  const labels = s.split('.');
  if (labels.length < 2) return false;
  const labelOk = (lbl) => {
    if (!lbl || lbl.length > 63) return false;
    if (!/^[a-z0-9-]+$/.test(lbl)) return false;
    if (lbl.startsWith('-') || lbl.endsWith('-')) return false;
    return true;
  };
  if (!labels.every(labelOk)) return false;
  const tld = labels[labels.length - 1];
  // Letters, or internationalized punycode (xn--...) which mixes letters,
  // digits and hyphens but never starts/ends with one
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?)$/.test(tld)) return false;
  return true;
}

export function isValidTarget(str) {
  if (!str || typeof str !== 'string') return false;
  const s = str.trim();
  return isIPv4(s) || isIPv6(s) || isDomain(s);
}

export function isValidPort(port) {
  const s = String(port).trim();
  if (!/^\d+$/.test(s)) return false;
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n > 0 && n <= 65535;
}

export function isValidCidr(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  const match = s.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\/(\d{1,2})$/);
  if (!match) return false;
  if (!isIPv4(match[1])) return false;
  const prefix = parseInt(match[2], 10);
  return Number.isFinite(prefix) && prefix >= 0 && prefix <= 32;
}

export function isValidHex(str) {
  if (typeof str !== 'string') return false;
  const clean = str.replace(/\s+/g, '');
  if (clean.length === 0) return false;
  return clean.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(clean);
}

export function isValidBase64(str) {
  if (typeof str !== 'string') return false;
  const clean = str.replace(/\s+/g, '');
  if (clean.length === 0) return false;
  if (clean.length % 4 === 1) return false;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return false;
  // Accept unpadded input too: normalize padding before round-trip check
  let padded = clean;
  while (padded.length % 4) padded += '=';
  try {
    const decoded = atob(padded);
    // Re-encode and compare ignoring padding differences
    const re = btoa(decoded).replace(/=+$/, '');
    return re === padded.replace(/=+$/, '');
  } catch {
    return false;
  }
}

export function isValidBase64Url(str) {
  if (typeof str !== 'string') return false;
  const clean = str.trim();
  if (clean.length === 0) return false;
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(clean)) return false;
  const noPad = clean.replace(/=+$/, '');
  // length % 4 === 1 can never be valid Base64 — reject before padding
  if (noPad.length % 4 === 1) return false;
  let s = noPad.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  try {
    const decoded = atob(s);
    const re = btoa(decoded).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return re === noPad;
  } catch {
    return false;
  }
}
