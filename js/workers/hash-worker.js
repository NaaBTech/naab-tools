/**
 * NaaB Tools — Hash Worker (module worker, same-origin)
 * Computes slow pure-JS digests (MD5 + SHA-3) off the main thread so large
 * files never freeze the tab. Receives a TRANSFERRED ArrayBuffer (zero-copy)
 * and posts back small hex strings.
 */

import { md5RawBytes, sha3_pure } from '../tools/hash.js';

self.onmessage = (e) => {
  const { id, buffer } = (e && e.data) || {};
  try {
    if (!Number.isInteger(id)) throw new Error('expected integer message id');
    if (!(buffer instanceof ArrayBuffer)) throw new Error('expected a transferred ArrayBuffer');
    // Empty files have a well-defined hash — allow 0 bytes (hash of nothing).
    if (buffer.byteLength > 100 * 1024 * 1024) throw new Error('buffer size out of range (max 100 MB)');
    const bytes = new Uint8Array(buffer);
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
