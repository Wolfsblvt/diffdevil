// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Astro can run server code from the output directory or start dev in the app root. */
export const repositoryRoot = resolve(process.env.DIFFDEVIL_REPOSITORY_ROOT ?? process.cwd());
if (!existsSync(join(repositoryRoot, 'package.json')) || !existsSync(join(repositoryRoot, 'docs/examples/diffs/review.diff'))) {
  throw new Error(`The website build must run from the diffdevil repository root; ${repositoryRoot} is not it.`);
}
