/**
 * NaaB Tools — JSON Parser & Formatter Tool Module
 * Syntax-highlighted formatted view, interactive collapsible tree with
 * bidirectional path highlighting, precise error locations, and drag & drop.
 */

import { $, escapeHtml, toast, copyText, clearChildren, makeBadge } from '../core/utils.js';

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

  const JSON_MAX_DEPTH = 150;
  const pathMap = new Map();
  let lastValidJsonText = '';

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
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
    if (depth > JSON_MAX_DEPTH) {
      return '<span style="color:var(--text-dim);">[max depth exceeded]</span>';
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
      const items = value.map((v, i) => {
        const comma = i < value.length - 1 ? '<span class="json-comma">,</span>' : '';
        return `${padInner}${formatJsonValue(v, indent + 1, `${path}[${i}]`, depth + 1)}${comma}`;
      });
      return `<span class="json-region" data-path="${escapeAttr(path)}"><span class="json-bracket">[</span></span>\n${items.join('\n')}\n${padStr}<span class="json-bracket">]</span>`;
    }

    if (t === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) return '<span class="json-bracket">{}</span>';
      const entries = keys.map((k, i) => {
        const comma = i < keys.length - 1 ? '<span class="json-comma">,</span>' : '';
        return `${padInner}<span class="json-key">${escapeHtml(JSON.stringify(k))}</span><span class="json-colon">:</span> ${formatJsonValue(value[k], indent + 1, path + keyToPathSegment(k), depth + 1)}${comma}`;
      });
      return `<span class="json-region" data-path="${escapeAttr(path)}"><span class="json-bracket">{</span></span>\n${entries.join('\n')}\n${padStr}<span class="json-bracket">}</span>`;
    }

    return escapeHtml(String(value));
  }

  function renderTree(key, value, path, isRoot, depth) {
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
        toggle.textContent = '▼';
        preview.textContent = `Array(${value.length})`;
        value.forEach((v, i) => childrenContainer.appendChild(renderTree(String(i), v, `${path}[${i}]`, false, depth + 1)));
      }
    } else if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        toggle.style.visibility = 'hidden';
        row.style.cursor = 'default';
        preview.textContent = '{}';
      } else {
        hasChildren = true;
        toggle.textContent = '▼';
        preview.textContent = `Object{${keys.length}}`;
        keys.forEach((k) => childrenContainer.appendChild(renderTree(k, value[k], path + keyToPathSegment(k), false, depth + 1)));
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
        toggle.textContent = collapsed ? '▼' : '▶';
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
      entry.region.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (entry.row) entry.row.classList.add('json-hl');
  }

  function parseAndDisplay(raw) {
    clearChildren(jsonStatus);
    if (!raw.trim()) {
      if (jsonOutput) jsonOutput.textContent = '';
      jsonFormatted.innerHTML = '<div class="field-hint" style="padding:14px;">Paste JSON above and click Format / Parse — the highlighted result appears here.</div>';
      clearChildren(jsonTree);
      const h = document.createElement('div');
      h.className = 'field-hint';
      h.style.padding = '14px';
      h.textContent = 'Tree view will appear here after successful parsing.';
      jsonTree.appendChild(h);
      lastValidJsonText = '';
      pathMap.clear();
      jsonStatus.appendChild(makeBadge('warn', 'Empty input'));
      jsonStatus.appendChild(document.createTextNode(' Paste JSON and click Format / Parse.'));
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      const msg = e.message || String(e);
      const match = msg.match(/position\s+(\d+)/i);
      let errorLoc = '';
      let errorDetail = '';
      if (match) {
        const pos = parseInt(match[1], 10);
        const { line, col } = getLineColFromPosition(raw, pos);
        errorLoc = ` [Line ${line}, Col ${col}]`;
        errorDetail = `<br><strong>Location:</strong> Line ${line}, Column ${col} (offset ${pos})`;
      }
      lastValidJsonText = '';
      pathMap.clear();
      if (jsonOutput) jsonOutput.textContent = 'Invalid JSON:\n' + msg;
      jsonFormatted.innerHTML = `<div class="json-error"><strong>JSON Syntax Error:</strong> ${escapeHtml(msg)}${errorDetail}</div>`;
      clearChildren(jsonTree);
      const h = document.createElement('div');
      h.className = 'field-hint';
      h.style.padding = '14px';
      h.textContent = 'Tree view is unavailable while the JSON contains syntax errors.';
      jsonTree.appendChild(h);
      jsonStatus.appendChild(makeBadge('err', 'Invalid JSON' + errorLoc));
      jsonStatus.appendChild(document.createTextNode(' ' + msg));
      return;
    }

    pathMap.clear();
    const formatted = JSON.stringify(parsed, null, 2);
    lastValidJsonText = formatted;
    if (jsonOutput) jsonOutput.textContent = formatted;
    jsonFormatted.innerHTML = formatJsonValue(parsed, 0, '$root', 0);
    jsonFormatted.querySelectorAll('.json-region').forEach((el) => {
      const p = el.getAttribute('data-path');
      if (!pathMap.has(p)) pathMap.set(p, {});
      pathMap.get(p).region = el;
    });

    clearChildren(jsonTree);
    jsonTree.appendChild(renderTree('$root', parsed, '$root', true, 0));

    jsonStatus.appendChild(makeBadge('ok', 'Valid JSON'));
    const count = Array.isArray(parsed) ? parsed.length : (parsed !== null && typeof parsed === 'object' ? Object.keys(parsed).length : 1);
    jsonStatus.appendChild(document.createTextNode(Array.isArray(parsed) ? ` (${count} items)` : (parsed !== null && typeof parsed === 'object' ? ` (${count} keys)` : ' (primitive value)')));
  }

  jsonParseBtn.addEventListener('click', () => parseAndDisplay(jsonInput.value));

  if ($('jsonMinify')) {
    $('jsonMinify').addEventListener('click', () => {
      const raw = jsonInput.value;
      if (!raw.trim()) {
        toast('Nothing to minify');
        return;
      }
      try {
        const minified = JSON.stringify(JSON.parse(raw));
        lastValidJsonText = minified;
        if (jsonOutput) jsonOutput.textContent = minified;
        jsonFormatted.textContent = minified;
        clearChildren(jsonTree);
        clearChildren(jsonStatus);
        jsonStatus.appendChild(makeBadge('ok', 'Minified'));
        jsonStatus.appendChild(document.createTextNode(` (${minified.length} chars)`));
        toast('JSON minified!');
      } catch (e) {
        clearChildren(jsonStatus);
        jsonStatus.appendChild(makeBadge('err', 'Cannot minify invalid JSON'));
      }
    });
  }

  if ($('jsonClear')) {
    $('jsonClear').addEventListener('click', () => {
      jsonInput.value = '';
      if (jsonOutput) jsonOutput.textContent = '';
      jsonFormatted.innerHTML = '';
      clearChildren(jsonTree);
      clearChildren(jsonStatus);
      lastValidJsonText = '';
      pathMap.clear();
      jsonInput.focus();
    });
  }

  if ($('jsonCopy')) {
    $('jsonCopy').addEventListener('click', async () => {
      const txt = lastValidJsonText || (jsonOutput ? jsonOutput.textContent : '');
      if (!txt) {
        toast('Nothing to copy');
        return;
      }
      toast(await copyText(txt) ? 'JSON copied!' : 'Copy failed');
    });
  }

  // View switchers (Formatted vs Tree) — main markup uses .json-view + data-jview.
  document.querySelectorAll('.json-view').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.json-view').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const view = btn.dataset.jview;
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
      parseAndDisplay(jsonInput.value);
      toast('Loaded ' + file.name);
    };
    reader.onerror = () => toast('Failed to read file');
    reader.readAsText(file);
  }
}
