/**
 * NaaB Tools — Hash Generator & HMAC Tool Module
 * Supports MD5, SHA-1, SHA-256, SHA-512, HMAC, and NIST-compliant pure-JS SHA-3 (SHA3-256 / SHA3-512) fallback.
 */

import { $, toast, copyText, clearChildren, makeBadge, makeMuted, strToUtf8BinStr } from '../core/utils.js';

// ---- MD5 Implementation ----
function md5SafeAdd(x, y) {
  const lsw = (x & 0xffff) + (y & 0xffff);
  const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
  return (msw << 16) | (lsw & 0xffff);
}
function md5BitRol(n, c) { return (n << c) | (n >>> (32 - c)); }
function md5Cmn(q, a, b, x, s, t) { return md5SafeAdd(md5BitRol(md5SafeAdd(md5SafeAdd(a, q), md5SafeAdd(x, t)), s), b); }
function md5Ff(a, b, c, d, x, s, t) { return md5Cmn((b & c) | (~b & d), a, b, x, s, t); }
function md5Gg(a, b, c, d, x, s, t) { return md5Cmn((b & d) | (c & ~d), a, b, x, s, t); }
function md5Hh(a, b, c, d, x, s, t) { return md5Cmn(b ^ c ^ d, a, b, x, s, t); }
function md5Ii(a, b, c, d, x, s, t) { return md5Cmn(c ^ (b | ~d), a, b, x, s, t); }

