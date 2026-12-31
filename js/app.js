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
 * NaaB Tools — Main Application Coordinator (ES Module)
 * Orchestrates theme, search, navigation, and tool initializations across pages.
 *
 * Tools load LAZILY: each page only downloads/parses the one tool module it
 * actually needs (detected via a sentinel element id). Core systems always load.
 */

import { initTheme } from './core/theme.js';
import { initSearch } from './core/search.js';
import { initNavigation } from './core/navigation.js';
import { initShare } from './core/share.js';
import { initPwa } from './core/pwa.js';
import { initCounters, refreshCounters } from './core/counters.js';
import { initPins } from './core/pins.js';
import { initToolnav } from './core/toolnav.js';
import { toast } from './core/utils.js';

// [sentinel element id, module path (relative to this file), exported init fn]
const TOOL_ROUTES = [
  ['encInput', './tools/encoder.js', 'initEncoderTool'],
  ['hashGenBtn', './tools/hash.js', 'initHashTool'],
  ['aesGo', './tools/aes.js', 'initAesTool'],
  ['rsGen', './tools/revshell.js', 'initRevshellTool'],
  ['dorkSearchBtn', './tools/dork.js', 'initDorkTool'],
  ['jwtDecodeBtn', './tools/jwt.js', 'initJwtTool'],
  ['lookupBtn', './tools/ipdns.js', 'initIpdnsTool'],
  ['cidrCalc', './tools/cidr.js', 'initCidrTool'],
  ['jsonParse', './tools/json.js', 'initJsonTool'],
  ['tsNowBtn', './tools/ts.js', 'initTsTool'],
  ['rxTest', './tools/regex.js', 'initRegexTool'],
  ['diffCompare', './tools/diff.js', 'initDiffTool'],
  ['shotGo', './tools/codeshot.js', 'initCodeshotTool'],
  ['pwGenerate', './tools/pwgen.js', 'initPwgenTool'],
  ['uuidGenerate', './tools/uuid.js', 'initUuidTool'],
  ['cronInput', './tools/crontab.js', 'initCrontabTool'],
  ['chmodOctal', './tools/chmod.js', 'initChmodTool'],
  ['contactForm', './tools/contact.js', 'initContactTool'],
];

function safeInit(fn, name) {
  try {
    Promise.resolve(fn()).catch((err) => {
      console.error(`[NaaB] ${name} init failed:`, err);
    });
  } catch (err) {
    console.error(`[NaaB] ${name} init failed:`, err);
  }
}

const TOOL_LOAD_ERROR_TEXT = 'Failed to load this tool (network error). Please reload the page.';
const TOOL_ERROR_TARGETS = {
  encInput: 'encOutput', hashGenBtn: 'hashResults', aesGo: 'aesStatus',
  rsGen: 'rsOutput', dorkSearchBtn: 'dorkPreview', jwtDecodeBtn: 'jwtStatus',
  lookupBtn: 'lookupStatus', cidrCalc: 'cidrStatus', jsonParse: 'jsonStatus',
  tsNowBtn: 'tsUtc', pwGenerate: 'pwOutput', uuidGenerate: 'uuidOutput',
  cronInput: 'cronExplanation', chmodOctal: 'chmodCommandOutput',
  contactForm: 'contactStatus', rxTest: 'rxStatus', diffCompare: 'diffStatus',
  shotGo: 'shotStatus',
};

const toolErrorSnapshots = new Map();

function showToolLoadError(toolName) {
  try {
    const targetId = TOOL_ERROR_TARGETS[toolName];
    const el = targetId && document.getElementById(targetId);
    if (el) {
      if (!toolErrorSnapshots.has(targetId) && el.textContent !== TOOL_LOAD_ERROR_TEXT) {
        toolErrorSnapshots.set(targetId, { text: el.textContent, hadEmpty: el.classList.contains('empty') });
      }
      el.textContent = TOOL_LOAD_ERROR_TEXT;
      el.classList.add('empty');
      // Announce to screen readers when the target element is not a live region.
      const isLive = (el.hasAttribute('aria-live') && el.getAttribute('aria-live') !== 'off') ||
        el.getAttribute('role') === 'status' || el.getAttribute('role') === 'alert';
      if (!isLive) {
        const sr = document.getElementById('srStatus');
        if (sr) sr.textContent = TOOL_LOAD_ERROR_TEXT;
      }
    } else {
      toast('Tool failed to load — please reload the page.');
    }
  } catch { /* best-effort */ }
}

