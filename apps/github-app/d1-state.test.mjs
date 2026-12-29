// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { Miniflare } from 'miniflare';
import { GitHubClient } from '@wolfsblvt/diffdevil/github';
import { createGitHubAppWorker } from './app.mjs';
import { APP_QUEUE_KIND, APP_QUEUE_VERSION, normalizeWebhookEvent } from './contracts.mjs';
import { D1AppStore } from './storage.mjs';
import { createAdmissionService } from './admission.mjs';
import { DEFAULT_SIZE_POLICY, readConfigurationExport, resolveEffectivePolicy } from './configuration.mjs';
import { FakeRepository } from './fake-repository.mjs';
import { json } from '../../src/diffdevil/tests/helpers/github.mjs';

const migrations = ['0001_initial.sql', '0002_consent-provenance.sql', '0003_preserve-active-consent.sql', '0004_admission-settings.sql', '0005_offboarding-consent-tombstones.sql', '0006_user-authorization.sql', '0007_consent-actors.sql', '0008_history_analytics.sql', '0009_analytical_app.sql',
  '0010_commercial-links.sql', '0011_service-connection.sql', '0012_manage.sql', '0013_business.sql', '0014_operating-continuity.sql', '0015_participation.sql', '0016_shared_size_observations.sql', '0017_authorization-refresh.sql', '0019_delivery-retry-effects.sql'];
const projection = {
  schemaVersion: 3, engineVersion: 'engine-v1', reportVersion: 'report-v1', metricVersion: 'metrics-v1', source: { base: 'base', head: 'head' }, evidence: 'exact', fileSet: { complete: true, total: { status: 'exact', value: 1 } }, totals: {}, configuredResults: [], gaps: [], files: [{ ordinal: 0, raw: {}, lines: {} }], effects: [{ kind: 'label.add', outcome: 'changed', request: 'accepted', readback: 'verified' }]
};

