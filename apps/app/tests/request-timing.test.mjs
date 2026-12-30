// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GitHubClient } from '@wolfsblvt/diffdevil/github';
import { createAnalyticalPremiumHost, createPolicyResolver } from '../../github-app/app.mjs';
import { createRequestTiming, timedDatabase, timedGitHubFetch } from '../src/lib/request-timing.mjs';

test('parallel waits count once, nested stages can overlap and unexercised stages are absent', async () => {
  let time = 0;
  const timing = createRequestTiming(() => time);
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  const one = timing.measure('policy', () => timing.measure('github', () => first.promise));
  time = 10;
  const two = timing.measure('github', () => second.promise);
  time = 30;
  first.resolve();
  await one;
  time = 40;
  assert.equal(timing.header(), 'policy;dur=30, github;dur=40');
  second.resolve();
  await two;
  time = 50;
  await assert.rejects(timing.measure('github', async () => { time = 60; throw Error('unavailable'); }), /unavailable/u);
  assert.equal(timing.header(), 'policy;dur=30, github;dur=50');
  timing.omit();
  assert.equal(timing.header(), '');
});

test('timed D1 batches receive their native bound statements and retain results', async () => {
  let time = 0;
  const timing = createRequestTiming(() => time);
  const bound = {
    async first(column) { time += 4; assert.equal(column, 'result'); return 7; }
  };
  const database = {
    prepare(sql) {
      assert.equal(sql, 'SELECT ?');
      return { bind(value) { assert.equal(value, 7); return bound; } };
    },
    async batch(statements) { time += 12; assert.deepEqual(statements, [bound]); return [7]; }
  };
  const timed = timedDatabase(database, timing);
  const statement = timed.prepare('SELECT ?').bind(7);
  assert.equal(await statement.first('result'), 7);
  assert.deepEqual(await timed.batch([statement]), [7]);
  assert.equal(timing.header(), 'd1;dur=16');
});

test('GitHub timing includes the header and JSON waits and skips the gap before reading', async () => {
  let time = 0, pulls = 0;
  const timing = createRequestTiming(() => time);
  const body = Promise.withResolvers(), headers = Promise.withResolvers();
  const stream = new ReadableStream({
    async pull(controller) {
      pulls++;
      await body.promise;
      controller.enqueue(new TextEncoder().encode('{"ok":true}'));
      controller.close();
    }
  }, { highWaterMark: 0 });
  const fetch = timedGitHubFetch(() => headers.promise, timing);
  const pending = fetch('https://github.invalid');
  time = 10;
  headers.resolve(new Response(stream, { headers: { 'content-type': 'application/json' } }));
  const response = await pending;
  assert.equal(pulls, 0, 'sending the headers does not start a body read');
  assert.equal(response.bodyUsed, false);
  assert.equal(response.headers.get('content-type'), 'application/json');
  time = 20;
  const json = response.json();
  time = 60;
  body.resolve();
  assert.deepEqual(await json, { ok: true });
  assert.equal(response.bodyUsed, true);
  assert.equal(timing.header(), 'github;dur=50');
});

test('GitHub stream timing preserves the installation client byte limit and awaits its cancel', async () => {
  let time = 0, pulls = 0, calls = 0;
  const timing = createRequestTiming(() => time);
  const stream = new ReadableStream({
    pull(controller) { pulls++; time += 25; controller.enqueue(new Uint8Array(3)); },
    cancel() { time += 5; }
  }, { highWaterMark: 0 });
  const client = new GitHubClient({
    fetch: timedGitHubFetch(async () => { calls++; time += 5; return new Response(stream); }, timing),
    responseBytes: 2,
    readRetries: 0
  });
  await assert.rejects(client.json('/repositories/17'), error => error.diagnostic?.code === 'E_LIMIT');
  assert.equal(pulls, 1);
  assert.equal(calls, 1);
  assert.equal(timing.header(), 'github;dur=35');
});

test('staging admission for policy and premium installation clients uses the measured D1 binding', async () => {
  let time = 0, admissionReads = 0;
  const timing = createRequestTiming(() => time);
  const env = {
    APP_STAGING_INSTALLATION_ACCOUNT_IDS: '[123]',
    APP_DB: { prepare() { assert.fail('the raw D1 binding bypasses timing'); } }
  };
  const database = timedDatabase({
    prepare(sql) {
      assert.equal(sql, 'SELECT account_id FROM installations WHERE installation_id=?');
      return { bind(id) {
        assert.equal(id, 9);
        return { async first() { admissionReads++; time += 20; return { account_id: 321 }; } };
      } };
    }
  }, timing);
  const options = { database, fetch: () => assert.fail('a refused installation may not contact GitHub') };
  const resolvePolicy = createPolicyResolver(env, options);
  const premium = createAnalyticalPremiumHost(env, { ...options, installationOf: async () => 9 });
  await assert.rejects(resolvePolicy({ repositoryId: 17, installationId: 9 }), { code: 'E_ACCESS_DISABLED' });
  await assert.rejects(premium.clientFor(17), { code: 'E_ACCESS_DISABLED' });
  assert.equal(admissionReads, 2);
  assert.equal(timing.header(), 'd1;dur=40');
});
