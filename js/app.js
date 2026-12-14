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

function showToolLoadError(toolName) {
  try {
    const map = {
      encInput: 'encOutput', hashGenBtn: 'hashResults', aesGo: 'aesStatus',
      rsGen: 'rsOutput', dorkSearchBtn: 'dorkPreview', jwtDecodeBtn: 'jwtStatus',
      lookupBtn: 'lookupStatus', cidrCalc: 'cidrStatus', jsonParse: 'jsonStatus',
      tsNowBtn: 'tsUtc', pwGenerate: 'pwOutput', uuidGenerate: 'uuidOutput',
      cronInput: 'cronExplanation', chmodOctal: 'chmodCommandOutput',
      contactForm: 'contactStatus', rxTest: 'rxStatus', diffCompare: 'diffStatus',
      shotGo: 'shotStatus',
    };
    const targetId = map[toolName];
    const el = targetId && document.getElementById(targetId);
    if (el) {
      el.textContent = 'Failed to load this tool (network error). Please reload the page.';
      el.classList.add('empty');
    } else {
      toast('Tool failed to load — please reload the page.');
    }
  } catch { /* best-effort */ }
}

async function initTools() {
  const jobs = [];
  for (const [sentinel, path, fnName] of TOOL_ROUTES) {
    if (!document.getElementById(sentinel)) continue;
    // Import timeout: a hung module fetch (captive portal, flaky network)
    // must surface the reload hint instead of leaving counters/outputs
    // stuck at placeholders forever.
    const IMPORT_TIMEOUT_MS = 15000;
    const withTimeout = (p) => {
      let timer = null;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${IMPORT_TIMEOUT_MS}ms`)), IMPORT_TIMEOUT_MS);
      });
      // Clear the timer once the import settles — otherwise every fast load
      // leaves a 15 s timer (and its rejection) dangling for the page life.
      return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
    };
    jobs.push(
      withTimeout(import(path)).then(
        (mod) => {
          if (typeof mod[fnName] !== 'function') {
            console.error(`[NaaB] ${fnName} missing in ${path}`);
            showToolLoadError(sentinel);
            return;
          }
          safeInit(mod[fnName], fnName);
        },
        (err) => {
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
