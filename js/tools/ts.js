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
 * NaaB Tools — Unix Timestamp Converter Tool Module
 * Bidirectional epoch conversion (seconds/ms auto-detect), live now-clock with
 * background pause, relative-time display, and an accessible custom date-time
 * picker (.dtp) with full keyboard navigation.
 */

import { $, toast, copyText } from '../core/utils.js';

const TS_MAX_INPUT_DIGITS = 30;
const TS_DETECT_LIMIT = 9999999999n;
// Largest scaled input accepted before unit detection: 8.64e21 ns is exactly
// the JS Date limit (±8.64e12 s, ±275k years). The previous 1e21 cap rejected
// valid nanosecond timestamps for years ~33,658+ before scaling even ran;
// the post-scale range check below (TS_DATE_LIMIT_SEC) is the real guard.
const TS_MAX_SCALED = 8640000000000000000000n;
const TS_DATE_LIMIT_SEC = 8640000000000n;

// Shared BigInt epoch scaler (s/ms/µs/ns auto-detect, floor for negatives).
// Returns a seconds BigInt.
function floorDivBig(a, b) {
  const q = a / b;
  const r = a % b;
  return (r !== 0n && ((a < 0n) !== (b < 0n))) ? q - 1n : q;
}

function bigToSec(big) {
  const abs = big < 0n ? -big : big;
  if (abs <= TS_DETECT_LIMIT) return big;
  let s = floorDivBig(big, 1000n);
  if (abs > 9999999999999n) s = floorDivBig(s, 1000n);
  if (abs > 9999999999999999n) s = floorDivBig(s, 1000n);
  return s;
}

// Same unit detection, scaled to milliseconds instead of seconds: a
// 13-digit ms input (1700000000123) must keep its .123 — scaling to whole
// seconds first silently dropped the sub-second part from the date.
function bigToMs(big) {
  const abs = big < 0n ? -big : big;
  if (abs <= TS_DETECT_LIMIT) return big * 1000n;
  let ms = big;
  if (abs > 9999999999999n) ms = floorDivBig(ms, 1000n);
  if (abs > 9999999999999999n) ms = floorDivBig(ms, 1000n);
  return ms;
}

// Pure, shared by the converter and Copy so both accept exactly the same
// values. Digit counting is inherently ambiguous: an 11-12 digit "seconds"
// value for year 2286+ reads as milliseconds (yields a 1970 date). The UI
// documents the 10/13/16/19-digit convention. BigInt keeps µs/ns scaling exact
// and avoids a 100KB paste turning into a costly float conversion on input.
export function parseUnixTimestamp(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return { ok: false, empty: true, error: 'Enter a timestamp first' };
  if (!/^-?\d+$/.test(raw)) return { ok: false, error: 'Enter digits only (seconds or milliseconds)' };
  if (raw.replace(/^-/, '').length > TS_MAX_INPUT_DIGITS) {
    return { ok: false, error: `Value too large — enter a timestamp with ${TS_MAX_INPUT_DIGITS} digits or fewer` };
  }
  try {
    const big = BigInt(raw);
    const abs = big < 0n ? -big : big;
    let secBig = big;
    if (abs > TS_DETECT_LIMIT) {
      if (abs > TS_MAX_SCALED) return { ok: false, error: 'Value too large — enter a smaller timestamp' };
      secBig = bigToSec(big);
      // JS Dates only span ±8.64e12 seconds (±275k years).
      if (secBig > TS_DATE_LIMIT_SEC || secBig < -TS_DATE_LIMIT_SEC) {
        return { ok: false, error: 'Value too large (outside the representable date range)' };
      }
    }
    const seconds = Number(secBig);
    if (!Number.isFinite(seconds)) return { ok: false, error: 'Invalid timestamp' };
    // Milliseconds survive scaling (ms/µs/ns inputs keep their .123);
    // `seconds` stays the floored whole-second value for compatibility.
    const milliseconds = Number(bigToMs(big));
    if (!Number.isFinite(milliseconds)) return { ok: false, error: 'Invalid timestamp' };
    const date = new Date(milliseconds);
    if (Number.isNaN(date.getTime())) return { ok: false, error: 'Invalid timestamp' };
    return { ok: true, raw, seconds, milliseconds, date };
  } catch {
    return { ok: false, error: 'Invalid timestamp' };
  }
}