function md5Core(x, len) {
  x[len >> 5] |= 0x80 << len % 32;
  x[(((len + 64) >>> 9) << 4) + 14] = len;
  let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < x.length; i += 16) {
    const oa = a, ob = b, oc = c, od = d;
    a=md5Ff(a,b,c,d,x[i],7,-680876936); d=md5Ff(d,a,b,c,x[i+1],12,-389564586); c=md5Ff(c,d,a,b,x[i+2],17,606105819); b=md5Ff(b,c,d,a,x[i+3],22,-1044525330);
    a=md5Ff(a,b,c,d,x[i+4],7,-176418897); d=md5Ff(d,a,b,c,x[i+5],12,1200080426); c=md5Ff(c,d,a,b,x[i+6],17,-1473231341); b=md5Ff(b,c,d,a,x[i+7],22,-45705983);
    a=md5Ff(a,b,c,d,x[i+8],7,1770035416); d=md5Ff(d,a,b,c,x[i+9],12,-1958414417); c=md5Ff(c,d,a,b,x[i+10],17,-42063); b=md5Ff(b,c,d,a,x[i+11],22,-1990404162);
    a=md5Ff(a,b,c,d,x[i+12],7,1804603682); d=md5Ff(d,a,b,c,x[i+13],12,-40341101); c=md5Ff(c,d,a,b,x[i+14],17,-1502002290); b=md5Ff(b,c,d,a,x[i+15],22,1236535329);
    a=md5Gg(a,b,c,d,x[i+1],5,-165796510); d=md5Gg(d,a,b,c,x[i+6],9,-1069501632); c=md5Gg(c,d,a,b,x[i+11],14,643717713); b=md5Gg(b,c,d,a,x[i],20,-373897302);
    a=md5Gg(a,b,c,d,x[i+5],5,-701558691); d=md5Gg(d,a,b,c,x[i+10],9,38016083); c=md5Gg(c,d,a,b,x[i+15],14,-660478335); b=md5Gg(b,c,d,a,x[i+4],20,-405537848);
    a=md5Gg(a,b,c,d,x[i+9],5,568446438); d=md5Gg(d,a,b,c,x[i+14],9,-1019803690); c=md5Gg(c,d,a,b,x[i+3],14,-187363961); b=md5Gg(b,c,d,a,x[i+8],20,1163531501);
    a=md5Gg(a,b,c,d,x[i+13],5,-1444681467); d=md5Gg(d,a,b,c,x[i+2],9,-51403784); c=md5Gg(c,d,a,b,x[i+7],14,1735328473); b=md5Gg(b,c,d,a,x[i+12],20,-1926607734);
    a=md5Hh(a,b,c,d,x[i+5],4,-378558); d=md5Hh(d,a,b,c,x[i+8],11,-2022574463); c=md5Hh(c,d,a,b,x[i+11],16,1839030562); b=md5Hh(b,c,d,a,x[i+14],23,-35309556);
    a=md5Hh(a,b,c,d,x[i+1],4,-1530992060); d=md5Hh(d,a,b,c,x[i+4],11,1272893353); c=md5Hh(c,d,a,b,x[i+7],16,-155497632); b=md5Hh(b,c,d,a,x[i+10],23,-1094730640);
    a=md5Hh(a,b,c,d,x[i+13],4,681279174); d=md5Hh(d,a,b,c,x[i],11,-358537222); c=md5Hh(c,d,a,b,x[i+3],16,-722521979); b=md5Hh(b,c,d,a,x[i+6],23,76029189);
    a=md5Hh(a,b,c,d,x[i+9],4,-640364487); d=md5Hh(d,a,b,c,x[i+12],11,-421815835); c=md5Hh(c,d,a,b,x[i+15],16,530742520); b=md5Hh(b,c,d,a,x[i+2],23,-995338651);
    a=md5Ii(a,b,c,d,x[i],6,-198630844); d=md5Ii(d,a,b,c,x[i+7],10,1126891415); c=md5Ii(c,d,a,b,x[i+14],15,-1416354905); b=md5Ii(b,c,d,a,x[i+5],21,-57434055);
    a=md5Ii(a,b,c,d,x[i+12],6,1700485571); d=md5Ii(d,a,b,c,x[i+3],10,-1894986606); c=md5Ii(c,d,a,b,x[i+10],15,-1051523); b=md5Ii(b,c,d,a,x[i+1],21,-2054922799);
    a=md5Ii(a,b,c,d,x[i+8],6,1873313359); d=md5Ii(d,a,b,c,x[i+15],10,-30611744); c=md5Ii(c,d,a,b,x[i+6],15,-1560198380); b=md5Ii(b,c,d,a,x[i+13],21,1309151649);
    a=md5Ii(a,b,c,d,x[i+4],6,-145523070); d=md5Ii(d,a,b,c,x[i+11],10,-1120210379); c=md5Ii(c,d,a,b,x[i+2],15,718787259); b=md5Ii(b,c,d,a,x[i+9],21,-343485551);
    a=md5SafeAdd(a,oa); b=md5SafeAdd(b,ob); c=md5SafeAdd(c,oc); d=md5SafeAdd(d,od);
  }
  return [a, b, c, d];
}
function md5Rstr2binl(input) {
  const output = [];
  output[(input.length >> 2) - 1] = undefined;
  for (let i = 0; i < output.length; i += 1) output[i] = 0;
  const length8 = input.length * 8;
  for (let i = 0; i < length8; i += 8) output[i >> 5] |= (input.charCodeAt(i / 8) & 0xff) << i % 32;
  return output;
}
function md5Binl2rstr(input) {
  let output = '';
  for (let i = 0; i < input.length * 32; i += 8) output += String.fromCharCode((input[i >> 5] >>> i % 32) & 0xff);
  return output;
}
function md5Rstr2hex(input) {
  const hexTab = '0123456789abcdef';
  let output = '';
  for (let i = 0; i < input.length; i += 1) {
    const x = input.charCodeAt(i);
    output += hexTab.charAt((x >>> 4) & 0x0f) + hexTab.charAt(x & 0x0f);
  }
  return output;
}
function md5(str) {
  const utf8 = strToUtf8BinStr(str);
  return md5Rstr2hex(md5Binl2rstr(md5Core(md5Rstr2binl(utf8), utf8.length * 8)));
}
function hmacMd5(key, data) {
  const keyUtf8 = strToUtf8BinStr(key);
  const dataUtf8 = strToUtf8BinStr(data);
  let bkey = md5Rstr2binl(keyUtf8);
  if (bkey.length > 16) bkey = md5Core(bkey, keyUtf8.length * 8);
  const ipad = [], opad = [];
  for (let i = 0; i < 16; i++) {
    ipad[i] = bkey[i] ^ 0x36363636;
    opad[i] = bkey[i] ^ 0x5c5c5c5c;
  }
  const inner = md5Core(ipad.concat(md5Rstr2binl(dataUtf8)), 512 + dataUtf8.length * 8);
  const outer = md5Core(opad.concat(inner), 512 + 128);
  return md5Rstr2hex(md5Binl2rstr(outer));
}

