// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * Who is looking, and at what. GitHub sign-in identifies the person; installation enumeration
 * and fresh explicit user-grant reads identify repositories; D1 says which of them the App actually
 * operates and retains history for; the entitlement reader says which plan funds each
 * namespace. The four are joined per request so a lost access, a withdrawn consent or an
 * ended subscription changes the page, not only the navigation.
 */
import { planLabel } from './entitlement.mjs';

const TTL_MS = 60_000;
const TITLE_SCOPE_LIMIT = 25;
const ROLE_ERRORS = new Set(['E_GITHUB_RATE_LIMIT', 'E_PROVIDER_NOT_FOUND', 'E_PROVIDER_UNAUTHORIZED', 'E_PROVIDER_REQUEST', 'E_PROVIDER_RESPONSE']);

/** A per-isolate, per-user TTL cache of completed transient context; actions can clear it. */
export function createContextCache(now = () => Date.now()) {
  const entries = new Map();
  return {
    async get(key, load, ttl = TTL_MS) {
      const hit = entries.get(key);
      if (hit && hit.until > now()) return hit.value;
      // Pending provider/D1 work belongs to the request that started it. In particular,
      // leaving the progressive shell must not make Manage await an abandoned request.
      // Only completed values cross requests; the marker prevents an older read from
      // repopulating the cache after a newer miss or an action's clear().
      const entry = {};
      entries.set(key, entry);
      try {
        const value = await load();
        if (entries.get(key) === entry) entries.set(key, { value, until: now() + ttl });
        if (entries.size > 2000) for (const [stale, candidate] of entries) { if (candidate.until <= now()) entries.delete(stale); }
        return value;
      } catch (error) {
        if (entries.get(key) === entry) entries.delete(key);
        throw error;
      }
    },
    clear() { entries.clear(); }
  };
}

/**
 * Resolve the viewer: profile, namespaces (yours / shared with you) with their server-selected
 * plans, and repositories with their App standing. Repositories GitHub grants but the App has
 * never recorded appear as `not-recorded`; they are visible, not counted.
 */
