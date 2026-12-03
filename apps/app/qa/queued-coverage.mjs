// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
import { readSigningKeys, signedHeaders } from '../../github-app/commercial-wirt.mjs';

export const QUEUED_LINK = 'qa-queued-coverage';
export const QUEUED_KEY = 'fixture-queued-coverage-signing-key-at-least-32-bytes';

/** Check that a configured local Works stand-in exposes the six existing Plan & funding destinations. */
export async function queuedCoverageWorksAvailabilityJourney({ page, go, check, shot, ORIGIN }) {
  await go('/manage/plan');
  const exits = page.locator('section[data-standing] .m-exits');
  const links = await exits.locator('a').evaluateAll(elements => elements.map(element => ({
    label: element.innerText.trim(), href: element.getAttribute('href')
  })));
  const expected = [
    ['Change plan or billing period', 'experience', 'change-plan'],
    ['Renewal and cancellation', 'experience', 'renewal'],
    ['Gifts and benefits', 'relationship', 'browse'],
    ['Invoices and payments', 'invoices', 'browse'],
    ['Payment methods', 'paymentMethods', 'browse'],
    ['Works account and sign-in', 'account', 'browse']
  ];
  const destinationsMatch = links.length === expected.length && links.every((link, index) => {
    const url = new URL(link.href, ORIGIN);
    const [label, destination, purpose] = expected[index];
    return link.label === label && url.origin === new URL(ORIGIN).origin && url.pathname === '/manage/depart'
      && url.searchParams.get('to') === destination && url.searchParams.get('purpose') === purpose;
  });
  const unavailable = await exits.locator('.off').count();
  const note = (await exits.innerText()).split('\n').at(-1);
  check('queued coverage: configured Works keeps all six usable destinations', destinationsMatch
    && unavailable === 0
    && /local stand-in for/u.test(await exits.innerText()), JSON.stringify({ links, unavailable, note }));
  await shot('queued-coverage-configured-works');
}

