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
 * NaaB Tools — Crontab Generator & Schedule Explainer
 * Parses standard 5-part cron expressions, validates syntax, generates plain-English
 * descriptions, and calculates upcoming execution times — 100% client-side.
 */

import { $, toast, copyText, escapeHtml } from '../core/utils.js';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const CRON_MACROS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *'
};

/**
 * Normalizes aliases (names to numbers)
 */
function normalizeCronAliases(str, isMonth = false, isDow = false) {
  let s = str.toUpperCase();
  if (isMonth) {
    MONTH_NAMES.forEach((m, idx) => {
      s = s.replaceAll(m.toUpperCase(), String(idx + 1));
    });
  } else if (isDow) {
    const dShort = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    dShort.forEach((d, idx) => {
      s = s.replaceAll(d, String(idx));
    });
  }
  return s;
}

/**
 * Parses a single cron field into an array of matching integer values
 */
function parseFieldNumbers(fieldStr, minVal, maxVal, isMonth = false, isDow = false) {
  const normalized = normalizeCronAliases(fieldStr.trim(), isMonth, isDow);
  if (!normalized) throw new Error('Field cannot be empty');

  const matches = new Set();
  const parts = normalized.split(',');

  for (const part of parts) {
    if (!part) throw new Error('Empty element in list');

    let step = 1;
    let rangePart = part;

    if (part.includes('/')) {
      const slashParts = part.split('/');
      if (slashParts.length !== 2) throw new Error(`Invalid step syntax: ${part}`);
      rangePart = slashParts[0];
      step = parseInt(slashParts[1], 10);
      if (isNaN(step) || step <= 0) throw new Error(`Invalid step value: ${slashParts[1]}`);
    }

    let start = minVal;
    let end = maxVal;

    if (rangePart === '*' || rangePart === '?') {
      start = minVal;
      end = maxVal;
    } else if (rangePart.includes('-')) {
      const hyphenParts = rangePart.split('-');
      if (hyphenParts.length !== 2) throw new Error(`Invalid range syntax: ${rangePart}`);
      start = parseInt(hyphenParts[0], 10);
      end = parseInt(hyphenParts[1], 10);
      if (isNaN(start) || isNaN(end)) throw new Error(`Invalid range bounds: ${rangePart}`);
    } else {
      const num = parseInt(rangePart, 10);
      if (isNaN(num)) throw new Error(`Invalid numeric value: ${rangePart}`);
      start = num;
      end = num;
    }

    if (start < minVal || start > maxVal) throw new Error(`Value ${start} out of range (${minVal}-${maxVal})`);
    if (end < minVal || end > maxVal) throw new Error(`Value ${end} out of range (${minVal}-${maxVal})`);

    const addVal = (v) => {
      matches.add(isDow && v === 7 ? 0 : v);
    };

    if (start <= end) {
      for (let i = start; i <= end; i += step) {
        addVal(i);
      }
    } else {
      // Wrapped range (e.g. 6-1 for Sat-Mon)
      for (let i = start; i <= maxVal; i += step) {
        addVal(i);
      }
      for (let i = minVal; i <= end; i += step) {
        addVal(i);
      }
    }
  }

  return Array.from(matches).sort((a, b) => a - b);
}

/**
 * Validates a full 5-part cron expression.
 * Returns { valid: boolean, error?: string, parsed?: object }
 */
export function parseCron(expr) {
  if (!expr || typeof expr !== 'string') {
    return { valid: false, error: 'Expression cannot be empty' };
  }

  const trimmed = expr.trim();
  const lower = trimmed.toLowerCase();
  const resolved = CRON_MACROS[lower] || trimmed;

  const parts = resolved.split(/\s+/);
  if (parts.length !== 5) {
    return { valid: false, error: `Expected 5 fields (minute, hour, day of month, month, day of week), got ${parts.length}` };
  }

  try {
    const minutes = parseFieldNumbers(parts[0], 0, 59);
    const hours = parseFieldNumbers(parts[1], 0, 23);
    const dom = parseFieldNumbers(parts[2], 1, 31);
    const months = parseFieldNumbers(parts[3], 1, 12, true);
    const dow = parseFieldNumbers(parts[4], 0, 7, false, true);

    return {
      valid: true,
      fields: {
        minute: parts[0],
        hour: parts[1],
        dom: parts[2],
        month: parts[3],
        dow: parts[4]
      },
      parsed: { minutes, hours, dom, months, dow }
    };
  } catch (err) {
    return { valid: false, error: err.message || 'Syntax error' };
  }
}

