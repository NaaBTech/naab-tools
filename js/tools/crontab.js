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

// Object.hasOwn is ES2022 (Safari 15.4+); fall back for older engines.
const hasOwn = (o, k) => (Object.hasOwn ? Object.hasOwn(o, k) : Object.prototype.hasOwnProperty.call(o, k));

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
function parseFieldNumbers(fieldStr, minVal, maxVal, isMonth = false, isDow = false, allowQuestion = false) {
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

    if (rangePart === '?') {
      // '?' ("no specific value") is a Quartz day-field marker only — it
      // has no meaning in minute/hour/month, where it silently behaved
      // like '*' ('? ? ? ? ?' parsed as every minute).
      if (!allowQuestion) {
        throw new Error("'?' is only allowed in the day-of-month and day-of-week fields");
      }
      start = minVal;
      end = maxVal;
    } else if (rangePart === '*') {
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
      // Wrapped range (e.g. 6-1 for Sat-Mon). The step CONTINUES across
      // the wrap (50-10/7 -> 50, 57, 4) instead of restarting at minVal
      // (which produced 50, 57, 0, 7 — a different, undocumented set).
      if (isDow) {
        // Day-of-week 7 is an alias for Sunday (0), so the circle has 7
        // positions, not 8: 6-1 is Sat,Sun,Mon (6,0,1), not 6,7,0.
        const s0 = start % 7;
        const e0 = end % 7;
        const length = ((e0 - s0 + 7) % 7) + 1;
        for (let k = 0; k < length; k += step) addVal((s0 + k) % 7);
      } else {
        const span = maxVal - minVal + 1;
        // Inclusive count of both arms: start..maxVal plus minVal..end.
        // The old +1 dropped the final wrapped value (months 12-1 gave
        // [12] instead of [1, 12]; minutes 50-10 lost the 10).
        const length = (maxVal - start + 1) + (end - minVal + 1);
        for (let k = 0; k < length; k += step) {
          addVal(minVal + ((start - minVal + k) % span));
        }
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
  // hasOwn, not truthiness: "constructor"/"__proto__" would otherwise hit
  // Object.prototype members and throw on .split below (outside the try).
  const resolved = hasOwn(CRON_MACROS, lower) ? CRON_MACROS[lower] : trimmed;

  const parts = resolved.split(/\s+/);
  if (parts.length !== 5) {
    return { valid: false, error: `Expected 5 fields (minute, hour, day of month, month, day of week), got ${parts.length}` };
  }

  try {
    const minutes = parseFieldNumbers(parts[0], 0, 59);
    const hours = parseFieldNumbers(parts[1], 0, 23);
    const dom = parseFieldNumbers(parts[2], 1, 31, false, false, true);
    const months = parseFieldNumbers(parts[3], 1, 12, true);
    const dow = parseFieldNumbers(parts[4], 0, 7, false, true, true);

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
 * True when the schedule can never fire because the selected day-of-month
 * does not exist in any selected month (0 0 31 2 *, 0 0 31 4,6,9,11 *).
 * February counts as 29 days (leap years), so 0 0 29 2 * does occur. When
 * both day fields are restricted the OR rule lets day-of-week rescue an
 * impossible date (0 0 31 2 1 fires on February Mondays), and a star-led
 * day field ANDs — but any real month/day lands on every weekday in some
 * year, so only the month/day existence check decides.
 */
export function cronNeverOccurs(expr) {
  const res = parseCron(expr);
  if (!res.valid) return false;
  const isStarField = (f) => typeof f === 'string' && (f.startsWith('*') || f.startsWith('?'));
  if (!isStarField(res.fields.dom) && !isStarField(res.fields.dow)) return false;
  const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return !res.parsed.months.some((m) => res.parsed.dom.some((d) => d <= maxDay[m - 1]));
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
  // Steps are numbers: '*/01' is every 1, not "every 01" — normalize the
  // captured digits before comparing/printing (parseCron already does).
  const stepMatch = (s) => {
    const m = /^[*?]\/(\d+)$/.exec(s);
    return m ? String(Number(m[1])) : null;
  };
  const minuteStep = stepMatch(minute);
  const hourStep = stepMatch(hour);
  const domStep = stepMatch(dom);
  const monStep = stepMatch(month);
  const hourRangeMatch = /^(\d+)-(\d+)$/.exec(hour);

  // Time explanation
  let timeStr = '';
  if ((minute === '*' || (minuteStep === '1')) && hour === '*') {
    timeStr = 'Every minute';
  } else if (minuteStep && hour === '*') {
    timeStr = `Every ${minuteStep} minutes`;
  } else if (minuteStep && hour !== '*') {
    const unit = minuteStep === '1' ? 'Every minute' : `Every ${minuteStep} minutes`;
    timeStr = hourRangeMatch
      ? `${unit}, between ${fmtHour12Padded(Number(hourRangeMatch[1]))} and ${fmtHour12Padded(Number(hourRangeMatch[2]))}`
      : `${unit}, during hour ${hour}`;
  } else if (minute === '0' && (hour === '*' || (hourStep === '1'))) {
    timeStr = 'Every hour, on the hour';
  } else if (minute === '0' && hourStep) {
    timeStr = `Every ${hourStep} hours, on the hour`;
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

  // Day of month (*/1 is a star field with the full set — saying "every
  // day" next to a restricted dow would contradict the AND day rule).
  let domStr = '';
  if (dom !== '*' && res.parsed.dom.length < 31) {
    if (domStep === '1') {
      domStr = '';
    } else if (domStep === '2') {
      // '*/2' selects odd-numbered days and resets every month (Jan 31 is
      // followed by Feb 1) — "every 2 days" promised a continuous cycle.
      domStr = 'on odd-numbered days of the month';
    } else if (domStep) {
      domStr = `on days ${res.parsed.dom.join(', ')} of the month`;
    } else {
      domStr = `on day ${dom} of the month`;
    }
  }

  // Month
  let monStr = '';
  if (month !== '*') {
    const normMonth = normalizeCronAliases(month, true, false);
    if (monStep) {
      monStr = monStep === '1' ? 'every month' : `every ${monStep} months`;
    } else if (isInt(normMonth)) {
      const mNum = Number(normMonth);
      monStr = (mNum >= 1 && mNum <= 12) ? `in ${MONTH_NAMES[mNum - 1]}` : `in month ${month}`;
    } else {
      monStr = `in month ${month}`;
    }
  }

  // Day of week
  let dowStr = '';
  const dowStepMatch = stepMatch(dow);
  if (dow === '*' || res.parsed.dow.length >= 7) {
    dowStr = ''; // full week selected (e.g. *,1) — no restriction to name
  } else if (dowStepMatch === '1') {
    dowStr = ''; // */1 dow is unrestricted for wording purposes (see dom)
  } else if (dowStepMatch) {
    // Name the actual days the step selects (*/2 -> Sun/Tue/Thu/Sat) instead
    // of echoing the raw "*/2" token, which reads as unrestricted.
    const dayNames = res.parsed.dow.map((d) => DAY_NAMES[d]);
    dowStr = `on ${dayNames.join(', ').replace(/, ([^,]*)$/, ' and $1')}`;
  } else if (dow !== '*') {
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

  // Both day fields restricted (neither star-led): cron fires when EITHER
  // matches — a plain comma list reads as AND ("Friday the 13th"), so say
  // "or" explicitly, mirroring getNextCronRuns.
  const isStarField = (f) => typeof f === 'string' && (f.startsWith('*') || f.startsWith('?'));
  // A full-set non-star day field (dom 1-31, dow 0-6) under the OR rule
  // matches every day, so the other field's restriction adds nothing:
  // 0 9 1-31 * 1 runs DAILY, not on Mondays (next-runs already did; the
  // explanation named only Monday). Say every-day explicitly.
  if (!isStarField(dom) && !isStarField(dow) &&
      (res.parsed.dom.length >= 31 || res.parsed.dow.length >= 7)) {
    const fullField = res.parsed.dom.length >= 31 && res.parsed.dow.length >= 7
      ? 'both day fields cover every day'
      : (res.parsed.dom.length >= 31
        ? `day-of-month ${dom} covers every day`
        : `day-of-week ${dow} covers every day`);
    const mid = monStr ? `, ${monStr}` : '';
    return `${timeStr}, every day${mid} (${fullField}, and either day field matching is enough).`;
  }
  if (domStr && dowStr && !isStarField(dom) && !isStarField(dow)) {
    const mid = monStr ? `, ${monStr}` : '';
    return `${timeStr}, ${domStr}${mid}, or ${dowStr} (either day field matching is enough).`;
  }
  const qualifiers = [domStr, monStr, dowStr].filter(Boolean);
  const base = qualifiers.length > 0
    ? `${timeStr}, ${qualifiers.join(', ')}.`
    : `${timeStr}.`;
  // Impossible date (Feb 31): the explanation must not read like a real
  // schedule while the next-runs list stays empty forever.
  if (cronNeverOccurs(expr)) {
    return `${base} Warning: this schedule never occurs — the selected day-of-month does not exist in the selected month(s).`;
  }
  return base;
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
  // Epoch steps, not local-field setters: setMinutes/setHours jump over the
  // repeated wall-clock hour at fall-back (the second 01:00 would be lost).
  current.setTime(current.getTime() + 60000); // Start from next minute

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

    // Vixie/cronie day rule (cron.c): a field whose FIRST character is '*'
    // (bare *, */1, */2, *,15...) sets the DOM_STAR/DOW_STAR flag. When
    // either star flag is set the two fields are AND-ed over their expanded
    // value sets; otherwise (both restricted) they are OR-ed. Treating */2
    // as simply "unrestricted" was wrong twice over: 0 12 * * */2 fired
    // daily instead of Sun/Tue/Thu/Sat, and 0 12 */2 * 1 fired every Monday
    // instead of odd-day Mondays. '?' (Quartz-style, accepted by the parser
    // as a full-range wildcard) counts as a star field with the full set.
    const isStarField = (f) => typeof f === 'string' && (f.startsWith('*') || f.startsWith('?'));
    const domMatch = dom.includes(d);
    const dowMatch = dow.includes(day);
    const dayMatch = (isStarField(res.fields.dom) || isStarField(res.fields.dow))
      ? (domMatch && dowMatch)
      : (domMatch || dowMatch);

    if (!dayMatch) {
      current.setDate(current.getDate() + 1);
      current.setHours(0, 0, 0, 0);
      continue;
    }

    const h = current.getHours(); // 0-23
    if (!hours.includes(h)) {
      // +1h of epoch time, then zero the WALL minute on the copy: a local
      // setHours(+1,0,0,0) setter would skip the repeated fall-back hour,
      // while a bare epoch step would preserve a :37 offset forever and
      // never land on wall minute 0. Zeroing subtracts <60m, so the result
      // stays strictly after `current` (worst case current=hh:59 -> hh+1:00).
      const nextHour = new Date(current.getTime() + 3600000);
      nextHour.setMinutes(0, 0);
      // In sub-hour DST fall-back zones (e.g. -30m) zeroing the wall minute
      // could step <= current; fall back to pure +1h epoch advance if so.
      current.setTime(nextHour.getTime() > current.getTime() ? nextHour.getTime() : current.getTime() + 3600000);
      continue;
    }

    const min = current.getMinutes(); // 0-59
    if (!minutes.includes(min)) {
      current.setTime(current.getTime() + 60000);
      continue;
    }

    results.push(new Date(current.getTime()));
    current.setTime(current.getTime() + 60000);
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

  let cronUiTimer = null;

  function updateUi() {
    clearTimeout(cronUiTimer);
    cronUiTimer = null;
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
        cronNextRuns.innerHTML = cronNeverOccurs(expr)
          ? '<li class="u-dim">This schedule never occurs (the selected day does not exist in the selected month).</li>'
          : '<li class="u-dim">No upcoming execution times found.</li>';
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
      // Flush pending debounced edits so Copy never reads stale output.
      if (cronUiTimer) updateUi();
      if (cronCopy.disabled) return;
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
