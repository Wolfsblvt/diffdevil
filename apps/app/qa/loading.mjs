// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/** The built Worker and retained fixture, with the data reply held/refused independently of its document. */
import { setTimeout as delay } from 'node:timers/promises';
import { readViewState } from '../src/lib/scope.mjs';
import { REPOSITORIES } from './fixture.mjs';

/** Hold the real selected-repository request at the local GitHub provider, after warming its inventory. */
export async function filesChromeJourney({ page, check, ORIGIN, settled, github, joined, restart }) {
  const url = `${ORIGIN}/files?s=parser-guild%2Fparser-lab&per=90d`;
  const selected = '[data-nav-repo="parser-guild/parser-lab"]';
  const sibling = '[data-nav-repo="parser-guild/grammar-fuzz"]';
  const notification = '[data-analytical-notifications]:not([data-notifications-pending]):not([data-notifications-unavailable])';
  const badge = () => page.locator('[data-analytical-badge]').evaluate(node => ({ count: Number(node.dataset.count), urgent: node.dataset.urgent === 'true' }));
  await settled();
  const accountBadge = await badge();
  check('the ordinary cached badge includes both the held selected repository and the account decision', accountBadge.count > 1 && accountBadge.urgent, JSON.stringify(accountBadge));
  await page.goto(url, { waitUntil: 'networkidle' });
  await settled();
  await page.locator(selected).waitFor();
  const scopedBadge = await badge();
  check('Files notifications preserve account decisions without reusing the broad cached badge', scopedBadge.count === accountBadge.count - 1 && !scopedBadge.urgent, JSON.stringify(scopedBadge));

  // Warm inventory alone. This time the full Manage model has never been read in the Worker.
  await restart();
  const inventory = await page.request.get(url, { headers: { 'x-diffdevil-render': 'navigation' } });
  check('the independent navigation request warmed the signed-in inventory', inventory.ok() && (await inventory.text()).includes('grammar-fuzz'));

  const parts = [];
  const collect = request => {
    const part = request.headers()['x-diffdevil-render'];
    if (part && new URL(request.url()).pathname === '/files') parts.push(part);
  };
  const provider = github.fetch;
  let release, reached;
  const gate = new Promise(resolve => { release = resolve; });
  const selectedRead = new Promise(resolve => { reached = resolve; });
  github.fetch = async (input, init) => {
    if (input.pathname === '/repos/parser-guild/parser-lab') { reached(); await gate; }
    return provider(input, init);
  };
  page.on('request', collect);
  const callOffset = github.calls.length;
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('Files opens a fresh selected-repository request', await Promise.race([
      selectedRead.then(() => true), delay(4_000, false, { ref: false })
    ]));
    const ready = await Promise.all([
      page.locator(sibling).waitFor({ timeout: 4_000 }).then(() => true, () => false),
      page.locator(notification).waitFor({ state: 'attached', timeout: 4_000 }).then(() => true, () => false)
    ]);
    check('Files can use sibling navigation and notifications while the current repository read waits', ready.every(Boolean)
      && await page.locator(selected).count() === 0 && await page.locator('[data-analytical-loading]').count() === 1,
    JSON.stringify({ navigation: ready[0], notifications: ready[1] }));
    if (ready[1]) {
      const observed = await badge();
      check('a warm inventory and cold Manage model exclude the selected repository decision', observed.count === scopedBadge.count && !observed.urgent, JSON.stringify(observed));
    }
    release();
    await settled();
    const reads = github.calls.slice(callOffset);
    const tokens = reads.filter(call => call.path === '/applications/fixture-client/token').length;
    const repository = reads.filter(call => call.path === '/repos/parser-guild/parser-lab').length;
    // The cold commercial status fixture independently authenticates its account read once.
    check('Files reload retains its verified selection and uses one request per independent region', await page.locator(selected).count() === 1
      && parts.filter(part => part === 'notifications').length === 1 && tokens === parts.length + 1
      && repository === parts.filter(part => part === 'page' || part === 'enrichment').length,
    JSON.stringify({ parts, tokens, repository }));

    if (joined) {
      const periodView = `${ORIGIN}/files?**`;
      let lateStatus;
      const refuseEnrichment = async route => {
        if (lateStatus && route.request().headers()['x-diffdevil-render'] === 'enrichment') github.state.repositoryStatus.set(1001, lateStatus);
        await route.continue();
      };
      await page.route(periodView, refuseEnrichment);
      try {
        for (const [status, period] of [[404, '30 days'], [503, '90 days']]) {
          lateStatus = status;
          await page.getByRole('link', { name: period, exact: true }).click();
          const refused = page.locator('[data-scope-unavailable]');
          await refused.waitFor();
          check(`late selected-repository ${status} replaces the Files header, sidebar and rows`, await page.locator('.a-scope').textContent().then(value => /Access unavailable/u.test(value) && !/with history|updated/u.test(value))
            && await page.locator('.a-head .crumb').textContent().then(value => !value.includes('parser-lab'))
            && await page.locator(selected).count() === 0 && await page.locator(sibling).isVisible()
            && await page.locator('[data-premium-region], [data-file-row]').count() === 0 && (await badge()).count === scopedBadge.count);
          lateStatus = undefined;
          github.state.repositoryStatus.delete(1001);
          await refused.getByRole('link', { name: 'Retry Files' }).click();
          await settled();
          check(`Retry Files after ${status} reacquires the whole authorized view`, await page.locator(selected).isVisible() && await page.locator('[data-premium-region="files-body"]').count() === 1);
        }
      } finally { await page.unroute(periodView, refuseEnrichment); }
    }

    github.state.repositoryStatus.set(1001, 404);
    await page.goto(url, { waitUntil: 'networkidle' });
    await settled();
    check('warm Files access refusal omits the former population and repository but keeps independent chrome', await page.locator('[data-scope-unavailable]').count() === 1
      && await page.locator(selected).count() === 0 && await page.locator(sibling).count() === 1
      && await page.locator(notification).count() === 1 && await page.locator('[data-premium-region], [data-file-row]').count() === 0);
    const fullRefusal = await page.request.get(`${url}&render=document`);
    const fullBadge = await page.evaluate(html => {
      const documentBadge = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-nav-manage] .m-dotn');
      return { count: Number(documentBadge?.textContent), urgent: documentBadge?.classList.contains('err') ?? false };
    }, await fullRefusal.text());
    check('the complete Files document also excludes a refused repository from the badge', fullRefusal.ok() && fullBadge.count === scopedBadge.count && !fullBadge.urgent, JSON.stringify(fullBadge));

    github.state.repositoryStatus.set(1001, 503);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const retry = page.locator('[data-loading-retry]');
    await Promise.all([retry.waitFor(), page.locator(sibling).waitFor(), page.locator(notification).waitFor({ state: 'attached' })]);
    check('an unavailable Files repository leaves data retry and independent chrome usable', await retry.isVisible()
      && await page.locator(selected).count() === 0 && await page.locator(sibling).count() === 1
      && await page.locator(notification).count() === 1 && await page.locator('[data-premium-region], [data-file-row]').count() === 0);

    const reachable = github.state.inaccessibleRepositoryIds;
    try {
      github.state.inaccessibleRepositoryIds = new Set(REPOSITORIES.filter(repository => repository.repositoryId !== 1001).map(repository => repository.repositoryId));
      await restart();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await Promise.all([page.getByText('No other repositories are available.', { exact: false }).waitFor(), retry.waitFor(), page.locator(notification).waitFor({ state: 'attached' })]);
      check('a selected-only Files inventory leaves the access check and independent account badge visible', await page.locator('.a-nav-empty').textContent().then(text => text.includes('checked separately'))
        && await page.locator(selected).count() === 0 && await page.locator('.a-allrepos .a-count').count() === 0 && (await badge()).count > 0);
    } finally { github.state.inaccessibleRepositoryIds = reachable; }
  } finally {
    release();
    github.fetch = provider;
    github.state.repositoryStatus.delete(1001);
    page.off('request', collect);
  }
}

