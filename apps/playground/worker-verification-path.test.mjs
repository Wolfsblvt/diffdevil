// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { resolveWranglerArguments } from '../../tools/run-wrangler.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifactsRoot = resolve(repositoryRoot, 'artifacts');
const packageJson = JSON.parse(readFileSync(resolve(repositoryRoot, 'package.json'), 'utf8'));
const dryRunScripts = Object.entries(packageJson.scripts)
  .filter(([, command]) => command.includes('tools/run-wrangler.mjs') && command.includes('--dry-run'));

test('root Wrangler dry-runs keep bundle output under checkout artifacts', () => {
  assert.ok(dryRunScripts.length > 0, 'Root package scripts should include Wrangler dry-runs.');

  for (const [name, command] of dryRunScripts) {
    const outputDirectories = [...command.matchAll(/--outdir\s+([^\s&]+)/gu)].map(match => match[1]);
    assert.equal(outputDirectories.length, 1, `${name} should declare one Wrangler output directory.`);

    const outputDirectory = outputDirectories[0];
    assert.equal(isAbsolute(outputDirectory), false, `${name} should use a checkout-relative output directory.`);

    const resolvedArguments = resolveWranglerArguments(['--outdir', outputDirectory], repositoryRoot);
    const resolvedOutput = resolvedArguments[1];
    assert.equal(isAbsolute(resolvedOutput), true, `${name} output should be fixed before Wrangler resolves it.`);
    const artifactRelativePath = relative(artifactsRoot, resolvedOutput);
    assert.ok(
      artifactRelativePath === '' || (!artifactRelativePath.startsWith(`..${sep}`) && artifactRelativePath !== '..'),
      `${name} output must stay under ${artifactsRoot}, got ${resolvedOutput}.`
    );
  }

  const explicitOutput = resolve(artifactsRoot, 'explicit-output');
  assert.deepEqual(resolveWranglerArguments(['--outdir', explicitOutput], repositoryRoot), ['--outdir', explicitOutput]);
  assert.deepEqual(resolveWranglerArguments(['--dry-run'], repositoryRoot), ['--dry-run']);
});