// Undo showToolLoadError when the import eventually arrives: restore the
// original placeholder/class we saved, never clobbering tool output.
function clearToolLoadError(toolName) {
  try {
    const targetId = TOOL_ERROR_TARGETS[toolName];
    const el = targetId && document.getElementById(targetId);
    const snap = targetId ? toolErrorSnapshots.get(targetId) : null;
    if (el && el.textContent === TOOL_LOAD_ERROR_TEXT) {
      el.textContent = snap ? snap.text : '';
      el.classList.toggle('empty', snap ? snap.hadEmpty : false);
    }
    if (targetId) toolErrorSnapshots.delete(targetId);
  } catch { /* best-effort */ }
}

async function initTools() {
  const jobs = [];
  for (const [sentinel, path, fnName] of TOOL_ROUTES) {
    if (!document.getElementById(sentinel)) continue;
    // Import timeout: a hung module fetch (captive portal, flaky network)
    // must surface the reload hint instead of leaving counters/outputs
    // stuck at placeholders forever. The timeout only controls the error
    // surface and how long initTools waits — a module that resolves LATE
    // (slow but successful) still initializes and clears the error state
    // instead of leaving a working tool dead behind a reload hint.
    const IMPORT_TIMEOUT_MS = 15000;
    const importPromise = import(path);
    let timedOut = false;
    let initialized = false;
    const initModule = (mod) => {
      if (initialized) return;
      if (typeof mod[fnName] !== 'function') {
        console.error(`[NaaB] ${fnName} missing in ${path}`);
        showToolLoadError(sentinel);
        return;
      }
      if (timedOut) clearToolLoadError(sentinel);
      initialized = true;
      safeInit(mod[fnName], fnName);
    };
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${IMPORT_TIMEOUT_MS}ms`)), IMPORT_TIMEOUT_MS);
    });
    // Clear the timer once the import settles — otherwise every fast load
    // leaves a 15 s timer (and its rejection) dangling for the page life.
    importPromise.then(
      (mod) => {
        clearTimeout(timer);
        if (timedOut && !initialized) {
          initModule(mod);
          // Counters were already refreshed when initTools settled at the
          // timeout; sync them again now that the tool actually exists.
          if (initialized) safeInit(refreshCounters, 'counters-refresh');
        }
      },
      () => clearTimeout(timer)
    );
    jobs.push(
      Promise.race([importPromise, timeout]).then(
        (mod) => initModule(mod),
        (err) => {
          timedOut = true;
          console.error(`[NaaB] failed to load ${path}:`, err);
          showToolLoadError(sentinel);
        }
      )
    );
  }
  await Promise.allSettled(jobs);
}

function bootstrap() {
  if (window.__naab_bootstrapped) return;

  // Initialize Core Systems (each guarded so one failure cannot break the rest)
  safeInit(initTheme, 'theme');
  safeInit(initSearch, 'search');
  safeInit(initNavigation, 'navigation');
  safeInit(initShare, 'share');
  safeInit(initPwa, 'pwa');
  safeInit(initCounters, 'counters');
  safeInit(initPins, 'pins');
  safeInit(initToolnav, 'toolnav');

  // Flag AFTER core systems install (not before): the init.js watchdog stands
  // down on this flag, and flagging early would strand below-fold .reveal
  // content at opacity:0 if a core init (e.g. navigation's reveal observer)
  // threw before installing. safeInit never throws, so this always runs.
  window.__naab_bootstrapped = true;

  // Initialize only the tool(s) present on this page (async, non-blocking),
  // then re-sync counters with the initial field values.
  initTools()
    .catch((err) => console.error('[NaaB] tool init failed:', err))
    .finally(() => safeInit(refreshCounters, 'counters-refresh'));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
