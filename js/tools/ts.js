/**
 * NaaB Tools — Unix Timestamp Converter Tool Module
 * Bidirectional epoch conversion (seconds/ms auto-detect), live now-clock with
 * background pause, relative-time display, and an accessible custom date-time
 * picker (.dtp) with full keyboard navigation.
 */

import { $, toast, copyText } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink, clearHashParams } from '../core/deeplink.js';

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
  function convertTs(sec) {
    const d = new Date(sec * 1000);
    if (isNaN(d.getTime())) {
      setTsText('tsUtc', 'Invalid timestamp');
      setTsText('tsLocal', 'Invalid timestamp');
      setTsText('tsIso', 'Invalid timestamp');
      setTsText('tsRelative', '—');
      return;
    }
    setTsText('tsUtc', d.toUTCString());
    // 24-hour local format + explicit IANA zone so "local" is never ambiguous.
    let zone = '';
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { zone = ''; }
    setTsText('tsLocal', d.toLocaleString(undefined, { hour12: false }) + (zone ? ` (${zone})` : ''));
    setTsText('tsIso', d.toISOString());
    setTsText('tsRelative', formatRelativeTime(d));
  }

  const tsUnixInput = $('tsUnixInput');
  function updateFromUnix() {
    if (!tsUnixInput) return;
    const v = tsUnixInput.value.trim();
    if (!v) {
      setTsText('tsUtc', '—');
      setTsText('tsLocal', '—');
      setTsText('tsIso', '—');
      setTsText('tsRelative', '—');
      clearHashParams();
      return;
    }
    if (!/^-?\d+$/.test(v)) {
      setTsText('tsUtc', 'Enter digits only (seconds or milliseconds)');
      setTsText('tsLocal', '—');
      setTsText('tsIso', '—');
      setTsText('tsRelative', '—');
      clearHashParams();
      return;
    }
    // Beyond Date-range precision is lost — refuse instead of showing a wrong date.
    // All scaling stays on BigInt (never float), so µs/ns values are exact.
    // DoS guard: cap digit length BEFORE BigInt() — a 100KB paste would burn
    // CPU on decimal->binary conversion on every input event.
    if (v.replace(/^-/, '').length > 30) {
      setTsText('tsUtc', 'Value too large — enter a timestamp with 30 digits or fewer');
      setTsText('tsLocal', '—');
      setTsText('tsIso', '—');
      setTsText('tsRelative', '—');
      return;
    }
    try {
      const big = BigInt(v);
      const abs = big < 0n ? -big : big;
      // s (10d) -> ms (13d) -> µs (16d) -> ns (19d): reduce to seconds with BigInt math.
      let n;
      if (abs > 9999999999n) {
        if (abs > 1000000000000000000000n) {
          setTsText('tsUtc', 'Value too large — enter a smaller timestamp');
          setTsText('tsLocal', '—');
          setTsText('tsIso', '—');
          setTsText('tsRelative', '—');
          return;
        }
        // BigInt division truncates toward zero — floor for negatives so
        // e.g. -1500ms -> -2s (not -1s, which would lose half a second).
        const floorDiv = (a, b) => {
          const q = a / b;
          const r = a % b;
          return (r !== 0n && ((a < 0n) !== (b < 0n))) ? q - 1n : q;
        };
        let secBig = floorDiv(big, 1000n);
        // µs / ns need further divisions — all on BigInt to avoid float error
        if (abs > 9999999999999n) secBig = floorDiv(secBig, 1000n);
        if (abs > 9999999999999999n) secBig = floorDiv(secBig, 1000n);
        // JS Dates only span ±8.64e12 seconds (±275k years) — beyond that
        // new Date() wraps, so refuse instead of showing a wrapped date.
        if (secBig > 8640000000000n || secBig < -8640000000000n) {
          setTsText('tsUtc', 'Value too large (outside the representable date range)');
          setTsText('tsLocal', '—');
          setTsText('tsIso', '—');
          setTsText('tsRelative', '—');
          return;
        }
        n = Number(secBig);
      } else {
        n = Number(big);
      }
      if (!Number.isFinite(n)) throw new Error('nan');
      convertTs(n);
      // NOTE: no automatic URL sync — shared links are explicit via Copy Link.
    } catch {
      setTsText('tsUtc', 'Invalid timestamp');
      setTsText('tsLocal', '—');
      setTsText('tsIso', '—');
      setTsText('tsRelative', '—');
      clearHashParams();
    }
  }
  if (tsUnixInput) tsUnixInput.addEventListener('input', updateFromUnix);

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
    let html = '';
    for (let i = 0; i < startDow; i++) {
      const day = prevDays - startDow + i + 1;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      html += `<button class="dtp-day other" type="button" tabindex="-1" data-y="${py}" data-m="${pm}" data-d="${day}" aria-label="Select ${py}-${pad(pm + 1)}-${pad(day)}">${day}</button>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      let cls = 'dtp-day';
      if (today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === d) cls += ' today';
      if (dtpHasValue && selYear === viewYear && selMonth === viewMonth && selDay === d) cls += ' selected';
      html += `<button class="${cls}" type="button" data-y="${viewYear}" data-m="${viewMonth}" data-d="${d}" aria-label="Select ${viewYear}-${pad(viewMonth + 1)}-${pad(d)}">${d}</button>`;
    }
    const total = startDow + daysInMonth;
    const rem = (7 - (total % 7)) % 7;
    for (let j = 1; j <= rem; j++) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      html += `<button class="dtp-day other" type="button" tabindex="-1" data-y="${ny}" data-m="${nm}" data-d="${j}" aria-label="Select ${ny}-${pad(nm + 1)}-${pad(j)}">${j}</button>`;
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
    const outEl = $('tsFromdate');
    if (!outEl) return;
    if (!dtpHasValue) {
      outEl.textContent = '—';
      return;
    }
    const d = ymd(selYear, selMonth, selDay);
    d.setHours(selHour, selMin, 0, 0);
    if (isNaN(d.getTime())) {
      outEl.textContent = '—';
      return;
    }
    outEl.textContent = String(Math.floor(d.getTime() / 1000));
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

    // Outside-close via mousedown flag (robust against stopPropagation gaps).
    let dtpInside = false;
    document.addEventListener('mousedown', (e) => { dtpInside = dtp.contains(e.target); });
    document.addEventListener('click', () => {
      if (dtpInside) { dtpInside = false; return; }
      closeDtp();
    });
    // Only steal Escape when the picker is open and focused inside it.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dtp.classList.contains('open') && dtp.contains(document.activeElement)) {
        e.stopPropagation();
        closeDtp();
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

    renderDow();
    resetToNow();
  }

  if ($('tsCopy')) {
    $('tsCopy').addEventListener('click', async () => {
      const v = ((tsUnixInput && tsUnixInput.value) || '').trim();
      // Copy only digit input — never placeholder or invalid text
      if (/^-?\d+$/.test(v)) {
        const ok = await copyText(v);
        toast(ok ? 'Timestamp copied!' : 'Copy failed');
        return;
      }
      // Fall back to the picker result: a picked date is copyable even when
      // the top field is empty — tsFromdate holds plain Unix seconds or a
      // non-digit placeholder, never free text.
      const picked = (($('tsFromdate') && $('tsFromdate').textContent) || '').trim();
      if (/^-?\d+$/.test(picked)) {
        const ok = await copyText(picked);
        toast(ok ? 'Timestamp copied!' : 'Copy failed');
        return;
      }
      toast('Nothing to copy — enter a valid timestamp first');
    });
  }

  if ($('tsLink')) {
    $('tsLink').addEventListener('click', async () => {
      const v = ((tsUnixInput && tsUnixInput.value) || '').trim();
      if (!v || !/^-?\d+$/.test(v)) { toast('Nothing to share yet'); return; }
      // Guard against stale-link copy: writeHashParams refuses over-budget hashes
      // (returns false) — clear + abort instead of copying the previous timestamp.
      if (v.replace(/^-/, '').length > 25) { clearHashParams(); toast('Timestamp too long to share'); return; }
      if (!writeHashParams({ ts: v })) { clearHashParams(); toast('Timestamp too long to share'); return; }
      await copyShareLink();
    });
  }

  // Deep-link restore: #ts=... (overrides the "now" default set above)
  try {
    const hp = readHashParams();
    if (hp.ts && /^-?\d{1,25}$/.test(String(hp.ts).trim())) {
      tsUnixInput.value = String(hp.ts).trim();
      updateFromUnix();
      // Keep the calendar in sync so the picker shows the linked date, not "now".
      try {
        const sec = Number((() => {
          const big = BigInt(String(hp.ts).trim());
          const abs = big < 0n ? -big : big;
          if (abs <= 9999999999n) return big;
          const floorDiv = (a, b) => {
            const q = a / b;
            const r = a % b;
            return (r !== 0n && ((a < 0n) !== (b < 0n))) ? q - 1n : q;
          };
          let s = floorDiv(big, 1000n);
          if (abs > 9999999999999n) s = floorDiv(s, 1000n);
          if (abs > 9999999999999999n) s = floorDiv(s, 1000n);
          return s;
        })());
        if (Number.isFinite(sec)) {
          const d = new Date(sec * 1000);
          if (!isNaN(d.getTime()) && dtp) {
            selYear = d.getFullYear(); selMonth = d.getMonth(); selDay = d.getDate();
            selHour = d.getHours(); selMin = d.getMinutes();
            viewYear = selYear; viewMonth = selMonth;
            dtpHasValue = true;
            if (dtpHour) dtpHour.value = pad(selHour);
            if (dtpMin) dtpMin.value = pad(selMin);
            renderDtp(); fmtDtpText(); updateFromDate();
          }
        }
      } catch { /* keep the converted timestamp even if calendar sync fails */ }
    }
  } catch {
    // Ignore malformed deep links
  }
}
