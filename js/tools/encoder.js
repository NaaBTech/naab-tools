/**
 * NaaB Tools — Encoder / Decoder Tool Module
 */

import { $, escapeHtml, toast, copyText, b64encode, b64decode, b64urlEncode, b64urlDecode } from '../core/utils.js';

export function initEncoderTool() {
  const encInput = $('encInput');
  const encOutput = $('encOutput');
  const encFormatSel = $('encFormat');
  if (!encInput || !encOutput || !encFormatSel) return;

  let encLiveMode = false;
  let encLastOp = null;
  let encLastDir = 'enc';

  function encHtmlUnescape(s) {
    const namedEntities = {
      '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'",
      '&amp;': '&', '&nbsp;': ' ', '&copy;': '©', '&reg;': '®', '&trade;': '™',
      '&euro;': '€', '&pound;': '£', '&yen;': '¥', '&cent;': '¢'
    };

    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity) => {
      if (namedEntities[match]) return namedEntities[match];
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const code = parseInt(entity.slice(2), 16);
        if (!isNaN(code) && code <= 0x10FFFF) {
          try { return String.fromCodePoint(code); } catch { return match; }
        }
      } else if (entity.startsWith('#')) {
        const code = parseInt(entity.slice(1), 10);
        if (!isNaN(code) && code <= 0x10FFFF) {
          try { return String.fromCodePoint(code); } catch { return match; }
        }
      }
      return match;
    });
  }

  function hexEncode(s) {
    const bytes = new TextEncoder().encode(s);
    const CHUNK_SIZE = 8192;
    let res = '';
    for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
      const end = Math.min(i + CHUNK_SIZE, bytes.length);
      let chunk = '';
      for (let j = i; j < end; j++) {
        chunk += bytes[j].toString(16).padStart(2, '0');
      }
      res += chunk;
    }
    return res;
  }

  function hexDecode(s) {
    const clean = s.replace(/\s+/g, '');
    if (!clean) return '';
    if (clean.length % 2 !== 0) throw new Error('Hex string has odd length');
    if (!/^[0-9a-fA-F]*$/.test(clean)) throw new Error('Invalid hex characters');
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < clean.length; i += 2) {
      bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  function rot13(s) {
    return s.replace(/[a-zA-Z]/g, c => {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
    });
  }

  function baseNEncode(s, radix) {
    const bytes = new TextEncoder().encode(s);
    const padLen = radix === 2 ? 8 : (radix === 8 ? 3 : 0);
    return Array.from(bytes).map(b => {
      const val = b.toString(radix);
      return padLen ? val.padStart(padLen, '0') : val;
    }).join(' ');
  }

  function baseNDecode(s, radix) {
    let raw = s.trim();
    if (!raw) return '';

    let tokens = [];
    if (/\s+/.test(raw)) {
      tokens = raw.split(/\s+/).filter(Boolean);
    } else if (radix === 2 && raw.length % 8 === 0 && /^[01]+$/.test(raw)) {
      tokens = raw.match(/.{8}/g) || [];
    } else {
      tokens = [raw];
    }

    const validRegex = radix === 2 ? /^[01]+$/ : (radix === 8 ? /^[0-7]+$/ : /^\d+$/);
    const bytes = new Uint8Array(tokens.length);

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!validRegex.test(tok)) {
        throw new Error(`Invalid base-${radix} token: "${tok}"`);
      }
      const val = parseInt(tok, radix);
      if (val > 255) {
        throw new Error(`Byte value out of range (0-255): "${tok}"`);
      }
      bytes[i] = val;
    }

    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  const encOps = {
    b64enc: s => b64encode(s),
    b64dec: s => b64decode(s.trim()),
    b64urlenc: s => b64urlEncode(s),
    b64urldec: s => b64urlDecode(s),
    urlenc: s => encodeURIComponent(s),
    urldec: s => decodeURIComponent(s.trim()),
    hexenc: s => hexEncode(s),
    hexdec: s => hexDecode(s),
    htmlenc: s => escapeHtml(s),
    htmldec: s => encHtmlUnescape(s),
    rot13: s => rot13(s),
    binenc: s => baseNEncode(s, 2),
    bindec: s => baseNDecode(s, 2),
    octenc: s => baseNEncode(s, 8),
    octdec: s => baseNDecode(s, 8),
    decenc: s => baseNEncode(s, 10),
    decdec: s => baseNDecode(s, 10),
  };

  function runEnc(op) {
    const input = encInput.value;
    if (!input) {
      encOutput.textContent = 'Enter text above, then click Encode or Decode.';
      encOutput.classList.add('empty');
      return;
    }
    try {
      const out = encOps[op](input);
      encOutput.textContent = out;
      encOutput.classList.remove('empty');
      encLastOp = op;
    } catch (e) {
      encOutput.textContent = 'Error: ' + e.message;
      encOutput.classList.remove('empty');
    }
  }

  function encOp(dir) {
    const fmt = encFormatSel.value;
    if (fmt === 'rot13') return 'rot13';
    return fmt + dir;
  }

  if ($('encEncode')) $('encEncode').addEventListener('click', () => { encLastDir = 'enc'; runEnc(encOp('enc')); });
  if ($('encDecode')) $('encDecode').addEventListener('click', () => { encLastDir = 'dec'; runEnc(encOp('dec')); });
  if ($('encLive')) $('encLive').addEventListener('change', (e) => {
    encLiveMode = e.target.checked;
    if (encLiveMode && encLastOp) runEnc(encOp(encLastDir));
  });

  encInput.addEventListener('input', () => { if (encLiveMode && encLastOp) runEnc(encOp(encLastDir)); });
  encFormatSel.addEventListener('change', () => { if (encLiveMode && encLastOp) runEnc(encOp(encLastDir)); });

  if ($('encSwap')) {
    $('encSwap').addEventListener('click', () => {
      const tmp = encInput.value;
      encInput.value = encOutput.classList.contains('empty') ? '' : encOutput.textContent;
      encOutput.textContent = tmp || 'Output will appear here.';
      encOutput.classList.toggle('empty', !tmp);
      encLastDir = (encLastDir === 'enc') ? 'dec' : 'enc';
    });
  }

  if ($('encCopy')) {
    $('encCopy').addEventListener('click', async () => {
      if (encOutput.classList.contains('empty')) { toast('Nothing to copy'); return; }
      const ok = await copyText(encOutput.textContent);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  }
}
