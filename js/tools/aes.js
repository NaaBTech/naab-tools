/**
 * NaaB Tools — AES Encrypt / Decrypt Tool Module
 * Symmetric AES-256-GCM authenticated encryption using PBKDF2 (600,000 iterations) and Web Crypto API.
 */

import { $, toast, copyText, clearChildren, makeBadge, makeSpinner, bytesToB64 } from '../core/utils.js';

export function initAesTool() {
  const aesGoBtn = $('aesGo');
  if (!aesGoBtn) return;

  async function deriveAesKey(passphrase, salt) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  function bufToB64(buf) {
    return bytesToB64(buf);
  }

  function b64ToBuf(b64) {
    let clean = String(b64 || '').trim().replace(/\s+/g, '');
    if (!clean) throw new Error('Ciphertext cannot be empty');
    // Normalize Base64URL (- and _) to standard Base64 (+ and /)
    clean = clean.replace(/-/g, '+').replace(/_/g, '/');
    // Add missing padding if needed
    while (clean.length % 4) clean += '=';
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('Invalid Base64 format');
    try {
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    } catch {
      throw new Error('Invalid Base64 format');
    }
  }

  function renderAesMeta(saltBytes, ivBytes) {
    const meta = $('aesMeta');
    if (!meta) return;
    clearChildren(meta);
    const pairs = [
      ['Salt (16 B, Base64)', bufToB64(saltBytes.buffer || saltBytes)],
      ['IV / Nonce (12 B, Base64)', bufToB64(ivBytes.buffer || ivBytes)]
    ];
    for (const [label, val] of pairs) {
      const row = document.createElement('div');
      row.className = 'meta-row';
      const lab = document.createElement('span');
      lab.className = 'meta-label';
      lab.textContent = label;
      const valSpan = document.createElement('span');
      valSpan.className = 'meta-val';
      valSpan.textContent = val;
      const cp = document.createElement('button');
      cp.type = 'button';
      cp.className = 'btn';
      cp.textContent = 'Copy';
      cp.addEventListener('click', async () => {
        toast(await copyText(val) ? label.split(' (')[0] + ' copied!' : 'Copy failed');
      });
      row.appendChild(lab);
      row.appendChild(valSpan);
      row.appendChild(cp);
      meta.appendChild(row);
    }
  }

  function clearAesMeta() {
    const meta = $('aesMeta');
    if (meta) clearChildren(meta);
  }

  aesGoBtn.addEventListener('click', async () => {
    const mode = $('aesMode').value;
    const pass = $('aesPass').value;
    const input = $('aesInput').value;
    const out = $('aesOutput');
    const status = $('aesStatus');

    clearChildren(status);
    clearAesMeta();
    if (!pass) {
      status.appendChild(makeBadge('err', 'Passphrase required'));
      status.appendChild(document.createTextNode(' Enter a passphrase above, then click Run.'));
      return;
    }
    if (!input) {
      status.appendChild(makeBadge('warn', 'Input required'));
      status.appendChild(document.createTextNode(
        mode === 'encrypt'
          ? ' Enter text to encrypt above, then click Run.'
          : ' Paste ciphertext to decrypt above, then click Run.'
      ));
      return;
    }

    aesGoBtn.disabled = true;
    out.classList.remove('empty');
    clearChildren(status);
    status.appendChild(makeSpinner(mode === 'encrypt' ? 'Encrypting...' : 'Decrypting...'));

    try {
      if (mode === 'encrypt') {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await deriveAesKey(pass, salt);
        const ct = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          key,
          new TextEncoder().encode(input)
        );
        const combined = new Uint8Array(salt.length + iv.length + ct.byteLength);
        combined.set(salt, 0);
        combined.set(iv, salt.length);
        combined.set(new Uint8Array(ct), salt.length + iv.length);
        out.textContent = bufToB64(combined.buffer);
        clearChildren(status);
        status.appendChild(makeBadge('ok', 'Encrypted · AES-256-GCM'));
        status.appendChild(document.createTextNode(' Salt + IV are embedded in the output and shown below.'));
        renderAesMeta(salt, iv);
      } else {
        const combined = b64ToBuf(input);
        if (combined.length < 44) {
          throw new Error('Ciphertext payload is too short: serialized format requires at least 44 bytes (16-byte salt, 12-byte IV, and 16-byte authentication tag).');
        }
        const salt = combined.slice(0, 16);
        const iv = combined.slice(16, 28);
        const ct = combined.slice(28);
        const key = await deriveAesKey(pass, salt);
        let pt;
        try {
          pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
        } catch (decryptErr) {
          throw new Error('Decryption failed: Incorrect passphrase or corrupted ciphertext (authentication tag mismatch).');
        }
        out.textContent = new TextDecoder().decode(pt);
        clearChildren(status);
        status.appendChild(makeBadge('ok', 'Decrypted successfully'));
        status.appendChild(document.createTextNode(' Auth tag verified; passphrase and data are intact.'));
      }
    } catch (e) {
      out.textContent = '';
      out.classList.add('empty');
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Error'));
      status.appendChild(document.createTextNode(' ' + e.message));
    } finally {
      aesGoBtn.disabled = false;
    }
  });

  if ($('aesClear')) {
    $('aesClear').addEventListener('click', () => {
      $('aesInput').value = '';
      $('aesOutput').textContent = 'Output will appear here.';
      $('aesOutput').classList.add('empty');
      clearChildren($('aesStatus'));
      clearAesMeta();
      $('aesInput').focus();
    });
  }

  if ($('aesCopy')) {
    $('aesCopy').addEventListener('click', async () => {
      const t = $('aesOutput').textContent;
      if (!t || t === 'Output will appear here.' || $('aesOutput').classList.contains('empty')) {
        toast('Nothing to copy');
        return;
      }
      toast(await copyText(t) ? 'Copied!' : 'Copy failed');
    });
  }

  // Passphrase eye toggle
  const aesPassInput = $('aesPass');
  const aesPassToggleBtn = $('aesPassToggle');
  const eyeSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOffSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

  if (aesPassToggleBtn && aesPassInput) {
    aesPassToggleBtn.addEventListener('click', () => {
      const show = aesPassInput.type === 'password';
      aesPassInput.type = show ? 'text' : 'password';
      aesPassToggleBtn.setAttribute('aria-pressed', String(show));
      aesPassToggleBtn.setAttribute('aria-label', show ? 'Hide passphrase' : 'Show passphrase');
      aesPassToggleBtn.innerHTML = show ? eyeOffSvg : eyeSvg;
    });
  }
}
