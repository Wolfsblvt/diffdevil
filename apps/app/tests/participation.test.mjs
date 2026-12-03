// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * The participation reward campaign against local D1 and an independent Wirt double: the product survey and its
 * privacy, the durable signed completion outbox, Wirt's typed answers, restore and replay, and the reward standing and
 * receipts drawn only from Wirt's facts. The double verifies the exact signed bytes with node:crypto and keeps Wirt's
 * own idempotency, window, reservation and use rules; none of this is Wirt, a payment or a live campaign.
 */
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { Miniflare } from 'miniflare';
import { D1AppStore } from '../../github-app/storage.mjs';
import { createGitHubAppWorker } from '../../github-app/app.mjs';
import { D1CommercialStore } from '../../github-app/commercial-storage.mjs';
import { createCommercialService } from '../../github-app/commercial.mjs';
import { createWirtClient, readSigningKeys, readWirtMessage, readProjectionBetaGrants, readProjectionCommercialTimeZone } from '../../github-app/commercial-wirt.mjs';
import { migrationNames } from '../qa/seed.mjs';
import { readCampaign, readActivityCampaigns, participationOf } from '../src/lib/participation/campaign.mjs';
import { D1ParticipationStore } from '../src/lib/participation/store.mjs';
import { createParticipation, eligibilityOf, rewardFor, betaAccessWindows } from '../src/lib/participation/service.mjs';
import { operationDate } from '../src/lib/participation/calendar.mjs';
import { loadParticipation } from '../src/lib/participation/page.mjs';
import { handleManageAction } from '../src/lib/manage/actions.mjs';
import { presentReward, receiptOf, standingOf } from '../src/lib/participation/present.mjs';
import { SURVEYS, ACTIVITIES, readAnswers, surveyOf, hasText } from '../src/lib/participation/survey.mjs';
import { loadActivities } from '../src/lib/participation/page.mjs';

const APP = 'https://app.example.test';
const WIRT = 'https://works.example.test';
const KEY = 'fixture-signing-key-material-of-at-least-32-bytes';
const USER = 123, OTHER = 456, BUSINESS = 789;
const CAMPAIGN = readCampaign({ key: 'diffdevil-beta-survey', version: 1, survey: 'beta-v1', name: 'Beta survey', opensAt: '2027-03-01T00:00:00Z', closesAt: '2027-04-01T00:00:00Z', inviteAfterDays: 10, reminderAfterDays: 7 });
const REASON = 'Participation reward · diffdevil beta survey';
const laterCampaigns = account => readActivityCampaigns(Object.entries(ACTIVITIES).map(([survey, activity]) => ({ ...CAMPAIGN, key: `later-${survey}`, survey, name: activity.name, participantUserId: account })), CAMPAIGN);
const activityAnswers = survey => readAnswers(survey, form(survey.questions.map(question => [question.id, `Synthetic actual-task account: ${question.id}`])));
const REWARDS = [
  { key: 'monthly', kind: 'discount', tier: 'Pro', cadence: 'monthly', unit: 'percent', value: 50, uses: 3, charge_classes: ['first-purchase', 'renewal'], combinable: false },
  { key: 'annual', kind: 'discount', tier: 'Pro', cadence: 'annual', unit: 'percent', value: 20, uses: 1, charge_classes: ['first-purchase', 'renewal'], combinable: false }
];
const PRICES = { monthly: 900, annual: 9000 };

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sign = (key, parts) => createHmac('sha256', key).update(['wirt-http/v1', 'diffdevil', ...parts].join('\n')).digest('hex');

/**
 * An independent Wirt: signed admission per link and account, one earned reward per Works account and campaign, the
 * same completion fact replaying it, a different one conflicting, a completion identity never reassigned to another
 * account, explicit windows, and the reservation/confirmation/release/expiry/correction rules of the settled promise.
 */
function wirtDouble(clock) {
  const state = { links: new Map(), rewards: new Map(), requests: [], down: false, answer: null, loseAfterCommit: false, campaignOpen: true, ended: new Set() };
  const json = (status, value, headers = {}) => new Response(value === undefined ? null : JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } });
  const facts = (reward, works) => {
    const consumed = reward.applications.length;
    const subscription = state.links.get(reward.link).subscription;
    const standing = reward.corrected ? 'corrected' : reward.reserved ? 'reserved' : reward.expired ? 'expired'
      : reward.selected && consumed >= REWARDS.find(value => value.key === reward.selected).uses ? 'consumed' : consumed > 0 ? 'partially-consumed' : subscription.paid ? 'accepted' : 'available';
    return { id: reward.id, state: standing, selected_reward: reward.selected, provenance: 'participation',
      basis: { kind: 'discount', product: 'diffdevil', campaign: { id: 4, key: CAMPAIGN.key, version: CAMPAIGN.version, name: 'diffdevil beta survey', reason: REASON }, claim_closes_at: '2027-05-01T00:00:00Z', valid_until: '2027-08-01T00:00:00Z', alternatives: REWARDS },
      applications: reward.applications.map(entry => ({ operation_id: entry.operation, discount: entry.line, at: entry.at })),
      alternatives: REWARDS.map(value => ({ ...value, remaining_uses: value.uses - (reward.selected === value.key ? consumed : 0),
        first_eligible_on: subscription.paid && !reward.reserved && !['consumed', 'expired', 'corrected'].includes(standing) && subscription.cadence === value.cadence ? subscription.renewsOn : null,
        standing: reward.selected && reward.selected !== value.key ? 'retired' : standing })), works };
  };
  const line = (reward, cadence) => {
    if (!reward || reward.corrected || reward.expired) return null;
    const definition = REWARDS.find(value => value.cadence === cadence);
    if (reward.selected && reward.selected !== definition.key) return null;
    const remaining = definition.uses - (reward.selected === definition.key ? reward.applications.length : 0);
    if (remaining < 1) return null;
    return { benefit_id: reward.id, amount_cents: PRICES[cadence] * definition.value / 100, component_id: 'discount', remaining_uses_after: remaining - 1, post_reward_base_cents: PRICES[cadence],
      promise: { ...definition, product: 'diffdevil', currency: 'EUR', frequency: 'finite', campaign: { id: 4, key: CAMPAIGN.key, version: CAMPAIGN.version, name: 'diffdevil beta survey', reason: REASON }, remaining_uses: remaining } };
  };
  const rewardOf = works => [...state.rewards.values()].find(reward => reward.works === works);
  async function fetch(input, init) {
    const url = new URL(input), method = init.method, headers = new Headers(init.headers);
    const body = init.body === undefined ? new Uint8Array() : new Uint8Array(init.body);
    const text = new TextDecoder().decode(body);
    state.requests.push({ method, path: url.pathname, account: headers.get('x-wirt-product-account'), nonce: headers.get('x-wirt-nonce'), text });
    assert.equal(init.redirect, 'manual');
    if (state.down) throw new TypeError('connection refused');
    const expected = sign(KEY, [method, url.pathname, headers.get('x-wirt-product-account'), headers.get('x-wirt-time'), headers.get('x-wirt-nonce'), sha(body)]);
    if (headers.get('x-wirt-signature') !== expected) return json(401, { message: 'unauthenticated' });
    const match = /^\/api\/wirt\/diffdevil\/links\/([^/]+)\/(participation-completions|rewards|reward-quotes)$/u.exec(url.pathname);
    if (!match) return json(404, { message: 'not found' });
    const linkId = decodeURIComponent(match[1]), link = state.links.get(linkId);
    if (state.ended.has(linkId)) {
      const notice = { schema: 'wirt.link-ended/v1', client: 'diffdevil', stream: { works_account: link.works, link: { id: linkId, product_account: { github_user_id: link.account } } }, order: { epoch: 1, version: 99 }, ended_at: '2027-03-20T00:00:00Z' };
      const bytes = JSON.stringify(notice), time = String(Math.floor(Date.parse(clock.value) / 1000)), nonce = randomUUID();
      return json(410, notice, { 'x-wirt-key': 'current', 'x-wirt-time': time, 'x-wirt-nonce': nonce, 'x-wirt-product-account': String(link.account), 'x-wirt-signature': sign(KEY, ['RESPONSE', url.pathname, String(link.account), time, nonce, sha(new TextEncoder().encode(bytes))]) });
    }
    if (!link || String(link.account) !== headers.get('x-wirt-product-account')) return json(404, { message: 'not found' });
    if (state.answer) return json(state.answer, { message: 'answer' });
    if (match[2] === 'participation-completions') {
      const input = JSON.parse(text);
      assert.deepEqual(Object.keys(input).sort(), ['campaign', 'completed_at', 'completion_id', 'event_id', 'version'], 'only the bounded completion fact reaches Wirt');
      assert.match(input.completed_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u);
      assert.notEqual(input.event_id, input.completion_id, 'the event and the completion are distinct identities');
      const refused = (status, message) => json(status, { schema: 'wirt.participation-result/v1', result: 'refused', message });
      // The source event decides replay: the identical fact replays; the same event with another fact is refused.
      const sameEvent = [...state.rewards.values()].find(reward => reward.completion.event_id === input.event_id);
      if (sameEvent) {
        if (sameEvent.works !== link.works || JSON.stringify(sameEvent.completion) !== JSON.stringify(input)) return refused(409, 'This source event already belongs to another immutable completion fact.');
        if (state.unstated) { state.unstated = false; return json(200, { schema: 'wirt.participation-result/v1', reward: facts(sameEvent, link.works) }); }
        return json(200, { schema: 'wirt.participation-result/v1', result: 'replayed', event_id: input.event_id, reward: facts(sameEvent, link.works) });
      }
      if ([...state.rewards.values()].some(reward => reward.completion.completion_id === input.completion_id)) return refused(409, 'This completion already belongs to an earned result.');
      if (rewardOf(link.works)) return refused(409, 'This account already earned this product campaign.');
      if (!state.campaignOpen || input.campaign !== CAMPAIGN.key || input.version !== CAMPAIGN.version) return refused(409, 'Campaign completion or claim window is closed.');
      const reward = { id: `reward-${state.rewards.size + 1}`, works: link.works, link: linkId, completion: input, selected: null, reserved: null, applications: [], expired: false, corrected: false };
      state.rewards.set(reward.id, reward);
      if (state.loseAfterCommit) { state.loseAfterCommit = false; return json(500, { message: 'lost' }); }
      if (state.unstated) { state.unstated = false; return json(200, { schema: 'wirt.participation-result/v1', reward: facts(reward, link.works) }); }
      return json(200, { schema: 'wirt.participation-result/v1', result: 'accepted', event_id: input.event_id, reward: facts(reward, link.works) });
    }
    const reward = rewardOf(link.works);
    if (match[2] === 'rewards') {
      const subscription = link.subscription;
      const next = subscription.paid ? line(reward, subscription.cadence) : null;
      return json(200, { schema: 'wirt.participation-result/v1', rewards: reward ? [facts(reward, link.works)] : [],
        next_charge: subscription.paid ? { on: subscription.renewsOn, amount_cents: PRICES[subscription.cadence] - (next?.amount_cents ?? 0), base_total_cents: PRICES[subscription.cadence], discounts: next ? [next] : [] } : null });
    }
    const { tier, cadence } = JSON.parse(text);
    assert.equal(tier, 'Pro');
    if (reward?.reserved) return json(409, { error: 'commercial-quote-unavailable' });
    const discount = line(reward, cadence);
    await state.beforeQuote?.();
    const expiresOn = state.quoteExpiresOn ?? new Date(Date.parse(clock.value) + 13 * 86_400_000).toISOString().slice(0, 10);
    const end = new Date(Date.parse(`${expiresOn}T00:00:00Z`) + 86_400_000).toISOString();
    const calendar = state.quoteCalendar === undefined ? { commercial_timezone: 'UTC', expires_before: end, real_expires_before: end, commercial_clock: null } : state.quoteCalendar;
    return json(200, { schema: 'wirt.participation-quote/v1', quote_id: randomUUID(), review_url: `${WIRT}/wirt/experience/quotes/1`, expires_on: expiresOn, tier: 'Pro', cadence, currency: 'EUR',
      ...(state.legacyQuote ? {} : { calendar }),
      charges: [{ component_id: 'base', amount_cents: PRICES[cadence] }], discounts: discount ? [discount] : [], due_now_cents: PRICES[cadence] - (discount?.amount_cents ?? 0), post_reward_total_cents: PRICES[cadence] });
  }
  // What Works does between product visits: accept an eligible quote (reserve), confirm or fail its payment, renew, expire, correct.
  const ops = {
    reserve(works, cadence) { const reward = rewardOf(works); assert.ok(line(reward, cadence)); reward.reserved = cadence; reward.selected = REWARDS.find(value => value.cadence === cadence).key; },
    confirm(works) {
      const reward = rewardOf(works), link = state.links.get(reward.link);
      const cadence = reward.reserved ?? link.subscription.cadence, discount = line(reward, cadence);
      reward.applications.push({ operation: `operation-${reward.applications.length + 1}`, line: discount, at: clock.value });
      reward.selected ??= REWARDS.find(value => value.cadence === cadence).key; reward.reserved = null;
      link.subscription = { paid: true, cadence, renewsOn: cadence === 'annual' ? '2028-03-20' : '2027-04-20' };
    },
    release(works) { const reward = rewardOf(works); reward.reserved = null; if (reward.applications.length === 0) reward.selected = null; },
    expire(works) { rewardOf(works).expired = true; },
    correct(works) { rewardOf(works).corrected = true; },
    rewardOf
  };
  return { state, fetch, ops, facts: works => (rewardOf(works) ? facts(rewardOf(works), works) : null) };
}