async function localStore(clock, attemptIds = [], schema = migrations) {
  const databaseId = `diffdevil-test-${crypto.randomUUID()}`;
  const runtime = new Miniflare({ workers: [{
    config: { name: 'diffdevil-test', compatibilityDate: '2026-09-17', env: { APP_DB: { type: 'd1', id: databaseId } }, manifest: { mainModule: 'worker.mjs', modulesRoot: resolve('.'), modules: { 'worker.mjs': { type: 'esm', contents: 'export default { fetch() { return new Response("ok"); } };' } } } }
  }] });
  const database = await runtime.getD1Database('APP_DB');
  const store = new D1AppStore(database, { now: () => clock.value, leaseMs: 60_000, attemptId: () => attemptIds.shift() ?? 'attempt-default' });
  try {
    for (const migration of schema) await store.migrate(await readFile(resolve('apps/github-app/migrations', migration), 'utf8'));
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
  return { runtime, database, store };
}

async function repositoryRow(database, repositoryId) {
  return database.prepare('SELECT repository_id, state, access_state, history_enabled FROM repositories WHERE repository_id=?').bind(repositoryId).first();
}

test('a failed migration fixture releases its local runtime and preserves the file error', async () => {
  await assert.rejects(localStore({ value: '2026-09-17T00:00:00.000Z' }, [], ['missing-fixture.sql']), { code: 'ENOENT' });
});

test('a trusted closed PR settles only its durable no-effect execution repairs', async () => {
  const clock = { value: '2026-09-17T00:00:00.000Z' };
  const fixture = await localStore(clock, ['prior-no-effect', 'prior-pre-effect', 'prior-unknown-effect', 'prior-missing-observations', 'prior-history', 'open-pr-repair', 'open-event', 'close-event']);
  try {
    const { database, store } = fixture;
    async function finishRepair(deliveryId, repairKind, observations, pullRequest = 42) {
      const envelope = { installationId: 9, repositoryId: 17, pullRequest, deliveryId };
      const delivery = await store.claimDelivery(envelope);
      const lease = await store.claimExecution(envelope, delivery);
      await store.finish(envelope, lease, 'repair', { code: 'E_PLAN_STALE', repair: { kind: repairKind, projection: observations === undefined ? {} : { observations } } });
    }
    await finishRepair('prior-no-effect', 'effect-reconciliation', [{ kind: 'label.select', outcome: 'unchanged', request: 'not-needed', readback: 'verified' }]);
    await finishRepair('prior-pre-effect', 'execution', undefined);
    await database.prepare("UPDATE repairs SET projection_json=? WHERE repair_id='delivery:prior-pre-effect'").bind(JSON.stringify({ providerEffectState: 'not-started', diagnostics: [{ code: 'E_POLICY_STALE', phase: 'plan' }] })).run();
    await finishRepair('prior-unknown-effect', 'effect-reconciliation', [{ kind: 'label.add', request: 'accepted', readback: 'unknown' }]);
    await finishRepair('prior-missing-observations', 'execution', undefined);
    await finishRepair('prior-history', 'history-publication', [], 42);
    await finishRepair('open-pr-repair', 'execution', [], 43);

    const openEnvelope = { installationId: 9, repositoryId: 17, pullRequest: 43, deliveryId: 'open-event' };
    const openDelivery = await store.claimDelivery(openEnvelope);
    const openLease = await store.claimExecution(openEnvelope, openDelivery);
    await store.finish(openEnvelope, openLease, 'rejected', { code: 'E_PULL_REQUEST_CLOSED' });

    const closeEnvelope = { installationId: 9, repositoryId: 17, pullRequest: 42, deliveryId: 'close-event' };
    const closeDelivery = await store.claimDelivery(closeEnvelope);
    const closeLease = await store.claimExecution(closeEnvelope, closeDelivery);
    await store.finish(closeEnvelope, closeLease, 'rejected', { code: 'E_PULL_REQUEST_CLOSED', trustedPullRequestState: 'closed' });

    const states = Object.fromEntries((await database.prepare('SELECT repair_id, state FROM repairs').all()).results.map(row => [row.repair_id, row.state]));
    assert.equal(states['delivery:prior-no-effect'], 'complete');
    assert.equal(states['delivery:prior-pre-effect'], 'complete', 'an exact pre-effect plan exit remains affirmative without an observation list');
    assert.equal(states['delivery:prior-unknown-effect'], 'open');
    assert.equal(states['delivery:prior-missing-observations'], 'open', 'an absent observation list is not proof that no effect was attempted');
    assert.equal(states['delivery:prior-history'], 'open');
    assert.equal(states['delivery:open-pr-repair'], 'open');
    assert.equal((await database.prepare("SELECT code FROM repairs WHERE repair_id='delivery:prior-no-effect'").first()).code, 'E_PLAN_STALE', 'the original repair reason remains available');
    assert.deepEqual(JSON.parse((await database.prepare("SELECT projection_json FROM repairs WHERE repair_id='delivery:prior-unknown-effect'").first()).projection_json).observations,
      [{ kind: 'label.add', request: 'accepted', readback: 'unknown' }], 'owed effect observations remain available');
  } finally { await fixture.runtime.dispose(); }
});

test('the App preserves pre-effect evidence and earlier writes through a later stale exit', async () => {
  const clock = { value: '2026-09-17T00:00:00.000Z' };
  const fixture = await localStore(clock, ['stale-attempt', 'close-attempt']);
  try {
    const worker = createGitHubAppWorker({ store: fixture.store, async execute(envelope) {
      if (envelope.action === 'closed') throw Object.assign(new Error('closed'), { code: 'E_PULL_REQUEST_CLOSED', trustedPullRequestState: 'closed' });
      throw Object.assign(new Error('stale base'), { code: 'E_POLICY_STALE', providerEffectState: 'not-started', diagnostics: [{ code: 'E_POLICY_STALE', phase: 'apply' }],
        ...(envelope.pullRequest === 43 ? { observations: [{ kind: 'label.add', outcome: 'changed', request: 'accepted', readback: 'verified' }] } : {}) });
    } });
    async function run(deliveryId, action, pullRequest = 42) {
      const body = { kind: APP_QUEUE_KIND, version: APP_QUEUE_VERSION, type: 'pull-request', event: 'pull_request', action, installationId: 9, repositoryId: 17, pullRequest, deliveryId, receivedAt: clock.value };
      await worker.queue({ messages: [{ id: deliveryId, body, ack() {}, retry() {} }] }, {});
    }
    await run('stale-delivery', 'synchronize');
    const projectionJson = (await fixture.database.prepare("SELECT projection_json FROM repairs WHERE repair_id='delivery:stale-delivery'").first()).projection_json;
    assert.equal(JSON.parse(projectionJson).providerEffectState, 'not-started');
    await run('closed-delivery', 'closed');
    assert.equal((await fixture.database.prepare("SELECT state FROM repairs WHERE repair_id='delivery:stale-delivery'").first()).state, 'complete');
    await run('partial-stale-delivery', 'synchronize', 43);
    const partial = JSON.parse((await fixture.database.prepare("SELECT projection_json FROM repairs WHERE repair_id='delivery:partial-stale-delivery'").first()).projection_json);
    assert.equal(partial.providerEffectState, undefined, 'an earlier provider write prevents the later pre-effect exit from claiming the whole delivery had no effects');
    assert.deepEqual(partial.observations, [{ kind: 'label.add', outcome: 'changed', request: 'accepted', readback: 'verified' }]);
    await run('partial-close-delivery', 'closed', 43);
    assert.equal((await fixture.database.prepare("SELECT state FROM repairs WHERE repair_id='delivery:partial-stale-delivery'").first()).state, 'open');
  } finally { await fixture.runtime.dispose(); }
});

test('a stale consent recompose keeps the first-pass label write actionable after PR closure', async () => {
  const clock = { value: '2026-09-17T00:00:00.000Z' };
  const { runtime, database, store } = await localStore(clock, ['recompose-attempt', 'pre-effect-attempt', 'closed-attempt']);
  try {
    await store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17], removedRepositories: [] });
    await store.setRepositoryExecution(17, { enabled: true, origin: 'fixture' });
    await store.setRepositoryConsent(17, { enabled: true, retentionDays: 30, origin: 'fixture' });
    await store.setRepositoryConfiguration(17, { repository: {}, brief: { mode: 'standard' } }, 'fixture');
    assert.equal((await store.historySettings(17)).enabled, true);

    const repository = new FakeRepository();
    const pull = repository.add(42);
    let acquisitions = 0;
    let moveBaseAfterAcquisition = 2;
    const fetch = async (input, init) => {
      const { pathname } = new URL(String(input));
      if (pathname.endsWith('/pulls/42/files')) acquisitions++;
      const response = await repository.fetch(input, init);
      if (pathname.endsWith('/issues/42/labels') && init?.method === 'POST' && response.ok) {
        await store.setRepositoryConsent(17, { enabled: false, origin: 'fixture' });
      }
      // Move the base after analysis reads its closing snapshot. The apply freshness check sees the next base.
      if (acquisitions === moveBaseAfterAcquisition && pathname.endsWith('/pulls/42') && response.ok) {
        pull.base = pull.base === 'c'.repeat(40) ? 'd'.repeat(40) : 'c'.repeat(40);
        moveBaseAfterAcquisition = undefined;
      }
      return response;
    };
    const worker = createGitHubAppWorker({ store, now: () => clock.value,
      clientFactory: async () => new GitHubClient({ fetch, readRetries: 0 }),
      collectAnalytics: async () => ({ status: 'disabled' }) });
    async function deliver(id, action) {
      const payload = { action, installation: { id: 9 }, repository: { id: 17 }, pull_request: { number: 42 } };
      const body = normalizeWebhookEvent('pull_request', payload, clock.value, id);
      const calls = [];
      await worker.queue({ messages: [{ id, body, ack() { calls.push('ack'); }, retry() { calls.push('retry'); } }] },
        { GITHUB_APP_ID: '1', GITHUB_APP_BOT_LOGIN: pull.author.login });
      assert.deepEqual(calls, ['ack']);
    }
    const repair = id => database.prepare('SELECT repair_kind, state, code, projection_json FROM repairs WHERE repair_id=?').bind(`delivery:${id}`).first();

    await deliver('recompose', 'synchronize');
    assert.equal(acquisitions, 2);
    assert.ok(pull.labels.has('size/XS'));
    assert.deepEqual(repository.owned(42), []);
    const beforeClose = await repair('recompose');
    assert.equal(beforeClose?.code, 'E_POLICY_STALE');
    assert.equal(beforeClose.repair_kind, 'effect-reconciliation');
    assert.equal(beforeClose.state, 'open');
    const evidence = JSON.parse(beforeClose.projection_json);
    assert.ok(evidence.diagnostics.some(({ code, phase }) => code === 'E_POLICY_STALE' && phase === 'apply'));
    assert.equal(evidence.providerEffectState, undefined);
    assert.ok(evidence.observations.some(observation => observation.kind === 'label.add' && observation.outcome === 'changed'
      && observation.request === 'acknowledged' && observation.readback === 'verified'));

    // The same freshness exit on the first pass is affirmative evidence when no write has run.
    moveBaseAfterAcquisition = acquisitions + 1;
    const writes = repository.writes().length;
    await deliver('pre-effect', 'synchronize');
    const preEffect = await repair('pre-effect');
    assert.equal(preEffect?.state, 'open');
    assert.equal(preEffect.code, 'E_POLICY_STALE');
    assert.equal(JSON.parse(preEffect.projection_json).providerEffectState, 'not-started');
    assert.equal(repository.writes().length, writes);

    const legacyEnvelope = { installationId: 9, repositoryId: 17, pullRequest: 42, deliveryId: 'legacy-repair' };
    const legacyDelivery = await store.claimDelivery(legacyEnvelope);
    const legacyLease = await store.claimExecution(legacyEnvelope, legacyDelivery);
    await store.finish(legacyEnvelope, legacyLease, 'repair', { code: 'E_PLAN_STALE', repair: { kind: 'execution', projection: {
      observations: [{ kind: 'label.select', outcome: 'unchanged', request: 'not-needed', readback: 'verified' }]
    } } });
    const legacyProjection = { observations: [{ kind: 'label.select', outcome: 'unchanged', request: 'not-needed', readback: 'verified' }] };
    await database.prepare("UPDATE repairs SET projection_json=? WHERE repair_id='delivery:legacy-repair'")
      .bind(JSON.stringify(legacyProjection)).run();
    await database.prepare("UPDATE deliveries SET retry_effects_json=NULL WHERE delivery_id='legacy-repair'").run();
    assert.deepEqual(await database.prepare("SELECT fence, retry_effects_json FROM deliveries WHERE delivery_id='legacy-repair'").first(),
      { fence: 1, retry_effects_json: null }, 'the migrated legacy row has no evidence for earlier attempts');

    pull.state = 'closed';
    await deliver('closed', 'closed');
    assert.deepEqual(await database.prepare('SELECT state, code FROM deliveries WHERE delivery_id=?').bind('closed').first(),
      { state: 'rejected', code: 'E_PULL_REQUEST_CLOSED' });
    assert.deepEqual(await repair('recompose'), beforeClose);
    assert.equal((await repair('pre-effect')).state, 'complete');
    assert.deepEqual(await repair('legacy-repair'), { repair_kind: 'execution', state: 'open', code: 'E_PLAN_STALE',
      projection_json: JSON.stringify(legacyProjection) }, 'the actual trusted Queue close leaves the legacy repair unchanged');
  } finally { await runtime.dispose(); }
});

