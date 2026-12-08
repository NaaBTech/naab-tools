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

import { AES_TAG_LEN, deriveAesKey, buildV1Payload } from '../tools/aes.js';

self.onmessage = async (e) => {
  const data = (e && e.data) || {};
  const { id, mode, pass, salt, iv, iterations } = data;
  try {
    if (!Number.isInteger(id)) throw new Error('expected integer message id');
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      throw new Error('Web Crypto API is unavailable in worker context.');
    }
    const key = await deriveAesKey(pass, salt, iterations);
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