let mf, db, clock, double, commercialStore, commercial, store, participation;
const session = id => `session-${id}`;
const authorization = { authenticate: async value => ({ userId: Number(String(value).replace('session-', '')) }), observeOrganisationAuthority: async () => ({ authority: 'present', display: null }) };
const protector = { seal: async value => JSON.stringify(value), open: async value => JSON.parse(value) };

// Wire-shaped fixture of native producer c33d5d9; no PHP or installed delivery is executed here.
function nativeBeta(started_on = '2027-02-20', until = '2027-03-20') {
  return { id: 265, kind: 'beta', product: 'diffdevil', tier: 'pro', promised_units: 30,
    original_window: { started_on, until }, access_windows: [{ started_on, until }], current_access: { started_on, until }, remaining_units: 9 };
}
function projection({ linkId, works, account, version, tier = 'pro', standing = 'funded', rewards }) {
  return readWirtMessage({ schema: 'wirt.benefit-projection/v1', client: 'diffdevil', stream: { works_account: works, link: { id: linkId, product_account: { github_user_id: account } } },
    account_lineage: [], order: { epoch: 1, version }, generated_at: clock.value, source_operation: null,
    commercial: { standing, tier, cadence: 'monthly', period: { started_on: '2027-02-20', ends_on: '2027-03-20' }, renewal_preference: 'manual', cancellation_intent: 'none', grace: null, ended: null, next_renewal: null },
    benefits: { organisation_capacity: [], grants: [{ kind: 'beta', until: '2027-03-20' }], commercial_timezone: 'UTC', beta_grants: [nativeBeta()], protection: { kind: 'beta' }, ...(rewards === undefined ? {} : { participation_rewards: rewards }) }, pending: [], bindings_seen: [] });
}
async function link(account, works, { tier = 'pro' } = {}) {
  const linkId = `link-${account}`;
  await commercialStore.saveEstablishedLink({ linkId, productAccount: account, worksAccount: works, intentId: randomUUID(), protectedGrant: 'sealed' });
  double.state.links.set(linkId, { account, works, subscription: { paid: false } });
  await commercial.applyMessage(projection({ linkId, works, account, version: 1, tier }));
  return linkId;
}
const standing = async account => ({ standing: 'available', status: (await commercial.status({ session: session(account) })).body });
const form = entries => { const value = new FormData(); for (const [name, item] of entries) value.append(name, item); return value; };
const rows = async (table, where = '1=1', ...values) => (await db.prepare(`SELECT * FROM ${table} WHERE ${where}`).bind(...values).all()).results;
const completions = () => double.state.requests.filter(request => request.path.endsWith('/participation-completions'));

test('advanced commercial time leaves the genuine survey window, invitation delay and outbound completion occurrence real', async () => {
  const priorTime = clock.value, priorAnswer = double.state.answer;
  const user = 810;
  try {
    clock.value = '2027-03-12T09:30:15.250Z';
    const linkId = await link(user, 'works-810');
    const wire = projection({ linkId, works: 'works-810', account: user, version: 2 }).projection;
    wire.schema = 'wirt.benefit-projection/v2';
    wire.commercial_clock = { offset_seconds: 365 * 86_400, effective_at: clock.value };
    const access = { started_on: '2028-03-11', until: '2028-03-31', real_started_at: '2027-03-11T00:00:00Z', real_until: '2027-03-31T00:00:00Z' };
    wire.benefits.beta_grants = [{ ...nativeBeta(), access_windows: [access], current_access: access }];
    await commercial.applyMessage(readWirtMessage(wire));
    await store.recordUse(user, CAMPAIGN, clock.value, linkId);
    let view = await participation.view({ userId: user, commercial: await standing(user) });
    assert.equal(view.window, 'open', 'commercial time beyond the survey close cannot close genuine feedback');
    assert.equal(view.invitation, null, 'one real day of access cannot become ten days by advancing commercial time');
    clock.value = '2027-03-22T09:30:15.250Z';
    view = await participation.view({ userId: user, commercial: await standing(user) });
    assert.equal(view.invitation, 'invite', 'the real invitation delay can still elapse');
    double.state.answer = 503;
    const answers = readAnswers(SURVEYS['beta-v1'], form([['used', 'size-labels']]));
    assert.equal(await participation.complete({ userId: user, commercial: await standing(user), answers }), 'completed');
    await participation.flush({ userId: user });
    const sent = JSON.parse(completions().filter(request => request.account === String(user)).at(-1).text);
    assert.equal(sent.completed_at, '2027-03-22T09:30:15Z');
    const delivery = (await rows('participation_deliveries', 'user_id=?', user))[0];
    assert.equal(delivery.next_attempt_at, '2027-03-22T09:31:15.250Z', 'retry records remain real');
    clock.value = '2027-04-01T00:00:00.000Z';
    assert.equal((await participation.view({ userId: user, commercial: await standing(user) })).window, 'closed');
  } finally {
    await store.forgetAccount(user);
    double.state.requests = double.state.requests.filter(request => request.account !== String(user));
    clock.value = priorTime; double.state.answer = priorAnswer;
  }
});

before(async () => {
  mf = new Miniflare({ workers: [{ config: { name: 'participation-test', compatibilityDate: '2026-09-17', env: { APP_DB: { type: 'd1', id: `participation-${randomUUID()}` } },
    manifest: { mainModule: 'worker.mjs', modulesRoot: resolve('.'), modules: { 'worker.mjs': { type: 'esm', contents: 'export default { fetch() { return new Response("ok"); } };' } } } } }] });
  db = await mf.getD1Database('APP_DB');
  clock = { value: '2027-03-12T09:30:15.250Z' };
  const migrator = new D1AppStore(db);
  for (const name of await migrationNames()) await migrator.migrate(await readFile(resolve('apps/github-app/migrations', name), 'utf8'));
  double = wirtDouble(clock);
  const signing = readSigningKeys({ current: KEY });
  const now = () => clock.value;
  commercialStore = new D1CommercialStore(db, { now });
  commercial = createCommercialService({ store: commercialStore, signing, authorization, protector, allowedOrigins: [APP], linkContinuationUrl: `${APP}/manage/plan`, now,
    wirt: createWirtClient({ origin: WIRT, oauthClientId: 'diffdevil-public-client', callbackUrl: `${APP}/integrations/wirt/link/callback`, signing, fetch: double.fetch, now: () => Date.parse(clock.value) }) });
  store = new D1ParticipationStore(db, { now });
  participation = createParticipation({ store, commercial, campaign: CAMPAIGN, now });
});
after(async () => { await mf?.dispose(); });

test('scheduled pruning waits for preservation, and a failed preservation leaves the ledger available for retry', async () => {
  const effects = [], work = [];
  let release;
  const preserved = new Promise(resolve => { release = resolve; });
  const worker = createGitHubAppWorker({ store: { maintain: async () => { effects.push('pruned'); } }, beforePrune: () => preserved });
  await worker.scheduled({}, {}, { waitUntil: promise => work.push(promise) });
  assert.deepEqual(effects, []);
  release(); await Promise.all(work); assert.deepEqual(effects, ['pruned']);
  const failed = [];
  await createGitHubAppWorker({ store: { maintain: async () => { effects.push('unexpected prune'); } }, beforePrune: async () => { throw new Error('preservation unavailable'); } })
    .scheduled({}, {}, { waitUntil: promise => failed.push(promise) });
  await assert.rejects(Promise.all(failed), /preservation unavailable/u);
  assert.deepEqual(effects, ['pruned']);
});

