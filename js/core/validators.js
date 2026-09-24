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
  // Standard RFC 4291 / RFC 5952 IPv6 regex pattern
  const ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
  return ipv6Regex.test(s);
}

export function isDomain(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  if (!s || s.length > 253 || /\s/.test(s)) return false;
  // Hostname / domain regex according to RFC 1035 / RFC 1123
  return /^(?=.{1,253}$)(?!-)[a-zA-Z0-9-]{1,63}(?<!-)(\.(?!-)[a-zA-Z0-9-]{1,63}(?<!-))*(\.[a-zA-Z]{2,63})?$/.test(s);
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
  const match = s.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?:\/(\d{1,2}))?$/);
  if (!match) return false;
  if (!isIPv4(match[1])) return false;
  if (match[2] !== undefined) {
    const prefix = parseInt(match[2], 10);
    return Number.isFinite(prefix) && prefix >= 0 && prefix <= 32;
  }
  return true;
}

export function isValidHex(str) {
  if (typeof str !== 'string') return false;
  const clean = str.replace(/\s+/g, '');
  return clean.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(clean);
}

export function isValidBase64(str) {
  if (typeof str !== 'string') return false;
  const clean = str.replace(/\s+/g, '');
  if (clean.length === 0) return true;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return false;
  try {
    return btoa(atob(clean)) === clean;
  } catch {
    return false;
  }
}

export function isValidBase64Url(str) {
  if (typeof str !== 'string') return false;
  const clean = str.trim();
  if (clean.length === 0) return true;
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(clean)) return false;
  let s = clean.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  try {
    return btoa(atob(s)) === s;
  } catch {
    return false;
  }
}
