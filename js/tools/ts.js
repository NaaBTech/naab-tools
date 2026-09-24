/**
 * NaaB Tools — Unix Timestamp Converter Tool Module
 * Bidirectional epoch conversion (seconds/ms auto-detect), live now-clock with
 * background pause, relative-time display, and an accessible custom date-time
 * picker (.dtp) with full keyboard navigation.
 */

import { $, toast, copyText } from '../core/utils.js';

export function initTsTool() {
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
    if (s < 60) return `${pre}${s} seconds${suf}`;
    if (m < 60) return `${pre}${m} minute${m !== 1 ? 's' : ''}${suf}`;
    if (h < 24) return `${pre}${h} hour${h !== 1 ? 's' : ''}${suf}`;
    if (d < 30) return `${pre}${d} day${d !== 1 ? 's' : ''}${suf}`;
    if (mo < 12) return `${pre}${mo} month${mo !== 1 ? 's' : ''}${suf}`;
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

  // ---------- Timestamp -> date ----------
  function convertTs(sec) {
    const d = new Date(sec * 1000);
    if (isNaN(d.getTime())) {
      $('tsUtc').textContent = 'Invalid timestamp';
      $('tsLocal').textContent = 'Invalid timestamp';
      $('tsIso').textContent = 'Invalid timestamp';
      if ($('tsRelative')) $('tsRelative').textContent = '—';
      return;
    }
    $('tsUtc').textContent = d.toUTCString();
    // Forced 24-hour local format for consistency across locales.
    $('tsLocal').textContent = d.toLocaleString(undefined, { hour12: false });
    $('tsIso').textContent = d.toISOString();
    if ($('tsRelative')) $('tsRelative').textContent = formatRelativeTime(d);
  }

  const tsUnixInput = $('tsUnixInput');
  function updateFromUnix() {
    const v = tsUnixInput.value.trim();
    if (!v) {
      $('tsUtc').textContent = '—';
      $('tsLocal').textContent = '—';
      $('tsIso').textContent = '—';
      if ($('tsRelative')) $('tsRelative').textContent = '—';
      return;
    }
    if (!/^-?\d+$/.test(v)) {
      $('tsUtc').textContent = 'Enter digits only (seconds or milliseconds)';
      $('tsLocal').textContent = '—';
      $('tsIso').textContent = '—';
      if ($('tsRelative')) $('tsRelative').textContent = '—';
      return;
    }
    let n = parseInt(v, 10);
    if (!Number.isFinite(n)) {
      $('tsUtc').textContent = '—';
      $('tsLocal').textContent = '—';
      $('tsIso').textContent = '—';
      if ($('tsRelative')) $('tsRelative').textContent = '—';
      return;
    }
    // Auto-detect milliseconds vs seconds (10 vs 13 digits).
    if (Math.abs(n) > 9999999999) n = Math.floor(n / 1000);
    convertTs(n);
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

  function fmtDtpText() {
    if (!dtpHasValue) {
      dtpText.textContent = 'Select date & time';
      dtpText.classList.add('empty');
      return;
    }
    dtpText.classList.remove('empty');
    dtpText.textContent = `${selYear}-${pad(selMonth + 1)}-${pad(selDay)} ${pad(selHour)}:${pad(selMin)}`;
  }

  function renderDow() {
    dtpDow.innerHTML = DOWS.map((d) => `<span>${d}</span>`).join('');
  }

  function renderGrid() {
    const startDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();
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
    dtpTitle.textContent = `${MONTHS[viewMonth]} ${viewYear}`;
  }

  function renderDtp() { renderTitle(); renderGrid(); }

  function updateFromDate() {
    if (!dtpHasValue) {
      $('tsFromdate').textContent = '—';
      return;
    }
    const d = new Date(selYear, selMonth, selDay, selHour, selMin);
    if (isNaN(d.getTime())) {
      $('tsFromdate').textContent = '—';
      return;
    }
    $('tsFromdate').textContent = String(Math.floor(d.getTime() / 1000));
  }

  function setDtpDate(y, m, d) {
    selYear = y; selMonth = m; selDay = d; dtpHasValue = true;
    viewYear = y; viewMonth = m;
    renderDtp(); fmtDtpText(); updateFromDate();
  }

  function setDtpTime(h, mi) {
    selHour = h; selMin = mi; dtpHasValue = true;
    fmtDtpText(); updateFromDate();
  }

  function clampSpin(input, min, max) {
    const v = parseInt(input.value, 10);
    if (!Number.isFinite(v) || v < min) input.value = pad(min);
    else if (v > max) input.value = pad(max);
    else input.value = pad(v);
  }

  function spinStep(input, delta, min, max) {
    let v = parseInt(input.value, 10);
    if (!Number.isFinite(v)) v = min;
    v += delta;
    if (v < min) v = max;
    if (v > max) v = min;
    input.value = pad(v);
    selHour = parseInt(dtpHour.value, 10) || 0;
    selMin = parseInt(dtpMin.value, 10) || 0;
    fmtDtpText(); updateFromDate();
  }

  function openDtp() {
    dtp.classList.add('open');
    dtpTrigger.setAttribute('aria-expanded', 'true');
    renderDtp();
    const target = dtpGrid.querySelector('.dtp-day.selected')
      || dtpGrid.querySelector('.dtp-day.today')
      || dtpGrid.querySelector('.dtp-day:not(.other)');
    if (target && target.focus) target.focus({ preventScroll: true });
  }

  function closeDtp() {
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
  function dtpFocusDate(y, m, d) {
    setDtpDate(y, m, d);
    const btn = dtpGrid.querySelector(`.dtp-day[data-y="${y}"][data-m="${m}"][data-d="${d}"]`);
    if (btn && btn.focus) btn.focus();
  }

  function pageShift(y, m, d, delta) {
    const base = new Date(y, m + delta, 1);
    const last = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    dtpFocusDate(base.getFullYear(), base.getMonth(), Math.min(d, last));
  }

  if (dtp && dtpTrigger && dtpPanel) {
    dtpTrigger.addEventListener('click', toggleDtp);

    // Outside-close via mousedown flag (robust against stopPropagation gaps).
    let dtpInside = false;
    document.addEventListener('mousedown', (e) => { dtpInside = dtp.contains(e.target); });
    document.addEventListener('click', () => {
      if (dtpInside) { dtpInside = false; return; }
      closeDtp();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDtp(); });

    // Delegated day selection (survives innerHTML re-renders).
    dtpGrid.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.dtp-day') : null;
      if (!btn || !btn.dataset) return;
      const y = parseInt(btn.dataset.y, 10);
      const m = parseInt(btn.dataset.m, 10);
      const d = parseInt(btn.dataset.d, 10);
      if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return;
      setDtpDate(y, m, d);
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
        const nd = new Date(y, m + dm, d + dy);
        dtpFocusDate(nd.getFullYear(), nd.getMonth(), nd.getDate());
      };
      switch (e.key) {
        case 'ArrowLeft': e.preventDefault(); dayShift(-1, 0); break;
        case 'ArrowRight': e.preventDefault(); dayShift(1, 0); break;
        case 'ArrowUp': e.preventDefault(); dayShift(-7, 0); break;
        case 'ArrowDown': e.preventDefault(); dayShift(7, 0); break;
        case 'Home': e.preventDefault(); dtpFocusDate(y, m, 1); break;
        case 'End': e.preventDefault(); dtpFocusDate(y, m, new Date(y, m + 1, 0).getDate()); break;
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

    $('tsDtpPrev').addEventListener('click', () => {
      viewMonth--;
      if (viewMonth < 0) { viewMonth = 11; viewYear--; }
      renderDtp();
    });
    $('tsDtpNext').addEventListener('click', () => {
      viewMonth++;
      if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      renderDtp();
    });

    $('tsDtpHourUp').addEventListener('click', () => spinStep(dtpHour, 1, 0, 23));
    $('tsDtpHourDown').addEventListener('click', () => spinStep(dtpHour, -1, 0, 23));
    $('tsDtpMinUp').addEventListener('click', () => spinStep(dtpMin, 1, 0, 59));
    $('tsDtpMinDown').addEventListener('click', () => spinStep(dtpMin, -1, 0, 59));

    // Live update while typing, clamp on blur/change.
    dtpHour.addEventListener('input', () => {
      let v = parseInt(dtpHour.value, 10);
      if (!Number.isFinite(v)) v = 0;
      setDtpTime(Math.max(0, Math.min(23, v)), selMin);
    });
    dtpMin.addEventListener('input', () => {
      let v = parseInt(dtpMin.value, 10);
      if (!Number.isFinite(v)) v = 0;
      setDtpTime(selHour, Math.max(0, Math.min(59, v)));
    });
    dtpHour.addEventListener('change', () => { clampSpin(dtpHour, 0, 23); setDtpTime(parseInt(dtpHour.value, 10), selMin); });
    dtpMin.addEventListener('change', () => { clampSpin(dtpMin, 0, 59); setDtpTime(selHour, parseInt(dtpMin.value, 10)); });
    dtpHour.addEventListener('blur', () => { clampSpin(dtpHour, 0, 23); setDtpTime(parseInt(dtpHour.value, 10), selMin); });
    dtpMin.addEventListener('blur', () => { clampSpin(dtpMin, 0, 59); setDtpTime(selHour, parseInt(dtpMin.value, 10)); });

    $('tsDtpToday').addEventListener('click', () => {
      const d = new Date();
      setDtpDate(d.getFullYear(), d.getMonth(), d.getDate());
      setDtpTime(d.getHours(), d.getMinutes());
      dtpHour.value = pad(selHour);
      dtpMin.value = pad(selMin);
    });
    $('tsDtpDone').addEventListener('click', () => {
      clampSpin(dtpHour, 0, 23);
      clampSpin(dtpMin, 0, 59);
      setDtpTime(parseInt(dtpHour.value, 10), parseInt(dtpMin.value, 10));
      closeDtp();
    });

    function resetToNow() {
      const now = Math.floor(Date.now() / 1000);
      tsUnixInput.value = String(now);
      updateFromUnix();
      const d = new Date();
      selYear = d.getFullYear(); selMonth = d.getMonth(); selDay = d.getDate();
      selHour = d.getHours(); selMin = d.getMinutes();
      viewYear = selYear; viewMonth = selMonth;
      dtpHasValue = true;
      dtpHour.value = pad(selHour);
      dtpMin.value = pad(selMin);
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
      const v = (tsUnixInput.value || '').trim();
      if (!v) {
        toast('Nothing to copy');
        return;
      }
      const ok = await copyText(v);
      toast(ok ? 'Timestamp copied!' : 'Copy failed');
    });
  }
}
