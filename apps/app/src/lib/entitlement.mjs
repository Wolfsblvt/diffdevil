// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * The server's plan decision for a viewer or a repository. Wirt answers for funded scopes.
 * An operator may separately give one signed-in GitHub user Pro in their verified personal
 * scope. A fixture map can supply synthetic plans on a loopback origin.
 */

const PLANS = new Set(['free', 'pro', 'business']);
const LABELS = Object.freeze({ free: 'Free', pro: 'Pro', business: 'Business', unknown: 'Unknown' });

/** Presentation label for a server-selected plan; unavailable funding stays unknown. */
export function planLabel(plan) { return LABELS[plan] ?? 'Unknown'; }
export const premium = plan => plan === 'pro' || plan === 'business';

export function createEntitlement({ commercial, namespaceOf, repositoryIdentity, personalProUserId, fixture, loopback = false } = {}) {
  let table = new Map();
  let source = commercial ? (commercial.source === 'fixture' ? 'local-commercial-fixture' : 'commercial') : 'none-connected';
  if (!commercial && fixture && loopback) {
    try {
      const parsed = typeof fixture === 'string' ? JSON.parse(fixture) : fixture;
      table = new Map(Object.entries(parsed).filter(([, plan]) => PLANS.has(String(plan).toLowerCase())).map(([account, plan]) => [Number(account), String(plan).toLowerCase()]));
      source = 'local-fixture';
    } catch { table = new Map(); }
  }
  const fromFixture = account => (Number.isSafeInteger(account) ? table.get(account) ?? 'free' : 'unknown');
  const configuredId = typeof personalProUserId === 'string' && /^[1-9][0-9]*$/u.test(personalProUserId) ? Number(personalProUserId) : null;
  const matchesGrant = actor => Number.isSafeInteger(configuredId) && actor?.userId === configuredId;
  const subscriptionPlanOfViewer = async actor => {
    if (commercial) return commercial.entitlement({ repositoryId: null, actor });
    return source === 'local-fixture' ? fromFixture(actor?.userId) : 'free';
  };
  async function viewerAccess(actor) {
    const subscriptionPlan = await subscriptionPlanOfViewer(actor);
    const personalPro = matchesGrant(actor) && !premium(subscriptionPlan);
    return { plan: personalPro ? 'pro' : subscriptionPlan, subscriptionPlan, personalPro };
  }

  return {
    source,
    viewerAccess,
    subscriptionPlanOfViewer,
    /** The plan funding one repository's namespace: `free`, `pro`, `business`, or `unknown` while the namespace is unestablished. */
    async planOfRepository(repositoryId, actor) {
      const plan = commercial ? await commercial.entitlement({ repositoryId, actor })
        : source === 'local-fixture' ? fromFixture(await namespaceOf?.({ repositoryId })) : 'free';
      if (premium(plan) || !matchesGrant(actor) || !repositoryIdentity) return plan;
      const recorded = await repositoryIdentity(repositoryId);
      return recorded?.account_id === configuredId && recorded.account_kind === 'user' ? 'pro' : plan;
    },
    /** The viewer's own plan, for All-repositories premium aggregates. */
    async planOfViewer(actor) { return (await viewerAccess(actor)).plan; },
    describe({ personalPro } = {}) {
      if (personalPro) return 'diffdevil grants you Pro features for personal use.';
      return source === 'commercial' ? 'Plans come from the Works commercial link.'
        : source === 'local-commercial-fixture' ? 'Plans come from a local stand-in for Works.'
        : source === 'local-fixture' ? 'Plans come from a local fixture.'
        : 'No subscription source is connected; every namespace reads as Free.';
    }
  };
}
