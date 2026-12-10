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
      s = s.replace(new RegExp(`\\b${m.toUpperCase()}\\b`, 'g'), String(idx + 1));
    });
  } else if (isDow) {
    const dShort = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    dShort.forEach((d, idx) => {
      s = s.replace(new RegExp(`\\b${d}\\b`, 'g'), String(idx));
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
    let hasStep = false;

    if (part.includes('/')) {
      hasStep = true;
      const slashParts = part.split('/');
      if (slashParts.length !== 2) throw new Error(`Invalid step syntax: ${part}`);
      rangePart = slashParts[0];
      if (!/^\d+$/.test(slashParts[1])) throw new Error(`Invalid step value: ${slashParts[1]}`);
      step = Number(slashParts[1]);
      if (!Number.isSafeInteger(step) || step <= 0) throw new Error(`Invalid step value: ${slashParts[1]}`);
    }

    let start = minVal;
    let end = maxVal;

    if (rangePart === '*' || rangePart === '?') {
      start = minVal;
      end = maxVal;
    } else if (rangePart.includes('-')) {
      const hyphenParts = rangePart.split('-');
      if (hyphenParts.length !== 2) throw new Error(`Invalid range syntax: ${rangePart}`);
      if (!/^\d+$/.test(hyphenParts[0]) || !/^\d+$/.test(hyphenParts[1])) {
        throw new Error(`Invalid range bounds: ${rangePart}`);
      }
      start = Number(hyphenParts[0]);
      end = Number(hyphenParts[1]);
    } else {
      if (!/^\d+$/.test(rangePart)) throw new Error(`Invalid numeric value: ${rangePart}`);
      const num = Number(rangePart);
      start = num;
      // Single value with a step (5/15) means "starting at 5, every 15"
      // (Quartz/croniter semantics) — it must expand to the field maximum,
      // not collapse to the lone value.
      end = hasStep ? maxVal : num;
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
  if (trimmed.length > 500) {
    return { valid: false, error: 'Expression too long (max 500 characters)' };
  }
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

function fmtHour12Padded(h) {
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0');
  return `${h12}:00 ${ampm}`;
}

/**
 * Translates a cron expression into a clear plain-English explanation.
 */
export function explainCron(expr) {
  const res = parseCron(expr);
  if (!res.valid) return `Invalid cron expression: ${res.error}`;

  const normWild = (f) => (f === '?' ? '*' : f);
  const minute = normWild(res.fields.minute);
  const hour = normWild(res.fields.hour);
  const dom = normWild(res.fields.dom);
  const month = normWild(res.fields.month);
  const dow = normWild(res.fields.dow);
  const isInt = (s) => /^\d+$/.test(s);
  const stepMatch = (s) => /^\*\/(\d+)$/.exec(s);
  const minuteStep = stepMatch(minute);
  const hourStep = stepMatch(hour);
  const domStep = stepMatch(dom);
  const monStep = stepMatch(month);
  const hourRangeMatch = /^(\d+)-(\d+)$/.exec(hour);

  // Time explanation
  let timeStr = '';
  if ((minute === '*' || (minuteStep && minuteStep[1] === '1')) && hour === '*') {
    timeStr = 'Every minute';
  } else if (minuteStep && hour === '*') {
    timeStr = `Every ${minuteStep[1]} minutes`;
  } else if (minuteStep && hour !== '*') {
    const unit = minuteStep[1] === '1' ? 'Every minute' : `Every ${minuteStep[1]} minutes`;
    timeStr = hourRangeMatch
      ? `${unit}, between ${fmtHour12Padded(Number(hourRangeMatch[1]))} and ${fmtHour12Padded(Number(hourRangeMatch[2]))}`
      : `${unit}, during hour ${hour}`;
  } else if (minute === '0' && (hour === '*' || (hourStep && hourStep[1] === '1'))) {
    timeStr = 'Every hour, on the hour';
  } else if (minute === '0' && hourStep) {
    timeStr = `Every ${hourStep[1]} hours, on the hour`;
  } else if (isInt(hour) && isInt(minute)) {
    const h = Number(hour);
    const m = Number(minute);
    const padM = String(m).padStart(2, '0');
    const padH = String(h).padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    timeStr = `At ${padH}:${padM} (${h12}:${padM} ${ampm})`;
  } else if (hour !== '*' && minute !== '*') {
    timeStr = hourRangeMatch
      ? `At minute ${minute}, between ${fmtHour12Padded(Number(hourRangeMatch[1]))} and ${fmtHour12Padded(Number(hourRangeMatch[2]))}`
      : `At minute ${minute} of hour ${hour}`;
  } else if (hour !== '*' && minute === '*') {
    timeStr = hourRangeMatch
      ? `Every minute, between ${fmtHour12Padded(Number(hourRangeMatch[1]))} and ${fmtHour12Padded(Number(hourRangeMatch[2]))}`
      : `Every minute of hour ${hour}`;
  } else {
    timeStr = `At minute ${minute}`;
  }

  // Day of month
  let domStr = '';
  if (dom !== '*') {
    domStr = domStep
      ? (domStep[1] === '1' ? 'every day' : `every ${domStep[1]} days`)
      : `on day ${dom} of the month`;
  }

  // Month
  let monStr = '';
  if (month !== '*') {
    const normMonth = normalizeCronAliases(month, true, false);
    if (monStep) {
      monStr = monStep[1] === '1' ? 'every month' : `every ${monStep[1]} months`;
    } else if (isInt(normMonth)) {
      const mNum = Number(normMonth);
      monStr = (mNum >= 1 && mNum <= 12) ? `in ${MONTH_NAMES[mNum - 1]}` : `in month ${month}`;
    } else {
      monStr = `in month ${month}`;
    }
  }

  // Day of week
  let dowStr = '';
  if (dow !== '*') {
    const normDow = normalizeCronAliases(dow, false, true);
    if (normDow === '1-5') {
      dowStr = 'on weekdays (Monday through Friday)';
    } else if (normDow === '0,6' || normDow === '6,0' || normDow === '7,6' || normDow === '6,7') {
      dowStr = 'on weekends (Saturday and Sunday)';
    } else if (isInt(normDow)) {
      const dNum = Number(normDow) % 7;
      dowStr = `on ${DAY_NAMES[dNum]}`;
    } else {
      dowStr = `on day-of-week ${dow}`;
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

  const rawCount = (count === undefined || count === null || count === '') ? 5 : Number(count);
  const targetCount = Number.isFinite(rawCount) ? Math.max(0, Math.min(Math.trunc(rawCount), 50)) : 5;
  const { minutes, hours, dom, months, dow } = res.parsed;
  const results = [];
  const current = new Date(fromDate.getTime());
  current.setSeconds(0, 0);
  current.setMinutes(current.getMinutes() + 1); // Start from next minute

  // Search forward up to 25 years (covers leap-day Feb 29 crons without stalling)
  const horizonMs = fromDate.getTime() + 25 * 366 * 86400 * 1000;
  const maxIterations = 100000;
  let iter = 0;

  while (results.length < targetCount && iter < maxIterations && current.getTime() <= horizonMs) {
    iter++;
    const m = current.getMonth() + 1; // 1-12
    if (!months.includes(m)) {
      current.setMonth(current.getMonth() + 1, 1);
      current.setHours(0, 0, 0, 0);
      continue;
    }

    const d = current.getDate(); // 1-31
    const day = current.getDay(); // 0-6 (Sun-Sat)

    // Cron standard: if both dom and dow are restricted, either matching fires.
    // Treat '?' as unrestricted wildcard (matching parseFieldNumbers). A field
    // starting with "*/" is also unrestricted (Vixie star-flag semantics):
    // */1 expands to the full range, so counting it as restricted made the
    // OR arm always true and the other field meaningless (0 12 */1 * 1 fired
    // daily instead of on Mondays).
    const isWild = (f) => f === '*' || f === '?' || (typeof f === 'string' && f.startsWith('*/'));
    const domRestricted = !isWild(res.fields.dom);
    const dowRestricted = !isWild(res.fields.dow);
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
      cronInput.removeAttribute('aria-invalid');
      if (cronExplanation) cronExplanation.textContent = 'Enter a 5-part cron expression above to see the explanation.';
      if (cronNextRuns) cronNextRuns.innerHTML = '<li class="u-dim">Awaiting valid cron expression...</li>';
      if (cronFullOutput) cronFullOutput.textContent = '';
      if (cronCopy) cronCopy.disabled = true;
      return;
    }

    const parsed = parseCron(expr);
    if (!parsed.valid) {
      cronInput.setAttribute('aria-invalid', 'true');
      if (cronExplanation) {
        cronExplanation.innerHTML = `<span class="u-danger">Syntax Error: ${escapeHtml(parsed.error)}</span>`;
      }
      if (cronNextRuns) cronNextRuns.innerHTML = '<li class="u-danger">Invalid cron expression</li>';
      if (cronFullOutput) cronFullOutput.textContent = '';
      if (cronCopy) cronCopy.disabled = true;
      return;
    }
    cronInput.removeAttribute('aria-invalid');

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

  // Debounced: updateUi parses the expression three times (validate/explain/
  // next-runs) and rebuilds three outputs. Running it per keystroke also made
  // the polite live region announce every intermediate state while typing.
  let cronUiTimer = null;
  const scheduleUpdateUi = () => {
    clearTimeout(cronUiTimer);
    cronUiTimer = setTimeout(updateUi, 200);
  };
  cronInput.addEventListener('input', scheduleUpdateUi);
  if (cronCommand) cronCommand.addEventListener('input', scheduleUpdateUi);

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
    cronCopy.addEventListener('click', async () => {
      const text = cronFullOutput ? cronFullOutput.textContent : cronInput.value;
      if (text) {
        const ok = await copyText(text);
        toast(ok ? 'Crontab copied to clipboard' : 'Copy failed');
      }
    });
  }

  // Initial trigger
  updateUi();
}
