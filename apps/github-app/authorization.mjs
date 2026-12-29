// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0

const encoder = new TextEncoder();
const STATE_MS = 10 * 60_000;
const ARTIFACT_MS = 2 * 60_000;
// This bounds how long readers suggest waiting. Only a verified replacement
// or revocation clears a claim, even when the worker that made it disappears.
const REFRESH_RECOVERY_MS = 60_000;
const SESSION_COOKIE_NAME = '__Host-diffdevil-session';
const OAUTH_COOKIE_NAME = '__Host-diffdevil-oauth';
const opaquePattern = /^[A-Za-z0-9_-]{43}$/u;

function refusal(code) { return Object.assign(new Error(code), { code, headers: protectedHeaders() }); }
function expiresAt(now, duration) { return new Date(Date.parse(now()) + duration).toISOString(); }
function validExpiry(value, now) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value && value > now();
}
function opaqueValue() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}
async function digest(value) {
  if (typeof value !== 'string' || !opaquePattern.test(value)) throw refusal('E_AUTH_INVALID_VALUE');
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
/** Protected mutations require a non-GET method from one allow-listed HTTPS origin. */
export function validOrigin(origin, allowedOrigins, method) {
  if (typeof method !== 'string' || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) throw refusal('E_AUTH_METHOD');
  if (typeof origin !== 'string' || !allowedOrigins.has(origin)) throw refusal('E_AUTH_ORIGIN');
}
function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

/** These headers belong on every protected result, including its refusal response. */
export function protectedHeaders() { return { 'Cache-Control': 'private, no-store', 'Vary': 'Cookie', 'Referrer-Policy': 'no-referrer' }; }

/** Route-neutral GitHub-user authorization; the router chooses paths and visible language later. */
export function createAuthorizationService({ store, admission, history, analytics, provider, protector, returnContexts, allowedOrigins, allowedCallbackUrls, sessionLifetimeMs, delegatedAdministration, closeAccount, closureRepositories, now = () => new Date().toISOString() }) {
  if (!store || !admission || !provider || !protector || !returnContexts || !allowedOrigins || !allowedCallbackUrls) throw new TypeError('Authorization adapters and allowlists are required.');
  if (!Number.isSafeInteger(sessionLifetimeMs) || sessionLifetimeMs <= 0 || sessionLifetimeMs % 1000 !== 0
    || !Number.isFinite(new Date(Date.parse(now()) + sessionLifetimeMs).getTime())) throw new TypeError('A selected session lifetime is required.');
  const contexts = new Set(returnContexts);
  const origins = new Set(allowedOrigins);
  const callbacks = new Set(allowedCallbackUrls);
  // HTTPS everywhere; plain HTTP only on a loopback host, which browsers treat as a secure context, so a local qualification run can exercise the real cookie route.
  const secureEnough = url => url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  if (contexts.size === 0 || origins.size === 0 || callbacks.size === 0 || [...origins].some(origin => {
    try { const url = new URL(origin); return url.origin !== origin || !secureEnough(url); } catch { return true; }
  }) || [...callbacks].some(callback => {
    try { const url = new URL(callback); return !secureEnough(url) || url.toString() !== callback || url.search !== '' || url.hash !== ''; } catch { return true; }
  })) throw new TypeError('Authorization requires finite return contexts and HTTPS (or loopback) origins/callbacks.');

  function requireContext(value) {
    if (typeof value !== 'string' || !contexts.has(value) || value.includes('://') || value.startsWith('/')) throw refusal('E_AUTH_RETURN_CONTEXT');
    return value;
  }

  async function currentAuthorization(userId, { service = false, withLease = false } = {}) {
    const waitUntil = Date.now() + 5_000;
    let waitMs = 50;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (service && await store.serviceDisconnected(userId)) throw refusal('E_SERVICE_DISCONNECTED');
      const row = await store.authorization(userId);
      if (!row || row.revoked_at || row.expires_at <= now()) throw refusal('E_AUTHORIZATION_UNAVAILABLE');
      if (row.refresh_claim) {
        // Other isolates consume the committed winner. A lost response/worker may
        // have spent the one-use token; never take over by timeout and spend it again.
        if (row.refresh_claim === 'interrupted') throw refusal('E_AUTH_REFRESH_INTERRUPTED');
        const [startedAt, nonce] = row.refresh_claim.split('/');
        const started = nonce ? Date.parse(startedAt) : NaN;
        if (Date.parse(now()) - started >= REFRESH_RECOVERY_MS) throw refusal('E_AUTH_REFRESH_INTERRUPTED');
        if (Date.now() >= waitUntil) {
          // A legacy opaque claim has no age. Give its owner the original wait
          // window, then offer a fresh sign-in rather than an endless data retry.
          throw refusal(Number.isFinite(started) ? 'E_AUTH_REFRESH_PENDING' : 'E_AUTH_REFRESH_INTERRUPTED');
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(waitMs, waitUntil - Date.now())));
        waitMs = Math.min(waitMs * 2, 500);
        attempt--;
        continue;
      }
      let material;
      let refreshClaim = null;
      let expectedProtectedMaterial = row.protected_material;
      try {
        material = await protector.open(row.protected_material);
        if (!material) throw refusal('E_AUTHORIZATION_UNAVAILABLE');
        const result = await provider.verifyUserAuthorization({ userId, material, claimRefresh: async () => {
          refreshClaim = `${now()}/${opaqueValue()}`;
          if (!await store.claimAuthorizationRefresh(userId, row.protected_material, refreshClaim)) throw refusal('E_AUTH_REFRESH_PENDING');
        } });
        // Only an explicit invalid answer retires the grant. Missing answers, exceptions and
        // transient/rate-limit failures withhold this use without manufacturing revocation.
        if (result?.valid === false) {
          await store.revokeAuthorization(userId, { expectedMaterial: row.protected_material, expectedRefreshClaim: refreshClaim });
          refreshClaim = null;
          const latest = await store.authorization(userId);
          if (latest && !latest.revoked_at && (latest.protected_material !== row.protected_material || latest.refresh_claim)) continue;
          throw refusal('E_AUTHORIZATION_UNAVAILABLE');
        }
        if (result?.valid !== true) throw refusal('E_AUTHORIZATION_UNAVAILABLE');
        if (result.material) {
          if (!validExpiry(result.expiresAt, now)) throw refusal('E_AUTHORIZATION_UNAVAILABLE');
          expectedProtectedMaterial = await protector.seal(result.material);
          if (!await store.refreshAuthorization(userId, row.protected_material, expectedProtectedMaterial, result.expiresAt, refreshClaim)) continue;
          material = result.material;
        }
      } catch (error) {
        if (error?.code === 'E_AUTH_REFRESH_PENDING') { attempt--; continue; }
        if (refreshClaim) {
          // An ambiguous write may already have committed, or a fresh sign-in
          // may have won. Only mark the exact outstanding reservation.
          const interrupted = await store.interruptAuthorizationRefresh(userId, row.protected_material, refreshClaim);
          if (!interrupted) continue;
          throw refusal('E_AUTH_REFRESH_INTERRUPTED');
        }
        throw refusal('E_AUTHORIZATION_UNAVAILABLE');
      }
      const current = await store.authorization(userId);
      if (!current || current.revoked_at || current.expires_at <= now()) throw refusal('E_AUTHORIZATION_UNAVAILABLE');
      if (service && await store.serviceDisconnected(userId)) throw refusal('E_SERVICE_DISCONNECTED');
      if (current.protected_material === expectedProtectedMaterial && !current.refresh_claim) return withLease ? { material, protectedMaterial: expectedProtectedMaterial } : material;
    }
    throw refusal('E_AUTHORIZATION_UNAVAILABLE');
  }

  async function checkOrganisation(material, userId, organisationId) {
    let result;
    try { result = await provider.checkOrganisationAdministration({ material, userId, organisationId }); }
    catch { return { authority: 'unknown', display: null }; }
    const present = result?.administer === true;
    return { authority: present ? 'present' : 'absent',
      display: present && typeof result.login === 'string' && /^[A-Za-z0-9-]{1,39}$/u.test(result.login) ? result.login : null };
  }

  async function principal(sessionValue) {
    let hash;
    try { hash = await digest(sessionValue); } catch { throw refusal('E_SESSION_UNAVAILABLE'); }
    const row = await store.session(hash);
    if (!row || row.revoked_at || row.expires_at <= now()) throw refusal('E_SESSION_UNAVAILABLE');
    return { userId: row.user_id, returnContext: row.return_context };
  }

  async function authorizedAdmission(sessionValue, repositoryId, kind) {
    const actor = await principal(sessionValue);
    const material = await currentAuthorization(actor.userId);
    const repository = await store.repositoryIdentity(repositoryId);
    if (!repository) throw refusal('E_ADMISSION_UNAUTHORIZED');
    let access;
    try {
      access = await provider.checkRepositoryAccess({ material, userId: actor.userId, installationId: repository.installation_id, repositoryId, kind });
    } catch { throw refusal('E_ADMISSION_UNAUTHORIZED'); }
    if (access?.installation !== 'active' || access?.repository !== 'available') throw refusal('E_ADMISSION_UNAUTHORIZED');
    if (access.canAdminister === true) return { ...actor, role: 'repository-admin' };
    // Delegated administration (Business) reaches a repository only while the delegate's own current GitHub access to it
    // includes write (push), for reading settings as for changing them: visibility alone is not enough, and a delegate
    // narrowed to read is refused with its own code rather than inheriting the App's authority.
    let delegated = false;
    if (typeof delegatedAdministration === 'function') { try { delegated = await delegatedAdministration({ userId: actor.userId, repositoryId, kind }) === true; } catch { delegated = false; } }
    if (!delegated) throw refusal('E_ADMISSION_UNAUTHORIZED');
    if (access.canWrite !== true) throw refusal('E_ADMISSION_WRITE_REQUIRED');
    return { ...actor, role: 'delegated-admin' };
  }

  async function admissionCall(call) {
    try { return await call(); }
    catch (error) { throw refusal(typeof error?.code === 'string' && error.code.startsWith('E_ADMISSION_') ? error.code : 'E_ADMISSION_UNAVAILABLE'); }
  }

  return {
    async analyticalQuery({ session, query }) {
      if (!analytics) throw refusal('E_APP_DATA_UNAVAILABLE');
      const actor = await principal(session);
      const material = await currentAuthorization(actor.userId);
      if (!Array.isArray(query?.repositoryIds) || query.repositoryIds.some(id => !Number.isSafeInteger(id) || id < 1)) throw refusal('E_APP_DATA_QUERY');
      const identities = new Map();
      if (query.repositoryIdentities !== undefined) {
        if (!Array.isArray(query.repositoryIdentities) || query.repositoryIdentities.length > query.repositoryIds.length) throw refusal('E_APP_DATA_QUERY');
        for (const identity of query.repositoryIdentities) {
          if (!query.repositoryIds.includes(identity?.repositoryId) || identities.has(identity.repositoryId)
            || typeof identity.fullName !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/u.test(identity.fullName)) throw refusal('E_APP_DATA_QUERY');
          identities.set(identity.repositoryId, identity.fullName);
        }
      }
      const authorizedRepositoryIds = [];
      const repositoryIdentities = [];
      for (const repositoryId of new Set(query.repositoryIds)) {
        const repository = await store.repositoryIdentity(repositoryId);
        if (!repository) continue;
        let access;
        try { access = await provider.checkRepositoryAccess({ material, userId: actor.userId, installationId: repository.installation_id, repositoryId, kind: 'read',
          ...(identities.has(repositoryId) ? { fullName: identities.get(repositoryId) } : {}) }); }
        catch { throw refusal('E_APP_DATA_AUTH_UNAVAILABLE'); }
        if (access?.installation === 'active' && access?.repository === 'available' && (access?.canRead === true || access?.canAdminister === true)) {
          authorizedRepositoryIds.push(repositoryId);
          if (typeof access.fullName === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(access.fullName)) repositoryIdentities.push({ repositoryId, fullName: access.fullName });
        }
      }
      const { repositoryIdentities: hints, ...analyticalQuery } = query;
      const body = await analytics.query(analyticalQuery, { ...actor, authorizedRepositoryIds });
      return { body: { ...body, repositoryIdentities }, headers: protectedHeaders() };
    },
    async begin(returnContext) {
      requireContext(returnContext);
      const state = opaqueValue();
      const browserBinding = opaqueValue();
      let authorizationUrl;
      try {
        authorizationUrl = new URL(await provider.authorizationUrl({ state }));
        if (authorizationUrl.origin !== 'https://github.com' || authorizationUrl.pathname !== '/login/oauth/authorize'
          || authorizationUrl.searchParams.getAll('state').length !== 1 || authorizationUrl.searchParams.get('state') !== state
          || !callbacks.has(authorizationUrl.searchParams.get('redirect_uri'))) throw new TypeError('Invalid authorization destination.');
      } catch { throw refusal('E_AUTH_DESTINATION'); }
      await store.createAttempt(await digest(state), await digest(browserBinding), returnContext, expiresAt(now, STATE_MS));
      return { authorizationUrl: authorizationUrl.toString(), state, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(OAUTH_COOKIE_NAME, browserBinding, STATE_MS / 1000) } };
    },

    async complete({ state, code, browserBinding }) {
      if (typeof code !== 'string' || code.length === 0) throw refusal('E_AUTH_CODE');
      let stateHash, browserHash;
      try { [stateHash, browserHash] = await Promise.all([digest(state), digest(browserBinding)]); }
      catch { throw refusal('E_AUTH_STATE'); }
      const returnContext = await store.consumeAttempt(stateHash, browserHash);
      if (!returnContext) throw refusal('E_AUTH_STATE');
      let authorization;
      try {
        const exchanged = await provider.exchangeCode({ code });
        const userId = await provider.userForAuthorization(exchanged?.material);
        if (!Number.isSafeInteger(userId) || userId <= 0 || !validExpiry(exchanged?.expiresAt, now)) throw new TypeError('Invalid provider authorization.');
        authorization = { userId, protectedMaterial: await protector.seal(exchanged.material), expiresAt: exchanged.expiresAt };
      } catch { throw refusal('E_AUTH_PROVIDER'); }
      const artifact = opaqueValue();
      await store.saveAuthorizationWithArtifact(authorization.userId, authorization.protectedMaterial, authorization.expiresAt,
        await digest(artifact), returnContext, expiresAt(now, ARTIFACT_MS));
      return { artifact, returnContext, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(OAUTH_COOKIE_NAME, '', 0) } };
    },

    async exchange({ artifact, returnContext, method, origin, previousSession }) {
      validOrigin(origin, origins, method);
      requireContext(returnContext);
      let previousHash;
      if (previousSession) {
        try { previousHash = await digest(previousSession); } catch { /* An unusable old cookie cannot consume this artifact. */ }
      }
      let artifactHash;
      try { artifactHash = await digest(artifact); } catch { throw refusal('E_AUTH_ARTIFACT'); }
      const userId = await store.artifactUser(artifactHash, returnContext);
      if (!userId) throw refusal('E_AUTH_ARTIFACT');
      await currentAuthorization(userId);
      const session = opaqueValue();
      if (!await store.exchangeArtifact(artifactHash, returnContext, await digest(session), expiresAt(now, sessionLifetimeMs), previousHash)) throw refusal('E_AUTH_ARTIFACT');
      return { userId, returnContext, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(SESSION_COOKIE_NAME, session, sessionLifetimeMs / 1000) } };
    },

    async authenticate(session) {
      const actor = await principal(session);
      await currentAuthorization(actor.userId);
      return actor;
    },

    async rotate({ session, method, origin }) {
      validOrigin(origin, origins, method);
      const actor = await principal(session);
      await currentAuthorization(actor.userId);
      const next = opaqueValue();
      if (!await store.rotateSession(await digest(session), await digest(next), actor.userId, actor.returnContext, expiresAt(now, sessionLifetimeMs))) throw refusal('E_SESSION_UNAVAILABLE');
      return { ...actor, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(SESSION_COOKIE_NAME, next, sessionLifetimeMs / 1000) } };
    },

    async logout({ session, method, origin }) {
      validOrigin(origin, origins, method);
      let sessionHash;
      try { sessionHash = await digest(session); } catch { /* Clearing a malformed cookie still succeeds. */ }
      const row = sessionHash ? await store.session(sessionHash) : undefined;
      // An invalid/expired cookie must not reveal any account's connection standing.
      const userId = row && !row.revoked_at && row.expires_at > now() ? row.user_id : undefined;
      if (sessionHash) await store.revokeSession(sessionHash);
      let serviceConnection = 'unknown';
      if (userId) {
        try { serviceConnection = await store.serviceConnection(userId); } catch { /* Logout committed; standing remains unobserved. */ }
      }
      return { body: { serviceConnection }, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(SESSION_COOKIE_NAME, '', 0) } };
    },

    /**
     * Disconnect this session owner's retained GitHub authorization, independently of commercial
     * funding. The opaque session identifies its owner even when GitHub no longer answers. Because
     * browser access uses the same grant, its sessions and pending artifacts end with the connection.
     */
    async revokeAuthorization({ session, method, origin }) {
      validOrigin(origin, origins, method);
      const actor = await principal(session);
      try { await store.revokeAuthorization(actor.userId, { disconnectService: true, sessionHash: await digest(session) }); }
      catch { throw refusal('E_AUTHORIZATION_REVOKE_UNCONFIRMED'); }
      return { ...actor, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(SESSION_COOKIE_NAME, '', 0) } };
    },

    /** The App's personal closure: prove current update authority for every target before its one local commit. */
    async closeAccount({ session, method, origin }) {
      validOrigin(origin, origins, method);
      if (typeof closeAccount !== 'function' || typeof closureRepositories !== 'function') throw refusal('E_AUTHORIZATION_REVOKE_UNCONFIRMED');
      const actor = await principal(session), repositories = await closureRepositories(actor.userId);
      for (const repository of repositories) {
        // Provider controls require current update authority. Already unreachable/offboarding rows still owe local erasure.
        if (!repository.requiresAuthority) continue;
        const authorized = await authorizedAdmission(session, repository.repositoryId, 'update');
        const current = await admissionCall(() => admission.read(repository.repositoryId, authorized));
        if (current.revision !== repository.revision) throw refusal('E_ADMISSION_STALE');
      }
      await principal(session);
      await closeAccount({ userId: actor.userId, repositories, sessionHash: await digest(session) });
      return { ...actor, headers: { ...protectedHeaders(), 'Set-Cookie': cookie(SESSION_COOKIE_NAME, '', 0) } };
    },

    /** Re-enable service use deliberately, through this signed-in owner's current same-scope grant. */
    async reconnectService({ session, method, origin }) {
      validOrigin(origin, origins, method);
      const actor = await principal(session);
      const verified = await currentAuthorization(actor.userId, { withLease: true });
      try {
        if (!await store.reconnectService(actor.userId, verified.protectedMaterial)) throw refusal('E_SERVICE_RECONNECT_UNCONFIRMED');
      } catch { throw refusal('E_SERVICE_RECONNECT_UNCONFIRMED'); }
      return { ...actor, headers: protectedHeaders() };
    },

    /** Account disclosure fact; it describes local retention, not a live GitHub validity check. */
    async serviceConnection({ session }) {
      const actor = await principal(session);
      return { body: { serviceConnection: await store.serviceConnection(actor.userId) }, headers: protectedHeaders() };
    },

    /**
     * Provider reads for the signed-in experience. The grant material never leaves this
     * service: the operation receives bound read functions and the authenticated actor.
     */
    async read({ session }, operation) {
      const actor = await principal(session);
      const material = await currentAuthorization(actor.userId);
      const reads = {
        profile: () => provider.profile({ material, userId: actor.userId }),
        repository: fullName => typeof provider.repository === 'function' ? provider.repository({ material, userId: actor.userId, fullName }) : Promise.resolve(null),
        installations: () => provider.installations({ material, userId: actor.userId }),
        installationRepositories: installationId => provider.installationRepositories({ material, userId: actor.userId, installationId }),
        organizationRole: organization => provider.organizationRole({ material, userId: actor.userId, organization }),
        organizationAuthority: async organization => typeof provider.organizationAuthority === 'function'
          ? provider.organizationAuthority({ material, userId: actor.userId, organization })
          : { role: await provider.organizationRole({ material, userId: actor.userId, organization }) },
        recentPullRequests: fullName => provider.recentPullRequests({ material, userId: actor.userId, fullName }),
        pullRequest: (fullName, number) => provider.pullRequest({ material, userId: actor.userId, fullName, number }),
        // The numeric account behind a GitHub login, for naming a delegate; null when GitHub knows no such user.
        userByLogin: typeof provider.userByLogin === 'function' ? login => provider.userByLogin({ material, userId: actor.userId, login }) : async () => null
      };
      return operation(reads, actor);
    },

    async readAdmission({ session, repositoryId }) {
      const actor = await authorizedAdmission(session, repositoryId, 'read');
      return { body: await admissionCall(() => admission.read(repositoryId, actor)), headers: protectedHeaders() };
    },

    async inspectAdmission({ session, repositoryId }) {
      const actor = await authorizedAdmission(session, repositoryId, 'read');
      return { body: await admissionCall(() => admission.inspect(repositoryId, actor)), headers: protectedHeaders() };
    },

    async admitRepository({ session, repositoryId, method, origin, basis, writerDeclared }) {
      validOrigin(origin, origins, method);
      const actor = await authorizedAdmission(session, repositoryId, 'update');
      return { body: await admissionCall(() => admission.admit(repositoryId, { basis, writerDeclared, actor, origin: 'dashboard' })), headers: protectedHeaders() };
    },

    /** Current GitHub organisation administration is checked through the viewer's own authorization at every use. */
    async organisationAuthority({ session, organisationId }) {
      const actor = await principal(session);
      if (!Number.isSafeInteger(organisationId) || organisationId <= 0) throw refusal('E_ORGANISATION_UNAVAILABLE');
      return { userId: actor.userId, ...await checkOrganisation(await currentAuthorization(actor.userId), actor.userId, organisationId) };
    },

    /**
     * Re-observe a funder's administration without their session, through the authorization they retain
     * with this product. No retained authorization or provider answer is `unknown`, never `absent`.
     */
    async observeOrganisationAuthority({ userId, organisationId }) {
      if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(organisationId) || organisationId <= 0) throw refusal('E_ORGANISATION_UNAVAILABLE');
      let material;
      try { material = await currentAuthorization(userId, { service: true }); } catch { return { userId, authority: 'unknown', display: null }; }
      return { userId, ...await checkOrganisation(material, userId, organisationId) };
    },

    /** Read-only: a repository administrator previews stored or proposed brief settings; nothing is written. */
    async previewBrief({ session, repositoryId, settings }) {
      const actor = await authorizedAdmission(session, repositoryId, 'read');
      if (typeof admission.previewBrief !== 'function') throw refusal('E_ADMISSION_UNAVAILABLE');
      return { body: await admissionCall(() => admission.previewBrief(repositoryId, actor, settings)), headers: protectedHeaders() };
    },

    async updateAdmission({ session, repositoryId, method, origin, settings }) {
      validOrigin(origin, origins, method);
      const actor = await authorizedAdmission(session, repositoryId, 'update');
      return { body: await admissionCall(() => admission.update(repositoryId, { ...settings, origin: 'dashboard', actor })), headers: protectedHeaders() };
    },

    async readHistory({ session, query }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = { ...await authorizedAdmission(session, query?.repositoryId, 'read'), authorizedRepositoryIds: [query.repositoryId] };
      return { body: await history.query(query, actor), headers: protectedHeaders() };
    },
    async compareHistory({ session, left, right }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = await principal(session);
      const authorizedRepositoryIds = [];
      for (const repositoryId of new Set([left?.repositoryId, right?.repositoryId])) {
        if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) throw refusal('E_ADMISSION_UNAUTHORIZED');
        try { await authorizedAdmission(session, repositoryId, 'read'); authorizedRepositoryIds.push(repositoryId); }
        catch (error) { if (error?.code !== 'E_ADMISSION_UNAUTHORIZED' && error?.code !== 'E_ADMISSION_WRITE_REQUIRED') throw error; }
      }
      return { body: await history.compare(left, right, { ...actor, authorizedRepositoryIds }), headers: protectedHeaders() };
    },
    async historyBaseline({ session, query }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = { ...await authorizedAdmission(session, query?.repositoryId, 'read'), authorizedRepositoryIds: [query.repositoryId] };
      return { body: await history.baseline(query, actor), headers: protectedHeaders() };
    },
    async historyPolicyLab({ session, query, proposal }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = { ...await authorizedAdmission(session, query?.repositoryId, 'read'), authorizedRepositoryIds: [query.repositoryId] };
      return { body: await history.policyLab(query, proposal, actor), headers: protectedHeaders() };
    },
    async exportNumericHistory({ session, repositoryId }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = { ...await authorizedAdmission(session, repositoryId, 'read'), authorizedRepositoryIds: [repositoryId] };
      return { body: await history.exportNumeric(repositoryId, actor), headers: protectedHeaders() };
    },
    async saveHistoryLens({ session, repositoryId, lens, method, origin }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      validOrigin(origin, origins, method);
      const actor = { ...await authorizedAdmission(session, repositoryId, 'update'), authorizedRepositoryIds: [repositoryId] };
      return { body: await history.saveLens(repositoryId, lens, actor), headers: protectedHeaders() };
    },
    async historyLenses({ session, repositoryId }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = { ...await authorizedAdmission(session, repositoryId, 'read'), authorizedRepositoryIds: [repositoryId] };
      return { body: await history.lenses(repositoryId, actor), headers: protectedHeaders() };
    },
    async readHistoryLens({ session, query }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      const actor = { ...await authorizedAdmission(session, query?.repositoryId, 'read'), authorizedRepositoryIds: [query.repositoryId] };
      return { body: await history.lens(query, actor), headers: protectedHeaders() };
    },
    async removeHistoryLens({ session, repositoryId, lensId, method, origin }) {
      if (!history) throw refusal('E_HISTORY_UNAVAILABLE');
      validOrigin(origin, origins, method);
      const actor = { ...await authorizedAdmission(session, repositoryId, 'update'), authorizedRepositoryIds: [repositoryId] };
      await history.removeLens(repositoryId, lensId, actor);
      return { body: { removed: true }, headers: protectedHeaders() };
    }
  };
}
