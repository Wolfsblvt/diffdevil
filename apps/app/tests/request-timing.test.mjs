// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequestTiming, timedDatabase } from '../src/lib/request-timing.mjs';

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