test('Queue retries preserve known and unknown effects, and a final summary settles only proven no-write repairs', async () => {
  const clock = { value: '2026-09-17T00:00:00.000Z' };
  const { runtime, database, store } = await localStore(clock, ['wrote-1', 'wrote-2', 'lost-1', 'lost-2', 'clean-1', 'clean-2', 'closed']);
  try {
    await store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17], removedRepositories: [] });
    await store.setRepositoryExecution(17, { enabled: true, origin: 'fixture' });
    await store.setRepositoryConsent(17, { enabled: true, retentionDays: 30, origin: 'fixture' });
    await store.setRepositoryConfiguration(17, { repository: {}, brief: { mode: 'standard', finalSummary: true } }, 'fixture');

    const repository = new FakeRepository();
    const pull = repository.add(42);
    let acquisitions = 0;
    let limitAt = 2;
    let moveBaseAt = 3;
    const fetch = async (input, init) => {
      const { pathname } = new URL(String(input));
      if (pathname.endsWith('/pulls/42/files') && ++acquisitions === limitAt) return json({}, 429);
      const response = await repository.fetch(input, init);
      if (pathname.endsWith('/issues/42/labels') && init?.method === 'POST' && response.ok) {
        await store.setRepositoryConsent(17, { enabled: false, origin: 'fixture' });
      }
      if (acquisitions === moveBaseAt && pathname.endsWith('/pulls/42') && response.ok) {
        pull.base = String(acquisitions).repeat(40);
        moveBaseAt = undefined;
      }
      return response;
    };
    const worker = createGitHubAppWorker({ store, now: () => clock.value,
      clientFactory: async () => new GitHubClient({ fetch, readRetries: 0 }),
      collectAnalytics: async () => ({ status: 'disabled' }) });
    const envelope = (id, action = 'synchronize') => normalizeWebhookEvent('pull_request',
      { action, installation: { id: 9 }, repository: { id: 17 }, pull_request: { number: 42 } }, clock.value, id);
    async function deliver(id, expected, action) {
      const calls = [];
      await worker.queue({ messages: [{ id, body: envelope(id, action), ack() { calls.push('ack'); }, retry() { calls.push('retry'); } }] },
        { GITHUB_APP_ID: '1', GITHUB_APP_BOT_LOGIN: pull.author.login });
      assert.deepEqual(calls, [expected]);
    }
    const repair = id => database.prepare('SELECT repair_kind, state, code, projection_json FROM repairs WHERE repair_id=?').bind(`delivery:${id}`).first();

    await deliver('wrote', 'retry');
    assert.equal(acquisitions, 2);
    assert.ok(pull.labels.has('size/XS'));
    assert.deepEqual(repository.owned(42), []);
    await deliver('wrote', 'ack');
    const wrote = await repair('wrote');
    assert.equal(wrote?.code, 'E_POLICY_STALE');
    assert.equal(wrote.repair_kind, 'effect-reconciliation');
    const evidence = JSON.parse(wrote.projection_json);
    assert.ok(evidence.observations.some(observation => observation.kind === 'label.add' && observation.request === 'acknowledged' && observation.readback === 'verified'));
    assert.notEqual(evidence.providerEffectState, 'not-started');

    const lost = envelope('lost');
    await store.claimExecution(lost, await store.claimDelivery(lost));
    clock.value = '2026-09-17T00:02:00.000Z';
    moveBaseAt = acquisitions + 1;
    await deliver('lost', 'ack');
    assert.equal((await repair('lost')).code, 'E_POLICY_STALE');

    limitAt = acquisitions + 1;
    moveBaseAt = acquisitions + 2;
    await deliver('clean', 'retry');
    await deliver('clean', 'ack');
    assert.equal((await repair('clean')).code, 'E_POLICY_STALE');

    pull.state = 'closed';
    pull.before = call => call.method === 'GET' && call.path.endsWith('/pulls/42') && call.accept !== 'application/vnd.github.diff'
      ? json({ number: 42, state: 'closed', merged: true, head: { sha: pull.head }, base: { sha: pull.base, repo: { full_name: 'example/repository' } }, changed_files: pull.files.length })
      : undefined;
    await deliver('closed', 'ack', 'closed');
    assert.match(repository.owned(42)[0]?.body ?? '', /^### Merged/u);
    assert.deepEqual(await database.prepare('SELECT status, effect_count FROM operational_results WHERE delivery_id=?').bind('closed').first(),
      { status: 'verified', effect_count: 1 });
    assert.equal((await repair('clean')).state, 'complete');
    assert.equal((await repair('lost')).state, 'open');
    assert.deepEqual(await repair('wrote'), wrote);
  } finally { await runtime.dispose(); }
});

