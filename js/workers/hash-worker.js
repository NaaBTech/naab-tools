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
 * NaaB Tools — Hash Worker (module worker, same-origin)
 * Computes slow pure-JS digests (MD5 + SHA-3) off the main thread so large
 * files never freeze the tab. Receives a TRANSFERRED ArrayBuffer (zero-copy)
 * and posts back small hex strings.
 */

import { md5RawBytes, sha3_pure, hmacMd5Bytes, hmacSha3 } from '../tools/hash.js';

self.onmessage = (e) => {
  const { id, buffer, hmacKey } = (e && e.data) || {};
  try {
    if (!Number.isInteger(id)) throw new Error('expected integer message id');
    if (!(buffer instanceof ArrayBuffer)) throw new Error('expected a transferred ArrayBuffer');
    // Empty files have a well-defined hash — allow 0 bytes (hash of nothing).
    if (buffer.byteLength > 100 * 1024 * 1024) throw new Error('buffer size out of range (max 100 MB)');
    const bytes = new Uint8Array(buffer);
    if (hmacKey !== undefined && hmacKey !== null) {
      // HMAC mode (large text + key): the key arrives as UTF-8 bytes encoded
      // from a JS string on the main thread, so decoding is an exact
      // round-trip for the string-based HMAC-MD5 helper. SHA-3 HMAC takes
      // the raw bytes directly. The key never leaves this page context.
      if (!(hmacKey instanceof ArrayBuffer)) throw new Error('expected a transferred ArrayBuffer key');
      const keyBytes = new Uint8Array(hmacKey);
      // MAC the raw bytes: decoding binary file data as UTF-8 would throw
      // (fatal) or corrupt the digest.
      self.postMessage({
        id,
        ok: true,
        md5: hmacMd5Bytes(keyBytes, bytes),
        sha3_256: hmacSha3(256, keyBytes, bytes),
        sha3_512: hmacSha3(512, keyBytes, bytes),
      });
      return;
    }
    self.postMessage({
      id,
      ok: true,
      md5: md5RawBytes(bytes),
      sha3_256: sha3_pure(256, bytes),
      sha3_512: sha3_pure(512, bytes),
    });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
