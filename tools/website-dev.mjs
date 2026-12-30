// SPDX-License-Identifier: AGPL-3.0-only
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const astro = fileURLToPath(new URL('node_modules/astro/bin/astro.mjs', root));
const website = fileURLToPath(new URL('apps/website/', root));

// Astro may change its working directory when it starts a background server.
// An absolute root survives that handoff, and source reads still use the checkout.
const result = spawnSync(process.execPath, [astro, 'dev', '--root', website, ...process.argv.slice(2)], {
  env: { ...process.env, DIFFDEVIL_REPOSITORY_ROOT: process.env.DIFFDEVIL_REPOSITORY_ROOT ?? fileURLToPath(root) },
  stdio: 'inherit',
  windowsHide: true,
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