export function initTsTool() {
  if (window.__naab_ts_inited) return;
  window.__naab_ts_inited = true;
  const tsNowEl = $('tsNow');
  if (!tsNowEl) return;

  function pad(n) { return String(n).padStart(2, '0'); }

  function formatRelativeTime(date) {
    const diff = date.getTime() - Date.now();
    const abs = Math.abs(diff);
    const future = diff > 0;
    const pre = future ? 'in ' : '';
    const suf = future ? '' : ' ago';
    const s = Math.floor(abs / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    const mo = Math.floor(d / 30);
    const y = Math.floor(d / 365);
    if (s < 10) return 'just now';
    if (s < 60) return `${pre}${s} second${s !== 1 ? 's' : ''}${suf}`;
    if (m < 60) return `${pre}${m} minute${m !== 1 ? 's' : ''}${suf}`;
    if (h < 24) return `${pre}${h} hour${h !== 1 ? 's' : ''}${suf}`;
    if (d < 30) return `${pre}${d} day${d !== 1 ? 's' : ''}${suf}`;
    // Day 360-364 yields mo=12 — compare days (not months) so we never
    // print "0 years"; 12 months is shown instead.
    if (d < 365) return `${pre}${mo} month${mo !== 1 ? 's' : ''}${suf}`;
    return `${pre}${y} year${y !== 1 ? 's' : ''}${suf}`;
  }

  // ---------- Live "now" ticker (pauses in background tabs) ----------
  function updateNow() {
    const sec = Math.floor(Date.now() / 1000);
    tsNowEl.textContent = String(sec);
    const sub = $('tsNowSub');
    if (sub) sub.textContent = `${new Date().toUTCString()} · updates every second`;
  }
  updateNow();
  let nowTimer = setInterval(updateNow, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (nowTimer) { clearInterval(nowTimer); nowTimer = null; }
    } else if (!nowTimer) {
      updateNow();
      nowTimer = setInterval(updateNow, 1000);
    }
  });
  // Clear the ticker when the page enters bfcache / unloads (mirrors jwt.js).
  window.addEventListener('pagehide', () => {
    if (nowTimer) { clearInterval(nowTimer); nowTimer = null; }
  });
  // Restart it on bfcache restore: the init guard blocks re-init, so without
  // this the ticker stopped by pagehide would stay frozen on Back-navigation.
  window.addEventListener('pageshow', () => {
    try {
      if (!document.hidden && !nowTimer) {
        updateNow();
        nowTimer = setInterval(updateNow, 1000);
      }
    } catch { /* timer restart is best-effort */ }
  });

  // ---------- Timestamp -> date ----------
  function setTsText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
  }
  function convertTs(ms) {
    const d = new Date(ms);
    if (isNaN(d.getTime())) {
      setTsText('tsUtc', 'Invalid timestamp');
      setTsText('tsLocal', 'Invalid timestamp');
      setTsText('tsIso', 'Invalid timestamp');
      setTsText('tsRelative', '—');
      return;
    }
    // toUTCString/toLocaleString stop at whole seconds — append the
    // millisecond part explicitly so a .123 input displays as .123.
    const msPart = d.getMilliseconds();
    const msSuffix = msPart ? '.' + String(msPart).padStart(3, '0') : '';
    setTsText('tsUtc', msSuffix
      ? d.toUTCString().replace(/ GMT$/, msSuffix + ' GMT')
      : d.toUTCString());
    // 24-hour local format + explicit IANA zone so "local" is never ambiguous.
    // Use h23 (00-23) rather than hour12:false which can render midnight as 24 in some locales.
    let zone = '';
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { zone = ''; }
    let localStr;
    try { localStr = d.toLocaleString(undefined, { hourCycle: 'h23' }); } catch { localStr = d.toLocaleString(undefined, { hour12: false }); }
    setTsText('tsLocal', localStr + msSuffix + (zone ? ` (${zone})` : ''));
    setTsText('tsIso', d.toISOString());
    setTsText('tsRelative', formatRelativeTime(d));
  }

  const tsUnixInput = $('tsUnixInput');
  function showTsError(message) {
    setTsText('tsUtc', message);
    setTsText('tsLocal', '—');
    setTsText('tsIso', '—');
    setTsText('tsRelative', '—');
  }
  function updateFromUnix() {
    if (!tsUnixInput) return;
    const parsed = parseUnixTimestamp(tsUnixInput.value);
    if (parsed.ok) {
      convertTs(parsed.milliseconds);
      return;
    }
    showTsError(parsed.empty ? '—' : parsed.error);
  }
  function syncTsCopy() {
    const btn = $('tsCopy');
    if (!btn) return;
    const raw = ((tsUnixInput && tsUnixInput.value) || '').trim();
    let copyable = false;
    if (raw) {
      copyable = parseUnixTimestamp(raw).ok;
    } else {
      const picked = (($('tsFromdate') && $('tsFromdate').textContent) || '').trim();
      copyable = /^-?\d+$/.test(picked);
    }
    btn.disabled = !copyable;
  }
  if (tsUnixInput) tsUnixInput.addEventListener('input', () => { updateFromUnix(); syncTsCopy(); });

  // ---------- Custom date-time picker (.dtp) ----------
  const dtp = $('tsDtp');
  const dtpTrigger = $('tsDtpTrigger');
  const dtpText = $('tsDtpText');
  const dtpPanel = $('tsDtpPanel');
  const dtpTitle = $('tsDtpTitle');
  const dtpDow = $('tsDtpDow');
  const dtpGrid = $('tsDtpGrid');
  const dtpHour = $('tsDtpHour');
  const dtpMin = $('tsDtpMin');

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOWS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  // Selection (sel*) vs. viewed calendar page (view*).
  let selYear = 0, selMonth = 0, selDay = 0, selHour = 0, selMin = 0;
  let viewYear = 0, viewMonth = 0;
  let dtpHasValue = false;

  // new Date(y, m, ...) maps years 0-99 to 1900+y, which would desync the
  // displayed year from the converted timestamp (and skew grid weekdays).
  // setFullYear treats 0-99 literally, keeping every path consistent.
  function ymd(y, m, d) {
    const dt = new Date(0);
    dt.setFullYear(y, m, d);
    dt.setHours(0, 0, 0, 0);
    return dt;
  }

  function fmtDtpText() {
    if (!dtpText) return;
    if (!dtpHasValue) {
      dtpText.textContent = 'Select date & time';
      dtpText.classList.add('empty');
      return;
    }
    dtpText.classList.remove('empty');
    dtpText.textContent = `${selYear}-${pad(selMonth + 1)}-${pad(selDay)} ${pad(selHour)}:${pad(selMin)}`;
  }

  function renderDow() {
    if (!dtpDow) return;
    dtpDow.innerHTML = DOWS.map((d) => `<span>${d}</span>`).join('');
  }

  function renderGrid() {
    if (!dtpGrid) return;
    const startDow = ymd(viewYear, viewMonth, 1).getDay();
    const daysInMonth = ymd(viewYear, viewMonth + 1, 0).getDate();
    const prevDays = ymd(viewYear, viewMonth, 0).getDate();
    const today = new Date();
    // Accessible name carries today/selected state (the .today/.selected
    // classes are visual only), and today gets aria-current="date".
    const dayButton = (y, m, d, cls, tabIndex) => {
      const isToday = today.getFullYear() === y && today.getMonth() === m && today.getDate() === d;
      const isSelected = dtpHasValue && selYear === y && selMonth === m && selDay === d;
      const state = [isToday ? 'today' : '', isSelected ? 'selected' : ''].filter(Boolean).join(', ');
      const label = `Select ${y}-${pad(m + 1)}-${pad(d)}${state ? ` (${state})` : ''}`;
      const current = isToday ? ' aria-current="date"' : '';
      return `<button class="${cls}" type="button" tabindex="${tabIndex}" data-y="${y}" data-m="${m}" data-d="${d}" aria-label="${label}"${current}>${d}</button>`;
    };
    let html = '';
    for (let i = 0; i < startDow; i++) {
      const day = prevDays - startDow + i + 1;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      html += dayButton(py, pm, day, 'dtp-day other', '-1');
    }
    // Roving tabindex: exactly one current-month day button is in the Tab
    // order (selected day, else today, else the 1st); arrow keys move focus
    // within the grid. Without this, Tab walks every day button (~30 stops).
    let rovingDay = 1;
    if (dtpHasValue && selYear === viewYear && selMonth === viewMonth) rovingDay = selDay;
    else if (today.getFullYear() === viewYear && today.getMonth() === viewMonth) rovingDay = today.getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      let cls = 'dtp-day';
      if (today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === d) cls += ' today';
      if (dtpHasValue && selYear === viewYear && selMonth === viewMonth && selDay === d) cls += ' selected';
      html += dayButton(viewYear, viewMonth, d, cls, d === rovingDay ? '0' : '-1');
    }
    const total = startDow + daysInMonth;
    const rem = (7 - (total % 7)) % 7;
    for (let j = 1; j <= rem; j++) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      html += dayButton(ny, nm, j, 'dtp-day other', '-1');
    }
    dtpGrid.innerHTML = html;
  }

  function renderTitle() {
    if (!dtpTitle) return;
    dtpTitle.textContent = `${MONTHS[viewMonth]} ${viewYear}`;
    // Announce month changes to screen readers (grid itself has no live region).
    try { dtpTitle.setAttribute('aria-live', 'polite'); } catch { /* ignore */ }
  }

  function renderDtp() { renderTitle(); renderGrid(); }

  function updateFromDate() {
    try {
      const outEl = $('tsFromdate');
      const note = $('tsDstNote');
      if (!outEl) return;
      if (!dtpHasValue) {
        outEl.textContent = '—';
        if (note) { note.textContent = ''; note.classList.add('is-hidden'); }
        return;
      }
      const d = ymd(selYear, selMonth, selDay);
      d.setHours(selHour, selMin, 0, 0);
      if (isNaN(d.getTime())) {
        outEl.textContent = '—';
        if (note) { note.textContent = ''; note.classList.add('is-hidden'); }
        return;
      }
      outEl.textContent = String(Math.floor(d.getTime() / 1000));
      // DST spring-forward gap: setHours silently normalizes a nonexistent
      // local time (02:30 -> 03:30), so the displayed selection and the
      // emitted epoch would disagree by an hour with no indication.
      // DST fall-back fold is the mirror problem: the selected wall time
      // occurs TWICE, and setHours silently picks one occurrence — say
      // which one the timestamp is for.
      if (note) {
        const shifted = d.getFullYear() !== selYear || d.getMonth() !== selMonth ||
          d.getDate() !== selDay || d.getHours() !== selHour || d.getMinutes() !== selMin;
        let foldNote = '';
        if (!shifted) {
          const sameWall = (t) => {
            const o = new Date(t);
            return o.getFullYear() === selYear && o.getMonth() === selMonth &&
              o.getDate() === selDay && o.getHours() === selHour && o.getMinutes() === selMin;
          };
          // Fold width is usually 1h (30m in some zones): probe both ways.
          const deltas = [30, 60, 90, 120].map((m) => m * 60000);
          const earlier = deltas.some((ms) => sameWall(d.getTime() - ms));
          const later = deltas.some((ms) => sameWall(d.getTime() + ms));
          if (earlier || later) {
            foldNote = `Note: ${pad(selHour)}:${pad(selMin)} occurs twice on this date in your time zone (daylight-saving fall-back) — the timestamp above is for the ${earlier ? 'second' : 'first'} occurrence.`;
          }
        }
        note.classList.toggle('is-hidden', !shifted && !foldNote);
        if (shifted) {
          // Full resulting date, not just the time: a whole skipped date
          // (e.g. Pacific/Apia 2011-12-30) lands on a different DAY, and
          // a time-only note hid that entirely.
          const selDate = `${selYear}-${pad(selMonth + 1)}-${pad(selDay)}`;
          const resDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
          note.textContent = `Note: ${selDate} ${pad(selHour)}:${pad(selMin)} does not exist in your time zone (daylight-saving gap) — the timestamp above is for ${resDate} ${pad(d.getHours())}:${pad(d.getMinutes())} local time.`;
        } else if (foldNote) {
          note.textContent = foldNote;
        }
      }
    } finally {
      syncTsCopy();
    }
  }

  function setDtpDate(y, m, d) {
    selYear = y; selMonth = m; selDay = d; dtpHasValue = true;
    viewYear = y; viewMonth = m;
    renderDtp(); fmtDtpText(); updateFromDate();
  }

  function setDtpTime(h, mi) {
    // Typing a time before picking a date must not create a year-0/1899
    // artifact: default the date part to today on first time input.
    if (!dtpHasValue) {
      const d = new Date();
      selYear = d.getFullYear(); selMonth = d.getMonth(); selDay = d.getDate();
      viewYear = selYear; viewMonth = selMonth;
      dtpHasValue = true;
      renderDtp();
    }
    selHour = h; selMin = mi; dtpHasValue = true;
    fmtDtpText(); updateFromDate();
  }

  function clampSpin(input, min, max) {
    if (!input) return;
    const v = parseInt(input.value, 10);
    if (!Number.isFinite(v) || v < min) input.value = pad(min);
    else if (v > max) input.value = pad(max);
    else input.value = pad(v);
  }

  function spinStep(input, delta, min, max) {
    if (!input) return;
    // Stepping a time before picking a date defaults the date part to
    // today (same as typing a time in setDtpTime) instead of leaving the
    // picker valueless with a year-0 selection behind the scenes.
    if (!dtpHasValue) {
      const d = new Date();
      selYear = d.getFullYear(); selMonth = d.getMonth(); selDay = d.getDate();
      viewYear = selYear; viewMonth = selMonth;
      dtpHasValue = true;
      renderDtp();
    }
    let v = parseInt(input.value, 10);
    if (!Number.isFinite(v)) v = min;
    v += delta;
    if (v < min) v = max;
    if (v > max) v = min;
    input.value = pad(v);
    // Only update the spun unit from its own input — never reset the other
    // unit from a possibly-empty field (e.g. stepping minutes must not zero hours).
    if (input === dtpHour) selHour = v;
    else if (input === dtpMin) selMin = v;
    else {
      selHour = parseInt(dtpHour.value, 10);
      if (!Number.isFinite(selHour)) selHour = 0;
      selMin = parseInt(dtpMin.value, 10);
      if (!Number.isFinite(selMin)) selMin = 0;
    }
    fmtDtpText(); updateFromDate();
  }

  function openDtp() {
    if (!dtp || !dtpTrigger || !dtpGrid) return;
    dtp.classList.add('open');
    dtpTrigger.setAttribute('aria-expanded', 'true');
    // Flip the panel left when the trigger sits near the right viewport edge
    try {
      if (dtpPanel) dtpPanel.classList.remove('align-right');
      renderDtp();
      if (dtpPanel) {
        const r = dtpPanel.getBoundingClientRect();
        if (r.right > window.innerWidth - 8) dtpPanel.classList.add('align-right');
      }
    } catch { renderDtp(); }
    const target = dtpGrid.querySelector('.dtp-day.selected')
      || dtpGrid.querySelector('.dtp-day.today')
      || dtpGrid.querySelector('.dtp-day:not(.other)');
    if (target && target.focus) target.focus({ preventScroll: true });
  }

  function closeDtp() {
    if (!dtp || !dtpTrigger) return;
    const wasOpen = dtp.classList.contains('open');
    dtp.classList.remove('open');
    dtpTrigger.setAttribute('aria-expanded', 'false');
    if (wasOpen && dtp.contains(document.activeElement)) dtpTrigger.focus();
  }

  function toggleDtp() {
    if (dtp.classList.contains('open')) closeDtp();
    else openDtp();
  }

  // Keyboard navigation inside the calendar grid (date-picker pattern).
  // Arrow/Home/End/Page keys move FOCUS only — the value changes solely on
  // Enter/Space/click, so browsing the calendar never rewrites the timestamp.
  function dtpFocusDate(y, m, d) {
    const last = ymd(y, m + 1, 0).getDate();
    const dd = Math.min(Math.max(d, 1), last);
    if (y !== viewYear || m !== viewMonth) {
      viewYear = y;
      viewMonth = m;
      renderDtp();
    }
    const btn = dtpGrid.querySelector(`.dtp-day[data-y="${y}"][data-m="${m}"][data-d="${dd}"]`);
    if (btn && btn.focus) btn.focus();
  }

  function pageShift(y, m, d, delta) {
    const base = ymd(y, m + delta, 1);
    const last = ymd(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    dtpFocusDate(base.getFullYear(), base.getMonth(), Math.min(d, last));
  }

  if (dtp && dtpTrigger && dtpPanel && dtpGrid) {
    dtpTrigger.addEventListener('click', toggleDtp);

    // Outside-close. Pointer clicks are resolved from the mousedown target
    // because picking a day re-renders the grid, detaching the clicked node
    // before the click bubbles here. Keyboard activation (Enter/Space on the
    // trigger or a day) fires a click with no mousedown, so it falls back to
    // the live event target — otherwise it would open and close in one go.
    let dtpPointerInside = false;
    document.addEventListener('mousedown', (e) => { dtpPointerInside = dtp.contains(e.target); });
    document.addEventListener('click', (e) => {
      const inside = dtpPointerInside || dtp.contains(e.target);
      dtpPointerInside = false;
      if (!inside) closeDtp();
    });
    // Only steal Escape when the picker is open and focused inside it.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dtp.classList.contains('open') && dtp.contains(document.activeElement)) {
        e.stopPropagation();
        closeDtp();
      }
    });

    // Trap Tab/Shift+Tab inside the open role="dialog" panel so focus cannot
    // leak behind the floating picker until Escape/Done/outside-click closes it.
    dtpPanel.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !dtp.classList.contains('open')) return;
      const focusables = Array.from(dtpPanel.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), [tabindex="0"]'
      )).filter((el) => el.offsetParent !== null && !el.closest('[aria-hidden="true"]'));
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    // Delegated day selection (survives innerHTML re-renders).
    // A second click on the SAME day within 500 ms confirms immediately
    // (same as Done). Timing is tracked manually because native dblclick
    // is unreliable here: every click re-renders the grid, replacing the
    // button node mid-gesture so the browser never fires dblclick.
    let lastDayClickKey = '';
    let lastDayClickAt = 0;
    dtpGrid.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.dtp-day') : null;
      if (!btn || !btn.dataset) return;
      const y = parseInt(btn.dataset.y, 10);
      const m = parseInt(btn.dataset.m, 10);
      const d = parseInt(btn.dataset.d, 10);
      if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return;
      setDtpDate(y, m, d);
      const key = y + '-' + m + '-' + d;
      const now = Date.now();
      if (key === lastDayClickKey && now - lastDayClickAt < 500) {
        lastDayClickKey = '';
        if (dtpHour && dtpMin) {
          clampSpin(dtpHour, 0, 23);
          clampSpin(dtpMin, 0, 59);
          setDtpTime(parseInt(dtpHour.value, 10), parseInt(dtpMin.value, 10));
        }
        closeDtp();
        return;
      }
      lastDayClickKey = key;
      lastDayClickAt = now;
      const fresh = dtpGrid.querySelector(`.dtp-day[data-y="${y}"][data-m="${m}"][data-d="${d}"]`);
      if (fresh && fresh.focus) fresh.focus({ preventScroll: true });
    });

    dtpGrid.addEventListener('keydown', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.dtp-day') : null;
      if (!btn || !btn.dataset) return;
      const y = parseInt(btn.dataset.y, 10);
      const m = parseInt(btn.dataset.m, 10);
      const d = parseInt(btn.dataset.d, 10);
      if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return;
      const dayShift = (dy, dm) => {
        const nd = ymd(y, m + dm, d + dy);
        dtpFocusDate(nd.getFullYear(), nd.getMonth(), nd.getDate());
      };
      switch (e.key) {
        case 'ArrowLeft': e.preventDefault(); dayShift(-1, 0); break;
        case 'ArrowRight': e.preventDefault(); dayShift(1, 0); break;
        case 'ArrowUp': e.preventDefault(); dayShift(-7, 0); break;
        case 'ArrowDown': e.preventDefault(); dayShift(7, 0); break;
        case 'Home': e.preventDefault(); dtpFocusDate(y, m, 1); break;
        case 'End': e.preventDefault(); dtpFocusDate(y, m, ymd(y, m + 1, 0).getDate()); break;
        case 'PageUp': e.preventDefault(); pageShift(y, m, d, -1); break;
        case 'PageDown': e.preventDefault(); pageShift(y, m, d, 1); break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          setDtpDate(y, m, d);
          closeDtp();
          break;
        default: break;
      }
    });

    $('tsDtpPrev')?.addEventListener('click', () => {
      viewMonth--;
      if (viewMonth < 0) { viewMonth = 11; viewYear--; }
      renderDtp();
    });
    $('tsDtpNext')?.addEventListener('click', () => {
      viewMonth++;
      if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      renderDtp();
    });

    $('tsDtpHourUp')?.addEventListener('click', () => spinStep(dtpHour, 1, 0, 23));
    $('tsDtpHourDown')?.addEventListener('click', () => spinStep(dtpHour, -1, 0, 23));
    $('tsDtpMinUp')?.addEventListener('click', () => spinStep(dtpMin, 1, 0, 59));
    $('tsDtpMinDown')?.addEventListener('click', () => spinStep(dtpMin, -1, 0, 59));

    // Live update while typing, clamp on blur/change.
    // Read the *other* field from the DOM (not stale sel*) so clearing one
    // box never corrupts the other unit mid-typing.
    if (dtpHour) dtpHour.addEventListener('input', () => {
      let v = parseInt(dtpHour.value, 10);
      if (!Number.isFinite(v)) v = 0;
      let other = dtpMin ? parseInt(dtpMin.value, 10) : selMin;
      if (!Number.isFinite(other)) other = selMin;
      setDtpTime(Math.max(0, Math.min(23, v)), Math.max(0, Math.min(59, other)));
    });
    if (dtpMin) dtpMin.addEventListener('input', () => {
      let v = parseInt(dtpMin.value, 10);
      if (!Number.isFinite(v)) v = 0;
      let other = dtpHour ? parseInt(dtpHour.value, 10) : selHour;
      if (!Number.isFinite(other)) other = selHour;
      setDtpTime(Math.max(0, Math.min(23, other)), Math.max(0, Math.min(59, v)));
    });
    if (dtpHour) {
      dtpHour.addEventListener('change', () => { clampSpin(dtpHour, 0, 23); setDtpTime(parseInt(dtpHour.value, 10), selMin); });
      dtpHour.addEventListener('blur', () => { clampSpin(dtpHour, 0, 23); setDtpTime(parseInt(dtpHour.value, 10), selMin); });
    }
    if (dtpMin) {
      dtpMin.addEventListener('change', () => { clampSpin(dtpMin, 0, 59); setDtpTime(selHour, parseInt(dtpMin.value, 10)); });
      dtpMin.addEventListener('blur', () => { clampSpin(dtpMin, 0, 59); setDtpTime(selHour, parseInt(dtpMin.value, 10)); });
    }

    $('tsDtpToday')?.addEventListener('click', () => {
      const d = new Date();
      setDtpDate(d.getFullYear(), d.getMonth(), d.getDate());
      setDtpTime(d.getHours(), d.getMinutes());
      if (dtpHour) dtpHour.value = pad(selHour);
      if (dtpMin) dtpMin.value = pad(selMin);
    });
    $('tsDtpDone')?.addEventListener('click', () => {
      if (dtpHour) clampSpin(dtpHour, 0, 23);
      if (dtpMin) clampSpin(dtpMin, 0, 59);
      setDtpTime(dtpHour ? parseInt(dtpHour.value, 10) : selHour, dtpMin ? parseInt(dtpMin.value, 10) : selMin);
      closeDtp();
    });

    function resetToNow() {
      const now = Math.floor(Date.now() / 1000);
      if (tsUnixInput) {
        tsUnixInput.value = String(now);
        updateFromUnix();
      }
      const d = new Date();
      selYear = d.getFullYear(); selMonth = d.getMonth(); selDay = d.getDate();
      selHour = d.getHours(); selMin = d.getMinutes();
      viewYear = selYear; viewMonth = selMonth;
      dtpHasValue = true;
      if (dtpHour) dtpHour.value = pad(selHour);
      if (dtpMin) dtpMin.value = pad(selMin);
      renderDtp(); fmtDtpText(); updateFromDate();
    }

    if ($('tsNowBtn')) {
      $('tsNowBtn').addEventListener('click', resetToNow);
    }

    if ($('tsSample')) {
      $('tsSample').addEventListener('click', () => {
        if (!tsUnixInput) return;
        // Load only: do not silently run the conversion. Clear the previous
        // conversion so the sample is never shown beside unrelated results.
        tsUnixInput.value = '1700000000';
        showTsError('—');
        syncTsCopy();
        tsUnixInput.focus();
        toast('Example loaded — edit the field to convert it');
      });
    }

    renderDow();
    resetToNow();
    // Sync initial defaults so pwa.js controllerchange dirty check treats an
    // untouched /ts/ page as clean instead of blocking reloads permanently.
    if (tsUnixInput) tsUnixInput.defaultValue = tsUnixInput.value;
    if (dtpHour) dtpHour.defaultValue = dtpHour.value;
    if (dtpMin) dtpMin.defaultValue = dtpMin.value;
    syncTsCopy();
  }

  if ($('tsCopy')) {
    $('tsCopy').addEventListener('click', async () => {
      const v = ((tsUnixInput && tsUnixInput.value) || '').trim();
      if (v) {
        // Copy only values the converter itself accepts. Digit shape alone is
        // not enough: a 31-digit paste used to be copied even while the result
        // pane said "Value too large".
        const parsed = parseUnixTimestamp(v);
        if (!parsed.ok) {
          toast('Nothing to copy — ' + parsed.error);
          return;
        }
        const ok = await copyText(v);
        toast(ok ? 'Timestamp copied!' : 'Copy failed');
        return;
      }
      // Only an empty top field falls back to the picker result. Falling back
      // on malformed input would silently copy an unrelated previous date.
      const picked = (($('tsFromdate') && $('tsFromdate').textContent) || '').trim();
      if (/^-?\d+$/.test(picked)) {
        const ok = await copyText(picked);
        toast(ok ? 'Timestamp copied!' : 'Copy failed');
        return;
      }
      toast('Nothing to copy — enter a valid timestamp first');
    });
  }
}
