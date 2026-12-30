// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from 'node:url';

// Lens Studio imports compiled engine modules for its client bundle.
const engine = path => fileURLToPath(new URL(`../../dist/lib/${path}`, import.meta.url));
export const engineAliases = [
  { find: /^@wolfsblvt\/diffdevil\/core$/u, replacement: engine('core.js') },
  { find: /^@wolfsblvt\/diffdevil\/policy$/u, replacement: engine('policy/index.js') },
  { find: /^@wolfsblvt\/diffdevil\/language$/u, replacement: engine('language/index.js') },
  { find: /^@wolfsblvt\/diffdevil\/format$/u, replacement: engine('format.js') },
  { find: /^@wolfsblvt\/diffdevil\/errors$/u, replacement: engine('errors.js') },
];
