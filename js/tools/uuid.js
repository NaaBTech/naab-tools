/**
 * NaaB Tools — UUID Generator Tool Module
 * RFC 9562 compliant UUIDv4 (random) and UUIDv7 (48-bit Unix-ms time-ordered + 74 random bits).
 * Generates ONLY on explicit button click (no auto-generate on load/change).
 */

import { $, toast, copyText } from '../core/utils.js';

export function initUuidTool() {
  const uuidGenBtn = $('uuidGenerate');
  if (!uuidGenBtn) return;

  function formatUuidBytes(b) {
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
    return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
  }

  function generateV4() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10
    return formatUuidBytes(b);
  }

  function generateV7() {
    // 48-bit big-endian Unix timestamp (ms) + version/variant + 74 random bits.
    const ts = Date.now();
    const rand = new Uint8Array(10);
    crypto.getRandomValues(rand);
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

  function generateUUIDs() {
    const ver = $('uuidVer').value;
    const count = parseInt($('uuidCount').value, 10) || 1;
    const clamped = Math.min(Math.max(count, 1), 100);
    const results = [];

    for (let i = 0; i < clamped; i++) {
      results.push(ver === 'v7' ? generateV7() : generateV4());
    }

    const out = $('uuidOutput');
    out.textContent = results.join('\n');
    out.classList.remove('empty');
    toast(`${clamped} UUID${clamped > 1 ? 's' : ''} (${ver.toUpperCase()}) generated`);
  }

  uuidGenBtn.addEventListener('click', generateUUIDs);

  // NOTE: intentionally no change-listener on version/count and no initial
  // generateUUIDs() call — output appears only after clicking Generate.

  if ($('uuidCopy')) {
    $('uuidCopy').addEventListener('click', async () => {
      const v = $('uuidOutput').textContent;
      if (!v || $('uuidOutput').classList.contains('empty')) {
        toast('Nothing to copy — click Generate first');
        return;
      }
      const ok = await copyText(v);
      toast(ok ? 'UUIDs copied!' : 'Copy failed');
    });
  }
}