test('campaign configuration carries its key, window and timing explicitly and refuses guesses', () => {
  assert.equal(CAMPAIGN.inviteAfterDays, 10);
  assert.equal(readCampaign(undefined), undefined);
  assert.throws(() => readCampaign({ ...CAMPAIGN, closesAt: CAMPAIGN.opensAt }), /closesAt after opensAt/u);
  assert.throws(() => readCampaign({ ...CAMPAIGN, survey: 'nps' }), /survey must be/u);
  assert.throws(() => readCampaign({ ...CAMPAIGN, reminderAfterDays: undefined }), /whole days/u);
});

test('participants, nonparticipants and an unreadable plan are told apart, and only a participant can answer', async () => {
  await link(USER, 'works-77');
  await link(BUSINESS, 'works-79', { tier: 'business' });
  assert.equal(eligibilityOf(await standing(USER)), 'participant');
  assert.equal(eligibilityOf(await standing(BUSINESS)), 'not-pro');
  assert.equal(eligibilityOf(await standing(OTHER)), 'not-linked');
  assert.equal(eligibilityOf({ standing: 'unavailable', status: null }), 'unknown', 'an unreadable Works answer is unknown, never "not eligible"');
  assert.equal(eligibilityOf({ standing: 'available', status: { linked: true, reconciling: true, commercial: { tier: 'pro' } } }), 'unknown');
  const answers = readAnswers(SURVEYS['beta-v1'], form([['used', 'size-labels']]));
  assert.equal(await participation.complete({ userId: OTHER, commercial: await standing(OTHER), answers }), 'not-eligible');
  assert.equal(await participation.complete({ userId: BUSINESS, commercial: await standing(BUSINESS), answers }), 'not-eligible');
  assert.equal((await rows('participation_responses')).length, 0, 'a refused completion stores nothing');
});

test('the survey reader keeps only known options and bounded text; a draft without the first answer stays incomplete', async () => {
  const survey = SURVEYS['beta-v1'];
  const answers = readAnswers(survey, form([['used', 'size-labels'], ['used', 'size-labels'], ['used', 'not-an-option'], ['keep', `  ${'x'.repeat(5000)}  `], ['ideas', 'line one\r\nline two'], ['extra', 'ignored']]));
  assert.deepEqual(answers.used, ['size-labels']);
  assert.equal(answers.keep.length, 4000);
  assert.equal(answers.ideas, 'line one\nline two');
  assert.equal('extra' in answers, false);
  const draft = readAnswers(survey, form([['friction', 'setup'], ['frictionDetail', 'The YAML took a while.']]));
  assert.equal(await participation.complete({ userId: USER, commercial: await standing(USER), answers: draft }), 'incomplete');
  const saved = await store.response(USER, CAMPAIGN);
  assert.equal(saved.state, 'draft');
  assert.equal(saved.answers.frictionDetail, 'The YAML took a while.', 'an incomplete completion keeps what was written');
  assert.equal((await rows('participation_deliveries')).length, 0, 'a draft has no outbound fact');
  assert.equal(completions().length, 0);
  assert.equal(standingOf(await participation.view({ userId: USER, commercial: await standing(USER) }), { now: clock.value }), 'draft');
});

test('a negative, mostly free-text completion qualifies like any other; Wirt receives only the bounded fact, signed for this account', async () => {
  const answers = readAnswers(SURVEYS['beta-v1'], form([['used', 'barely'], ['friction', 'wrong'], ['frictionDetail', 'Labels were wrong twice and I stopped trusting them.'], ['keep', 'Nothing yet, honestly.']]));
  // Wirt answers 503 first: the completion and its outbound fact are committed together, and delivery waits.
  double.state.answer = 503;
  assert.equal(await participation.complete({ userId: USER, commercial: await standing(USER), answers }), 'completed');
  const [response] = await rows('participation_responses', 'user_id=?', USER);
  const [delivery] = await rows('participation_deliveries', 'user_id=?', USER);
  assert.equal(response.state, 'completed');
  assert.equal(delivery.response_id, response.response_id);
  assert.equal(delivery.completed_at, '2027-03-12T09:30:15Z', 'whole seconds, as Wirt admits them');
  assert.equal(standingOf(await participation.view({ userId: USER, commercial: await standing(USER) }), { now: clock.value }), 'saved', 'completion saved, delivery not yet attempted');
  assert.deepEqual(await participation.flush({ userId: USER }), ['unavailable']);
  const pending = await store.delivery(response.response_id);
  assert.equal(pending.state, 'pending');
  assert.equal(pending.outcome, 'unavailable');
  assert.equal(pending.nextAttemptAt, '2027-03-12T09:31:15.250Z', 'the first retry waits a minute');
  assert.equal(standingOf(await participation.view({ userId: USER, commercial: await standing(USER) }), { now: clock.value }), 'pending');
  assert.deepEqual(await participation.flush({ userId: USER }), [], 'not due yet: no second request inside the backoff');
  // A transport failure is an unknown outcome, retried after the next step of the backoff.
  double.state.answer = null; double.state.down = true;
  clock.value = '2027-03-12T09:32:00.000Z';
  assert.deepEqual(await participation.flush(), ['unknown']);
  assert.equal((await store.delivery(response.response_id)).nextAttemptAt, '2027-03-12T09:37:00.000Z');
  // Wirt commits but its answer is lost: still unknown. The same event is replayed and Wirt states it.
  double.state.down = false; double.state.loseAfterCommit = true;
  clock.value = '2027-03-12T09:38:00.000Z';
  assert.deepEqual(await participation.flush(), ['unknown']);
  assert.equal(double.state.rewards.size, 1, 'Wirt holds one reward');
  // An answer that states no result for this event is not taken as an acceptance or a replay.
  double.state.unstated = true;
  clock.value = '2027-03-12T09:55:00.000Z';
  assert.deepEqual(await participation.flush(), ['unreadable']);
  assert.equal((await store.delivery(response.response_id)).state, 'pending', 'an unstated answer leaves the fact pending');
  clock.value = '2027-03-12T11:00:00.000Z';
  assert.deepEqual(await participation.flush(), ['replayed']);
  const accepted = await store.delivery(response.response_id);
  assert.equal(accepted.state, 'accepted');
  assert.equal(accepted.outcome, 'replayed');
  assert.equal(accepted.receipt.campaign.reason, REASON);
  assert.equal(double.state.rewards.size, 1, 'replay never issues another reward');
  for (const request of completions()) {
    assert.equal(request.account, String(USER));
    assert.equal(request.path, `/api/wirt/diffdevil/links/link-${USER}/participation-completions`);
    assert.doesNotMatch(request.text, /trusting|honestly|barely|wrong/u, 'no answer or free text ever reaches Wirt');
    assert.deepEqual(JSON.parse(request.text), { campaign: CAMPAIGN.key, version: 1, event_id: accepted.eventId, completion_id: response.response_id, completed_at: '2027-03-12T09:30:15Z' });
  }
  assert.equal(await participation.complete({ userId: USER, commercial: await standing(USER), answers }), 'already-completed');
  assert.equal((await rows('participation_deliveries', 'user_id=?', USER)).length, 1, 'a duplicate completion writes no second fact');
  assert.equal(new Set(completions().map(request => JSON.parse(request.text).event_id)).size, 1, 'every retry carried the one durable event');
  assert.equal(new Set(completions().map(request => request.nonce)).size, completions().length, 'each retry had its own fresh transport nonce');
});

test('until a projection carries it, Wirt\'s own answer drives the reward; once it does, the projected facts win', async () => {
  let view = await participation.view({ userId: USER, commercial: await standing(USER) });
  assert.equal(view.rewardSource, 'receipt');
  assert.equal(standingOf(view, { now: clock.value }), 'available');
  await commercial.applyMessage(projection({ linkId: `link-${USER}`, works: 'works-77', account: USER, version: 2, rewards: [double.facts('works-77')] }));
  view = await participation.view({ userId: USER, commercial: await standing(USER) });
  assert.equal(view.rewardSource, 'projection');
  assert.equal(view.reward.alternatives.length, 2);
  assert.equal(view.reward.id, 'reward-1');
});

test('pre-conversion previews are Wirt quotes rendered as receipts, monthly and annual, with no local arithmetic', async () => {
  const monthly = await commercial.rewardQuote({ session: session(USER), cadence: 'monthly' });
  const annual = await commercial.rewardQuote({ session: session(USER), cadence: 'annual' });
  assert.equal(monthly.available && annual.available, true);
  assert.deepEqual(receiptOf(monthly.quote, { cadence: 'monthly', protectedPrice: true }), { lines: [{ label: 'diffdevil Pro monthly', amount: '€9.00' }, { label: REASON, amount: '−€4.50', reward: true }],
    total: { label: 'Due now', amount: '€4.50' }, notes: ['50% off this and your next 2 monthly charges.', 'After the reward: €9/month at your protected beta price.'], on: null, reviewUrl: `${WIRT}/wirt/experience/quotes/1`, expiresOn: '25 Mar 2027' });
  assert.deepEqual(receiptOf(annual.quote, { cadence: 'annual', protectedPrice: true }).lines, [{ label: 'diffdevil Pro annual', amount: '€90.00' }, { label: REASON, amount: '−€18.00', reward: true }]);
  assert.deepEqual(receiptOf(annual.quote, { cadence: 'annual', protectedPrice: true }).total, { label: 'Due now', amount: '€72.00' });
  assert.deepEqual(receiptOf(annual.quote, { cadence: 'annual', protectedPrice: true }).notes, ['20% off this annual term.', 'Next annual renewal: €90 at your protected beta price.']);
  // Changing what Wirt says changes the receipt: nothing is derived from the percentage.
  const odd = { ...monthly.quote, discounts: [{ ...monthly.quote.discounts[0], amountCents: 437 }], dueNowCents: 463 };
  assert.deepEqual(receiptOf(odd, { cadence: 'monthly' }).total.amount, '€4.63');
  assert.equal(receiptOf(odd, { cadence: 'monthly' }).lines[1].amount, '−€4.37');
  const card = presentReward(await participation.view({ userId: USER, commercial: await standing(USER) }), { now: clock.value, protectedPrice: true });
  assert.equal(card.key, 'available');
  assert.match(card.lines.join(' '), /choose monthly or annual at Works/u);
  assert.match(card.lines.join(' '), /Use it by 1 May 2027\. A price preview reserves nothing\./u);
  assert.deepEqual(card.alternatives.map(value => value.terms), ['50% off the next 3 monthly charges, base plan only', '20% off the next eligible annual charge, base plan only']);
  assert.doesNotMatch(JSON.stringify(card), /diffdevil-beta-survey|reward-1|operation-|completion/u, 'customer copy carries no internal key or identity');
});

