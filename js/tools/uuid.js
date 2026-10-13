/**
 * NaaB Tools — UUID Generator Tool Module
 * RFC 9562 compliant UUIDv4 (random) and UUIDv7 (48-bit Unix-ms time-ordered + 74 random bits).
 * Generates ONLY on explicit button click (no auto-generate on load/change).
 */

import { $, toast, copyText, focusResult } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink } from '../core/deeplink.js';

export function initUuidTool() {
  const uuidGenBtn = $('uuidGenerate');
  if (!uuidGenBtn) return;

  function formatUuidBytes(b) {
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
    return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
  }

  function generateV4() {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Secure random generation is unavailable in this browser');
    }
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10
    return formatUuidBytes(b);
  }

  // Monotonicity within the same millisecond (RFC 9562 §6.2 Method 2):
  // increment the 74-bit rand_b on same-ms bursts so rapid batches stay ordered.
  let lastTs = 0;
  let lastRand = null;

  function generateV7() {
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Secure random generation is unavailable in this browser');
    }
    // 48-bit big-endian Unix timestamp (ms) + version/variant + 74 random bits.
    const TS_MAX = 0xFFFFFFFFFFFF; // 2^48 - 1
    let ts = Date.now();
    if (ts > TS_MAX) ts = TS_MAX;
    // Clock-regression guard (RFC 9562 §6.2 monotonicity): never go backwards —
    // if the system clock stepped back, reuse lastTs so ordering is preserved.
    if (ts < lastTs) ts = lastTs;
    if (ts > TS_MAX) ts = TS_MAX;
    const rand = new Uint8Array(10);
    crypto.getRandomValues(rand);
    if (ts === lastTs && lastRand) {
      // Increment in effective 74-bit space (version/variant bits excluded):
      // incrementing the raw bytes could wrap a masked nibble (e.g. rand[0]
      // 0x0F -> 0x10, whose top nibble is discarded on output) and break
      // ordering. Mask first, then increment with carry that flows THROUGH
      // the masked positions (byte 0 caps at 0x0f, byte 2 at 0x3f), so output
      // order is guaranteed even on a full-counter burst.
      const eff = Uint8Array.from(lastRand);
      eff[0] &= 0x0f;
      eff[2] &= 0x3f;
      // Increment previous random section by 1 (big-endian) instead of fresh random
      let carry = 1;
      for (let i = 9; i >= 0 && carry; i--) {
        const cap = i === 0 ? 0x0f : (i === 2 ? 0x3f : 0xff);
        const s = eff[i] + carry;
        if (s > cap) { eff[i] = 0; carry = 1; }
        else { eff[i] = s; carry = 0; }
      }
      if (carry) {
        // 74-bit counter overflow (needs 2^74 IDs in 1ms — unreachable in practice):
        // bump the timestamp instead of re-randomizing so monotonicity is preserved.
        ts = lastTs + 1;
        if (ts > TS_MAX) {
          // 48-bit timestamp exhausted — re-randomize to stay valid rather than overflow
          ts = TS_MAX;
          crypto.getRandomValues(rand);
          // Break monotonic chain on true exhaustion (practically unreachable)
          lastTs = 0;
          lastRand = null;
        } else {
          crypto.getRandomValues(rand);
        }
      } else {
        rand.set(eff);
      }
    }
    lastTs = ts;
    lastRand = Uint8Array.from(rand);
    const b = new Uint8Array(16);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, Math.floor(ts / 0x100000000));
    dv.setUint32(2, ts >>> 0);
    b[6] = (rand[0] & 0x0f) | 0x70; // version 7
    b[7] = rand[1];
    b[8] = (rand[2] & 0x3f) | 0x80; // variant 10
    for (let i = 0; i < 7; i++) b[9 + i] = rand[3 + i];
    return formatUuidBytes(b);
  }

  // Note: monotonicity (same-ms ordering + clock-regression guard) holds
  // within a single page session only — lastTs/lastRand live in RAM and
  // reset on reload. Cross-reload ordering is not guaranteed.
  // skipFocus=true on deep-link auto-run so page load never steals focus
  function generateUUIDs(skipFocus = false) {
    const verEl = $('uuidVer');
    const countEl = $('uuidCount');
    const out = $('uuidOutput');
    if (!verEl || !countEl || !out) {
      toast('Tool failed to initialize — please reload the page.');
      return;
    }
    const rawVer = verEl.value;
    const ver = rawVer === 'v7' ? 'v7' : (rawVer === 'v4' ? 'v4' : null);
    if (!ver) {
      toast('Unknown UUID version selected');
      return;
    }
    const count = /^\d+$/.test(String(countEl.value).trim()) ? parseInt(countEl.value, 10) : 1;
    const clamped = Math.min(Math.max(count, 1), 100);
    const results = [];

    try {
      for (let i = 0; i < clamped; i++) {
        results.push(ver === 'v7' ? generateV7() : generateV4());
      }
    } catch (e) {
      toast(e && e.message ? e.message : 'Generation failed');
      return;
    }

    out.textContent = results.join('\n');
    out.classList.remove('empty');
    // NOTE: no automatic URL sync — shared links are explicit via Copy Link
    // (settings only; random outputs are never in the URL).
    if (!skipFocus) focusResult(out);
    toast(`${clamped} UUID${clamped > 1 ? 's' : ''} (${ver.toUpperCase()}) generated`);
  }

  uuidGenBtn.addEventListener('click', () => generateUUIDs());

  // NOTE: intentionally no change-listener on version/count and no initial
  // generateUUIDs() call — output appears only after clicking Generate,
  // except when opened via a shared deep link (#ver=..&count=..).

  if ($('uuidCopy')) {
    $('uuidCopy').addEventListener('click', async () => {
      const outEl = $('uuidOutput');
      if (!outEl) return;
      const v = outEl.textContent;
      if (!v || outEl.classList.contains('empty')) {
        toast('Nothing to copy — click Generate UUIDs first');
        return;
      }
      const ok = await copyText(v);
      toast(ok ? 'UUIDs copied!' : 'Copy failed');
    });
  }

  if ($('uuidLink')) {
    $('uuidLink').addEventListener('click', async () => {
      // Clamp like generateUUIDs so the shared link is always valid
      const countNode = $('uuidCount');
      const raw = countNode ? String(countNode.value).trim() : '';
      const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : 1;
      const clamped = Number.isFinite(n) ? String(Math.min(Math.max(n, 1), 100)) : '1';
      const rawVer = $('uuidVer') ? $('uuidVer').value : 'v4';
      const ver = rawVer === 'v7' || rawVer === 'v4' ? rawVer : 'v4';
      writeHashParams({ ver, count: clamped });
      await copyShareLink();
    });
  }

  // Deep-link restore: settings only, then generate fresh.
  // Generates ONLY when at least one param was actually applied —
  // unknown values leave the form untouched and generate nothing.
  try {
    const hp = readHashParams();
    let applied = 0;
    if (hp.ver === 'v7' || hp.ver === 'v4') {
      const verEl = $('uuidVer');
      if (verEl) { verEl.value = hp.ver; verEl.dispatchEvent(new Event('change', { bubbles: true })); applied++; }
    }
    const n = /^\d+$/.test(String(hp.count || '').trim()) ? parseInt(hp.count, 10) : NaN;
    if (Number.isFinite(n)) {
      const cntEl = $('uuidCount');
      if (cntEl) { cntEl.value = String(Math.min(Math.max(n, 1), 100)); applied++; }
    }
    if (applied > 0) generateUUIDs(true);
  } catch {
    // Ignore malformed deep links
  }
}