test('local D1 keeps execution fences, repair claims, expiry, offboarding, and portable state separate', async () => {
  const clock = { value: '2026-09-17T00:00:00.000Z' };
  const source = await localStore(clock, ['attempt-a', 'attempt-b', 'attempt-c']);
  try {
    await source.store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17, 18], removedRepositories: [] });
    await source.store.setRepositoryConsent(17, { enabled: true, retentionDays: 1, policyId: 'policy', origin: 'fixture' });
    assert.equal((await source.store.historySettings(17)).enabled, false, 'history consent cannot activate execution');
    await source.store.setRepositoryExecution(17, { enabled: true, origin: 'fixture' });
    assert.equal(await source.store.executionAllowed(17), true);

    const identity = { repositoryId: 17, pullRequest: 42, comparisonId: 'comparison-1', policyId: 'policy' };
    assert.equal((await source.store.recordHistory(identity, projection)).status, 'published');
    clock.value = '2026-09-18T00:00:00.000Z';
    await source.store.maintain();
    assert.equal(await source.database.prepare('SELECT 1 FROM history_records WHERE repository_id=17').first(), null, 'rolling expiry removes only the history record');
    assert.equal(await source.database.prepare("SELECT 1 FROM deletion_tombstones WHERE scope='repository:17'").first(), null, 'rolling expiry does not create a repository tombstone');

    const envelopeA = { installationId: 9, repositoryId: 17, pullRequest: 42, deliveryId: 'delivery-a' };
    const deliveryA = await source.store.claimDelivery(envelopeA);
    const executionA = await source.store.claimExecution(envelopeA, deliveryA);
    clock.value = '2026-09-18T00:02:00.000Z';
    const envelopeB = { installationId: 9, repositoryId: 17, pullRequest: 42, deliveryId: 'delivery-b' };
    const deliveryB = await source.store.claimDelivery(envelopeB);
    const executionB = await source.store.claimExecution(envelopeB, deliveryB);
    assert.equal(executionB.executionFence, executionA.executionFence + 1);
    await assert.rejects(source.store.finish(envelopeA, executionA, 'complete'), { code: 'E_LEASE_LOST' });
    await source.store.finish(envelopeB, executionB, 'complete', { status: 'verified' });
    assert.deepEqual(await source.store.claimDelivery(envelopeB), { kind: 'duplicate' });
    const operations = await source.store.historyOperations(17, '2026-09-17T00:00:00.000Z', '2026-09-19T00:00:00.000Z');
    assert.equal(operations.attempts.length, 2, 'lease takeover creates a second execution attempt');
    assert.equal(operations.deliveries.find(row => row.duplicate_count === 1)?.state, 'complete');

    const envelopeC = { installationId: 9, repositoryId: 17, pullRequest: 43, deliveryId: 'delivery-c' };
    const deliveryC = await source.store.claimDelivery(envelopeC);
    const executionC = await source.store.claimExecution(envelopeC, deliveryC);
    await source.store.finish(envelopeC, executionC, 'repair', { code: 'E_EFFECT_INCOMPLETE', repair: { kind: 'effect-reconciliation', identity: { ...identity, base: 'base', head: 'head' }, projection: { code: 'E_EFFECT_INCOMPLETE' } } });
    assert.deepEqual(await source.store.claimRepair('delivery:delivery-c'), { repairId: 'delivery:delivery-c', kind: 'effect-reconciliation', identity: { repositoryId: 17, pullRequest: 42, base: 'base', head: 'head', policyId: 'policy', comparisonId: 'comparison-1' }, projection: { code: 'E_EFFECT_INCOMPLETE' }, code: 'E_EFFECT_INCOMPLETE' });
    await source.store.completeRepair('delivery:delivery-c');
    assert.equal((await source.database.prepare("SELECT state FROM repairs WHERE repair_id='delivery:delivery-c'").first()).state, 'complete');

    await source.store.deleteHistory(17);
    const exported = await source.store.exportState();
    assert.equal(readConfigurationExport(exported).version, 7, 'the portable configuration reader accepts the current export version');
    const restored = await localStore(clock);
    try {
      await restored.store.importState(exported);
      assert.deepEqual(await repositoryRow(restored.database, 17), { repository_id: 17, state: 'pending-enable', access_state: 'unknown', history_enabled: 0 }, 'a history tombstone preserves restore resistance without offboarding execution');
      assert.equal(await restored.store.executionAllowed(17), false);
    } finally { await restored.runtime.dispose(); }

    await source.store.recordLifecycle({ installationId: 9, action: 'removed', addedRepositories: [], removedRepositories: [18] });
    clock.value = '2026-10-19T00:02:00.000Z';
    await source.store.maintain();
    assert.equal(await repositoryRow(source.database, 18), null, 'offboarding grace removes the repository projection');
    assert.ok(await source.database.prepare("SELECT 1 FROM deletion_tombstones WHERE scope='repository:18'").first(), 'offboarding creates the repository tombstone after deletion');
    await source.store.recordLifecycle({ installationId: 10, action: 'created', addedRepositories: [18], removedRepositories: [] });
    assert.deepEqual(await source.store.repositoryConsentState(18), {
      execution: { origin: 'unknown', reason: 'never-enabled' },
      history: { origin: 'unknown', reason: 'never-enabled' },
      configuration: { origin: 'unknown' }
    }, 'a post-grace re-add preserves the never-enabled standing');
  } finally {
    await source.runtime.dispose();
  }
});