test('accepting a quote reserves one branch through an unresolved payment; confirmation consumes one use; release frees it', async () => {
  double.ops.reserve('works-77', 'monthly');
  let view = { ...(await participation.view({ userId: USER, commercial: await standing(USER) })) };
  const live = await commercial.rewardStanding({ session: session(USER) });
  view = { ...view, reward: rewardFor(CAMPAIGN, live.rewards) };
  let card = presentReward(view, { now: clock.value });
  assert.equal(card.key, 'reserved');
  assert.equal(card.title, 'Reserved for your monthly payment');
  assert.deepEqual(card.alternatives.map(value => value.standing), ['reserved', 'retired'], 'the other branch is set aside');
  const blocked = await commercial.rewardQuote({ session: session(USER), cadence: 'annual' });
  assert.deepEqual(blocked, { available: false, reason: 'not-quotable' }, 'an unresolved reservation forbids a second branch or operation');
  // A definite payment failure releases the reservation while the claim window is open.
  double.ops.release('works-77');
  view = { ...view, reward: rewardFor(CAMPAIGN, (await commercial.rewardStanding({ session: session(USER) })).rewards) };
  assert.equal(presentReward(view, { now: clock.value }).key, 'available');
  // Reserve again and confirm: the first discounted charge is applied, two remain.
  double.ops.reserve('works-77', 'monthly');
  double.ops.confirm('works-77');
  const after = await commercial.rewardStanding({ session: session(USER) });
  view = { ...view, reward: rewardFor(CAMPAIGN, after.rewards) };
  card = presentReward(view, { now: clock.value, protectedPrice: true });
  assert.equal(card.key, 'partially-consumed');
  assert.equal(card.title, '2 discounted charges remain');
  assert.deepEqual(card.applications, [{ on: '12 Mar 2027', amount: '€4.50', remainingAfter: 2, after: '€9/month' }]);
  assert.match(card.alternatives[0].terms, /50% off/u);
  assert.equal(card.alternatives[0].remaining, 2);
  const next = receiptOf(after.nextCharge, { cadence: 'monthly', protectedPrice: true, label: 'Due on 20 Apr 2027' });
  assert.deepEqual(next.total, { label: 'Due on 20 Apr 2027', amount: '€4.50' });
  assert.deepEqual(next.notes, ['50% off this and your next monthly charge.', 'After the reward: €9/month at your protected beta price.']);
});

test('the last discounted charge exhausts the reward and returns the customer to the protected price', async () => {
  double.ops.confirm('works-77');
  const last = await commercial.rewardStanding({ session: session(USER) });
  assert.deepEqual(receiptOf(last.nextCharge, { cadence: 'monthly', protectedPrice: true }).notes, ['50% off this monthly charge.', 'Next monthly charge: €9 at your protected beta price.']);
  double.ops.confirm('works-77');
  const done = await commercial.rewardStanding({ session: session(USER) });
  assert.deepEqual(done.nextCharge.discounts, [], 'no discount line after the last use');
  const view = { ...(await participation.view({ userId: USER, commercial: await standing(USER) })), reward: rewardFor(CAMPAIGN, done.rewards) };
  const card = presentReward(view, { now: clock.value, protectedPrice: true });
  assert.equal(card.key, 'exhausted');
  assert.match(card.lines[0], /Pro continues at €9\/month at your protected beta price\./u);
  assert.equal(card.applications.length, 3);
  assert.equal(card.applications.at(-1).remainingAfter, 0);
});

test('an early annual converter is promised the next eligible renewal, not an immediate reduction', async () => {
  const linkId = await link(OTHER, 'works-88');
  double.state.links.get(linkId).subscription = { paid: true, cadence: 'annual', renewsOn: '2027-09-14' };
  const answers = readAnswers(SURVEYS['beta-v1'], form([['used', 'checks'], ['useful', 'checks']]));
  assert.equal(await participation.complete({ userId: OTHER, commercial: await standing(OTHER), answers }), 'completed');
  assert.deepEqual(await participation.flush({ userId: OTHER }), ['accepted']);
  const live = await commercial.rewardStanding({ session: session(OTHER) });
  const view = { ...(await participation.view({ userId: OTHER, commercial: await standing(OTHER) })), reward: rewardFor(CAMPAIGN, live.rewards) };
  const card = presentReward(view, { now: clock.value });
  assert.equal(card.key, 'scheduled');
  assert.equal(card.lines[0], '20% off the next eligible annual charge, from your annual renewal on 14 Sept 2027.');
  assert.match(card.lines[1], /nothing is refunded or rewritten/u);
  assert.equal(receiptOf(live.nextCharge, { cadence: 'annual' }).total.amount, '€72.00');
});

test('accounts are isolated: each sees only its own response, and Wirt refuses a completion identity reused by another account', async () => {
  const mine = await store.response(USER, CAMPAIGN), theirs = await store.response(OTHER, CAMPAIGN);
  assert.notEqual(mine.responseId, theirs.responseId);
  assert.equal(mine.answers.used[0], 'barely');
  assert.equal(theirs.answers.used[0], 'checks');
  await participation.deleteAnswers(OTHER);
  assert.equal((await store.response(USER, CAMPAIGN)).answers.used[0], 'barely', 'another account\'s deletion touches nothing here');
  // A forged reuse of USER's completion identity through another account's link is refused by Wirt and stays refused.
  const thirdLink = await link(555, 'works-99');
  const outcome = await commercial.deliverParticipation({ userId: 555, completion: { campaign: CAMPAIGN.key, version: 1, eventId: randomUUID(), completionId: mine.responseId, completedAt: mine.completedAt } });
  assert.equal(outcome.kind, 'refused');
  assert.equal(outcome.linkId, thirdLink);
  assert.equal(double.ops.rewardOf('works-99'), undefined);
});

test('deleting the answers keeps the completion and the earned reward; nothing is sent to Wirt', async () => {
  const before = double.state.requests.length;
  await participation.deleteAnswers(USER);
  const response = await store.response(USER, CAMPAIGN);
  assert.equal(response.state, 'completed');
  assert.equal(response.answers, null);
  assert.ok(response.answersDeletedAt);
  assert.equal(response.completedAt, '2027-03-12T09:30:15Z');
  assert.equal((await store.delivery(response.responseId)).state, 'accepted');
  assert.equal(double.state.requests.length, before, 'a product privacy action is not a commercial correction');
  assert.equal(double.ops.rewardOf('works-77').corrected, false);
  const exported = await store.exportAccount(USER);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].answers, null);
  assert.equal(exported[0].delivery.outcome, 'replayed');
  assert.ok(exported[0].delivery.eventId && exported[0].delivery.rewardId, 'event and Wirt reward identities explain which product event earned which reward');
});

test('restore and replay: a restored pending fact replays without a second reward; a lost completion reconciles to the earned one', async () => {
  const response = await store.response(USER, CAMPAIGN);
  // An older database snapshot where the delivery was still pending.
  await db.prepare("UPDATE participation_deliveries SET state='pending', outcome=NULL, attempts=0, next_attempt_at=NULL, receipt_json=NULL, reward_id=NULL WHERE response_id=?").bind(response.responseId).run();
  assert.deepEqual(await participation.flush(), ['replayed'], 'the restored row kept its event, so Wirt replays it');
  assert.equal(double.state.rewards.size, 2, 'USER and OTHER each hold one reward; the replay added none');
  // An older snapshot from before the completion: the person completes again with a new identity.
  await db.prepare('DELETE FROM participation_deliveries WHERE user_id=?').bind(USER).run();
  await db.prepare('DELETE FROM participation_responses WHERE user_id=?').bind(USER).run();
  assert.equal(await participation.complete({ userId: USER, commercial: await standing(USER), answers: readAnswers(SURVEYS['beta-v1'], form([['used', 'pr-history']])) }), 'completed');
  assert.deepEqual(await participation.flush({ userId: USER }), ['reconciled']);
  const reconciled = (await rows('participation_deliveries', 'user_id=?', USER))[0];
  assert.equal(reconciled.state, 'accepted');
  assert.equal(reconciled.reward_id, 'reward-1', 'the earlier reward, not a new one');
  assert.equal(double.state.rewards.size, 2);
});

test('a closed campaign is refused by Wirt and shown as refused; an ended link holds delivery until the account is linked again', async () => {
  const late = 600;
  await link(late, 'works-60');
  double.state.campaignOpen = false;
  assert.equal(await participation.complete({ userId: late, commercial: await standing(late), answers: readAnswers(SURVEYS['beta-v1'], form([['used', 'other']])) }), 'completed');
  assert.deepEqual(await participation.flush({ userId: late }), ['refused']);
  const view = await participation.view({ userId: late, commercial: await standing(late) });
  assert.equal(standingOf(view, { now: clock.value }), 'refused');
  assert.equal(presentReward(view, { now: clock.value }).title, 'Works didn\'t accept this completion');
  assert.deepEqual(await participation.flush({ userId: late }), [], 'a refusal is final evidence, not resent');
  double.state.campaignOpen = true;
  // A signed 410 ends the link; the completion waits for a link instead of failing.
  const ended = 610;
  const endedLink = await link(ended, 'works-61');
  assert.equal(await participation.complete({ userId: ended, commercial: await standing(ended), answers: readAnswers(SURVEYS['beta-v1'], form([['used', 'checks']])) }), 'completed');
  double.state.ended.add(endedLink);
  assert.deepEqual(await participation.flush({ userId: ended }), ['link-required']);
  assert.equal((await commercialStore.link(endedLink)).state, 'ended');
  const waiting = await participation.view({ userId: ended, commercial: await standing(ended) });
  assert.equal(standingOf(waiting, { now: clock.value }), 'link-required');
  // Linked again (a new link), the same completion is delivered.
  const relinked = `link-${ended}-b`;
  await commercialStore.saveEstablishedLink({ linkId: relinked, productAccount: ended, worksAccount: 'works-61', intentId: randomUUID(), protectedGrant: 'sealed' });
  double.state.links.set(relinked, { account: ended, works: 'works-61', subscription: { paid: false } });
  assert.deepEqual(await participation.flush({ userId: ended }), ['accepted']);
  assert.equal((await rows('participation_deliveries', 'user_id=?', ended))[0].link_id, relinked);
});

test('expiry and correction read as their own standings; a stale available reward past its deadline reads as expired', async () => {
  const view = await participation.view({ userId: OTHER, commercial: await standing(OTHER) });
  double.ops.expire('works-88');
  let reward = rewardFor(CAMPAIGN, (await commercial.rewardStanding({ session: session(OTHER) })).rewards);
  assert.equal(presentReward({ ...view, reward }, { now: clock.value }).key, 'expired');
  double.ops.correct('works-88');
  reward = rewardFor(CAMPAIGN, (await commercial.rewardStanding({ session: session(OTHER) })).rewards);
  const corrected = presentReward({ ...view, reward }, { now: clock.value });
  assert.equal(corrected.key, 'corrected');
  assert.match(corrected.lines[0], /Charges already made are unchanged/u);
  const stale = { ...reward, state: 'available', selected: null };
  assert.equal(presentReward({ ...view, reward: stale }, { now: '2027-05-02T00:00:00Z' }).key, 'expired', 'the claim deadline Wirt sent has passed');
});

