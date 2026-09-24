/**
 * NaaB Tools — Contact Form Tool Module
 */

import { $, clearChildren, makeBadge } from '../core/utils.js';

export function initContactTool() {
  const form = $('contactForm');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('contactName').value.trim();
    const email = $('contactEmail').value.trim();
    const subj = $('contactSubject').value.trim();
    const msg = $('contactMessage').value.trim();
    const status = $('contactStatus');

    if (!name || !email || !subj || !msg) {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Missing fields'));
      status.appendChild(document.createTextNode(' Please fill out all fields.'));
      return;
    }

    const body = `Name: ${name}\nEmail: ${email}\n\nMessage:\n${msg}`;
    const mailto = `mailto:tools@naabtech.ir?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
    window.location.href = mailto;

    clearChildren(status);
    status.appendChild(makeBadge('ok', 'Email client opened'));
    status.appendChild(document.createTextNode(' If your email client did not open, please email us directly at tools@naabtech.ir'));
  });
}