export async function resolveViewer({ reads, actor, store, entitlement, cache, explicitRepositories = [], excludeRepositories = [], withholdUnconfirmedExplicit = false }) {
  const userId = actor.userId;
  const explicitNames = [...new Set(explicitRepositories)];
  const inventory = cache.get(`installations:${userId}`, () => reads.installations()).then(installations => Promise.all(
    installations.map(async installation => {
      const repositories = await cache.get(`repositories:${userId}:${installation.id}`, () => reads.installationRepositories(installation.id));
      return repositories.map(repository => ({ ...repository, accountType: installation.account?.type ?? 'User' }));
    })
  ));
  const [profile, listed, currentRepositories] = await Promise.all([
    cache.get(`profile:${userId}`, () => reads.profile()),
    inventory,
    // Explicit destinations re-authorise even a cached/listed identity. This read need not wait for discovery.
    Promise.all(explicitNames.map(async fullName => {
      try { return await reads.repository(fullName); }
      catch (error) {
        // A later Files read can return the rendered unavailable view with the independent
        // inventory. It must never fall back to the old listing for this repository.
        if (withholdUnconfirmedExplicit) return null;
        throw error;
      }
    }))
  ]);
  const excluded = new Set(excludeRepositories.map(name => name.toLowerCase()));
  let granted = listed.flat().filter(repository => !excluded.has(repository.fullName.toLowerCase()));
  const discovered = new Set(granted.map(repository => repository.repositoryId));
  // A refused explicit read removes even a previously listed name from this request's viewer.
  for (const [index, fullName] of explicitNames.entries()) {
    granted = granted.filter(repository => repository.fullName.toLowerCase() !== fullName.toLowerCase());
    const current = currentRepositories[index];
    if (!current) continue;
    const explicitOnly = !discovered.has(current.repositoryId);
    granted = granted.filter(repository => repository.repositoryId !== current.repositoryId);
    granted.push({ ...current, explicitOnly });
  }
  const standings = await store.repositoryStandings(granted.map(repository => repository.repositoryId));
  const repositories = granted.map(repository => {
    const standing = standings.get(repository.repositoryId);
    return { ...repository, standing, status: standing?.status ?? 'not-recorded' };
  }).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const owners = [...new Set(repositories.map(repository => repository.owner))];
  const roles = new Map(await Promise.all(owners.map(async owner => {
    const kind = repositories.find(repository => repository.owner === owner)?.accountType === 'Organization' ? 'org' : 'user';
    if (kind === 'user') return [owner, { role: owner === profile.login ? 'self' : 'other' }];
    let observation;
    try {
      observation = await cache.get(`role:${userId}:${owner}`, () => typeof reads.organizationAuthority === 'function'
        ? reads.organizationAuthority(owner) : reads.organizationRole(owner).then(role => ({ role })));
    } catch (error) {
      // Failed reads are not cached: an ordinary refresh can retry. Only fixed codes and HTTP
      // status are display evidence, never bodies, exception messages, credentials or siblings.
      observation = { role: 'unknown', authorityIssue: {
        code: ROLE_ERRORS.has(error?.code) ? error.code : 'E_PROVIDER_UNAVAILABLE',
        status: Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : null
      } };
    }
    return [owner, observation];
  })));
  // A namespace's plan is read through one of its repositories; the viewer's own plan through their account.
  const access = await entitlement.viewerAccess({ userId });
  const namespaces = await Promise.all(owners.map(async owner => {
    const { role, membership, authorityIssue } = roles.get(owner);
    const kind = role === 'self' || role === 'other' ? 'user' : 'org';
    const members = repositories.filter(repository => repository.owner === owner);
    const recorded = members.find(repository => Number.isSafeInteger(repository.standing?.accountId));
    const repositoryAccess = await entitlement.repositoryAccess((recorded ?? members[0]).repositoryId);
    const { plan, grantScope, grantOwner, authority, pendingGrantConfirmation } = repositoryAccess;
    return { login: owner, kind, yours: role === 'self' || role === 'admin', role, ...(membership !== undefined ? { membership } : {}),
      ...(authorityIssue ? { authorityIssue } : {}), ...(grantScope === 'org' ? { grantAuthority: authority, pendingGrantConfirmation, ownsGrantConnection: grantOwner === userId } : {}),
      plan: planLabel(plan), planStanding: plan, repositories: members };
  }));
  namespaces.sort((a, b) => Number(b.yours) - Number(a.yours) || (a.login === profile.login ? -1 : b.login === profile.login ? 1 : a.login.localeCompare(b.login)));
  return { userId, login: profile.login, avatarUrl: profile.avatarUrl, plan: planLabel(access.plan), planStanding: access.plan,
    subscriptionPlanStanding: access.subscriptionPlan, personalPro: access.personalPro, namespaces, repositories,
    entitlementSource: entitlement.source, entitlementNote: entitlement.describe(access) };
}

/** The repositories a scope selector names, inside the viewer's authorised set. An unknown selector is empty, not everything. */
export function scopeRepositories(viewer, scope) {
  if (scope.kind === 'all') return viewer.repositories;
  if (scope.kind === 'namespace') return viewer.repositories.filter(repository => repository.owner.toLowerCase() === scope.namespace.toLowerCase());
  return viewer.repositories.filter(repository => repository.fullName.toLowerCase() === scope.repository.toLowerCase());
}

/**
 * Display titles and GitHub links for the scoped repositories, transiently from the signed-in
 * person's own read of the 100 most recently updated pull requests per repository. Titles are
 * never retained; populations and lifecycle come from the retained store, never from here. A
 * scope too wide for live reads or a provider refusal simply leaves rows untitled.
 */
export async function loadTitles({ reads, repositories, cache, userId }) {
  const byRepository = new Map();
  if (repositories.length === 0 || repositories.length > TITLE_SCOPE_LIMIT) return { standing: repositories.length ? 'unavailable' : 'available', reason: repositories.length ? `display titles cover scopes of up to ${TITLE_SCOPE_LIMIT} repositories; this scope has ${repositories.length}` : undefined, byRepository };
  try {
    await Promise.all(repositories.map(async repository => {
      const listing = await cache.get(`pulls:${userId}:${repository.repositoryId}`, () => reads.recentPullRequests(repository.fullName));
      byRepository.set(repository.repositoryId, new Map(listing.pullRequests.map(pull => [pull.number, { title: pull.title, url: pull.url, headSha: pull.headSha, state: pull.state }])));
    }));
    return { standing: 'available', byRepository, source: 'github-recent-pull-requests' };
  } catch (error) {
    const reason = error?.code === 'E_GITHUB_RATE_LIMIT' ? 'GitHub rate limit reached; titles return when it resets' : 'GitHub did not answer the pull-request read';
    return { standing: 'unavailable', reason, byRepository };
  }
}
