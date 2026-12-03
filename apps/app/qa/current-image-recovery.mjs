// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/** Run after app:build. Exercise the compiled App over a separate, byte-checked local D1 image. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';
import { D1AppStore } from '../../github-app/storage.mjs';
import { prepareCurrentImageRecovery } from '../../github-app/current-recovery.mjs';
import { appBuildTarget } from '../build-target.mjs';
import { CODE, analyticalRecords, createFakeGitHub } from './fixture.mjs';
import { migrationNames } from './seed.mjs';

const target = appBuildTarget();
const origin = target.origin;
const now = new Date().toISOString();
const github = createFakeGitHub({ now });
// workerd adds its own namespace directories and SQLite filenames to this root.
const out = await mkdtemp(resolve('artifacts/recovery-'));
const sourcePath = join(out, 'source');
const targetPath = join(out, 'restored');
const namespace = randomUUID();
const build = unstable_getMiniflareWorkerOptions(join(target.artifacts, 'dist/server/wrangler.json'));
const { modulesRules: _rules, ...options } = build.workerOptions;
const modulesRoot = resolve(target.artifacts, 'dist/server');
const chunks = (await readdir(modulesRoot, { recursive: true })).filter(path => path.endsWith('.mjs') && path !== 'entry.mjs');
const modules = ['entry.mjs', ...chunks].map(path => ({ type: 'ESModule', path: join(modulesRoot, path) }));

function launch(resourcePersistencePath) {
  return new Miniflare({ ...convertV4MiniflareOptions({ ...options, name: 'current-image-recovery', modules, modulesRoot,
    d1Databases: { APP_DB: namespace },
    async outboundService(request) {
      assert.equal(new URL(request.url).hostname, 'github.invalid', 'only the GitHub double is available');
      return github.fetch(request.url, { method: request.method, headers: request.headers,
        ...(request.body ? { body: await request.text() } : {}) });
    },
    bindings: { ...options.bindings, APP_ORIGIN: origin, APP_SEAL_KEY: 'fixture-seal-key-with-enough-length',
      ...(target.name === 'staging' ? { APP_STAGING_INSTALLATION_ACCOUNT_IDS: JSON.stringify([7001]) } : {}),
      GITHUB_OAUTH_CLIENT_ID: 'fixture-client', GITHUB_OAUTH_CLIENT_SECRET: 'fixture-secret-private',
      GITHUB_API_BASE: 'http://github.invalid', GITHUB_OAUTH_BASE: 'http://github.invalid' }
  }), resourcePersistencePath });
}

async function signIn(runtime) {
  const start = await runtime.dispatchFetch(`${origin}/auth/start`, { redirect: 'manual' });
  assert.equal(start.status, 303);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = start.headers.get('set-cookie').split(';', 1)[0];
  const callback = await runtime.dispatchFetch(`${origin}/auth/callback?state=${state}&code=${CODE}`, { headers: { cookie } });
  assert.equal(callback.status, 200);
  const [, artifact] = /name="artifact" value="([^"]+)"/u.exec(await callback.text());
  const exchange = await runtime.dispatchFetch(`${origin}/auth/session`, { method: 'POST', redirect: 'manual',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ artifact, return: 'app' }) });
  assert.equal(exchange.status, 303);
  return exchange.headers.get('set-cookie').split(';', 1)[0];
}

const repositoryId = 1001;
const query = { version: 1, surface: 'overview', repositoryIds: [repositoryId],
  from: new Date(Date.parse(now) - 90 * 86_400_000).toISOString(), to: now };
function read(runtime, cookie) {
  return runtime.dispatchFetch(`${origin}/api/analytics`, { method: 'POST', headers: { origin,
    'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(query) });
}

const source = launch(sourcePath);
let cookie;
try {
  const database = await source.getD1Database('APP_DB');
  const store = new D1AppStore(database, { now: () => now });
  for (const migration of await migrationNames()) await store.migrate(await readFile(join('apps/github-app/migrations', migration), 'utf8'));
  await store.recordLifecycle({ installationId: 10, action: 'created', addedRepositories: [repositoryId], removedRepositories: [] });
  await store.recordInstallationAccount(10, 7001, 'organization');
  await store.recordRepositoryVisibility(repositoryId, true);
  await store.setRepositoryConsent(repositoryId, { enabled: true, retentionDays: 180, origin: 'fixture' });
  const record = analyticalRecords({ now }).records.find(entry => entry.repositoryId === repositoryId && entry.final && entry.mergedAt >= query.from);
  assert.equal((await store.recordAnalytical(record)).status, 'published');
  cookie = await signIn(source);
} finally { await source.dispose(); }

// Miniflare closes its D1 writer before the native SQLite image is copied. This is a local whole-image
// specimen, with independent source/target paths and no dependency on the source after the copy.
const d1Path = join(sourcePath, 'd1');
const contents = await readdir(d1Path, { recursive: true });
const files = contents.filter(path => /[a-f0-9]{64}\.sqlite$/u.test(path));
assert.equal(files.length, 1, 'one complete disposable D1 image');
const imageFiles = [files[0], `${files[0]}-wal`].filter(path => contents.includes(path));
async function imageHash(root) {
  const hash = createHash('sha256');
  for (const path of imageFiles) hash.update(createHash('sha256').update(await readFile(join(root, path))).digest());
  return hash.digest('hex');
}
const sourceHash = await imageHash(d1Path);
await cp(d1Path, join(targetPath, 'd1'), { recursive: true, errorOnExist: true, force: false, filter: path => !path.endsWith('.sqlite-shm') });
const targetHash = await imageHash(join(targetPath, 'd1'));
assert.equal(targetHash, sourceHash);

const restored = launch(targetPath);
try {
  const database = await restored.getD1Database('APP_DB');
  const interpretation = { source: 'compiled-fixture', schema: 'all-migrations', seal: 'fixture', configuration: 'same-local-build' };
  const receipt = await prepareCurrentImageRecovery({ database,
    survivor: { databaseId: 'local-source', imageSha256: sourceHash, qualification: 'stopped-local-image', frontier: 'fixture-commits-and-session', interpretation },
    target: { databaseId: 'local-isolated', imageSha256: targetHash, importedAt: new Date().toISOString(), readback: 'matched-local-image', interpretation },
    checkpoint: value => writeFile(join(out, 'preparation.json'), JSON.stringify(value, null, 2)) });
  assert.equal(receipt.phase, 'prepared');

  const allowed = await read(restored, cookie);
  assert.equal(allowed.status, 200);
  const result = await allowed.json();
  assert.equal(result.coverage.authorizedRepositories, 1);
  assert.equal(result.repositoryIdentities[0].fullName, 'parser-guild/parser-lab');
  assert.equal(result.coverage.merged, 1);
  assert.equal(result.coverage.recoveredMerged, 1);
  assert.equal((await read(restored)).status, 401);
  github.state.inaccessibleRepositoryIds.add(repositoryId);
  const denied = await read(restored, cookie);
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { code: 'E_APP_DATA_UNAUTHORIZED' });
  console.log('Prepared a complete local D1 image. Compiled App served retained analytics, refused anonymous access, and withheld the private repository after GitHub access disappeared.');
} finally { await restored.dispose(); }