// ---- NIST-Compliant Pure-JS SHA-3 (FIPS 202 Keccak-f[1600]) ----
export function sha3_pure(bits, dataBytes) {
  const rate = (1600 - bits * 2) / 8;
  const state = new BigUint64Array(25);

  const totalLen = dataBytes.length;
  const padLen = rate - (totalLen % rate);
  const padded = new Uint8Array(totalLen + padLen);
  padded.set(dataBytes, 0);
  if (padLen === 1) {
    padded[totalLen] = 0x86;
  } else {
    padded[totalLen] = 0x06;
    padded[padded.length - 1] = 0x80;
  }

  const RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
  ];

  function rotl(x, n) {
    n = BigInt(n % 64);
    if (n === 0n) return x;
    return ((x << n) | (x >> (64n - n))) & 0xffffffffffffffffn;
  }

  function keccakF() {
    const C = new BigUint64Array(5);
    const D = new BigUint64Array(5);
    const B = new BigUint64Array(25);

    for (let round = 0; round < 24; round++) {
      // Theta
      for (let x = 0; x < 5; x++) {
        C[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      }
      for (let x = 0; x < 5; x++) {
        D[x] = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x + 5 * y] ^= D[x];
        }
      }

      // Rho and Pi
      B[0] = state[0];
      let x = 1, y = 0;
      let current = state[1];
      for (let t = 0; t < 24; t++) {
        const X = y;
        const Y = (2 * x + 3 * y) % 5;
        const r = ((t + 1) * (t + 2) / 2) % 64;
        const temp = state[X + 5 * Y];
        B[X + 5 * Y] = rotl(current, r);
        current = temp;
        x = X;
        y = Y;
      }

      // Chi
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x + 5 * y] = B[x + 5 * y] ^ ((~B[((x + 1) % 5) + 5 * y]) & B[((x + 2) % 5) + 5 * y]);
        }
      }

      // Iota
      state[0] ^= RC[round];
    }
  }

  // Absorb
  const rateWords = rate / 8;
  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  for (let b = 0; b < padded.length; b += rate) {
    for (let i = 0; i < rateWords; i++) {
      const w = view.getBigUint64(b + i * 8, true);
      state[i] ^= w;
    }
    keccakF();
  }

  // Squeeze
  const outBytes = new Uint8Array(bits / 8);
  let pos = 0;
  for (let i = 0; i < 25 && pos < outBytes.length; i++) {
    const w = state[i];
    for (let j = 0; j < 8 && pos < outBytes.length; j++) {
      outBytes[pos++] = Number((w >> BigInt(j * 8)) & 0xffn);
    }
  }
  return Array.from(outBytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function initHashTool() {
  const hashGenBtn = $('hashGenBtn');
  if (!hashGenBtn) return;

  async function sha(algo, data) {
    const buf = new TextEncoder().encode(data);
    const hash = await crypto.subtle.digest(algo, buf);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function hmac(algo, key, data) {
    const enc = new TextEncoder();
    const keyObj = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: algo }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', keyObj, enc.encode(data));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const hashIds = {
    'h-md5': 'MD5',
    'h-sha1': 'SHA-1',
    'h-sha256': 'SHA-256',
    'h-sha512': 'SHA-512',
    'h-sha3_256': 'SHA3-256',
    'h-sha3_512': 'SHA3-512'
  };
  const shaAlgos = { 'h-sha1': 'SHA-1', 'h-sha256': 'SHA-256', 'h-sha512': 'SHA-512' };

  async function generateHashes() {
    const input = $('hashInput').value;
    if (!input) {
      toast('Enter text to hash, then click Generate');
      return;
    }
    hashGenBtn.disabled = true;
    const key = $('hmacKey').value;
    const isHmac = key.length > 0;

    for (const id in hashIds) {
      $(id).textContent = 'computing...';
      $(id).classList.add('muted');
    }

    try {
      if (isHmac) {
        $('h-md5').textContent = hmacMd5(key, input);
        $('h-md5').classList.remove('muted');
        for (const id in shaAlgos) {
          const v = await hmac(shaAlgos[id], key, input);
          $(id).textContent = v;
          $(id).classList.remove('muted');
        }
        $('h-sha3_256').textContent = 'Unsupported in HMAC mode';
        $('h-sha3_256').classList.add('muted');
        $('h-sha3_512').textContent = 'Unsupported in HMAC mode';
        $('h-sha3_512').classList.add('muted');
      } else {
        $('h-md5').textContent = md5(input);
        $('h-md5').classList.remove('muted');
        for (const id in shaAlgos) {
          const v = await sha(shaAlgos[id], input);
          $(id).textContent = v;
          $(id).classList.remove('muted');
        }
        // SHA-3 with pure-JS fallback
        const bytes = new TextEncoder().encode(input);
        $('h-sha3_256').textContent = sha3_pure(256, bytes);
        $('h-sha3_256').classList.remove('muted');
        $('h-sha3_512').textContent = sha3_pure(512, bytes);
        $('h-sha3_512').classList.remove('muted');
      }
      toast('Hashes generated');
    } catch (e) {
      toast('Hash error: ' + e.message);
    } finally {
      hashGenBtn.disabled = false;
    }
  }

  hashGenBtn.addEventListener('click', generateHashes);

  if ($('hashClear')) {
    $('hashClear').addEventListener('click', () => {
      Object.keys(hashIds).forEach(id => {
        $(id).textContent = '—';
        $(id).classList.add('muted');
      });
      $('hashInput').value = '';
      $('hmacKey').value = '';
    });
  }

  // File drag and drop
  const hashDropZone = $('hashDropZone');
  const hashFileInput = $('hashFileInput');

  async function hashFile(file) {
    if (file.size > 100 * 1024 * 1024) {
      toast('File too large (max 100 MB)');
      return;
    }
    $('hashInput').value = '';
    $('hmacKey').value = '';
    for (const id in hashIds) {
      $(id).textContent = 'computing...';
      $(id).classList.add('muted');
    }
    try {
      const buf = await file.arrayBuffer();
      for (const id in shaAlgos) {
        const h = await crypto.subtle.digest(shaAlgos[id], buf);
        $(id).textContent = Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
        $(id).classList.remove('muted');
      }
      const bytes = new Uint8Array(buf);
      $('h-sha3_256').textContent = sha3_pure(256, bytes);
      $('h-sha3_256').classList.remove('muted');
      $('h-sha3_512').textContent = sha3_pure(512, bytes);
      $('h-sha3_512').classList.remove('muted');

      let bin = '';
      for (let i = 0; i < bytes.length; i += 65536) {
        const end = Math.min(i + 65536, bytes.length);
        for (let j = i; j < end; j++) bin += String.fromCharCode(bytes[j]);
      }
      $('h-md5').textContent = md5Rstr2hex(md5Binl2rstr(md5Core(md5Rstr2binl(bin), bytes.length * 8)));
      $('h-md5').classList.remove('muted');
      toast('File hashed: ' + file.name);
    } catch (e) {
      toast('File hash error: ' + e.message);
      for (const id in hashIds) {
        $(id).textContent = '—';
        $(id).classList.add('muted');
      }
    }
  }

  if (hashDropZone && hashFileInput) {
    hashDropZone.addEventListener('click', () => hashFileInput.click());
    hashDropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        hashFileInput.click();
      }
    });
    hashDropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      hashDropZone.classList.add('dragover');
    });
    hashDropZone.addEventListener('dragleave', () => hashDropZone.classList.remove('dragover'));
    hashDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      hashDropZone.classList.remove('dragover');
      if (e.dataTransfer.files.length) hashFile(e.dataTransfer.files[0]);
    });
    hashFileInput.addEventListener('change', (e) => {
      if (e.target.files.length) hashFile(e.target.files[0]);
    });
  }

  // Copy buttons
  document.querySelectorAll('.hash-row .copy').forEach(b => {
    b.addEventListener('click', async () => {
      const val = $(b.dataset.copy).textContent;
      if (!val || val === '—') {
        toast('Nothing to copy');
        return;
      }
      const ok = await copyText(val);
      toast(ok ? 'Copied!' : 'Copy failed');
    });
  });

  // Compare hashes
  if ($('cmpBtn')) {
    $('cmpBtn').addEventListener('click', () => {
      const a = $('cmpA').value.trim().toLowerCase();
      const b = $('cmpB').value.trim().toLowerCase();
      const r = $('cmpResult');
      clearChildren(r);
      if (!a || !b) {
        r.appendChild(makeMuted('Enter both hashes to compare.'));
        return;
      }
      if (a === b) {
        r.appendChild(makeBadge('ok', 'MATCH'));
        r.appendChild(document.createTextNode(' The two hashes are identical.'));
      } else {
        r.appendChild(makeBadge('err', 'NO MATCH'));
        r.appendChild(document.createTextNode(' The hashes differ.'));
      }
    });
  }
}
