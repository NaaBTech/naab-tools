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
 * NaaB Tools — Contact Form Tool Module
 */

import { $, toast, copyText, clearChildren, makeBadge } from '../core/utils.js';

const CONTACT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidContactEmail(email) {
  if (!CONTACT_EMAIL_RE.test(email)) return false;
  // Reject consecutive dots and leading/trailing dots in local/domain parts
  if (email.includes('..')) return false;
  // "a@b@c.com" splits to 3 parts — still invalid even though destructuring
  // below would silently pick a plausible local/domain pair.
  if (email.split('@').length !== 2) return false;
  const [local, domain] = email.split('@');
  if (!local || !domain) return false;
  if (email.length > 254 || local.length > 64 || domain.length > 253) return false; // RFC 5321 limits
  if (local.startsWith('.') || local.endsWith('.')) return false;
  if (domain.startsWith('.') || domain.startsWith('-') || domain.endsWith('.')) return false;
  // Underscores are legal in the local part but never in a hostname label
  // (user@my_domain.com is not a deliverable domain).
  if (domain.includes('_')) return false;
  // Reject per-label leading/trailing hyphens (e.g. user@b-.com, user@-b.com)
  if (domain.split('.').some((lbl) => !lbl || lbl.length > 63 || lbl.startsWith('-') || lbl.endsWith('-'))) return false;
  // TLD must hold letters (incl. Unicode IDN) or punycode — a numeric TLD
  // (user@example.123) is an IP-shaped string, not a domain.
  const tld = domain.split('.').pop();
  if (!/^(?:[a-z\u00a1-\uffff]{2,63}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?)$/iu.test(tld)) return false;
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
      const target = (els.nameEl && !name ? els.nameEl : els.emailEl && !email ? els.emailEl : els.subjEl && !subj ? els.subjEl : els.msgEl);
      if (target && typeof target.focus === 'function') target.focus();
      return;
    }

    if (name.length > 100 || email.length > 254 || subj.length > 200 || msg.length > 10000) {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Field too long'));
      status.appendChild(document.createTextNode(' Name ≤ 100 chars, Email ≤ 254 chars, Subject ≤ 200 chars, Message ≤ 10,000 chars.'));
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
    let mailto;
    try {
      mailto = `mailto:tools@naabtech.ir?subject=${encodeURIComponent(subj.replace(/\s+/g, ' '))}&body=${encodeURIComponent(body.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n'))}`;
    } catch {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Invalid characters'));
      status.appendChild(document.createTextNode(' Message contains invalid characters — please remove them and try again.'));
      return;
    }
    if (mailto.length > 2000) {
      clearChildren(status);
      status.appendChild(makeBadge('err', 'Message too long'));
      status.appendChild(document.createTextNode(' Your message is too long for a mailto: link — please shorten it, use Copy Message below, or email tools@naabtech.ir directly.'));
      return;
    }
    window.location.href = mailto;

    clearChildren(status);
    status.appendChild(makeBadge('ok', 'Opening email client'));
    status.appendChild(document.createTextNode(' If your email client did not open, use Copy Message below and email us directly at tools@naabtech.ir.'));
  });

  // Fallback for users without a configured email client: copy the composed
  // message so it can be pasted into any email app. Nothing leaves the browser.
  const copyBtn = $('contactCopy');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const { els, name, email, subj, msg } = readContactFields();
      const status = $('contactStatus');
      if (!status) { toast('Copy failed — please reload the page.'); return; }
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
      // Same length caps as Submit — Copy must not bypass them.
      if (name.length > 100 || email.length > 254 || subj.length > 200 || msg.length > 10000) {
        clearChildren(status);
        status.appendChild(makeBadge('err', 'Field too long'));
        status.appendChild(document.createTextNode(' Name ≤ 100 chars, Email ≤ 254 chars, Subject ≤ 200 chars, Message ≤ 10,000 chars.'));
        return;
      }
      const text = `To: tools@naabtech.ir\nSubject: ${subj}\nFrom: ${name} <${email}>\n\n${msg}`;
      if (text.length > 50000) {
        clearChildren(status);
        status.appendChild(makeBadge('err', 'Message too long'));
        status.appendChild(document.createTextNode(' Please shorten your message before copying.'));
        return;
      }
      toast(await copyText(text) ? 'Message copied — paste it into your email app' : 'Copy failed');
    });
  }

  function syncContactCopy() {
    if (!copyBtn) return;
    const { name, email, subj, msg } = readContactFields();
    copyBtn.disabled = !(name && email && subj && msg);
  }
  form.addEventListener('input', syncContactCopy);
  form.addEventListener('reset', () => {
    const status = $('contactStatus');
    if (status) clearChildren(status);
    setTimeout(syncContactCopy, 0);
  });
  syncContactCopy();
}