test('history queries use retained published rows while reusable lens configuration survives source deletion', async () => {
  const clock = { value: '2026-09-17T00:00:00.000Z' };
  const { runtime, database, store } = await localStore(clock);
  try {
    await store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17, 18], removedRepositories: [] });
    await store.setRepositoryExecution(17, { enabled: true, origin: 'fixture' });
    await store.setRepositoryConsent(17, { enabled: true, retentionDays: 1, policyId: 'policy', origin: 'fixture' });
    const selected = { ...projection, schemaVersion: 4, totals: { lines: { changed: { status: 'exact', value: 12 } } },
      configuredResults: [{ metric: 'custom', result: { status: 'exact', value: 12 } }],
      scopes: [], bands: [], rules: [{ ref: 'rule', disposition: 'matched' }],
      files: [{ ordinal: 0, inclusion: 'included', lines: { changed: { status: 'exact', value: 12 } }, raw: {} }] };
    const identity = { repositoryId: 17, pullRequest: 42, comparisonId: 'comparison-a', policyId: 'policy' };
    assert.equal((await store.recordHistory(identity, selected)).status, 'published');
    assert.equal((await store.recordHistory(identity, selected)).status, 'disabled', 'duplicate analysis does not become another history row');
    await store.saveHistoryLens(17, { version: 1, id: 'custom', name: 'Custom metric', identity: { reportVersion: 'diffdevil-report-v1', metricVersion: 'diffdevil-metrics-v1', policyId: 'policy' }, query: { version: 1, repositoryId: 17,
      from: '2026-09-01T00:00:00.000Z', to: '2026-10-01T00:00:00.000Z', family: 'distribution',
      metric: { kind: 'configured', ref: 'custom' } } });
    const plan = await database.prepare("EXPLAIN QUERY PLAN SELECT id FROM history_records WHERE repository_id=17 AND state='published' AND observed_at>='2026-09-01' AND observed_at<'2026-10-01'").all();
    assert.ok(plan.results.some(row => String(row.detail).includes('history_repository_window')), JSON.stringify(plan.results));
    const rows = await store.historyWindow(17, '2026-09-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].results.metrics[0].result.value, 12);
    assert.equal((await store.historyWindow(18, '2026-09-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')).length, 0);
    assert.equal((await store.exportHistory(17)).records.length, 1);
    await store.setRepositoryConsent(17, { enabled: false, origin: 'fixture' });
    assert.equal((await store.historyWindow(17, '2026-09-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')).length, 0, 'current consent gates retained rows');
    await store.setRepositoryConsent(17, { enabled: true, retentionDays: 1, policyId: 'policy', origin: 'fixture' });
    const configurationExport = await store.exportState();
    assert.equal(JSON.parse(configurationExport.lenses[0].lens_json).name, 'Custom metric');
    assert.equal(JSON.stringify(await store.exportHistory(17)).includes('Custom metric'), false, 'numeric export excludes lens display copy');
    await store.deleteHistory(17);
    assert.equal((await store.historyWindow(17, '2026-09-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')).length, 0);
    assert.equal((await store.historyLenses(17)).length, 1, 'a reusable configuration question survives source history deletion');
    assert.equal((await store.exportHistory(17)).records.length, 0);
    const restored = await localStore(clock);
    try {
      await restored.store.importState(await store.exportState());
      assert.equal((await restored.store.historyLenses(17))[0].name, 'Custom metric');
    } finally { await restored.runtime.dispose(); }
    await store.setRepositoryExecution(18, { enabled: true, origin: 'fixture' });
    await store.setRepositoryConsent(18, { enabled: true, retentionDays: 1, policyId: 'policy', origin: 'fixture' });
    assert.equal((await store.recordHistory({ ...identity, repositoryId: 18 }, selected)).status, 'published');
    clock.value = '2026-09-19T00:00:00.000Z';
    assert.equal((await store.historyWindow(18, '2026-09-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')).length, 0, 'expiry is enforced before cleanup');
    assert.equal((await store.exportHistory(18)).records.length, 0, 'export cannot recover expired source');
  } finally { await runtime.dispose(); }
});

