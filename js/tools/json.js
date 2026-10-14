/**
 * NaaB Tools — JSON Parser & Formatter Tool Module
 * Syntax-highlighted formatted view, interactive collapsible tree with
 * bidirectional path highlighting, precise error locations, and drag & drop.
 */

import { $, escapeHtml, toast, copyText, focusResult, clearChildren, makeBadge } from '../core/utils.js';
import { readHashParams, writeHashParams, copyShareLink, clearHashParams } from '../core/deeplink.js';

// Pure (testable): true when a bare integer literal outside strings has 16+
// significant digits. float64 JSON.parse rounds such values silently, so the
// tool warns instead of displaying/coping corrupted digits. String contents
// (hashes, UUIDs, phone numbers) are skipped — only real number tokens count.
export function hasUnsafeIntegers(src) {
  const s = String(src == null ? '' : src);
  const n = s.length;
  let i = 0;
  let inStr = false;
  let esc = false;
  while (i < n) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') { inStr = true; i++; continue; }
    if ((c >= '0' && c <= '9') || c === '-') {
      let j = i;
      if (s[j] === '-') j++;
      while (j < n && s[j] >= '0' && s[j] <= '9') j++;
      // Fractions/exponents are visibly approximate anyway — only plain ints.
      const next = s[j] || '';
      if (next !== '.' && next !== 'e' && next !== 'E') {
        const sig = s.slice(i, j).replace(/^-/, '').replace(/^0+/, '');
        if (sig.length >= 16) return true;
      }
      i = j;
      continue;
    }
    i++;
  }
  return false;
}

// Pure (testable): first duplicate object key, or null. JSON.parse applies
// last-wins silently, so a formatter should surface it. String-aware scan
// (escapes honored); differently-escaped spellings of one key may miss —
// acceptable, the document is still valid JSON either way.
export function findDuplicateKey(src) {
  const s = String(src == null ? '' : src);
  const n = s.length;
  const stack = []; // parallel to open braces: Set of keys, or null for arrays
  let i = 0;
  let inStr = false;
  let esc = false;
  let strStart = 0;
  while (i < n) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') {
        inStr = false;
        // A string is a key iff the next non-space char is ':'.
        let j = i + 1;
        while (j < n && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n' || s[j] === '\r')) j++;
        if (j < n && s[j] === ':' && stack.length && stack[stack.length - 1]) {
          const key = s.slice(strStart, i);
          const set = stack[stack.length - 1];
          if (set.has(key)) return key.slice(0, 64);
          set.add(key);
        }
      }
      i++;
      continue;
    }
    if (c === '"') { inStr = true; esc = false; strStart = i + 1; i++; continue; }
    if (c === '{') stack.push(new Set());
    else if (c === '[') stack.push(null);
    else if (c === '}' || c === ']') stack.pop();
    i++;
  }
  return null;
}

