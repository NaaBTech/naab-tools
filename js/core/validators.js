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
  // ReDoS/CPU guard: the longest text form is ~45 chars of address tail
  // (+ "%" + a 64-char zone below = 110); reject anything longer up front,
  // before the big regex. (Was 100, which rejected a valid 39-char address
  // carrying a maximal-length zone.)
  if (!s || s.length > 110) return false;
  // Split off RFC 4007 zone id ("%eth0", "%en0", "%vlan-10") before validating the address part.
  // Zone ids may contain alphanumerics plus . _ - (e.g. "%eth.1", "%en_0", "%vlan-10").
  let addr = s;
  const pct = s.indexOf('%');
  if (pct >= 0) {
    let zone = s.slice(pct + 1);
    // RFC 6874: "%25eth0" in URLs decodes to zone "eth0". Only strip a real
    // "%25" prefix (pct+3 chars); a zone that merely starts with "25" (e.g.
    // "%250") must keep its digits. An empty zone after stripping is invalid.
    if (s.slice(pct, pct + 3) === '%25') zone = s.slice(pct + 3);
    addr = s.slice(0, pct);
    if (!addr || !zone || !/^[A-Za-z0-9._-]{1,64}$/.test(zone)) return false;
    if (/^[-.]/.test(zone)) return false;
  }
  // Standard RFC 4291 / RFC 5952 IPv6 pattern.
  // Handle mixed IPv4-in-IPv6 tails (e.g. ::ffff:1.2.3.4, 0:0:0:0:0:ffff:192.168.1.1):
  // validate the trailing IPv4 with strict no-leading-zero/no-space rules, then
  // normalize the 32-bit tail to two dummy hextets ("0:0") for the 8-group check.
  if (addr.includes('.')) {
    const lastColon = addr.lastIndexOf(':');
    if (lastColon === -1) return false;
    const v4Tail = addr.slice(lastColon + 1);
    if (!v4Tail || /\s/.test(v4Tail) || !isIPv4(v4Tail)) return false;
    addr = addr.slice(0, lastColon + 1) + '0:0';
  }
  // NOTE: no fe80-specific shortcut — truncated forms like "fe80:1" must not
  // validate; full link-local addresses match the generic branches below.
  const ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
  return ipv6Regex.test(addr);
}

export function isDomain(str) {
  if (typeof str !== 'string') return false;
  // Normalize a trailing-dot FQDN (example.com.) before validation
  // Strip at most ONE trailing dot (FQDN root): "example.com.." keeps an
  // empty final label and stays invalid instead of normalizing to valid.
  const s = str.trim().toLowerCase().replace(/\.$/, '');
  if (!s || s.length > 253 || /\s/.test(s)) return false;
  // Reject purely numeric dotted strings (they are IPs, not domains)
  if (/^[0-9.]+$/.test(s)) return false;
  // Allow single-label 'localhost'; otherwise require at least one dot + valid TLD
  if (s === 'localhost') return true;
  const labels = s.split('.');
  if (labels.length < 2) return false;
  const labelOk = (lbl) => {
    if (!lbl || lbl.length > 63) return false;
    // Unicode IDN labels (e.g. münchen) + classic ASCII/punycode + underscore
    // service labels (e.g. _dmarc, _acme-challenge for DNS TXT lookups).
    if (!/^(?:[a-z0-9_\u00a1-\uffff-]+)$/u.test(lbl)) return false;
    if (lbl.startsWith('-') || lbl.endsWith('-') || lbl.endsWith('_')) return false;
    return true;
  };
  if (!labels.every(labelOk)) return false;
  const tld = labels[labels.length - 1];
  // Letters (incl. Unicode IDN with combining marks like .भारत / .ලංකා),
  // or internationalized punycode (xn--...) which mixes letters, digits and
  // hyphens without starting/ending with one.
  if (!/^(?:\p{L}[\p{L}\p{M}]{1,62}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?)$/u.test(tld)) return false;
  // DNS limits apply to the ENCODED (punycode) wire form, not JS characters:
  // a 58-char CJK label passes the char check above but encodes past 63 bytes.
  if (/[^\x00-\x7F]/.test(s)) {
    try {
      const ascii = new URL('http://' + s).hostname;
      if (!ascii || ascii.length > 253) return false;
      if (ascii.split('.').some((l) => !l || l.length > 63)) return false;
    } catch { return false; }
  }
  return true;
}

/* NOTE: only validators with real callers live here (isIPv4/isIPv6/isDomain,
   isHostname, used via utils.js re-export). Superseded helpers (isValidTarget/Port/Cidr/
   Hex/Base64/Base64Url) were removed: every tool carries its own stricter
   local validation, and dead exports are a liability, not an API. */

// Strict hostname for shell targets (revshell): unlike isDomain (which allows
// "_" service labels like _dmarc for DNS TXT lookups and Unicode IDN), a
// reverse-shell target must be a plain connectable hostname.
export function isHostname(str) {
  if (typeof str !== 'string') return false;
  // Strip at most ONE trailing dot (FQDN root): "example.com.." keeps an
  // empty final label and stays invalid instead of normalizing to valid.
  const s = str.trim().toLowerCase().replace(/\.$/, '');
  if (!s || s.length > 253 || /\s/.test(s)) return false;
  if (/^[0-9.]+$/.test(s)) return false;
  if (s === 'localhost') return true;
  const labels = s.split('.');
  if (labels.length < 2) return false;
  for (const lbl of labels) {
    if (!lbl || lbl.length > 63) return false;
    // ASCII only, no underscore: [a-z0-9-], never leading/trailing hyphen.
    if (!/^[a-z0-9-]+$/.test(lbl)) return false;
    if (lbl.startsWith('-') || lbl.endsWith('-')) return false;
  }
  const tld = labels[labels.length - 1];
  // Letters, or a punycode TLD (xn--…) like isDomain allows: "host.xn--p1ai"
  // (.рф) was rejected here while every other validator accepted it.
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?)$/.test(tld)) return false;
  return true;
}