/** Synthetic signed producer messages through the real receiver, D1, session-owned status and built Manage page. */
export async function queuedCoverageJourney({ page, go, check, shot, ORIGIN }) {
  const queued = { state: 'paid-awaiting-start', confirmed_on: '2027-03-05', funding: 'paid', tier: 'pro', cadence: 'annual',
    period: { started_on: '2027-05-01', ends_on: '2028-05-01' } };
  const projection = (version, continuation = queued) => ({ schema: 'wirt.benefit-projection/v1', client: 'diffdevil',
    stream: { works_account: '77', link: { id: QUEUED_LINK, product_account: { github_user_id: 123 } } },
    account_lineage: [], order: { epoch: 1, version }, generated_at: new Date().toISOString(), source_operation: null,
    commercial: { standing: 'funded', tier: 'pro', cadence: 'monthly', period: { started_on: '2027-03-01', ends_on: '2027-05-01' },
      renewal_preference: 'automatic', cancellation_intent: 'none', grace: null, ended: null,
      next_renewal: { on: '2028-05-01', total_cents: 9000, currency: 'EUR', tax_inclusive: true }, paid_continuation: continuation },
    benefits: { organisation_capacity: [], grants: [{ kind: 'beta', until: '2027-03-31' }, { kind: 'gift', until: '2027-05-01' }], protection: null },
    pending: [], bindings_seen: [] });
  const push = async (value, account = '123') => {
    const path = '/integrations/wirt/projection', body = JSON.stringify(value);
    const headers = await signedHeaders(readSigningKeys({ current: QUEUED_KEY }), { method: 'POST', path, body, account });
    return fetch(`${ORIGIN}${path}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body });
  };
  const standing = () => page.locator('section[data-standing]');
  const facts = () => standing().innerText();
  check('queued coverage: signed full projection applied', (await push(projection(1))).status === 200);
  const response = await go('/manage/plan');
  const paid = await facts();
  check('queued coverage: current grants, full queued year and later renewal render together',
    /Funded through\s+30 Apr 2027/u.test(paid) && /Paid period queued\s+Pro · Annual/u.test(paid)
    && /1 May 2027 through 30 Apr 2028/u.test(paid) && /Confirmed at Works on 5 Mar 2027/u.test(paid)
    && /Next renewal\s+€90 on 1 May 2028/u.test(paid) && /Beta access, through 30 Mar 2027/u.test(paid) && /A gift, through 30 Apr 2027/u.test(paid));
  check('queued coverage: the card stays current Pro with private response headers',
    await standing().getAttribute('data-standing') === 'funded' && await standing().locator('.plan b').textContent() === 'Pro'
    && /no-store/u.test(response.headers()['cache-control'] ?? '') && !/€90 a month|No charge until then/u.test(paid));
  const exits = standing().locator('.m-exits');
  check('queued coverage: unconfigured Works exits stay unavailable', await exits.locator('.off').count() === 6
    && await exits.locator('a').count() === 0
    && /Works is not configured on this deployment/u.test(await exits.innerText()));
  await shot('queued-coverage-paid');

  for (const [version, name, continuation, expected] of [
    [2, 'benefit', { ...queued, state: 'benefit-awaiting-start', funding: 'benefit' }, /Funded period queued/u],
    [3, 'held', { ...queued, state: 'needs-reconciliation' }, /Needs reconciliation at Works; no new active period confirmed/u],
    [4, 'renewal-unavailable', queued, /Next renewal\s+Not supplied by Works/u],
    [5, 'legacy', undefined, /Funded through\s+30 Apr 2027/u]
  ]) {
    const value = projection(version, continuation);
    if (name === 'legacy') delete value.commercial.paid_continuation;
    if (name === 'renewal-unavailable') value.commercial.next_renewal = null;
    check(`queued coverage: ${name} signed projection applied`, (await push(value)).status === 200);
    await go('/manage/plan');
    const text = await facts();
    check(`queued coverage: ${name} renders its supplied standing`, expected.test(text)
      && (name !== 'legacy' || !/period queued|Continuation/u.test(text))
      && (name !== 'held' || !/Paid period queued|starts after current coverage/u.test(text)));
    await shot(`queued-coverage-${name}`);
  }
  const malformed = projection(6, { ...queued, period: { started_on: '2027-05-01' } });
  check('queued coverage: malformed future dates are refused', (await push(malformed)).status === 422);
  check('queued coverage: mismatched signed account cannot update the link', (await push(projection(6), '999')).status === 404);
  await go('/manage/plan');
  check('queued coverage: refused updates preserve the previous applied view', !/period queued|Continuation/u.test(await facts()));

  const pending = projection(6);
  pending.commercial.standing = 'first-payment-pending';
  pending.benefits.grants = [];
  check('queued coverage: pending payment projection applied', (await push(pending)).status === 200);
  await go('/manage/plan');
  check('queued coverage: a future paid period never confirms current payment',
    await standing().getAttribute('data-standing') === 'first-payment'
    && /Awaiting current payment confirmation/u.test(await facts())
    && /first payment is being confirmed/u.test(await page.locator('.m-stack').innerText()));
  await page.setViewportSize({ width: 1024, height: 900 });
  check('queued coverage: definition rows remain readable at compact desktop width',
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await shot('queued-coverage-pending-payment');

  const advanced = { ...projection(7), schema: 'wirt.benefit-projection/v2',
    commercial_clock: { offset_seconds: 365 * 86_400, effective_at: new Date().toISOString() } };
  check('commercial time: signed advanced projection applied', (await push(advanced)).status === 200);
  await go('/manage/plan');
  const marker = page.locator('[data-commercial-time]');
  const context = await marker.textContent();
  check('commercial time: commercial and real UTC dates are distinct and explicit', /TEST commercial time/u.test(context)
    && /Commercial: /u.test(context) && /Real: /u.test(context) && /survey activity and security use real time/u.test(context));
  check('commercial time: advanced calendar preserves current and queued full-year coverage',
    /Paid period queued\s+Pro · Annual/u.test(await facts()) && /1 May 2027 through 30 Apr 2028/u.test(await facts()));
  check('commercial time: marker fits the existing page', await marker.evaluate(element => element.scrollWidth <= element.clientWidth));
  await shot('commercial-time-plan');
  const invalid = { ...advanced, order: { epoch: 1, version: 8 }, commercial_clock: { ...advanced.commercial_clock, offset_seconds: 0 } };
  check('commercial time: invalid clock refuses the complete update', (await push(invalid)).status === 422);
  await go('/manage/plan');
  check('commercial time: prior commercial context remains after refusal', await marker.count() === 1);
  check('commercial time: a newer ordinary projection applies', (await push(projection(8))).status === 200);
  await go('/manage/plan');
  check('commercial time: ordinary presentation has no TEST marker', await marker.count() === 0);

  const undated = { ...queued, state: 'paid-awaiting-activation', period: null };
  const fundedWait = { ...projection(9, undated), schema: advanced.schema, commercial_clock: advanced.commercial_clock };
  fundedWait.commercial.next_renewal = null;
  check('paid waiting: signed payment while the gift is active applies', (await push(fundedWait)).status === 200);
  await go('/manage/plan?compare=free');
  check('paid waiting: Manage keeps the existing Pro dates and gives the payment its own undated row',
    await standing().locator('.plan b').textContent() === 'Pro'
    && /Funded through\s+30 Apr 2027/u.test(await facts())
    && /Paid term awaiting activation\s+Pro · Annual\s+Payment confirmed at Works on 5 Mar 2027. Start date pending./u.test(await facts())
    && !/Next renewal|1 May 2027 through 30 Apr 2028/u.test(await facts()));
  check('paid waiting: the Free comparison describes current coverage accurately',
    /Your current coverage keeps its dates/u.test(await page.locator('[data-compare]').innerText()));
  await shot('paid-awaiting-activation-current-gift');
  await go('/manage');
  const giftOverview = await page.locator('[data-plan-band] .m-planname').innerText();
  check('paid waiting: Overview keeps the currently funded Pro cadence while the later annual term waits',
    /^Pro\b/u.test(giftOverview) && /Monthly/u.test(giftOverview) && !/Annual|paid-awaiting-activation/u.test(giftOverview), giftOverview);

  const gap = structuredClone(fundedWait);
  gap.order.version = 10;
  gap.commercial.standing = undated.state;
  gap.benefits.grants = [];
  check('paid waiting: signed undated gap applies', (await push(gap)).status === 200);
  await go('/manage/plan');
  check('paid waiting: Manage shows Free, the preceding dates and confirmed payment with no current paid coverage',
    await standing().getAttribute('data-standing') === undated.state
    && await standing().locator('.plan b').textContent() === 'Free'
    && /Previous coverage\s+1 Mar 2027 through 30 Apr 2027/u.test(await facts())
    && /Paid term awaiting activation\s+Pro · Annual/u.test(await facts())
    && /Your payment is confirmed/u.test(await page.locator('[data-standing-banner]').innerText())
    && !/Next renewal|Funded through/u.test(await facts())
    && await page.locator('[data-funds]').count() === 0);
  check('paid waiting: the gap view fits compact desktop width',
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await shot('paid-awaiting-activation-free-gap');
  await go('/manage');
  const gapOverview = await page.locator('[data-plan-band] .m-planname').innerText();
  check('paid waiting: Overview shows active Free/basic operation and explains the confirmed payment is waiting to start',
    /^Free\b/u.test(gapOverview)
      && /Managed labels, checks and basic history/u.test(gapOverview)
      && /Payment confirmed · start pending/u.test(gapOverview)
      && !/Annual|paid-awaiting-activation/u.test(gapOverview), gapOverview);
  await shot('paid-awaiting-activation-overview');

  const active = { ...projection(11, null), schema: advanced.schema, commercial_clock: advanced.commercial_clock };
  Object.assign(active.commercial, { cadence: 'annual', period: { started_on: '2027-05-04', ends_on: '2028-05-04' },
    next_renewal: { ...active.commercial.next_renewal, on: '2028-05-04' } });
  active.benefits.grants = [];
  check('paid waiting: signed activation supplies the complete annual term from the later start', (await push(active)).status === 200);
  await go('/manage/plan');
  check('paid waiting: Manage presents the activated Pro end and real renewal dates',
    await standing().locator('.plan b').textContent() === 'Pro'
    && /Funded through\s+3 May 2028/u.test(await facts())
    && /Next renewal\s+€90 on 4 May 2028/u.test(await facts())
    && !/awaiting activation/u.test(await facts()));
  await shot('paid-awaiting-activation-annual-start');
}