/**
 * Translates a cron expression into a clear plain-English explanation.
 */
export function explainCron(expr) {
  const res = parseCron(expr);
  if (!res.valid) return `Invalid cron expression: ${res.error}`;

  const { minute, hour, dom, month, dow } = res.fields;

  // Time explanation
  let timeStr = '';
  if (minute === '*' && hour === '*') {
    timeStr = 'Every minute';
  } else if (minute.startsWith('*/') && hour === '*') {
    const step = minute.slice(2);
    timeStr = `Every ${step} minutes`;
  } else if (minute === '0' && hour === '*') {
    timeStr = 'Every hour, on the hour';
  } else if (minute === '0' && hour.startsWith('*/')) {
    const step = hour.slice(2);
    timeStr = `Every ${step} hours, on the hour`;
  } else if (hour !== '*' && minute !== '*') {
    const h = parseInt(hour, 10);
    const m = parseInt(minute, 10);
    if (!isNaN(h) && !isNaN(m)) {
      const padM = String(m).padStart(2, '0');
      const padH = String(h).padStart(2, '0');
      const ampm = h >= 12 ? 'PM' : 'AM';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      timeStr = `At ${padH}:${padM} (${h12}:${padM} ${ampm})`;
    } else {
      timeStr = `At minute ${minute} of hour ${hour}`;
    }
  } else if (hour !== '*' && minute === '*') {
    timeStr = `Every minute of hour ${hour}`;
  } else {
    timeStr = `At minute ${minute}`;
  }

  // Day of month
  let domStr = '';
  if (dom !== '*') {
    domStr = dom.startsWith('*/') ? `every ${dom.slice(2)} days` : `on day ${dom} of the month`;
  }

  // Month
  let monStr = '';
  if (month !== '*') {
    if (month.startsWith('*/')) {
      monStr = `every ${month.slice(2)} months`;
    } else {
      const mNum = parseInt(month, 10);
      monStr = (!isNaN(mNum) && mNum >= 1 && mNum <= 12) ? `in ${MONTH_NAMES[mNum - 1]}` : `in month ${month}`;
    }
  }

  // Day of week
  let dowStr = '';
  if (dow !== '*') {
    if (dow === '1-5') {
      dowStr = 'on weekdays (Monday through Friday)';
    } else if (dow === '0,6' || dow === '6,0' || dow === '7,6') {
      dowStr = 'on weekends (Saturday and Sunday)';
    } else {
      const dNum = parseInt(dow, 10);
      dowStr = (!isNaN(dNum) && dNum >= 0 && dNum <= 6) ? `on ${DAY_NAMES[dNum]}` : `on day-of-week ${dow}`;
    }
  }

  const qualifiers = [domStr, monStr, dowStr].filter(Boolean);
  if (qualifiers.length > 0) {
    return `${timeStr}, ${qualifiers.join(', ')}.`;
  }
  return `${timeStr}.`;
}

/**
 * Calculates the next N execution dates from a given starting date.
 */