test('offboarding preserves every consent standing before and after the grace period', async () => {
  for (const { label, readdedAt, expiresGrace } of [
    { label: 'day 29', readdedAt: '2026-10-21T00:00:00.000Z', expiresGrace: false },
    { label: 'day 31', readdedAt: '2026-10-23T00:00:00.000Z', expiresGrace: true }
  ]) {
    const clock = { value: '2026-09-22T00:00:00.000Z' };
    const source = await localStore(clock);
    try {
      await source.store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [31, 32, 33], removedRepositories: [] });
      await source.store.setRepositoryExecution(32, { enabled: false, origin: 'fixture' });
      await source.store.setRepositoryExecution(33, { enabled: true, origin: 'fixture' });
      await source.store.setRepositoryConsent(33, { enabled: true, retentionDays: 30, policyId: 'fixture', origin: 'fixture' });
      await source.store.recordLifecycle({ installationId: 9, action: 'removed', addedRepositories: [], removedRepositories: [31, 32, 33] });

      clock.value = readdedAt;
      if (expiresGrace) await source.store.maintain();
      await source.store.recordLifecycle({ installationId: 10, action: 'created', addedRepositories: [31, 32, 33], removedRepositories: [] });

      const consentReasons = async repositoryId => {
        const consent = await source.store.repositoryConsentState(repositoryId);
        return { execution: consent.execution.reason, history: consent.history.reason };
      };
      assert.deepEqual(await consentReasons(31), { execution: 'never-enabled', history: 'never-enabled' }, `${label} preserves a never-enabled repository`);
      assert.deepEqual(await consentReasons(32), { execution: 'explicitly-disabled', history: 'never-enabled' }, `${label} preserves a deliberately disabled repository`);
      assert.deepEqual(await consentReasons(33), { execution: 're-consent-required', history: 're-consent-required' }, `${label} requires new consent only for previously enabled capability`);
    } finally {
      await source.runtime.dispose();
    }
  }
});

test('consent provenance preserves a deliberate off state through interrupted access', async () => {
  const clock = { value: '2026-09-22T00:00:00.000Z' };
  const source = await localStore(clock);
  try {
    await source.store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17], removedRepositories: [] });
    assert.deepEqual(await source.store.repositoryConsentState(17), {
      execution: { origin: 'unknown', reason: 'never-enabled' },
      history: { origin: 'unknown', reason: 'never-enabled' },
      configuration: { origin: 'unknown' }
    });

    await source.store.setRepositoryConfiguration(17, { repository: { presets: [] } }, 'dashboard');
    await source.store.setRepositoryConsent(17, { enabled: true, retentionDays: 30, policyId: 'history', origin: 'history-control' });
    await source.store.setRepositoryExecution(17, { enabled: false, origin: 'execution-control' });
    assert.deepEqual(await source.store.repositoryConsentState(17), {
      execution: { origin: 'execution-control', reason: 'explicitly-disabled' },
      history: { origin: 'history-control', reason: null },
      configuration: { origin: 'dashboard' }
    });

    await source.store.recordLifecycle({ installationId: 9, action: 'suspend', addedRepositories: [], removedRepositories: [] });
    await source.store.recordLifecycle({ installationId: 9, action: 'unsuspend', addedRepositories: [], removedRepositories: [] });
    assert.deepEqual(await source.store.repositoryConsentState(17), {
      execution: { origin: 'execution-control', reason: 'explicitly-disabled' },
      history: { origin: 'history-control', reason: 're-consent-required' },
      configuration: { origin: 'dashboard' }
    });
    await source.store.setRepositoryExecution(17, { enabled: true, origin: 'execution-renewal' });
    assert.equal(await source.store.executionAllowed(17), true);
    assert.equal((await source.store.historySettings(17)).enabled, false, 'renewing execution cannot silently renew history');
    await source.store.setRepositoryConsent(17, { enabled: true, retentionDays: 30, policyId: 'history', origin: 'history-renewal' });
    assert.equal((await source.store.historySettings(17)).enabled, true);
    await source.store.reconcileRepositories(9, []);
    await source.store.reconcileRepositories(9, [17]);
    assert.deepEqual(await source.store.repositoryConsentState(17), {
      execution: { origin: 'execution-renewal', reason: 're-consent-required' },
      history: { origin: 'history-renewal', reason: 're-consent-required' },
      configuration: { origin: 'dashboard' }
    });
  } finally {
    await source.runtime.dispose();
  }
});

