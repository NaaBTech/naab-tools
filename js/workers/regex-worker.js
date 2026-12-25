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
 * NaaB Tools — Regex Worker (module worker, same-origin)
 * Runs the pure matcher off the main thread so catastrophic backtracking
 * can never freeze the tab: the caller terminates and respawns this worker
 * on timeout or when a run is superseded. The guarded:false path drops the
 * risky/slow refusals (length/match/step caps still apply inside
 * findMatches) because termination, not refusal, bounds a stuck exec().
 * Pattern and text arrive by structured clone and never leave the page.
 */

import { findMatches, RX_MAX_PATTERN, RX_MAX_TEXT } from '../tools/regex.js';

self.onmessage = (e) => {
  const { id, pattern, flags, text } = (e && e.data) || {};
  try {
    if (!Number.isInteger(id)) throw new Error('expected integer message id');
    if (typeof pattern !== 'string' || pattern.length > RX_MAX_PATTERN) {
      throw new Error('pattern missing or too long');
    }
    if (typeof text !== 'string' || text.length > RX_MAX_TEXT) {
      throw new Error('text missing or too long');
    }
    if (flags !== undefined && typeof flags !== 'string') {
      throw new Error('expected string flags');
    }
    self.postMessage({ id, ok: true, result: findMatches(pattern, flags || '', text, { guarded: false }) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