export function getNextCronRuns(expr, fromDate = new Date(), count = 5) {
  if (typeof fromDate === 'number') {
    const tmp = fromDate;
    fromDate = count instanceof Date ? count : new Date();
    count = tmp;
  }
  if (!(fromDate instanceof Date) || isNaN(fromDate.getTime())) {
    fromDate = new Date();
  }
  const res = parseCron(expr);
  if (!res.valid) return [];

  const { minutes, hours, dom, months, dow } = res.parsed;
  const results = [];
  const current = new Date(fromDate.getTime());
  current.setSeconds(0, 0);
  current.setMinutes(current.getMinutes() + 1); // Start from next minute

  // Search forward up to 5 years (cap to prevent infinite loops)
  const maxIterations = 50000;
  let iter = 0;

  while (results.length < count && iter < maxIterations) {
    iter++;
    const m = current.getMonth() + 1; // 1-12
    if (!months.includes(m)) {
      current.setMonth(current.getMonth() + 1, 1);
      current.setHours(0, 0, 0, 0);
      continue;
    }

    const d = current.getDate(); // 1-31
    const day = current.getDay(); // 0-6 (Sun-Sat)

    // Cron standard: if both dom and dow are restricted, either matching fires
    const domRestricted = res.fields.dom !== '*';
    const dowRestricted = res.fields.dow !== '*';
    let dayMatch = false;

    if (domRestricted && dowRestricted) {
      dayMatch = dom.includes(d) || dow.includes(day);
    } else if (domRestricted) {
      dayMatch = dom.includes(d);
    } else if (dowRestricted) {
      dayMatch = dow.includes(day);
    } else {
      dayMatch = true;
    }

    if (!dayMatch) {
      current.setDate(current.getDate() + 1);
      current.setHours(0, 0, 0, 0);
      continue;
    }

    const h = current.getHours(); // 0-23
    if (!hours.includes(h)) {
      current.setHours(current.getHours() + 1, 0, 0, 0);
      continue;
    }

    const min = current.getMinutes(); // 0-59
    if (!minutes.includes(min)) {
      current.setMinutes(current.getMinutes() + 1);
      continue;
    }

    results.push(new Date(current.getTime()));
    current.setMinutes(current.getMinutes() + 1);
  }

  return results;
}

/**
 * Initializes the Crontab Generator UI
 */
export function initCrontabTool() {
  const cronInput = $('cronInput');
  if (!cronInput) return;

  const cronExplanation = $('cronExplanation');
  const cronNextRuns = $('cronNextRuns');
  const cronCopy = $('cronCopy');
  const cronCommand = $('cronCommand');
  const cronFullOutput = $('cronFullOutput');

  function updateUi() {
    const expr = (cronInput.value || '').trim();
    if (!expr) {
      if (cronExplanation) cronExplanation.textContent = 'Enter a 5-part cron expression above to see the explanation.';
      if (cronNextRuns) cronNextRuns.innerHTML = '<li class="u-dim">Awaiting valid cron expression...</li>';
      if (cronFullOutput) cronFullOutput.textContent = '';
      if (cronCopy) cronCopy.disabled = true;
      return;
    }

    const parsed = parseCron(expr);
    if (!parsed.valid) {
      if (cronExplanation) {
        cronExplanation.innerHTML = `<span class="u-danger">Syntax Error: ${escapeHtml(parsed.error)}</span>`;
      }
      if (cronNextRuns) cronNextRuns.innerHTML = '<li class="u-danger">Invalid cron expression</li>';
      if (cronFullOutput) cronFullOutput.textContent = '';
      if (cronCopy) cronCopy.disabled = true;
      return;
    }

    const explanation = explainCron(expr);
    if (cronExplanation) cronExplanation.textContent = explanation;

    const nextRuns = getNextCronRuns(expr, new Date(), 5);
    if (cronNextRuns) {
      if (nextRuns.length === 0) {
        cronNextRuns.innerHTML = '<li class="u-dim">No upcoming execution times found.</li>';
      } else {
        cronNextRuns.innerHTML = nextRuns.map((d) => {
          const iso = d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
          const local = d.toLocaleString();
          return `<li><strong>${escapeHtml(iso)}</strong> <span class="u-dim">(${escapeHtml(local)})</span></li>`;
        }).join('');
      }
    }

    const cmd = (cronCommand ? cronCommand.value : '').trim();
    const fullLine = cmd ? `${expr} ${cmd}` : expr;
    if (cronFullOutput) cronFullOutput.textContent = fullLine;
    if (cronCopy) cronCopy.disabled = false;
  }

  cronInput.addEventListener('input', updateUi);
  if (cronCommand) cronCommand.addEventListener('input', updateUi);

  // Preset buttons
  document.querySelectorAll('[data-cron-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-cron-preset');
      if (val) {
        cronInput.value = val;
        updateUi();
        toast('Preset loaded');
      }
    });
  });

  if (cronCopy) {
    cronCopy.addEventListener('click', () => {
      const text = cronFullOutput ? cronFullOutput.textContent : cronInput.value;
      if (text) {
        copyText(text);
        toast('Crontab copied to clipboard');
      }
    });
  }

  // Initial trigger
  updateUi();
}