export async function loadingJourney({ page, check, shot, ORIGIN, settled, joined }) {
  const scope = '/?s=%40parser-guild&per=90d';
  let release;
  let gate = new Promise(resolve => { release = resolve; });
  let mode = 'hold';
  let releaseNavigation;
  let holdNavigation = true;
  const navigationGate = new Promise(resolve => { releaseNavigation = resolve; });
  const requests = [];
  await page.route(`${ORIGIN}/**`, async route => {
    const request = route.request(), part = request.headers()['x-diffdevil-render'];
    if (!part) return route.continue();
    requests.push(part);
    if (part === 'navigation' && holdNavigation) await navigationGate;
    if (part === 'page') {
      if (mode === 'hold') await gate;
      if (mode === 'fail') return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Fixture analytical read unavailable' });
    }
    return route.continue();
  });
  const started = Date.now();
  const response = await page.goto(`${ORIGIN}${scope}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-analytical-loading]').waitFor();
  const shellMs = Date.now() - started;
  check('the protected shell renders while its analytical response is held', response.status() === 200 && await page.locator('h1').innerText() === 'Overview', `${shellMs}ms`);
  check('loading contains no invented population or value', await page.locator('[data-analytical-region]').getAttribute('aria-busy') === 'true' && await page.locator('.a-hero .val').count() === 0);
  await page.getByRole('link', { name: 'History', exact: true }).first().focus();
  check('navigation remains keyboard reachable while data is held', await page.getByRole('link', { name: 'History', exact: true }).first().evaluate(node => node === document.activeElement));
  await page.locator('[data-analytical-notifications]:not([data-notifications-pending])').waitFor({ state: 'attached' });
  check('optional notifications finish while both common population and navigation are held', requests.includes('notifications') && await page.locator('[data-analytical-loading]').count() === 1);
  holdNavigation = false; releaseNavigation();
  await page.locator('[data-namespace="parser-guild"]').waitFor();
  check('the navigation reply preserves the focused link while the population remains held', await page.getByRole('link', { name: 'History', exact: true }).first().evaluate(node => node === document.activeElement));
  check('repository navigation resolves independently of the held population', requests.includes('navigation'));
  await shot('loading-held-overview');
  const pageData = page.waitForResponse(answer => answer.request().headers()['x-diffdevil-render'] === 'page');
  mode = 'pass'; release();
  await page.locator('[data-analytical-loading]').waitFor({ state: 'detached' });
  await settled();
  const pageHeaders = (await pageData).headers();
  check('only the authorized data response exposes fixed timing fields', response.headers()['server-timing'] === undefined
    && /^access;dur=\d+(?:, (?:policy|github|d1);dur=\d+)*, response;dur=\d+$/u.test(pageHeaders['server-timing'] ?? '')
    && pageHeaders['timing-allow-origin'] === undefined);
  check('the held view becomes the real retained population', /merged pull requests/iu.test(await page.locator('.a-hero-l .eb').innerText()) && Number((await page.locator('.a-hero-l .val .n').innerText()).replace(/\D/gu, '')) > 0);
  if (joined) check('acquired premium regions load their own browser modules and mount their charts', await page.locator('[data-premium-region] [data-chart]').count() > 0 && await page.locator('[data-premium-region] [data-chart]').evaluateAll(charts => charts.every(chart => chart.classList.contains('is-mounted') && !chart.classList.contains('is-failed'))));
  if (await page.locator('[data-loading-view-surface]').count()) check('dedicated Overview enrichment supplies the consumed Files context', await page.locator('[data-loading-view-surface]').first().getAttribute('data-loading-view-surface') === 'files');
  await shot('loading-populated-overview');
  await page.goto(`${ORIGIN}${scope}#main`, { waitUntil: 'domcontentloaded' });
  await settled();
  check('a hash deep link acquires the analytical document and retains its anchor', new URL(page.url()).hash === '#main' && await page.locator('.a-hero').count() === 1);
  gate = new Promise(resolve => { release = resolve; }); mode = 'hold';
  await page.goto(`${ORIGIN}${scope}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-analytical-loading]').waitFor();
  await page.locator('a[href="#main"]').focus(); await page.keyboard.press('Enter');
  mode = 'pass'; release(); await settled();
  check('a skip-link hash added during acquisition cannot strand the loading shell', new URL(page.url()).hash === '#main' && await page.locator('.a-hero').count() === 1);
  mode = 'fail';
  await page.goto(`${ORIGIN}/history?s=%40parser-guild&per=90d`, { waitUntil: 'domcontentloaded' });
  const retry = page.locator('[data-loading-retry]');
  await retry.waitFor({ state: 'visible' });
  check('an unavailable data response remains local, names unknowns and exposes retry', page.url().includes('/history') && /unavailable, not zero/u.test(await page.locator('[data-loading-status]').innerText()) && await page.locator('[data-nav]').count() === 1);
  await shot('loading-unavailable-history');
  mode = 'pass';
  await retry.focus(); await page.keyboard.press('Enter');
  await page.locator('[data-analytical-loading]').waitFor({ state: 'detached' });
  await settled();
  check('keyboard retry restores populated history and an intelligible focus position', await page.locator('[data-chart-id="volume"]').count() === 1 && await page.locator('#main').evaluate(node => node === document.activeElement));
  gate = new Promise(resolve => { release = resolve; }); mode = 'hold';
  await page.goto(`${ORIGIN}${scope}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-analytical-loading]').waitFor();
  mode = 'pass';
  await page.getByRole('link', { name: '7 days', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('per') === '7d');
  release();
  await settled();
  check('a superseded delayed reply cannot replace the selected period', new URL(page.url()).searchParams.get('per') === '7d' && await page.locator('[data-period] [aria-current="true"]').innerText() === '7 days');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${ORIGIN}/prs?s=%40parser-guild&per=90d`, { waitUntil: 'networkidle' });
  await settled();
  check('reduced motion still reaches the populated PR view', await page.locator('.a-prs2 .a-pr').count() > 0);
  for (const [path, title] of [['/files?s=%40parser-guild&per=90d', 'Files'], ['/pr/parser-guild/parser-lab/452?per=90d', 'Pull request'], ['/file/parser-guild/parser-lab/' + 'a'.repeat(22) + '?s=%40parser-guild&per=90d', 'File history']]) {
    await page.goto(`${ORIGIN}${path}`, { waitUntil: 'networkidle' });
    await settled();
    check(`${title} completes the protected progressive route without invented premium results`, await page.locator('[data-analytical-loading]').count() === 0 && await page.locator('h1').count() === 1 && await page.locator('[data-nav]').count() === 1);
    if (title === 'Pull request') check('the retained file exposes its complete path independently of visual line wrapping', await page.locator('.a-tbl.named td[aria-label="src/index.ts"] .a-path').textContent() === 'src/index.ts');
  }
  const document = await page.request.get(`${ORIGIN}/?s=%40parser-guild&per=90d&render=document`);
  const documentHtml = await document.text();
  check('the complete server document remains available without client acquisition', document.status() === 200 && documentHtml.includes('data-hero-plot') && !documentHtml.includes('data-analytical-loading'));
  const internal = await page.request.get(`${ORIGIN}/render/analytical-navigation`);
  check('direct internal fragments cannot bypass middleware authorization', internal.status() === 404);
  const deniedRead = page.waitForResponse(response => new URL(response.url()).pathname === '/pr/someone/else/1' && response.request().headers()['x-diffdevil-render'] === 'page');
  const generic = await page.goto(`${ORIGIN}/pr/someone/else/1`, { waitUntil: 'networkidle' });
  const refused = await deniedRead;
  check('an inaccessible detail returns a generic shell then a 404 without protected detail or timing', generic.status() === 200 && refused.status() === 404
    && refused.headers()['server-timing'] === undefined && await page.locator('.a-result').count() === 0 && /Not in your repositories/u.test(await page.locator('#main').innerText()));
  const anonymous = await page.context().browser().newContext();
  try {
    const entrance = await anonymous.request.get(`${ORIGIN}/`, { maxRedirects: 0 });
    const publicHtml = await entrance.text();
    const denied = await anonymous.request.get(`${ORIGIN}/files`, { maxRedirects: 0 });
    const fragment = await anonymous.request.get(`${ORIGIN}/files`, { maxRedirects: 0, headers: { 'x-diffdevil-render': 'page', 'sec-fetch-site': 'same-origin' } });
    check('signed-out entry stays public while analytical routes refuse the protected shell', entrance.status() === 200
      && publicHtml.includes('data-public-app-entrance') && !/data-analytical-loading|parser-guild|qa\.reader/u.test(publicHtml)
      && denied.status() === 303 && denied.headers().location.startsWith('/sign-in')
      && fragment.status() === 303 && fragment.headers()['server-timing'] === undefined);
  } finally { await anonymous.close(); }
  await page.unroute(`${ORIGIN}/**`);
  if (joined) {
    let finishPremium;
    let premiumGate = new Promise(resolve => { finishPremium = resolve; });
    let premiumMode = 'hold';
    await page.route(`${ORIGIN}/**`, async route => {
      if (route.request().headers()['x-diffdevil-render'] !== 'enrichment') return route.continue();
      if (premiumMode === 'hold') await premiumGate;
      if (premiumMode === 'fail') return route.fulfill({ status: 503, body: 'Fixture premium unavailable' });
      return route.continue();
    });
    for (const [path, title] of [['/files?s=parser-guild%2Fparser-lab&per=90d', 'Files'], ['/pr/parser-guild/parser-lab/452?per=90d', 'Pull request'], ['/file/parser-guild/parser-lab/' + 'a'.repeat(22) + '?s=%40parser-guild&per=90d', 'File history']]) {
      premiumMode = 'hold'; premiumGate = new Promise(resolve => { finishPremium = resolve; });
      await page.goto(`${ORIGIN}${path}`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-analytical-loading]').waitFor({ state: 'detached' });
      await page.locator('[data-premium-region][data-pending="loading"]').first().waitFor();
      check(`${title} retains one page heading and navigation while premium is held`, await page.locator('h1').count() === 1 && await page.locator('[data-nav]').count() === 1);
      if (title === 'File history') {
        const identityTitle = await page.locator('h1').evaluate(heading => {
          const title = heading.cloneNode(true);
          title.querySelector('[data-staging-mark]')?.remove();
          return title.textContent.trim();
        });
        check('pending file identity reveals no unestablished path', identityTitle === 'File history' && await page.locator('[data-pending-file-head]').innerText().then(text => text.includes('parser-guild/parser-lab')));
      }
      await shot(`loading-held-premium-${title === 'File history' ? 'file' : title === 'Files' ? 'files' : 'pr'}`);
      premiumMode = 'fail'; finishPremium();
      const retryPremium = page.locator('[data-premium-retry]:visible').first();
      await retryPremium.waitFor();
      check(`${title} premium failure remains local and exposes keyboard retry`, /unavailable, not zero/u.test(await page.locator('[data-region-status]').first().innerText()) && await page.locator('h1').count() === 1);
      // PR has a known retained identity and can finish population through this fixture.
      // An unknown opaque file remains an honest unavailable/not-found result.
      premiumMode = 'pass'; await retryPremium.focus(); await page.keyboard.press('Enter');
      await page.locator('[data-premium-region][data-pending]').first().waitFor({ state: 'detached' });
      check(`${title} premium retry completes without replacing common navigation`, await page.locator('[data-nav]').count() === 1 && await page.locator('h1').count() === 1);
    }
    premiumMode = 'pass';
    await page.goto(`${ORIGIN}${scope}`, { waitUntil: 'networkidle' }); await settled();
    await page.locator('[data-premium-region] [data-chart]').first().evaluate(node => { window.__loadingPremiumChart = node; });
    premiumGate = new Promise(resolve => { finishPremium = resolve; }); premiumMode = 'hold';
    // Chart-to-chart continuity needs a populated window, not the retained fixture's potentially empty last seven days.
    await page.getByRole('link', { name: '30 days', exact: true }).click();
    await page.waitForURL(url => (url.searchParams.get('per') ?? '30d') === '30d');
    await page.locator('[data-premium-region][data-pending="loading"]').first().waitFor();
    check('fresh common results commit while the previous premium chart remains usable and identified', await page.locator('[data-premium-region] [data-chart]').first().evaluate(node => node === window.__loadingPremiumChart) && /previous selection remains displayed/u.test(await page.locator('[data-region-status]').first().innerText()));
    premiumMode = 'fail'; finishPremium();
    await page.locator('[data-premium-retry]:visible').first().waitFor();
    check('optional premium failure cannot block the new common period', readViewState(new URL(page.url())).per === '30d' && await page.locator('[data-period] [aria-current="true"]').innerText() === '30 days');
    premiumMode = 'pass'; await page.locator('[data-premium-retry]:visible').first().click(); await settled();
    check('premium region retry updates the same live chart object', await page.locator('[data-premium-region] [data-chart]').first().evaluate(node => node === window.__loadingPremiumChart));
    await page.unroute(`${ORIGIN}/**`);
  }
  let releaseOld;
  const oldGate = new Promise(resolve => { releaseOld = resolve; });
  let firstNotification = true;
  await page.route(`${ORIGIN}/**`, async route => {
    if (route.request().headers()['x-diffdevil-render'] !== 'notifications') return route.continue();
    const old = firstNotification; firstNotification = false;
    const answer = await route.fetch();
    const body = (await answer.text()).replace('data-analytical-notifications', `data-notification-generation="${old ? 'old' : 'new'}" data-analytical-notifications`);
    if (old) await oldGate;
    return route.fulfill({ response: answer, body });
  });
  await page.goto(`${ORIGIN}${scope}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-analytical-loading]').waitFor({ state: 'detached' });
  await page.getByRole('link', { name: '7 days', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('per') === '7d');
  await page.getByRole('link', { name: '90 days', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('per') === '90d');
  await page.locator('[data-notification-generation="new"]').waitFor({ state: 'attached' });
  releaseOld(); await page.waitForLoadState('networkidle'); await settled();
  check('an old A notification cannot commit after an A-to-B-to-A view sequence', await page.locator('[data-notification-generation="old"]').count() === 0 && await page.locator('[data-notification-generation="new"]').count() === 1);
  await page.unroute(`${ORIGIN}/**`);
}
