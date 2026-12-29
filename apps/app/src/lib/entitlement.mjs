// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * The server's plan decision for a viewer or a repository. Wirt answers for funded scopes.
 * The deployment can also grant base Pro to a GitHub account and its explicitly
 * connected included organisation. A fixture map supplies synthetic plans on loopback.
 */

const PLANS = new Set(['free', 'pro', 'business']);
const LABELS = Object.freeze({ free: 'Free', pro: 'Pro', business: 'Business', unknown: 'Unknown' });

/** Presentation label for a server-selected plan; unavailable funding stays unknown. */
export function planLabel(plan) { return LABELS[plan] ?? 'Unknown'; }
export const premium = plan => plan === 'pro' || plan === 'business';

/** Only a canonical positive GitHub user ID selects a grant. */
export function readPersonalProUserId(value) {
  const id = typeof value === 'string' && /^[1-9][0-9]*$/u.test(value) ? Number(value) : null;
  return Number.isSafeInteger(id) ? id : null;
}

export function createEntitlement({ commercial, namespaceOf, repositoryIdentity, personalProUserId = null,
  organisationConnection, observeOrganisationAuthority, fixture, loopback = false } = {}) {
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
  const subscriptionPlanOfViewer = async actor => {
    if (commercial) return commercial.entitlement({ repositoryId: null, actor });
    return source === 'local-fixture' ? fromFixture(actor?.userId) : 'free';
  };
  async function viewerAccess(actor) {
    const subscriptionPlan = await subscriptionPlanOfViewer(actor);
    const personalPro = personalProUserId !== null && actor?.userId === personalProUserId && !premium(subscriptionPlan);
    return { plan: personalPro ? 'pro' : subscriptionPlan, subscriptionPlan, personalPro };
  }

  // Resolve the repository's plan independently of its reader. GitHub authorization still governs
  // every read and effect. The organisation relationship must survive the live authority check.
  async function repositoryAccess(repositoryId) {
    const plan = commercial ? await commercial.entitlement({ repositoryId, actor: null })
      : source === 'local-fixture' ? fromFixture(await namespaceOf?.({ repositoryId })) : 'free';
    if (premium(plan) || personalProUserId === null) return { plan };
    const identity = await repositoryIdentity(repositoryId);
    if (identity?.account_kind === 'user' && identity.account_id === personalProUserId) {
      return { plan: 'pro', grantScope: 'user', grantOwner: personalProUserId };
    }
    if (identity?.account_kind !== 'organization') return { plan };
    const organisationId = identity.account_id;
    const connection = await organisationConnection(organisationId);
    if (connection?.userId !== personalProUserId) return { plan };
    // A genuine subscription supplies its own included slot and any purchased capacity.
    if (premium(await subscriptionPlanOfViewer({ userId: personalProUserId }))) return { plan };
    if (!connection.personalPro) return plan === 'free' ? { plan, grantScope: 'org', grantOwner: personalProUserId, pendingGrantConfirmation: true } : { plan };
    const observation = await observeOrganisationAuthority({ userId: personalProUserId, organisationId });
    const current = await organisationConnection(organisationId);
    if (!current?.personalPro || current.userId !== personalProUserId || current.since !== connection.since) return { plan };
    const authority = observation.authority;
    return { plan: authority === 'present' ? 'pro' : authority === 'unknown' ? 'unknown' : plan,
      grantScope: 'org', grantOwner: personalProUserId, authority };
  }

  return {
    source,
    grantUserId: personalProUserId,
    viewerAccess,
    repositoryAccess,
    /** The effective plan for an independently authorized repository encounter. */
    async planOfRepository(repositoryId) { return (await repositoryAccess(repositoryId)).plan; },
    /** The viewer's own plan, for All-repositories premium aggregates. */
    async planOfViewer(actor) { return (await viewerAccess(actor)).plan; },
    describe({ personalPro } = {}) {
      if (personalPro) return 'Your Pro access comes from a diffdevil grant.';
      return source === 'commercial' ? 'Plans come from the Works commercial link.'
        : source === 'local-commercial-fixture' ? 'Plans come from a local stand-in for Works.'
        : source === 'local-fixture' ? 'Plans come from a local fixture.'
        : 'Free is the default. A diffdevil grant can fund eligible repositories.';
    }
  };
}
