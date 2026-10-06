/**
 * NaaB Tools — Contact Form Tool Module
 */

import { $, toast, copyText, clearChildren, makeBadge } from '../core/utils.js';

const CONTACT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isValidContactEmail(email) {
  if (!CONTACT_EMAIL_RE.test(email)) return false;
  // Reject consecutive dots and leading/trailing dots in local/domain parts
  if (email.includes('..')) return false;
  const [local, domain] = email.split('@');
  if (!local || !domain) return false;
  if (local.startsWith('.') || local.endsWith('.')) return false;
  if (domain.startsWith('.') || domain.startsWith('-') || domain.endsWith('.')) return false;
  // Reject per-label leading/trailing hyphens (e.g. user@b-.com, user@-b.com)
  if (domain.split('.').some((lbl) => !lbl || lbl.startsWith('-') || lbl.endsWith('-'))) return false;
  return true;
}

function readContactFields() {
  const nameEl = $('contactName');
  const emailEl = $('contactEmail');
  const subjEl = $('contactSubject');
  const msgEl = $('contactMessage');
  return {
    els: { nameEl, emailEl, subjEl, msgEl },
    name: nameEl ? nameEl.value.trim() : '',
    email: emailEl ? emailEl.value.trim() : '',
    subj: subjEl ? subjEl.value.trim() : '',
    msg: msgEl ? msgEl.value.trim() : '',
  };
}

export function initContactTool() {
  const form = $('contactForm');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { els, name, email, subj, msg } = readContactFields();
    const status = $('contactStatus');
    if (!status) return;

    if (!name || !email || !subj || !msg) {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Missing fields'));
      status.appendChild(document.createTextNode(' Please fill out all fields.'));
      return;
    }

    if (name.length > 100 || email.length > 254 || subj.length > 200 || msg.length > 10000) {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Field too long'));
      status.appendChild(document.createTextNode(' Name ≤100, email ≤254, subject ≤200, message ≤10000 characters.'));
      return;
    }

    if (!isValidContactEmail(email)) {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Invalid email'));
      status.appendChild(document.createTextNode(' Please enter a valid email address.'));
      if (els.emailEl) els.emailEl.focus();
      return;
    }

    const body = `Name: ${name}\nEmail: ${email}\n\nMessage:\n${msg}`;
    const mailto = `mailto:tools@naabtech.ir?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
    if (mailto.length > 2000) {
      clearChildren(status);
      status.appendChild(makeBadge('warn', 'Message too long'));
      status.appendChild(document.createTextNode(' Your message is too long for a mailto: link — please shorten it, use Copy Message below, or email tools@naabtech.ir directly.'));
      return;
    }
    window.location.href = mailto;

    clearChildren(status);
    status.appendChild(makeBadge('ok', 'Email client opened'));
    status.appendChild(document.createTextNode(' If your email client did not open, use Copy Message below and email us directly at tools@naabtech.ir'));
  });

  // Fallback for users without a configured email client: copy the composed
  // message so it can be pasted into any email app. Nothing leaves the browser.
  const copyBtn = $('contactCopy');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const { els, name, email, subj, msg } = readContactFields();
      const status = $('contactStatus');
      if (!status) { toast('Copy failed — please reload the page'); return; }
      if (!name || !email || !subj || !msg) {
        toast('Fill out all fields first');
        const target = (els.nameEl && !name ? els.nameEl : els.emailEl && !email ? els.emailEl : els.subjEl && !subj ? els.subjEl : els.msgEl);
        if (target && typeof target.focus === 'function') target.focus();
        return;
      }
      if (!isValidContactEmail(email)) {
        toast('Please enter a valid email address');
        if (els.emailEl) els.emailEl.focus();
        return;
      }
      const text = `To: tools@naabtech.ir\nSubject: ${subj}\nFrom: ${name} <${email}>\n\n${msg}`;
      if (text.length > 50000) {
        clearChildren(status);
        status.appendChild(makeBadge('warn', 'Message too long'));
        status.appendChild(document.createTextNode(' Please shorten your message before copying.'));
        return;
      }
      toast(await copyText(text) ? 'Message copied — paste it into your email app' : 'Copy failed');
    });
  }

  const resetBtn = form.querySelector('button[type="reset"]');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      const status = $('contactStatus');
      if (status) clearChildren(status);
    });
  }
}
