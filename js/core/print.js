/**
 * NaaB Tools — Core Print Module
 * Auto-wires `button[data-action="print"]` to window.print(), and injects
 * a print-only brand header (logo + name + copyright) since the sticky
 * topbar is hidden on paper. Pure enhancement, no dependencies.
 */

import { getRootPath } from './utils.js';

function buildPrintBrand() {
  let root = './';
  try {
    root = getRootPath();
  } catch { /* fall back to relative */ }
  const head = document.createElement('div');
  head.className = 'print-brand';
  head.setAttribute('aria-hidden', 'true');
  const logo = document.createElement('img');
  logo.src = `${root}assets/logo.svg`;
  logo.alt = '';
  logo.width = 32;
  logo.height = 32;
  head.appendChild(logo);
  const name = document.createElement('span');
  name.className = 'print-brand-name';
  name.textContent = 'NaaB Tools';
  head.appendChild(name);
  const copy = document.createElement('span');
  copy.className = 'print-copy';
  copy.textContent = '© 2026 NaaB Tools · https://naabtools.ir/';
  head.appendChild(copy);
  return head;
}

export function initPrint() {
  if (window.__naab_print_inited) return;
  window.__naab_print_inited = true;

  try {
    if (!document.querySelector('.print-brand')) {
      const body = document.body;
      body.insertBefore(buildPrintBrand(), body.firstChild);
    }
  } catch { /* brand header is best-effort */ }

  document.querySelectorAll('button[data-action="print"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        window.print();
      } catch { /* printing is best-effort */ }
    });
  });
}