test('an accepted delivery whose standing Works cannot answer is unknown, not invented', async () => {
  const view = await participation.view({ userId: USER, commercial: { standing: 'unavailable', status: null } });
  const blind = { ...view, reward: null, delivery: { ...view.delivery, receipt: null } };
  assert.equal(standingOf(blind, { now: clock.value }), 'unknown');
  assert.equal(presentReward(blind, { now: clock.value }).title, 'Completion saved · reward standing unavailable');
  double.state.down = true;
  assert.deepEqual(await commercial.rewardStanding({ session: session(USER) }), { available: false, reason: 'unavailable' });
  double.state.down = false;
});

test('native beta facts preserve actual disjoint access and ignore promise, queued, paid/grace and link clocks', () => {
  const fact = { ...nativeBeta('2027-03-01', '2027-03-31'), access_windows: [{ started_on: '2027-03-01', until: '2027-03-03' }, { started_on: '2027-03-10', until: '2027-03-12' }], current_access: null, remaining_units: 0, private_basis: { actor: 999 } };
  const grants = readProjectionBetaGrants({ beta_grants: [fact] });
  assert.equal('private_basis' in grants[0], false);
  const status = { linked: true, commercial: { tier: 'pro', standing: 'funded', period: { started_on: '2027-01-01', ends_on: '2027-12-31' } }, betaGrants: grants, betaTimeZone: readProjectionCommercialTimeZone({ commercial_timezone: 'UTC' }) };
  assert.deepEqual(betaAccessWindows(status), [{ from: '2027-03-01', until: '2027-03-03' }, { from: '2027-03-10', until: '2027-03-12' }]);
  assert.deepEqual(betaAccessWindows({ ...status, betaGrants: [{ ...grants[0], access_windows: [] }] }), [], 'queued/unbegun time is not access');
  assert.equal(betaAccessWindows({ ...status, betaGrants: null, grants: [{ kind: 'beta', started_on: '2027-01-01', until: '2027-12-31' }], linkedSince: '2020-01-01' }), null, 'legacy/generic data remain unknown');
  assert.equal(betaAccessWindows({ ...status, reconciling: true }), null);
  assert.equal(betaAccessWindows({ ...status, betaTimeZone: null }), null, 'native windows without an authoritative timezone remain unknown');
  assert.equal(readProjectionCommercialTimeZone({ commercial_timezone: 'Europe/Berlin' }), 'Europe/Berlin');
  assert.equal(readProjectionCommercialTimeZone({ commercial_timezone: 'America/Los_Angeles' }), 'America/Los_Angeles');
  assert.equal(readProjectionCommercialTimeZone({ commercial_timezone: 'invalid-fixture-zone' }), null);
  assert.equal(readProjectionCommercialTimeZone({ commercial_timezone: '+02:00' }), null);
  assert.equal(readProjectionCommercialTimeZone({}), null);
  assert.equal(operationDate('2027-03-03T00:30:00+02:00', 'UTC'), '2027-03-02');
  assert.equal(operationDate('2027-03-02T23:30:00Z', 'Europe/Berlin'), '2027-03-03');
  assert.equal(operationDate('2027-03-28T22:30:00Z', 'Europe/Berlin'), '2027-03-29', 'the DST offset comes from the named timezone');
  assert.equal(operationDate('2027-03-01T07:59:59Z', 'America/Los_Angeles'), '2027-02-28');
  assert.equal(operationDate('2027-03-01T08:00:00Z', 'America/Los_Angeles'), '2027-03-01');
  assert.equal(operationDate('2027-03-31T06:59:59Z', 'America/Los_Angeles'), '2027-03-30');
  assert.equal(operationDate('2027-03-31T07:00:00Z', 'America/Los_Angeles'), '2027-03-31');
  assert.equal(operationDate('2027-03-03T00:30:00Z'), null);
  assert.equal(operationDate('2027-03-03T00:30:00Z', 'invalid-fixture-zone'), null);
  assert.throws(() => readProjectionBetaGrants({ beta_grants: [{ ...fact, remaining_units: -1 }] }));
  assert.throws(() => readProjectionBetaGrants({ beta_grants: [{ ...fact, access_windows: [{ started_on: '2027-03-12', until: '2027-03-10' }] }] }));
  assert.throws(() => readProjectionBetaGrants({ beta_grants: [fact, fact] }));
});

test('maintenance preserves any qualifying finished operation before pruning without a product visit', async () => {
  const account = 702;
  await link(account, 'works-72');
  await db.prepare("INSERT INTO installations (installation_id, state, updated_at, account_id) VALUES (702, 'active', ?, ?)").bind(clock.value, account).run();
  await db.prepare("INSERT INTO repositories (repository_id, installation_id, full_name, state, updated_at) VALUES (702, 702, 'fixture/use', 'enabled', ?)").bind(clock.value).run();
  for (const [id, state, at] of [['before', 'complete', '2027-02-19T00:00:00Z'], ['use', 'repair', '2027-03-01T00:00:00Z'], ['newer', 'retryable', '2027-03-12T00:00:00Z']]) {
    await db.prepare('INSERT INTO deliveries (delivery_id, installation_id, repository_id, state, received_at, completed_at) VALUES (?, 702, 702, ?, ?, ?)').bind(id, state, at, at).run();
  }
  await participation.preserveUse();
  assert.equal((await store.prompt(account, CAMPAIGN)).useObservedAt, '2027-03-01T00:00:00Z');
  await new D1AppStore(db, { now: () => clock.value }).maintain();
  assert.equal((await rows('deliveries', 'delivery_id=?', 'use')).length, 0, 'the seven-day recovery ledger was pruned');
  assert.equal((await participation.view({ userId: account, commercial: await standing(account) })).invitation, 'invite', 'a later first visit still qualifies');
  const unknown = await standing(account); unknown.status.betaGrants = null; unknown.status.linkedSince = '2020-01-01';
  const view = await participation.view({ userId: account, commercial: unknown });
  assert.equal(view.proactiveEligibility, 'unknown'); assert.equal(view.invitation, null); assert.equal(view.canAnswer, true);
  const withoutCalendar = createParticipation({ store, commercial, campaign: CAMPAIGN, now: () => clock.value });
  const legacyCalendar = await standing(account); legacyCalendar.status.betaTimeZone = null;
  const nativePending = await withoutCalendar.view({ userId: account, commercial: legacyCalendar });
  assert.equal(nativePending.proactiveEligibility, 'unknown'); assert.equal(nativePending.invitation, null); assert.equal(nativePending.canAnswer, true);
});

test('qualifying operation dates use any actual segment, with exclusive end and no original-promise or paid/grace shortcut', async () => {
  const user = 703;
  await link(user, 'works-73');
  const linkId = 'link-' + user;
  const message = projection({ linkId, works: 'works-73', account: user, version: 2 });
  message.projection.benefits.beta_grants = [{ ...nativeBeta('2027-03-01', '2027-03-31'), access_windows: [{ started_on: '2027-03-01', until: '2027-03-03' }, { started_on: '2027-03-10', until: '2027-03-12' }], current_access: null, remaining_units: 0 }];
  await commercial.applyMessage(message);
  await db.prepare("INSERT INTO installations (installation_id,state,updated_at,account_id) VALUES (703,'active',?,?)").bind(clock.value,user).run();
  await db.prepare("INSERT INTO repositories (repository_id,installation_id,state,updated_at) VALUES (703,703,'enabled',?)").bind(clock.value).run();
  for (const [id,at] of [['beta-gap','2027-03-05T10:00:00Z'],['beta-end','2027-03-12T00:00:00Z'],['beta-paid','2027-03-20T10:00:00Z']]) {
    await db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES (?,703,703,'complete',?,?)").bind(id,at,at).run();
  }
  await participation.preserveUse(); assert.equal(await store.prompt(user,CAMPAIGN), null);
  const at='2027-03-10T23:59:59Z';
  await db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES ('beta-resumed',703,703,'rejected',?,?)").bind(at,at).run();
  await participation.preserveUse(); assert.equal((await store.prompt(user,CAMPAIGN)).useObservedAt,at);
  const dstWindow = [{ from: '2027-03-28', until: '2027-03-29' }];
  const end = '2027-03-28T22:30:00Z';
  await db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES ('beta-local-end',703,703,'complete',?,?)").bind(end,end).run();
  assert.equal(await store.qualifyingUse(user, dstWindow, 'Europe/Berlin'), null, 'the local exclusive end is already the next date after DST');
  const start = '2027-03-27T23:30:00Z';
  await db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES ('beta-local-start',703,703,'complete',?,?)").bind(start,start).run();
  assert.equal(await store.qualifyingUse(user, dstWindow, 'Europe/Berlin'), start, 'a UTC timestamp on the preceding date can be inside the actual commercial window');
});

test('the applied native calendar drives maintenance and invitations; legacy or invalid companions stay unknown with manual access', async () => {
  const user = 704;
  clock.value = '2027-03-12T00:00:00Z';
  await link(user, 'works-74');
  const message = projection({ linkId: 'link-704', works: 'works-74', account: user, version: 2 });
  message.projection.benefits.commercial_timezone = 'Europe/Berlin';
  message.projection.benefits.beta_grants = [nativeBeta('2027-03-01', '2027-03-31')];
  await commercial.applyMessage(message);
  assert.equal((await standing(user)).status.betaTimeZone, 'Europe/Berlin');
  await db.prepare("INSERT INTO installations (installation_id,state,updated_at,account_id) VALUES (704,'active',?,?)").bind(clock.value,user).run();
  await db.prepare("INSERT INTO repositories (repository_id,installation_id,state,updated_at) VALUES (704,704,'enabled',?)").bind(clock.value).run();
  const before = '2027-02-28T22:59:59Z', start = '2027-02-28T23:00:00Z';
  await db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES ('calendar-before',704,704,'complete',?,?)").bind(before,before).run();
  await participation.preserveUse(); assert.equal(await store.prompt(user,CAMPAIGN), null);
  await db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES ('calendar-start',704,704,'repair',?,?)").bind(start,start).run();
  await participation.preserveUse(); assert.equal((await store.prompt(user,CAMPAIGN)).useObservedAt,start);
  assert.equal((await participation.view({ userId: user, commercial: await standing(user) })).invitation, 'invite');
  for (const timeZone of [undefined, 'invalid-fixture-zone']) {
    message.order.version++;
    message.projection.order.version = message.order.version;
    if (timeZone === undefined) delete message.projection.benefits.commercial_timezone;
    else message.projection.benefits.commercial_timezone = timeZone;
    await commercial.applyMessage(readWirtMessage(message.projection));
    const view = await participation.view({ userId: user, commercial: await standing(user) });
    assert.equal(view.proactiveEligibility, 'unknown'); assert.equal(view.invitation, null); assert.equal(view.canAnswer, true);
  }
});