test('the admission service validates settings, keeps history independent, and refuses stale or unavailable transitions', async () => {
  const clock = { value: '2026-09-22T00:00:00.000Z' };
  const source = await localStore(clock);
  try {
    await source.store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17], removedRepositories: [] });
    const service = createAdmissionService({
      store: source.store,
      authorize: async request => request.actor?.role === 'repository-admin',
      resolvePolicy: async ({ configuration }) => ({
        ...resolveEffectivePolicy({ preset: DEFAULT_SIZE_POLICY, ...(configuration ?? {}), supplied: { presets: ['size@1'], rules: { xlTransition: { when: 'true', effects: { comment: { mode: 'once-per-transition', template: 'XL: {{ totals.lines.changed }}' } } } } } }),
        source: 'trusted-base', sourceIdentity: '.diffdevil.yml@fixture'
      })
    });
    const actor = { role: 'repository-admin', userId: 123 };
    const initial = await service.read(17, actor);
    assert.deepEqual(initial.execution, { origin: 'unknown', reason: 'never-enabled', actorId: null });
    assert.deepEqual(initial.next, { actor: 'repository-admin', action: 'declare-exclusive-writer' });
    await assert.rejects(service.update(17, { actor, origin: 'dashboard', revision: initial.revision, execution: true }), { code: 'E_ADMISSION_WRITER_UNRESOLVED' });
    const admitted = await service.update(17, { actor, origin: 'dashboard', revision: initial.revision, writer: { confidence: 'administrator-declared' }, execution: true });
    assert.equal(admitted.execution.reason, null);
    assert.equal(await source.store.executionAllowed(17), true);
    assert.equal((await source.store.historySettings(17)).enabled, false, 'execution admission never enables history');
    assert.equal(admitted.policy.source, 'trusted-base', 'repository-owned policy is the effective policy before admission');
    assert.equal(admitted.writer.confidence, 'administrator-declared');
    await source.store.deleteHistory(17);
    assert.equal(await source.store.executionAllowed(17), true, 'history deletion does not stop enabled execution');
    const afterDeletion = await service.read(17, actor);
    assert.equal(afterDeletion.reach.tombstoned, false, 'a history tombstone does not block the admission control plane');
    await assert.rejects(service.update(17, { actor, origin: 'dashboard', revision: admitted.revision, configuration: { repository: { presets: ['size@1'] } } }), { code: 'E_ADMISSION_STALE' });
    const configured = await service.update(17, { actor, origin: 'dashboard', revision: afterDeletion.revision, configuration: { repository: { presets: ['size@1'] } } });
    assert.equal(configured.policy.source, 'trusted-base');
    assert.equal(configured.policy.provenance['/presets'], 'supplied', 'the trusted base overrides stored configuration in effective readback');
    assert.deepEqual(configured.policy.configuredEffects.rules, ['size', 'xlTransition']);
    assert.equal((await source.store.repositoryConfiguration(17)).value.repository.presets[0], 'size@1');
    await assert.rejects(service.update(17, { actor, origin: 'dashboard', revision: initial.revision, execution: false }), { code: 'E_ADMISSION_STALE' });
    const disabled = await service.update(17, { actor, origin: 'dashboard', revision: configured.revision, execution: false });
    assert.equal(disabled.execution.reason, 'explicitly-disabled');
    const envelope = { installationId: 9, repositoryId: 17, pullRequest: 42, deliveryId: 'disabled-delivery' };
    const delivery = await source.store.claimDelivery(envelope);
    const lease = await source.store.claimExecution(envelope, delivery);
    await source.store.finish(envelope, lease, 'rejected', { code: 'E_ACCESS_DISABLED' });
    assert.equal((await service.read(17, actor)).lastDelivery.effect, 'not-attempted-execution-disabled');
    await source.store.recordLifecycle({ installationId: 9, action: 'suspend', addedRepositories: [], removedRepositories: [] });
    await assert.rejects(service.update(17, { actor, origin: 'dashboard', revision: disabled.revision, execution: true }), { code: 'E_ADMISSION_UNAVAILABLE' });
    await assert.rejects(service.update(17, { actor: { role: 'reader' }, origin: 'dashboard', revision: disabled.revision, execution: true }), { code: 'E_ADMISSION_UNAUTHORIZED' });
  } finally { await source.runtime.dispose(); }
});

test('the provenance migration keeps existing rows unknown instead of splitting one historical origin three ways', async () => {
  const clock = { value: '2026-09-22T00:00:00.000Z' };
  const source = await localStore(clock, [], ['0001_initial.sql']);
  try {
    await source.database.prepare("INSERT INTO installations (installation_id, state, updated_at) VALUES (9, 'active', ?)").bind(clock.value).run();
    await source.database.prepare("INSERT INTO repositories (repository_id, installation_id, history_enabled, state, access_state, updated_at) VALUES (17, 9, 0, 'pending-enable', 'available', ?)").bind(clock.value).run();
    await source.database.prepare("UPDATE repositories SET consent_origin='legacy-last-write' WHERE repository_id=17").run();
    await source.store.migrate(await readFile(resolve('apps/github-app/migrations/0002_consent-provenance.sql'), 'utf8'));
    assert.deepEqual(await source.store.repositoryConsentState(17), {
      execution: { origin: 'unknown', reason: 'unknown' },
      history: { origin: 'unknown', reason: 'unknown' },
      configuration: { origin: 'unknown' }
    });
  } finally {
    await source.runtime.dispose();
  }
});

