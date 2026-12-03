import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = resolve(dirname(scriptPath), '..');

/** Makes relative bundle paths independent of Wrangler's config-directory resolution. */
export function resolveWranglerArguments(args, root = repositoryRoot) {
  const resolvedArgs = [...args];
  const outputIndex = resolvedArgs.indexOf('--outdir');
  const outputDirectory = resolvedArgs[outputIndex + 1];

  if (outputIndex < 0 || !outputDirectory || isAbsolute(outputDirectory)) return resolvedArgs;

  resolvedArgs[outputIndex + 1] = resolve(root, outputDirectory);
  return resolvedArgs;
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  const [command, ...args] = process.argv.slice(2);
  if (command !== 'dev' && command !== 'deploy') {
    console.error('Expected a supported Wrangler command: dev or deploy.');
    process.exit(2);
  }

  const cli = resolve(repositoryRoot, 'node_modules/wrangler/bin/wrangler.js');
  if (!existsSync(cli)) {
    console.error('Wrangler is not installed. Restore the declared development dependencies first.');
    process.exit(2);
  }

  const result = spawnSync(process.execPath, [cli, command, ...resolveWranglerArguments(args)], {
    stdio: 'inherit',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    windowsHide: true
  });
  if (result.error) console.error(result.error.message);
  process.exit(result.status ?? 2);
}