export function initJsonTool() {
  const jsonParseBtn = $('jsonParse');
  if (!jsonParseBtn) return;

  const jsonInput = $('jsonInput');
  const jsonOutput = $('jsonOutput');
  const jsonFormatted = $('jsonFormatted');
  const jsonTree = $('jsonTree');
  const jsonStatus = $('jsonStatus');
  const jsonDropZone = $('jsonDropZone');
  const jsonFileInput = $('jsonFile');
  if (!jsonInput || !jsonFormatted || !jsonTree || !jsonStatus) return;

  const JSON_MAX_DEPTH = 150;
  // Per-view node budget (formatted view + tree view each get their own
  // budget). A shared counter would double-count the same document and
  // truncate legitimate mid-size docs that render fine in each view alone.
  const JSON_MAX_NODES = 20000;
  let jsonNodeCount = 0;
  const resetNodeBudget = () => { jsonNodeCount = 0; };
  const pathMap = new Map();
  let lastValidJsonText = '';

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function getLineColFromPosition(str, pos) {
    let line = 1;
    let col = 1;
    for (let i = 0; i < pos && i < str.length; i++) {
      if (str[i] === '\n') { line++; col = 1; }
      else col++;
    }
    return { line, col };
  }

  function keyToPathSegment(key) {
    const safe = JSON.stringify(key).slice(1, -1);
    return key.includes('.') || key.includes(']') || key.includes('"') ? `["${safe}"]` : `.${key}`;
  }

  function formatJsonValue(value, indent, path, depth) {
    if (++jsonNodeCount > JSON_MAX_NODES) {
      return '<span class="json-dim">… more items not shown (too many nodes)</span>';
    }
    if (depth > JSON_MAX_DEPTH) {
      return '<span class="json-dim">… more items not shown (max depth exceeded)</span>';
    }
    const padStr = '  '.repeat(indent);
    const padInner = '  '.repeat(indent + 1);

    if (value === null) return '<span class="json-null">null</span>';
    const t = typeof value;
    if (t === 'string') return `<span class="json-string">${escapeHtml(JSON.stringify(value))}</span>`;
    if (t === 'number') return `<span class="json-number">${escapeHtml(String(value))}</span>`;
    if (t === 'boolean') return `<span class="json-boolean">${String(value)}</span>`;

    if (Array.isArray(value)) {
      if (value.length === 0) return '<span class="json-bracket">[]</span>';
      // Cap huge arrays — rendering 1M nodes would OOM the tab
      const CAP = 1000;
      const shown = value.slice(0, CAP);
      const items = shown.map((v, i) => {
        const comma = (i < shown.length - 1 || value.length > CAP) ? '<span class="json-comma">,</span>' : '';
        return `${padInner}${formatJsonValue(v, indent + 1, `${path}[${i}]`, depth + 1)}${comma}`;
      });
      const trunc = value.length > CAP ? `\n${padInner}<span class="json-dim">… ${value.length - CAP} more items not shown (copy full JSON to see all)</span>` : '';
      return `<span class="json-region" data-path="${escapeAttr(path)}"><span class="json-bracket">[</span></span>\n${items.join('\n')}${trunc}\n${padStr}<span class="json-bracket">]</span>`;
    }

    if (t === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) return '<span class="json-bracket">{}</span>';
      const CAP = 1000;
      const shownKeys = keys.slice(0, CAP);
      const entries = shownKeys.map((k, i) => {
        const comma = (i < shownKeys.length - 1 || keys.length > CAP) ? '<span class="json-comma">,</span>' : '';
        return `${padInner}<span class="json-key">${escapeHtml(JSON.stringify(k))}</span><span class="json-colon">:</span> ${formatJsonValue(value[k], indent + 1, path + keyToPathSegment(k), depth + 1)}${comma}`;
      });
      const trunc = keys.length > CAP ? `\n${padInner}<span class="json-dim">… ${keys.length - CAP} more items not shown</span>` : '';
      return `<span class="json-region" data-path="${escapeAttr(path)}"><span class="json-bracket">{</span></span>\n${entries.join('\n')}${trunc}\n${padStr}<span class="json-bracket">}</span>`;
    }

    return escapeHtml(String(value));
  }

  function renderTree(key, value, path, isRoot, depth) {
    if (++jsonNodeCount > JSON_MAX_NODES) {
      const stop = document.createElement('div');
      stop.className = 'field-hint';
      stop.textContent = '… more items not shown (too many nodes)';
      return stop;
    }
    const node = document.createElement('div');
    node.className = 'json-node';
    if (!isRoot) node.style.marginLeft = '18px';

    const row = document.createElement('div');
    row.className = 'json-row';
    row.dataset.path = path;
    row.setAttribute('tabindex', '0');
    row.setAttribute('role', 'button');
    row.setAttribute('aria-expanded', 'true');

    if (!pathMap.has(path)) pathMap.set(path, {});
    pathMap.get(path).row = row;

    node.appendChild(row);

    const toggle = document.createElement('span');
    toggle.className = 'json-toggle';
    // Static chevron icon (aria-hidden; the row itself is the labelled button).
    // Expanded = chevron-down; the .collapsed class rotates it via CSS.
    toggle.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
    row.appendChild(toggle);

    const keyEl = document.createElement('span');
    keyEl.className = 'json-key';
    keyEl.textContent = isRoot ? '$root' : key;
    row.appendChild(keyEl);

    if (!isRoot) {
      const colon = document.createElement('span');
      colon.className = 'json-colon';
      colon.textContent = ':';
      row.appendChild(colon);
    }

    const badge = document.createElement('span');
    badge.className = 'json-type-badge';
    badge.textContent = value === null ? 'null' : (Array.isArray(value) ? `array · ${value.length}` : (value !== null && typeof value === 'object' ? `object · ${Object.keys(value).length}` : typeof value));
    row.appendChild(badge);

    const preview = document.createElement('span');
    preview.className = 'json-preview';
    row.appendChild(preview);

    const childrenContainer = document.createElement('div');
    childrenContainer.className = 'json-children';
    node.appendChild(childrenContainer);

    let hasChildren = false;

    if (depth > JSON_MAX_DEPTH) {
      toggle.style.visibility = 'hidden';
      row.style.cursor = 'default';
      row.setAttribute('aria-expanded', 'false');
      preview.textContent = '[max depth exceeded]';
    } else if (Array.isArray(value)) {
      if (value.length === 0) {
        toggle.style.visibility = 'hidden';
        row.style.cursor = 'default';
        preview.textContent = '[]';
      } else {
        hasChildren = true;
        preview.textContent = `Array(${value.length})`;
        const CAP = 1000;
        value.slice(0, CAP).forEach((v, i) => childrenContainer.appendChild(renderTree(String(i), v, `${path}[${i}]`, false, depth + 1)));
        if (value.length > CAP) {
          const trunc = document.createElement('div');
          trunc.className = 'field-hint';
          trunc.textContent = `… ${value.length - CAP} more items not shown`;
          childrenContainer.appendChild(trunc);
        }
      }
    } else if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        toggle.style.visibility = 'hidden';
        row.style.cursor = 'default';
        preview.textContent = '{}';
      } else {
        hasChildren = true;
        preview.textContent = `Object{${keys.length}}`;
        const CAP = 1000;
        keys.slice(0, CAP).forEach((k) => childrenContainer.appendChild(renderTree(k, value[k], path + keyToPathSegment(k), false, depth + 1)));
        if (keys.length > CAP) {
          const trunc = document.createElement('div');
          trunc.className = 'field-hint';
          trunc.textContent = `… ${keys.length - CAP} more items not shown`;
          childrenContainer.appendChild(trunc);
        }
      }
    } else {
      toggle.style.visibility = 'hidden';
      row.style.cursor = 'default';
      if (value === null) {
        preview.textContent = 'null';
        preview.className = 'json-preview json-null';
      } else if (typeof value === 'string') {
        const displayStr = value.length > 48 ? value.slice(0, 45) + '…' : value;
        preview.textContent = JSON.stringify(displayStr);
        preview.className = 'json-preview json-string';
      } else if (typeof value === 'number') {
        preview.textContent = String(value);
        preview.className = 'json-preview json-number';
      } else if (typeof value === 'boolean') {
        preview.textContent = String(value);
        preview.className = 'json-preview json-boolean';
      } else {
        preview.textContent = String(value);
      }
    }

    const toggleNode = () => {
      if (hasChildren) {
        const collapsed = childrenContainer.style.display === 'none';
        childrenContainer.style.display = collapsed ? '' : 'none';
        // Icon rotates via the .collapsed class — no text glyphs needed
        toggle.classList.toggle('collapsed', !collapsed);
        row.setAttribute('aria-expanded', String(collapsed));
      }
      highlightPath(path);
    };

    row.addEventListener('click', toggleNode);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleNode();
      }
    });

    return node;
  }

  function highlightPath(path) {
    if (jsonFormatted) {
      jsonFormatted.querySelectorAll('.json-region.active').forEach((el) => el.classList.remove('active'));
    }
    if (jsonTree) {
      jsonTree.querySelectorAll('.json-row.json-hl').forEach((el) => el.classList.remove('json-hl'));
    }
    const entry = pathMap.get(path);
    if (!entry) return;
    if (entry.region) {
      entry.region.classList.add('active');
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      entry.region.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    if (entry.row) entry.row.classList.add('json-hl');
  }

  // skipFocus=true on deep-link auto-run so page load never steals focus
  function parseAndDisplay(raw, skipFocus = false) {
    clearChildren(jsonStatus);
    resetNodeBudget();
    if (!raw.trim()) {
      if (jsonOutput) jsonOutput.textContent = '';
      jsonFormatted.innerHTML = '';
      {
        const hint = document.createElement('div');
        hint.className = 'field-hint padded-hint';
        hint.textContent = 'Paste JSON above and click Format / Validate — the highlighted result appears here.';
        jsonFormatted.appendChild(hint);
      }
      clearChildren(jsonTree);
      const h = document.createElement('div');
      h.className = 'field-hint';
      h.textContent = 'Tree view will appear here after successful parsing.';
      jsonTree.appendChild(h);
      lastValidJsonText = '';
      pathMap.clear();
      jsonStatus.appendChild(makeBadge('warn', 'Empty input'));
      jsonStatus.appendChild(document.createTextNode(' Paste JSON and click Format / Validate.'));
      return;
    }
    // Guard pasted text against multi-MB payloads freezing the tab
    // (file input is capped at 5 MB — paste gets the same budget).
    if (raw.length > 5 * 1024 * 1024) {
      lastValidJsonText = '';
      pathMap.clear();
      if (jsonOutput) jsonOutput.textContent = '';
      clearChildren(jsonFormatted);
      clearChildren(jsonTree);
      jsonStatus.appendChild(makeBadge('err', 'Input too large'));
      jsonStatus.appendChild(document.createTextNode(' Pasted JSON exceeds 5,000,000 characters — split the document or load a smaller file.'));
      toast('JSON too large (max 5,000,000 characters)');
      return;
    }
    // Strip UTF-8 BOM that FileReader may preserve; it breaks JSON.parse
    const src = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
    let parsed;
    try {
      parsed = JSON.parse(src);
    } catch (e) {
      const msg = e.message || String(e);
      // V8: "... at position 12" — Firefox: "... at line 2 column 5 ..."
      let posMatch = msg.match(/position\s+(\d+)/i);
      let errorLoc = '';
      let errorDetail = '';
      if (posMatch) {
        const pos = parseInt(posMatch[1], 10);
        const { line, col } = getLineColFromPosition(src, pos);
        errorLoc = ` [Line ${line}, Col ${col}]`;
        errorDetail = `Line ${line}, Column ${col} (offset ${pos})`;
      } else {
        const ffMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
        if (ffMatch) {
          const line = parseInt(ffMatch[1], 10);
          const col = parseInt(ffMatch[2], 10);
          errorLoc = ` [Line ${line}, Col ${col}]`;
          errorDetail = `Line ${line}, Column ${col}`;
        }
      }
      lastValidJsonText = '';
      pathMap.clear();
      if (jsonOutput) jsonOutput.textContent = 'Invalid JSON:\n' + msg;
      clearChildren(jsonFormatted);
      {
        const errBox = document.createElement('div');
        errBox.className = 'json-error';
        const strong = document.createElement('strong');
        strong.textContent = 'JSON Syntax Error: ';
        errBox.appendChild(strong);
        errBox.appendChild(document.createTextNode(msg));
        // errorDetail is built only from parsed integers (line/col), never raw input
        if (errorDetail) {
          errBox.appendChild(document.createElement('br'));
          const locStrong = document.createElement('strong');
          locStrong.textContent = 'Location: ';
          errBox.appendChild(locStrong);
          errBox.appendChild(document.createTextNode(errorDetail));
        }
        jsonFormatted.appendChild(errBox);
      }
      clearChildren(jsonTree);
      const h = document.createElement('div');
      h.className = 'field-hint';
      h.textContent = 'Tree view is unavailable while the JSON contains syntax errors.';
      jsonTree.appendChild(h);
      jsonStatus.appendChild(makeBadge('err', 'Invalid JSON' + errorLoc));
      jsonStatus.appendChild(document.createTextNode(' ' + msg));
      return;
    }

    pathMap.clear();
    resetNodeBudget();
    const formatted = JSON.stringify(parsed, null, 2);
    lastValidJsonText = formatted;
    if (jsonOutput) jsonOutput.textContent = formatted;
    // Reset any minify styling — pretty view must wrap normally
    if (jsonFormatted) jsonFormatted.style.whiteSpace = '';
    jsonFormatted.innerHTML = formatJsonValue(parsed, 0, '$root', 0);
    jsonFormatted.querySelectorAll('.json-region').forEach((el) => {
      const p = el.getAttribute('data-path');
      if (!pathMap.has(p)) pathMap.set(p, {});
      pathMap.get(p).region = el;
    });

    clearChildren(jsonTree);
    resetNodeBudget();
    jsonTree.appendChild(renderTree('$root', parsed, '$root', true, 0));

    jsonStatus.appendChild(makeBadge('ok', 'Valid JSON'));
    const count = Array.isArray(parsed) ? parsed.length : (parsed !== null && typeof parsed === 'object' ? Object.keys(parsed).length : 1);
    jsonStatus.appendChild(document.createTextNode(Array.isArray(parsed) ? ` (${count} items)` : (parsed !== null && typeof parsed === 'object' ? ` (${count} keys)` : ' (primitive value)')));
    // float64 parses silently rounds integers with 16+ digits — flag the
    // document instead of displaying/coping corrupted digits.
    if (hasUnsafeIntegers(src)) {
      jsonStatus.appendChild(makeBadge('warn', 'Large integers'));
      jsonStatus.appendChild(document.createTextNode(' Integers beyond the exact range may be rounded in the display and copies.'));
    }
    // JSON.parse applies last-wins to duplicate keys without a word — a
    // formatter pasting configs should say so.
    const dupKey = findDuplicateKey(src);
    if (dupKey !== null) {
      jsonStatus.appendChild(makeBadge('warn', 'Duplicate key'));
      jsonStatus.appendChild(document.createTextNode(` Key "${dupKey}" appears more than once — the last value wins.`));
    }
    // NOTE: no automatic URL sync — JSON often contains secrets (tokens, passwords).
    // Sharing is explicit via the Copy Link button.
    if (!skipFocus) focusResult(jsonFormatted);
  }

  jsonParseBtn.addEventListener('click', () => parseAndDisplay(jsonInput.value));

  if ($('jsonMinify')) {
    $('jsonMinify').addEventListener('click', () => {
      const raw = jsonInput.value;
      if (!raw.trim()) {
        toast('Nothing to minify');
        return;
      }
      // Same 5 MB budget as parseAndDisplay: minify builds the full object
      // model plus a second rendered tree, so unbounded input would freeze
      // the tab exactly like an oversized Format would.
      if (raw.length > 5 * 1024 * 1024) {
        clearChildren(jsonStatus);
        jsonStatus.appendChild(makeBadge('err', 'Input too large'));
        jsonStatus.appendChild(document.createTextNode(' Pasted JSON exceeds 5,000,000 characters — split the document or load a smaller file.'));
        toast('JSON too large (max 5,000,000 characters)');
        return;
      }
      try {
        // Strip UTF-8 BOM (same as parseAndDisplay) so pasted/file content minifies consistently
        const src = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
        const parsed = JSON.parse(src);
        const minified = JSON.stringify(parsed);
        lastValidJsonText = minified;
        pathMap.clear();
        resetNodeBudget();
        if (jsonOutput) jsonOutput.textContent = minified;
        // Show the minified document on one line, exactly as produced
        jsonFormatted.textContent = minified;
        jsonFormatted.style.whiteSpace = 'pre-wrap';
        clearChildren(jsonTree);
        resetNodeBudget();
        jsonTree.appendChild(renderTree('$root', parsed, '$root', true, 0));
        clearChildren(jsonStatus);
        jsonStatus.appendChild(makeBadge('ok', 'Minified'));
        jsonStatus.appendChild(document.createTextNode(` (${minified.length} chars)`));
        if (hasUnsafeIntegers(src)) {
          jsonStatus.appendChild(makeBadge('warn', 'Large integers'));
          jsonStatus.appendChild(document.createTextNode(' Integers beyond the exact range may be rounded in the output.'));
        }
        const dupKeyMin = findDuplicateKey(src);
        if (dupKeyMin !== null) {
          jsonStatus.appendChild(makeBadge('warn', 'Duplicate key'));
          jsonStatus.appendChild(document.createTextNode(` Key "${dupKeyMin}" appears more than once — the last value wins.`));
        }
        // NOTE: no automatic URL sync — see parseAndDisplay above.
        focusResult(jsonFormatted);
        toast('JSON minified!');
      } catch (e) {
        clearChildren(jsonStatus);
        jsonStatus.appendChild(makeBadge('err', 'Invalid JSON'));
        jsonStatus.appendChild(document.createTextNode(' ' + ((e && e.message) || 'Check syntax and try again.')));
      }
    });
  }

  if ($('jsonClear')) {
    $('jsonClear').addEventListener('click', () => {
      jsonInput.value = '';
      jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
      if (jsonOutput) jsonOutput.textContent = '';
      jsonFormatted.innerHTML = '';
      clearChildren(jsonTree);
      clearChildren(jsonStatus);
      lastValidJsonText = '';
      pathMap.clear();
      clearHashParams();
      jsonInput.focus();
    });
  }

  if ($('jsonCopy')) {
    $('jsonCopy').addEventListener('click', async () => {
      // lastValidJsonText is the single source of truth: after a failed
      // parse it is '' while jsonOutput holds the "Invalid JSON:..." error
      // text — copying that with a success toast would be a lie.
      const txt = lastValidJsonText;
      if (!txt) {
        toast('Nothing to copy — format valid JSON first');
        return;
      }
      toast(await copyText(txt) ? 'JSON copied!' : 'Copy failed');
    });
  }

  if ($('jsonLink')) {
    $('jsonLink').addEventListener('click', async () => {
      const raw = jsonInput.value;
      if (!raw.trim()) { toast('Nothing to share yet'); return; }
      // Privacy: JSON often embeds secrets (passwords, tokens, api keys).
      // Sharing is explicit, but warn so the link isn't forwarded blindly.
      if (/"?(password|passwd|pwd|secret|token|api[_-]?key|authorization|private[_-]?key|client[_-]?secret)"?\s*:/i.test(raw)) {
        toast('This looks like it contains secrets — share this link carefully');
      }
      if (raw.length <= 4000) writeHashParams({ json: raw });
      else {
        // Never share stale text, and say so: copying a link whose hash
        // silently omits the document (like diff/dork warn) is data loss.
        clearHashParams();
        toast('JSON too long to share via URL — link omits the document');
      }
      await copyShareLink();
    });
  }

  // View switchers (Formatted vs Tree) — main markup uses .json-view + data-jview.
  document.querySelectorAll('.json-view').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.json-view').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      const view = btn.dataset.jview;
      if (!jsonFormatted || !jsonTree) return;
      if (view === 'formatted') {
        jsonFormatted.style.display = 'block';
        jsonTree.style.display = 'none';
      } else {
        jsonFormatted.style.display = 'none';
        jsonTree.style.display = 'block';
      }
    });
  });

  // Drag and Drop files
  if (jsonDropZone && jsonFileInput) {
    jsonDropZone.addEventListener('click', () => jsonFileInput.click());
    jsonDropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        jsonFileInput.click();
      }
    });
    jsonDropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      jsonDropZone.classList.add('dragover');
    });
    jsonDropZone.addEventListener('dragleave', () => jsonDropZone.classList.remove('dragover'));
    jsonDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      jsonDropZone.classList.remove('dragover');
      if (e.dataTransfer.files.length) loadJsonFile(e.dataTransfer.files[0]);
    });
    jsonFileInput.addEventListener('change', (e) => {
      if (e.target.files.length) loadJsonFile(e.target.files[0]);
      e.target.value = '';
    });
  }

  function loadJsonFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast('File too large (max 5 MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      jsonInput.value = String(e.target.result);
      jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
      parseAndDisplay(jsonInput.value);
      toast('Loaded ' + file.name);
    };
    reader.onerror = () => toast('Failed to read file');
    reader.readAsText(file);
  }

  // Deep-link restore: #json=... (auto-parses)
  try {
    const hp = readHashParams();
    if (hp.json) {
      jsonInput.value = String(hp.json).slice(0, 4000);
      parseAndDisplay(jsonInput.value, true);
    }
  } catch {
    // Ignore malformed deep links
  }
}