test('the forward consent migration preserves active legacy execution and history consent without inventing origins', async () => {
  const clock = { value: '2026-09-22T00:00:00.000Z' };
  const source = await localStore(clock, [], ['0001_initial.sql']);
  try {
    await source.database.prepare("INSERT INTO installations (installation_id, state, updated_at) VALUES (9, 'active', ?)").bind(clock.value).run();
    await source.database.prepare("INSERT INTO repositories (repository_id, installation_id, history_enabled, retention_days, state, access_state, updated_at) VALUES (17, 9, 1, 30, 'active', 'available', ?)").bind(clock.value).run();
    await source.store.migrate(await readFile(resolve('apps/github-app/migrations/0002_consent-provenance.sql'), 'utf8'));
    await source.store.migrate(await readFile(resolve('apps/github-app/migrations/0003_preserve-active-consent.sql'), 'utf8'));
    assert.deepEqual(await source.store.repositoryConsentState(17), {
      execution: { origin: 'unknown', reason: null },
      history: { origin: 'unknown', reason: null },
      configuration: { origin: 'unknown' }
    });
    assert.equal(await source.store.executionAllowed(17), true);
    assert.equal((await source.store.historySettings(17)).enabled, true);
  } finally {
    await source.runtime.dispose();
  }
});

test('local D1 keeps preset-history identities, repair contracts, and portable numeric history distinct', async () => {
  const clock = { value: '2026-09-18T00:00:00.000Z' };
  const source = await localStore(clock);
  try {
    await source.store.recordLifecycle({ installationId: 9, action: 'created', addedRepositories: [17], removedRepositories: [] });
    await source.store.setRepositoryExecution(17, { enabled: true, origin: 'fixture' });
    await source.store.setRepositoryConsent(17, { enabled: true, retentionDays: 30, policyId: 'policy', origin: 'fixture' });
    const first = { repositoryId: 17, pullRequest: 42, comparisonId: 'comparison', policyId: 'policy' };
    assert.equal((await source.store.recordHistory(first, projection)).status, 'published');
    assert.equal((await source.store.recordHistory(first, { ...projection, engineVersion: 'engine-v2', reportVersion: 'report-v2' })).status, 'published', 'engine/report versions remain part of the numeric history identity');
    await source.store.recordHistoryRepair(first, projection, 'E_HISTORY_PUBLICATION');
    const historyRepair = await source.store.claimRepair('history:17:comparison:policy:engine-v1:report-v1');
    assert.equal(historyRepair.kind, 'history-publication');
    assert.deepEqual(historyRepair.identity, { repositoryId: 17, pullRequest: 42, base: 'base', head: 'head', policyId: 'policy', comparisonId: 'comparison' });
    await source.store.failRepair(historyRepair.repairId, 'E_REPAIR_STILL_UNCERTAIN');
    assert.equal((await source.database.prepare("SELECT state FROM repairs WHERE repair_id='history:17:comparison:policy:engine-v1:report-v1'").first()).state, 'open');

    const history = await source.store.exportHistory();
    assert.equal(history.kind, 'diffdevil.github-app-history-export');
    assert.equal(history.records.length, 2);
    assert.equal(typeof history.records[0].state, 'string', JSON.stringify(history.records[0]));
    const restored = await localStore(clock);
    try {
      await restored.store.importHistory(history);
      assert.equal((await restored.database.prepare("SELECT count(*) AS count FROM history_records WHERE state='published'").first()).count, 2);
      await restored.store.importHistory({ ...history, tombstones: [...history.tombstones, { scope: 'repository:17', deleted_at: clock.value, reapply_until: '2026-10-25T00:00:00.000Z' }] });
      assert.equal((await restored.database.prepare("SELECT count(*) AS count FROM history_records").first()).count, 0, 'a tombstone removes rows already restored before it arrived');
    } finally { await restored.runtime.dispose(); }

    await source.store.recordLifecycle({ installationId: 9, action: 'suspend', addedRepositories: [], removedRepositories: [] });
    await source.store.recordLifecycle({ installationId: 9, action: 'unsuspend', addedRepositories: [], removedRepositories: [] });
    assert.equal(await source.store.executionAllowed(17), false, 'resume never silently restores execution consent');
  } finally { await source.runtime.dispose(); }
});

test('a brief refresh part keeps, renews and releases its own delivery claim without a PR execution lease', async () => {
  const clock = { value: '2026-10-10T12:00:00.000Z' };
  const { runtime, database, store } = await localStore(clock, ['part-a', 'part-redelivered', 'part-b', 'part-replayed']);
  try {
    const { briefRefreshEnvelope } = await import('./contracts.mjs');
    const part = briefRefreshEnvelope({ installationId: 9, repositoryId: 17, targets: 'open', cause: 'settings', causeId: 'revision-3', receivedAt: clock.value });
    const first = await store.claimDelivery(part);
    assert.equal(first.kind, 'claimed');
    // Fifty seconds in, the part renews; at seventy it still owns its claim, so a redelivered copy stays out.
    clock.value = '2026-10-10T12:00:50.000Z'; await store.renewDelivery(part, first);
    clock.value = '2026-10-10T12:01:10.000Z';
    assert.deepEqual(await store.claimDelivery(part), { kind: 'active' });
    // A failed part releases its claim; the next attempt acquires a higher fence at once.
    await store.releaseDelivery(part, first, 'E_BRIEF_REFRESH_CONTINUATION');
    assert.equal((await database.prepare('SELECT state, code FROM deliveries WHERE delivery_id=?').bind(part.deliveryId).first()).state, 'retryable');
    const second = await store.claimDelivery(part);
    assert.equal(second.kind, 'claimed'); assert.ok(second.fence > first.fence);
    await assert.rejects(store.renewDelivery(part, first), error => error.code === 'E_LEASE_LOST', 'the superseded attempt no longer owns the delivery');
    await store.finishLifecycle(part, second, 'complete');
    assert.deepEqual(await store.claimDelivery(part), { kind: 'duplicate' });
  } finally { await runtime.dispose(); }
});