test('the invitation waits for observed use (failed included), keeps that observation past ledger pruning, appears once, reminds once, then never', async () => {
  const fresh = 700;
  await link(fresh, 'works-70');
  const status = await standing(fresh);
  status.status.betaGrants = [nativeBeta('2027-03-08', '2027-03-20')];
  const failed = [{ standing: { executionActive: true, selected: true, lastDelivery: { state: 'terminal', code: 'E_GITHUB_FORBIDDEN', at: '2027-03-09T00:00:00Z' } } }];
  const enabledOnly = [{ standing: { executionActive: true, selected: true, lastDelivery: null } }];
  const view = repositories => participation.view({ userId: fresh, commercial: status, repositories });
  assert.equal((await view(failed)).invitation, null, 'four days of Pro is not yet the configured delay');
  clock.value = '2027-03-19T00:00:00.000Z';
  assert.equal((await view(enabledOnly)).invitation, null, 'an enabled repository alone is setup, not use');
  const seen = await view(failed);
  assert.equal(seen.invitation, null, 'page rendering does not manufacture qualifying use');
  await store.recordUse(fresh, CAMPAIGN, '2027-03-09T00:00:00Z');
  // The delivery ledger is pruned after its recovery window; the recorded observation still qualifies.
  assert.equal((await view(enabledOnly)).invitation, 'invite', 'the observation outlives the pruned delivery');
  await participation.noteShown(fresh, 'invite');
  assert.equal((await view([])).invitation, 'invite', 'shown until dismissed');
  await participation.dismiss(fresh);
  assert.equal((await view([])).invitation, null);
  clock.value = '2027-03-26T00:00:00.000Z';
  assert.equal((await view([])).invitation, 'remind');
  await participation.noteShown(fresh, 'remind');
  await participation.dismiss(fresh);
  clock.value = '2027-03-31T00:00:00.000Z';
  assert.equal((await view([])).invitation, null, 'one reminder only');
  const never = 701;
  await link(never, 'works-71');
  assert.equal((await participation.view({ userId: never, commercial: await standing(never), repositories: enabledOnly })).canAnswer, true, 'without any invitation the survey stays answerable for an eligible participant');
  clock.value = '2027-04-02T00:00:00.000Z';
  assert.equal((await view([])).window, 'closed');
});

test('a preview is created only by the Origin-checked POST; any GET, including a cross-site one, renders without creating a quote', async () => {
  const owner = 610;
  // This specimen uses a fake authentication adapter; its browser-owned persistence still needs a real local lease.
  await db.prepare('INSERT INTO browser_sessions(session_hash,user_id,return_context,expires_at) VALUES (?,?,?,?)')
    .bind(createHash('sha256').update(session(owner)).digest('hex'), owner, 'app', '2027-05-01T00:00:00.000Z').run();
  const quotes = () => double.state.requests.filter(request => request.path.endsWith('/reward-quotes')).length;
  const runtime = { participation, commercial, now: () => clock.value, config: { allowedOrigins: [APP] }, cache: { clear() {} } };
  const viewer = { userId: owner, repositories: [] };
  const sessionValue = { session: session(owner) };
  const model = async () => ({ commercial: await standing(owner) });
  const before = quotes();
  // Rendering Plan & funding with ?preview=annual (what a cross-site top-level link could open) only reads.
  const viewed = await loadParticipation({ runtime, viewer, session: sessionValue, model: await model(), preview: 'annual' });
  assert.equal(viewed.card.key, 'available');
  assert.equal(viewed.quote, null, 'no preview exists until the person asks for one');
  assert.equal(quotes(), before, 'a GET creates no Wirt quote');
  // The action route refuses GET, a foreign Origin and a missing Origin without calling Wirt.
  const form = cadence => new URLSearchParams({ action: 'reward-preview', cadence });
  const post = (cadence, headers) => handleManageAction(new Request(`${APP}/manage/do`, { method: 'POST', body: form(cadence), headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } }), { runtime, session: sessionValue, viewer });
  const get = await handleManageAction(new Request(`${APP}/manage/do?action=reward-preview&cadence=annual`), { runtime, session: sessionValue, viewer });
  assert.equal(get.status, 303);
  assert.equal((await post('annual', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('annual', {})).status, 403, 'no Origin is not same-origin');
  assert.equal(quotes(), before, 'refused requests create no quote');
  // The person's same-origin POST creates exactly one quote and returns to the page that shows it.
  const posted = await post('annual', { origin: APP });
  assert.equal(posted.status, 303);
  assert.equal(posted.headers.get('location'), '/manage/plan?preview=annual&m=preview-ready');
  assert.equal(quotes(), before + 1);
  const shown = await loadParticipation({ runtime, viewer, session: sessionValue, model: await model(), preview: 'annual' });
  assert.deepEqual(shown.quote.receipt.lines.map(line => `${line.label}=${line.amount}`), ['diffdevil Pro annual=€90.00', `${REASON}=−€18.00`]);
  assert.equal(shown.quote.receipt.total.amount, '€72.00');
  assert.equal(quotes(), before + 1, 'showing the requested preview again creates no further quote');
  assert.match((await post('weekly', { origin: APP })).headers.get('location'), /m=invalid/u);
  assert.equal(quotes(), before + 1);
  // A preview lapses with Wirt's own quote; after that the page shows none and still creates none.
  const lapsedAt = clock.value;
  clock.value = '2027-04-17T00:00:00.000Z';
  assert.equal((await loadParticipation({ runtime, viewer, session: sessionValue, model: await model(), preview: 'annual' })).quote, null);
  assert.equal(quotes(), before + 1);
  clock.value = lapsedAt;
  // Closure forgets the stored preview with every other participation fact.
  await store.forgetAccount(owner);
  assert.equal(await store.preview(owner, 'annual'), null);
});

test('closing the account forgets every participation fact; the export carries them before that', async () => {
  const exported = await store.exportAccount(OTHER);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].state, 'completed');
  await store.forgetAccount(OTHER);
  for (const table of ['participation_responses', 'participation_deliveries', 'participation_prompts']) assert.equal((await rows(table, 'user_id=?', OTHER)).length, 0, table);
  assert.equal((await rows('participation_responses', 'user_id=?', USER)).length, 1, 'another account keeps its own');
});

test('a valid ordinary v1 quote without calendar or timezone keeps its issued receipt with unknown validity', async () => {
  const priorTime = clock.value, user = 813;
  try {
    clock.value = '2027-03-12T09:30:15.250Z';
    const linkId = await link(user, 'works-813');
    const wire = projection({ linkId, works: 'works-813', account: user, version: 2 }).projection;
    delete wire.benefits.commercial_timezone;
    await commercial.applyMessage(readWirtMessage(wire));
    await db.prepare('INSERT INTO browser_sessions(session_hash,user_id,return_context,expires_at) VALUES (?,?,?,?)')
      .bind(createHash('sha256').update(session(user)).digest('hex'), user, 'app', '2028-05-01T00:00:00.000Z').run();
    const answers = readAnswers(SURVEYS['beta-v1'], form([['used', 'size-labels']]));
    assert.equal(await participation.complete({ userId: user, commercial: await standing(user), answers }), 'completed');
    await participation.flush({ userId: user });
    double.state.legacyQuote = true;
    double.state.quoteExpiresOn = '2027-03-11'; // Even an apparently past date has no known local lapse.
    const decoded = await commercial.rewardQuote({ session: session(user), cadence: 'monthly' });
    assert.equal(decoded.available, true);
    assert.equal(decoded.quote.expiresOn, '2027-03-11');
    assert.equal(decoded.quote.calendar, undefined);
    assert.equal(decoded.quote.validity, 'unknown');
    assert.equal(decoded.quote.dueNowCents, 450);
    assert.equal(await participation.requestPreview({ userId: user, session: session(user), cadence: 'monthly' }), 'ready');
    const cached = (await rows('participation_previews', 'user_id=?', user))[0];
    assert.equal(cached.expires_at, '2027-03-12T10:30:15.250Z', 'the existing one-hour real cache policy is retention, not Wirt expiry');
    const show = () => loadParticipation({ runtime: { participation, commercial, now: () => clock.value }, viewer: { userId: user },
      session: { session: session(user) }, model: { commercial: { standing: 'available', status: { linked: true, betaTimeZone: null } } }, preview: 'monthly' });
    const before = JSON.stringify(await rows('participation_previews', 'user_id=?', user));
    let shown = await show();
    assert.equal(shown.quote.validity, 'unknown');
    assert.equal(shown.quote.createdAt, clock.value);
    assert.deepEqual(shown.quote.receipt.total, { label: 'Quoted amount', amount: '€4.50' });
    assert.equal(shown.quote.receipt.lines[0].amount, '€9.00');
    assert.equal(JSON.stringify(await rows('participation_previews', 'user_id=?', user)), before, 'rendering writes no preview');
    double.state.down = true;
    assert.equal((await show()).quote.validity, 'unknown', 'an unavailable live standing cannot promote the snapshot to current');
    double.state.down = false;
    clock.value = cached.expires_at;
    assert.equal((await show()).quote, null, 'real retention is exclusive');
    clock.value = '2027-03-12T09:45:00.000Z';
    wire.schema = 'wirt.benefit-projection/v2'; wire.order.version = 3;
    wire.commercial_clock = { offset_seconds: 86_400, effective_at: clock.value };
    wire.benefits.beta_grants = [];
    await commercial.applyMessage(readWirtMessage(wire));
    assert.equal(await store.preview(user, 'monthly'), null, 'a later applied step cannot expose an unbound legacy snapshot');
    assert.equal(await participation.requestPreview({ userId: user, session: session(user), cadence: 'monthly' }), 'unavailable', 'an advanced producer still needs quote-bound facts');
  } finally {
    clock.value = priorTime; double.state.down = false; delete double.state.legacyQuote; delete double.state.quoteExpiresOn;
  }
});

