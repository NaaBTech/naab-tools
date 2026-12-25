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
 * NaaB Tools — AES Worker (module worker, same-origin)
 * Offloads PBKDF2-SHA-256 key derivation and AES-256-GCM encryption/decryption
 * off the main thread so heavy derivations never freeze the UI and Cancel
 * terminates in-flight work immediately.
 */

import { AES_TAG_LEN, AES_MAX_PLAIN_BYTES, AES_MAX_CIPHER_BYTES, deriveAesKey, buildV1Payload } from '../tools/aes.js';

self.onmessage = async (e) => {
  const data = (e && e.data) || {};
  const { id, mode, pass, salt, iv, iterations } = data;
  try {
    if (!Number.isInteger(id)) throw new Error('expected integer message id');
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      throw new Error('Web Crypto API is unavailable in worker context.');
    }
    if (mode !== 'encrypt' && mode !== 'decrypt') throw new Error('Unsupported worker mode');
    // Size guards before the expensive derivation, mirroring the UI caps.
    if (mode === 'encrypt' && (!(data.inputBuffer instanceof ArrayBuffer) || data.inputBuffer.byteLength > AES_MAX_PLAIN_BYTES)) {
      throw new Error('Input too large (max 1 MB UTF-8).');
    }
    if (mode === 'decrypt' && (!(data.ctBuffer instanceof ArrayBuffer) || data.ctBuffer.byteLength > AES_MAX_CIPHER_BYTES)) {
      throw new Error('Ciphertext too large — decoded payload would exceed the 1 MB plaintext limit.');
    }
    // passNormalize=false is the legacy unnormalized-passphrase retry.
    const key = await deriveAesKey(pass, salt, iterations, { normalize: data.passNormalize !== false });
    if (mode === 'encrypt') {
      self.postMessage({ id, phase: 'encrypting' });
      const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, tagLength: AES_TAG_LEN * 8 },
        key,
        data.inputBuffer
      );
      const combined = buildV1Payload(salt, iv, new Uint8Array(ct), iterations);
      self.postMessage({ id, ok: true, buffer: combined.buffer }, [combined.buffer]);
    } else if (mode === 'decrypt') {
      self.postMessage({ id, phase: 'decrypting' });
      let pt;
      try {
        pt = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv, tagLength: AES_TAG_LEN * 8 },
          key,
          data.ctBuffer
        );
      } catch {
        throw new Error('Decryption failed: wrong passphrase or corrupted ciphertext.');
      }
      self.postMessage({ id, ok: true, buffer: pt }, [pt]);
    } else {
      throw new Error('Unsupported worker mode');
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
