// SPDX-License-Identifier: AGPL-3.0-only
import { prepareManual, run, packageBin, manualRoot, root } from './manual-package.mjs';
const command=process.argv[2];
if (!['check','dev'].includes(command)) throw new Error('Use manual-command.mjs check or dev.');
prepareManual();
run(process.execPath,['tools/website-assets.mjs']);
// The shared site components import the website's generated source provenance.
run(process.execPath,['tools/website-docs.mjs']);
run(process.execPath,['apps/manual/render.mjs']);
const args = [command, '--root', manualRoot];
if (command === 'dev') args.push('--host', '127.0.0.1', '--port', '4322');
packageBin('astro', 'astro', args, manualRoot, {
  env: {
    ...process.env,
    DIFFDEVIL_SURFACE: 'manual',
    DIFFDEVIL_REPOSITORY_ROOT: process.env.DIFFDEVIL_REPOSITORY_ROOT ?? root,
  },
});