test('quote-time calendar survives a producer step during the request and later status failure without extending cached visibility', async () => {
  const priorTime = clock.value, user = 812;
  try {
    clock.value = '2027-03-02T09:00:00.000Z';
    const linkId = await link(user, 'works-812');
    await db.prepare('INSERT INTO browser_sessions(session_hash,user_id,return_context,expires_at) VALUES (?,?,?,?)')
      .bind(createHash('sha256').update(session(user)).digest('hex'), user, 'app', '2028-05-01T00:00:00.000Z').run();
    const request = () => participation.requestPreview({ userId: user, session: session(user), cadence: 'monthly' });
    double.state.legacyQuote = true;
    assert.equal(await request(), 'ready', 'a legacy no-step quote retains the explicitly projected UTC calendar');
    assert.equal((await store.preview(user, 'monthly')).quote.calendar.timeZone, 'UTC');
    delete double.state.legacyQuote;
    // The live quote supplies its own real boundary, including ordinary Berlin winter/summer and DST dates.
    for (const [day, real] of [['2027-01-15', '2027-01-15T23:00:00Z'], ['2027-07-15', '2027-07-15T22:00:00Z'], ['2027-03-28', '2027-03-28T22:00:00Z']]) {
      clock.value = `${day}T12:00:00.000Z`;
      double.state.quoteExpiresOn = day;
      double.state.quoteCalendar = { commercial_timezone: 'Europe/Berlin', expires_before: real, real_expires_before: real, commercial_clock: null };
      assert.equal(await request(), 'ready');
      assert.equal((await rows('participation_previews', 'user_id=?', user))[0].expires_at, new Date(real).toISOString());
    }
    clock.value = '2027-03-02T09:00:00.000Z';
    const issuedClock = { offset_seconds: 31 * 86_400, effective_at: clock.value };
    double.state.beforeQuote = async () => {
      double.state.quoteExpiresOn = '2027-04-02';
      double.state.quoteCalendar = { commercial_timezone: 'Europe/Berlin', expires_before: '2027-04-02T22:00:00Z',
        real_expires_before: '2027-03-02T22:00:00Z', commercial_clock: issuedClock };
    };
    assert.equal((await standing(user)).status.commercialClock, null);
    assert.equal(await request(), 'ready');
    const cached = (await rows('participation_previews', 'user_id=?', user))[0];
    assert.equal(cached.created_at, clock.value);
    assert.equal(cached.expires_at, '2027-03-02T22:00:00.000Z', 'the old zero-offset projection cannot extend the quote-time lapse');
    assert.deepEqual((await store.preview(user, 'monthly')).quote.calendar.commercialClock, issuedClock);
    clock.value = '2027-03-02T21:00:00.000Z';
    assert.ok(await store.preview(user, 'monthly'));
    const next = projection({ linkId, works: 'works-812', account: user, version: 2 }).projection;
    next.schema = 'wirt.benefit-projection/v2'; next.commercial_clock = { ...issuedClock, offset_seconds: 32 * 86_400 };
    const beta = next.benefits.beta_grants[0];
    beta.access_windows = beta.access_windows.map(window => ({ ...window, real_started_at: '2027-02-20T00:00:00Z', real_until: '2027-03-20T00:00:00Z' }));
    beta.current_access = beta.access_windows[0];
    await commercial.applyMessage(readWirtMessage(next));
    assert.equal(await store.preview(user, 'monthly'), null, 'a later applied forward step invalidates through durable state, independently of live status');
    clock.value = '2027-03-02T22:00:00.000Z';
    assert.equal(await store.preview(user, 'monthly'), null, 'the initial real cache lapse is exclusive even without any usable live status');
    double.state.beforeQuote = undefined;
    double.state.quoteCalendar = { ...double.state.quoteCalendar, real_expires_before: 'not-UTC' };
    assert.equal(await request(), 'unavailable', 'malformed-present facts do not fall back to the local projection');
  } finally {
    clock.value = priorTime; delete double.state.beforeQuote; delete double.state.quoteCalendar; delete double.state.quoteExpiresOn; delete double.state.legacyQuote;
  }
});

test('advanced beta bounds place retained deliveries in real access and preserve genuine invitation delay after pruning', async () => {
  const prior = clock.value, user = 811;
  try {
    clock.value = '2027-03-10T00:00:00.000Z';
    const linkId = await link(user, 'works-811');
    const wire = projection({ linkId, works: 'works-811', account: user, version: 2 }).projection;
    const window = (from, until, real_started_at, real_until) => ({ started_on: from, until, real_started_at, real_until });
    const empty = window('2028-01-01', '2028-02-01', '2027-02-01T00:00:00Z', '2027-02-01T00:00:00Z');
    const first = window('2028-03-01', '2028-03-03', '2027-03-01T00:00:00Z', '2027-03-03T00:00:00Z');
    const resumed = window('2028-06-01', '2028-07-01', '2027-03-10T00:00:00Z', '2027-03-20T00:00:00Z');
    const future = window('2028-08-01', '2028-09-01', '2027-04-10T00:00:00Z', '2027-04-20T00:00:00Z');
    wire.schema = 'wirt.benefit-projection/v2';
    wire.commercial_clock = { offset_seconds: 450 * 86_400, effective_at: clock.value };
    wire.benefits.beta_grants = [{ ...nativeBeta(), access_windows: [empty, first, resumed, future], current_access: resumed }];
    await commercial.applyMessage(readWirtMessage(wire));
    await db.prepare("INSERT INTO installations(installation_id,state,updated_at,account_id) VALUES (811,'active',?,?)").bind(clock.value,user).run();
    await db.prepare("INSERT INTO repositories(repository_id,installation_id,state,updated_at) VALUES (811,811,'enabled',?)").bind(clock.value).run();
    const insert = (id, at) => db.prepare("INSERT INTO deliveries(delivery_id,installation_id,repository_id,state,received_at,completed_at) VALUES (?,811,811,'repair',?,?)").bind(id,at,at).run();
    for (const [id, at] of [['advanced-skipped','2027-02-01T00:00:00Z'], ['advanced-exclusive','2027-03-03T00:00:00Z'],
      ['advanced-gap','2027-03-05T00:00:00Z'], ['advanced-before','2027-03-09T23:59:59.999Z'], ['advanced-end','2027-03-20T00:00:00Z']]) await insert(id, at);
    await participation.preserveUse();
    assert.equal(await store.prompt(user, CAMPAIGN), null, 'empty, gap and exclusive-end occurrences cannot qualify');
    await insert('advanced-use', '2027-03-10T00:00:00Z');
    await participation.preserveUse();
    assert.equal((await store.prompt(user, CAMPAIGN)).useObservedAt, '2027-03-10T00:00:00Z');
    let status = await standing(user);
    assert.deepEqual(status.status.betaGrants[0].current_access, resumed);
    assert.equal((await participation.view({ userId: user, commercial: status })).invitation, null, 'a skipped earlier window cannot shorten nine genuine elapsed days');
    clock.value = '2027-03-11T00:00:00.000Z';
    assert.equal((await participation.view({ userId: user, commercial: status })).invitation, 'invite', 'ten real days from actual first access qualifies');
    // A subsequent ordered step changes future bounds, not the historical real occurrence or its interpretation.
    wire.order.version = 3;
    wire.commercial_clock = { offset_seconds: 550 * 86_400, effective_at: clock.value };
    wire.benefits.beta_grants[0].access_windows[3] = { ...future, real_started_at: clock.value, real_until: clock.value };
    await commercial.applyMessage(readWirtMessage(wire));
    clock.value = '2027-03-19T00:00:00.000Z';
    await new D1AppStore(db, { now: () => clock.value }).maintain();
    assert.equal((await rows('deliveries', 'delivery_id=?', 'advanced-use')).length, 0);
    status = await standing(user);
    assert.equal((await participation.view({ userId: user, commercial: status })).invitation, 'invite', 'the preserved real occurrence survives pruning and a later offset');
    assert.equal((await store.prompt(user, CAMPAIGN)).useObservedAt, '2027-03-10T00:00:00Z');
  } finally { clock.value = prior; }
});

test('later activities require one private audience, unique campaigns and distinct selected forms', () => {
  const campaigns = laterCampaigns(8801);
  assert.equal(campaigns.length, 5);
  assert.throws(() => readActivityCampaigns(campaigns.map((campaign, index) => ({ ...campaign, participantUserId: index ? 8801 : 8802 }))), /same participant/u);
  assert.throws(() => readActivityCampaigns([{ ...campaigns[0], participantUserId: undefined }]), /participantUserId/u);
  assert.throws(() => readActivityCampaigns([campaigns[0], campaigns[0]]), /own campaign/u);
  assert.throws(() => readActivityCampaigns([{ ...campaigns[0], key: CAMPAIGN.key }], CAMPAIGN), /own campaign/u);
  assert.throws(() => readActivityCampaigns([CAMPAIGN]), /only later/u);
  assert.equal(participationOf({ participation }, 'unconfigured'), undefined, 'an unknown explicit campaign never falls back to beta-v1');
  assert.equal(participationOf({ participation }, null), participation);
});

test('all five later forms refuse another linked Pro account on reads and direct writes', async () => {
  clock.value = '2027-03-12T09:30:15.250Z';
  await link(8801, 'works-later-a'); await link(8802, 'works-later-b');
  for (const campaign of laterCampaigns(8801)) {
    const service = createParticipation({ store, commercial, campaign, now: () => clock.value });
    const input = { userId: 8802, commercial: await standing(8802), answers: activityAnswers(service.survey) };
    assert.equal((await service.view(input)).eligibility, 'not-invited');
    assert.equal(await service.saveDraft(input), 'not-eligible');
    assert.equal(await service.complete(input), 'not-eligible');
    assert.equal(await service.requestPreview({ userId: 8802, session: session(8802), cadence: 'monthly' }), 'not-eligible');
  }
  assert.equal((await store.exportAccount(8802)).length, 0);
  const services = laterCampaigns(8801).map(campaign => createParticipation({ store, commercial, campaign, now: () => clock.value }));
  assert.deepEqual(await loadActivities({ runtime: { participations: services, now: () => clock.value }, viewer: { userId: 8802 }, model: { commercial: await standing(8802) } }), []);
  assert.equal(eligibilityOf(await standing(8802)), 'participant', 'B retains the original broad survey eligibility');
});

test('later task accounts stay usable without invented local proof gates while the organisation prerequisite remains held', async () => {
  const services = laterCampaigns(8801).map(campaign => createParticipation({ store, commercial, campaign, now: () => clock.value }));
  const commercialStanding = await standing(8801);
  for (const service of services) {
    const input = { userId: 8801, commercial: commercialStanding, answers: activityAnswers(service.survey) };
    assert.equal(await service.saveDraft(input), 'saved');
    assert.equal(hasText(input.answers), true);
    const view = await service.view(input);
    assert.equal(view.canSave, true);
    if (service.campaign.survey !== 'organisation-v1') {
      assert.equal(view.canAnswer, true, 'the controlled activity records the separate structured participant account without an invented local-proof gate');
      continue;
    }
    assert.equal(view.canAnswer, false);
    assert.equal(await service.complete(input), 'activity-unavailable');
    const response = await store.response(8801, service.campaign);
    assert.equal(response.state, 'draft'); assert.equal(await store.delivery(response.responseId), null);
  }
});

