/**
 * NaaB Tools — Main Application Coordinator (ES Module)
 * Orchestrates theme, search, navigation, and tool initializations across pages.
 */

import { initTheme } from './core/theme.js';
import { initSearch } from './core/search.js';
import { initNavigation } from './core/navigation.js';

import { initEncoderTool } from './tools/encoder.js';
import { initHashTool } from './tools/hash.js';
import { initAesTool } from './tools/aes.js';
import { initRevshellTool } from './tools/revshell.js';
import { initDorkTool } from './tools/dork.js';
import { initJwtTool } from './tools/jwt.js';
import { initIpdnsTool } from './tools/ipdns.js';
import { initCidrTool } from './tools/cidr.js';
import { initJsonTool } from './tools/json.js';
import { initTsTool } from './tools/ts.js';
import { initPwgenTool } from './tools/pwgen.js';
import { initUuidTool } from './tools/uuid.js';
import { initContactTool } from './tools/contact.js';

function bootstrap() {
  // Initialize Core Systems
  initTheme();
  initSearch();
  initNavigation();

  // Initialize Tools (each tool self-guards against missing DOM elements)
  initEncoderTool();
  initHashTool();
  initAesTool();
  initRevshellTool();
  initDorkTool();
  initJwtTool();
  initIpdnsTool();
  initCidrTool();
  initJsonTool();
  initTsTool();
  initPwgenTool();
  initUuidTool();
  initContactTool();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
