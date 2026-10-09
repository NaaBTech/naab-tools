/**
 * NaaB Tools — Core Counters Module
 * Auto-wires `[data-count-for="inputId"]` elements: live "N chars · M size"
 * readouts under large free-text inputs (encoder / hash / JSON). Plain text,
 * never a live region (screen-reader noise on every keystroke), updated on
 * input events with a cheap byte length via TextEncoder.
 */

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function countText(text) {
  const s = String(text == null ? '' : text);
  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(s).length;
  } catch {
    bytes = s.length;
  }
  return `${s.length.toLocaleString('en-US')} chars · ${fmtSize(bytes)}`;
}

export function initCounters() {
  if (window.__naab_counters_inited) return;
  window.__naab_counters_inited = true;

  document.querySelectorAll('[data-count-for]').forEach((out) => {
    const target = document.getElementById(out.dataset.countFor);
    if (!target) return;
    const update = () => {
      try {
        out.textContent = countText(target.value);
      } catch { /* best-effort */ }
    };
    target.addEventListener('input', update);
    update();
  });
}

// Re-syncs every counter with its current field value. Called once after
// tool initialization because deep-link restore fills fields programmatically
// (no input events), which would otherwise leave stale "0 chars" readouts.
export function refreshCounters() {
  try {
    document.querySelectorAll('[data-count-for]').forEach((out) => {
      const target = document.getElementById(out.dataset.countFor);
      if (!target) return;
      out.textContent = countText(target.value);
    });
  } catch { /* best-effort */ }
}