test('independent task accounts and native quote review keep real completion times and opaque replay identities', async () => {
  const account = 8801;
  const commercialStanding = await standing(account);
  // Advancing only commercial coverage does not advance the product's recorded activity/completion clock.
  commercialStanding.status.commercial.period = { started_on: '2030-01-01', ends_on: '2031-01-01' };
  assert.equal(await store.preview(account, 'monthly'), null, 'a native quote reviewed at Works need not be requested again through the App');
  const events = [], outgoing = { deliverParticipation: async ({ completion }) => { events.push(completion); return { kind: 'accepted' }; } };
  const services = laterCampaigns(account).filter(campaign => ['return-v1', 'quote-review-v1', 'walkthrough-v1', 'ongoing-v1'].includes(campaign.survey))
    .map(campaign => createParticipation({ store, commercial: outgoing, campaign, now: () => clock.value }));
  for (const service of services) {
    const input = { userId: account, commercial: commercialStanding, answers: activityAnswers(service.survey) };
    assert.equal(await service.complete({ ...input, answers: {} }), 'incomplete', 'the task-specific structured account is still required');
    assert.equal(await service.complete(input), 'completed');
    assert.equal(await service.complete(input), 'already-completed');
    assert.deepEqual(await service.flush({ userId: account }), ['accepted']);
    assert.deepEqual(await service.flush({ userId: account }), []);
  }
  assert.equal(new Set(events.map(value => value.eventId)).size, 4);
  assert.equal(new Set(events.map(value => value.completionId)).size, 4);
  for (const event of events) {
    assert.deepEqual(Object.keys(event).sort(), ['campaign', 'completedAt', 'completionId', 'eventId', 'version']);
    assert.equal(event.completedAt, '2027-03-12T09:30:15Z');
  }
  const returnEvent = events.find(value => value.campaign === 'later-return-v1');
  const quoteEvent = events.find(value => value.campaign === 'later-quote-review-v1');
  assert.notEqual(returnEvent.eventId, quoteEvent.eventId);
  assert.notEqual(returnEvent.completionId, quoteEvent.completionId);
});

test('organisation drafts survive unmatched provenance and each unavailable authority state', async () => {
  const campaign = { ...laterCampaigns(8801).find(value => value.survey === 'organisation-v1'), programmeKey: 'fixture-programme' };
  const service = createParticipation({ store, commercial, campaign, now: () => clock.value });
  const input = { userId: 8801, commercial: await standing(8801), answers: activityAnswers(service.survey) };
  const status = input.commercial.status;
  status.plan = 'pro';
  status.capacity = [{ slot: 'already-paid', funding: 'paid', binding: { organisationId: 8808, authority: 'present' } }];
  status.fundedComponents = [];
  assert.equal(await service.complete(input), 'activity-unavailable');
  status.fundedComponents = [{ id: 'reward-component:actual', state: 'active', startsOn: '2027-03-01', endsOn: '2027-03-31' }];
  const slot = { slot: 'reward-component:actual', funding: 'grant', binding: null };
  status.capacity.push(slot);
  assert.match((await service.view(input)).activity.reason, /not confirmed the programme capacity/u);
  status.fundedComponents.push({ id: 'programme-component:fixture', programmeKey: campaign.programmeKey, funding: 'works-programme', state: 'active', funded: true, baseFunded: true });
  const programmeSlot = { slot: 'programme-component:fixture', funding: 'grant', binding: null };
  status.capacity.push(programmeSlot);
  assert.match((await service.view(input)).activity.reason, /Active unbound/u);
  slot.binding = { organisationId: 8808, authority: 'unknown' };
  assert.equal(await service.complete(input), 'activity-unavailable');
  slot.binding.authority = 'absent';
  assert.equal(await service.complete(input), 'activity-unavailable');
  slot.binding.authority = 'present';
  assert.equal(await service.complete(input), 'activity-unavailable', 'a bound unrelated unit cannot settle this contribution or bypass the programme-unit hold');
  programmeSlot.binding = { organisationId: 8809, authority: 'absent' };
  assert.match((await service.view(input)).activity.reason, /do not currently administer/u);
  programmeSlot.binding.authority = 'unknown';
  assert.match((await service.view(input)).activity.reason, /could not be confirmed/u);
  programmeSlot.binding.authority = 'present';
  assert.equal((await service.view(input)).canAnswer, true);
  assert.equal(await service.complete(input), 'activity-unavailable', 'the applied view cannot stand in for a current producer answer');
  const exported = await store.exportAccount(8801);
  assert.equal(exported.length, 5);
  await service.deleteAnswers(8801);
  assert.equal(await store.response(8801, campaign), null, 'deleting an uncompleted draft erases it');
  assert.equal(exported.find(value => value.survey === 'return-v1').state, 'completed');
});

test('a newly configured campaign still delivers an older pending fact with its original identity', async () => {
  const account = 8803;
  const previous = { ...CAMPAIGN, key: 'previous-campaign' };
  await store.complete(account, previous, { used: ['barely'] });
  const pending = await store.delivery((await store.response(account, previous)).responseId);
  const received = [];
  const next = createParticipation({ store, campaign: { ...CAMPAIGN, key: 'replacement-campaign' }, now: () => clock.value,
    commercial: { deliverParticipation: async ({ completion }) => { received.push(completion); return { kind: 'accepted' }; } } });
  assert.deepEqual(await next.flush({ userId: account }), ['accepted']);
  assert.equal(received[0].campaign, previous.key);
  assert.equal(received[0].eventId, pending.eventId);
  assert.equal(received[0].completionId, pending.responseId);
  assert.deepEqual(await next.flush({ userId: account }), []);
});

test('later quote creation is an explicit open contribution capability, including definite not-quotable standing', async () => {
  const userId = 8910;
  await link(userId, 'works-preview-capability');
  await db.prepare('INSERT INTO browser_sessions(session_hash,user_id,return_context,expires_at) VALUES (?,?,?,?)')
    .bind(sha(session(userId)), userId, 'app', '2028-05-01T00:00:00.000Z').run();
  const standingValue = await standing(userId);
  let calls = 0, answer = { available: false, reason: 'not-quotable' };
  const provider = { status: async () => ({ body: standingValue.status }), rewardQuote: async () => { calls++; return answer; } };
  const services = laterCampaigns(userId).map(campaign => createParticipation({ store, commercial: provider, campaign, now: () => clock.value }));
  const runtime = { participations: services, commercial: provider, config: { allowedOrigins: [APP] }, cache: { clear() {} } };
  const post = campaign => handleManageAction(new Request(`${APP}/manage/do`, { method: 'POST', headers: { origin: APP },
    body: new URLSearchParams({ action: 'reward-preview', campaign: campaign.key, cadence: 'monthly' }) }), { runtime, viewer: { userId }, session: { session: session(userId) } });
  for (const service of services.filter(value => value.campaign.survey !== 'quote-review-v1')) {
    assert.match((await post(service.campaign)).headers.get('location'), /m=survey-not-eligible/u, service.campaign.survey);
    assert.equal(calls, 0, 'a selected participant cannot use another activity to call Wirt');
    assert.equal((await rows('participation_previews', 'user_id=?', userId)).length, 0);
  }
  const quote = services.find(value => value.campaign.survey === 'quote-review-v1');
  assert.match((await post(quote.campaign)).headers.get('location'), /m=preview-not-quotable/u);
  assert.equal(calls, 1);
  assert.equal(await store.preview(userId, 'monthly'), null);
  answer = { available: true, quote: { quoteId: 'capability-quote', validity: 'unknown', cadence: 'monthly', currency: 'EUR', charges: [], discounts: [], dueNowCents: 900 } };
  assert.match((await post(quote.campaign)).headers.get('location'), /m=preview-ready/u);
  assert.equal(calls, 2);
  assert.equal((await store.preview(userId, 'monthly')).quote.quoteId, 'capability-quote');
  const request = service => service.requestPreview({ userId, session: session(userId), cadence: 'annual', commercial: standingValue });
  for (const change of [{ opensAt: '2028-01-01T00:00:00Z' }, { closesAt: clock.value }]) {
    const service = createParticipation({ store, commercial: provider, campaign: { ...quote.campaign, ...change }, now: () => clock.value });
    assert.equal(await request(service), 'not-eligible');
  }
  assert.equal(await quote.requestPreview({ userId, session: session(userId), cadence: 'annual', commercial: { standing: 'unavailable' } }), 'not-eligible');
  assert.equal(await quote.complete({ userId, commercial: standingValue, answers: activityAnswers(quote.survey) }), 'completed');
  assert.equal(await request(quote), 'not-eligible', 'a completed contribution cannot create another quote');
  assert.equal(calls, 2);
  assert.equal(await store.preview(userId, 'annual'), null);
});

test('an explicit empty activity refuses reads and all targeted mutations instead of aliasing beta-v1', async () => {
  const userId = 8911;
  await link(userId, 'works-empty-key');
  await store.saveDraft(userId, CAMPAIGN, { used: ['barely'], experience: 'Original draft stays' });
  const before = await store.exportAccount(userId);
  let calls = 0;
  const runtime = { participation, commercial: { rewardQuote: async () => { calls++; throw new Error('unexpected quote'); } }, now: () => clock.value,
    config: { allowedOrigins: [APP] }, cache: { clear() {} } };
  const viewer = { userId }, sessionValue = { session: session(userId) };
  assert.equal(participationOf(runtime, ''), undefined);
  assert.equal(await loadParticipation({ runtime, viewer, session: sessionValue, model: { commercial: await standing(userId) }, campaignKey: '' }), null);
  for (const action of ['survey-save', 'survey-complete', 'survey-delete', 'reward-preview']) {
    const response = await handleManageAction(new Request(`${APP}/manage/do`, { method: 'POST', headers: { origin: APP },
      body: new URLSearchParams({ action, campaign: '', cadence: 'monthly', used: 'size-labels' }) }), { runtime, viewer, session: sessionValue });
    assert.match(response.headers.get('location'), /m=survey-unavailable/u, action);
  }
  assert.deepEqual(await store.exportAccount(userId), before);
  assert.equal(calls, 0);
  assert.equal(participationOf(runtime, null), participation);
  assert.equal(participationOf(runtime, undefined), participation);
});
