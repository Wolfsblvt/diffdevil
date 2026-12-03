// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * The product half of a participation reward campaign: who is invited and when, the survey response and its privacy,
 * and the durable outbound completion fact. Wirt owns the reward; this service never decides one. A completion is
 * delivered through the commercial consumer's signed route and retried until Wirt answers definitely; an answer is
 * recorded as Wirt gave it, and the reward the customer sees always comes from Wirt's facts.
 */
import { windowOf } from './campaign.mjs';
import { missingForCompletion, surveyOf } from './survey.mjs';
import { quoteRealDeadline, readCommercialClock, readProjectionBetaGrants, readProjectionCommercialTimeZone, sha256Hex } from '../../../../github-app/commercial-wirt.mjs';
import { accessContains, operationDate } from './calendar.mjs';
import { activityReadiness, audienceAllows, organisationProgramme } from './activity.mjs';

const DAY = 86_400_000;
// The same bounded backoff as Wirt reports, but a completion is never abandoned: after the last step it keeps that pace.
const BACKOFF_SECONDS = [60, 300, 900, 3600, 14400];
// Wirt's stated answers for this event, plus `reconciled`: its current facts already hold the campaign's reward.
const ACCEPTED = new Set(['accepted', 'replayed', 'reconciled']);
const RETRY = new Set(['unavailable', 'unknown', 'unreadable', 'link-required']);

/** Actual access: ordinary local dates or producer-derived real bounds in advanced TEST. Promises are not access. */
export function betaAccessWindows(status) {
  if (!status?.linked || status.reconciling || status.commercial?.tier !== 'pro') return null;
  if (!Array.isArray(status.betaGrants) || (!status.commercialClock && !operationDate('2000-01-01T00:00:00Z', status.betaTimeZone))) return null;
  return status.betaGrants.flatMap(grant => grant.access_windows).map(window => ({ from: window.started_on, until: window.until,
    ...(status.commercialClock ? { realFrom: window.real_started_at, realUntil: window.real_until } : {}) }));
}

/**
 * Whether this account takes part: linked to Works with a Pro relationship (the beta grant, a paid Pro subscription or
 * one that has ended). Business is not part of this reward. A held or unreadable status is `unknown`, never `no`.
 */
export function eligibilityOf(commercial, campaign) {
  if (!commercial || commercial.standing !== 'available' || !commercial.status) return 'unknown';
  const status = commercial.status;
  if (!status.linked) return 'not-linked';
  if (status.reconciling) return 'unknown';
  if (campaign?.survey === 'organisation-v1' && organisationProgramme(campaign, status)) return 'participant';
  if (!status.commercial) return 'unknown';
  return status.commercial.tier === 'pro' ? 'participant' : 'not-pro';
}

/** Wirt's reward for this campaign from the facts it sent, or null. Wirt issues once per campaign key, across versions. */
export function rewardFor(campaign, rewards) {
  const matching = (rewards ?? []).filter(reward => reward?.campaign?.key === campaign.key);
  return matching.find(reward => reward.available !== false) ?? matching[0] ?? null;
}

export function createParticipation({ store, commercial, campaign, now = () => new Date().toISOString(), delivery = createParticipationDelivery({ store, commercial, now }) }) {
  const survey = surveyOf(campaign.survey);
  const later = seconds => new Date(Date.parse(now()) + seconds * 1000).toISOString();

  /** Meaningful use: Pro for at least the configured delay, and a managed-operation outcome observed during beta access. */
  function usedEnough({ access, observed, timeZone }) {
    if (access?.some(window => window.realFrom !== undefined)) {
      // Skipped whole windows supplied no elapsed access; future starts cannot satisfy the real delay.
      const starts = access.filter(window => Date.parse(window.realFrom) < Date.parse(window.realUntil)).map(window => Date.parse(window.realFrom));
      return starts.length > 0 && Date.parse(now()) - Math.min(...starts) >= campaign.inviteAfterDays * DAY && observed;
    }
    const first = access?.map(window => window.from).sort()[0];
    // This is an invitation delay in calendar days after actual access began, not an entitlement duration.
    return first && (Date.parse(operationDate(now(), timeZone)) - Date.parse(first)) / DAY >= campaign.inviteAfterDays && observed;
  }

  /** The invitation's restraint: shown once until dismissed, then once more after the reminder delay, then never. */
  function promptStage(prompt) {
    if (!prompt) return 'invite';
    if (!prompt.dismissedAt) return 'invite';
    if (!prompt.remindedAt) return Date.parse(now()) - Date.parse(prompt.dismissedAt) >= campaign.reminderAfterDays * DAY ? 'remind' : null;
    return prompt.reminderDismissedAt ? null : 'remind';
  }

  return {
    campaign,
    survey,

    /** Everything the survey page, the invitation and Plan & funding need for one account. */
    async view({ userId, commercial: commercialStanding }) {
      if (!audienceAllows(campaign, userId)) return { eligibility: 'not-invited', canAnswer: false, canSave: false, completed: false };
      const [response, prompt] = await Promise.all([store.response(userId, campaign), store.prompt(userId, campaign)]);
      const delivery = response?.state === 'completed' ? await store.delivery(response.responseId) : null;
      const eligibility = eligibilityOf(commercialStanding, campaign);
      const status = commercialStanding?.status ?? null;
      const projected = status?.linked ? rewardFor(campaign, status.participationRewards) : null;
      const receipt = delivery?.state === 'accepted' && delivery.receipt ? delivery.receipt : null;
      const window = windowOf(campaign, now());
      const completed = response?.state === 'completed';
      // Maintenance records any qualifying outcome before pruning; a page visit does not establish use.
      const access = betaAccessWindows(status);
      const observed = access?.some(window => accessContains(prompt?.useObservedAt, window, status?.betaTimeZone));
      const stage = eligibility === 'participant' && window === 'open' && !completed && usedEnough({ access, observed, timeZone: status?.betaTimeZone }) ? promptStage(prompt) : null;
      const activity = eligibility === 'participant' && window === 'open' && !completed ? await activityReadiness({ campaign, store, userId, status }) : null;
      return { campaign, survey, window, eligibility, proactiveEligibility: access === null ? 'unknown' : access.length ? 'known' : 'not-beta', response, delivery, completed, invitation: stage, prompt,
        ...(campaign.survey === 'organisation-v1' ? { commercialStatus: status } : {}),
        // Wirt's projected facts are the reward; its answer to our own delivery stands in only until a projection carries it.
        reward: projected ?? receipt, rewardSource: projected ? 'projection' : receipt ? 'receipt' : null,
        activity, canSave: eligibility === 'participant' && window === 'open' && !completed,
        canAnswer: eligibility === 'participant' && window === 'open' && !completed && activity?.state === 'ready' };
    },

    /** Preserve use before the operational ledger is pruned, without a visit or a provider request. */
    async preserveUse() {
      for await (const link of store.fundedLinks()) {
        const projection = JSON.parse(link.projection_json);
        const timeZone = readProjectionCommercialTimeZone(projection.benefits);
        const access = betaAccessWindows({ linked: true, reconciling: false, commercial: projection.commercial,
          commercialClock: readCommercialClock(projection), betaGrants: readProjectionBetaGrants(projection.benefits, projection.schema), betaTimeZone: timeZone });
        if (!access) continue;
        const at = await store.qualifyingUse(link.product_account, access, timeZone);
        if (at) await store.recordUse(link.product_account, campaign, at, link.link_id);
      }
    },
    /** Record that the invitation or its reminder was shown. */
    async noteShown(userId, stage, sessionHash) {
      if (stage === 'invite') await store.recordInvitation(userId, campaign, sessionHash);
      if (stage === 'remind') await store.recordReminder(userId, campaign, sessionHash);
    },
    dismiss(userId, sessionHash) { return store.dismiss(userId, campaign, sessionHash); },

    async saveDraft({ userId, commercial: commercialStanding, answers, sessionHash }) {
      if (!audienceAllows(campaign, userId)) return 'not-eligible';
      if (eligibilityOf(commercialStanding, campaign) !== 'participant') return 'not-eligible';
      if (windowOf(campaign, now()) !== 'open') return 'closed';
      return await store.saveDraft(userId, campaign, answers, sessionHash) ? 'saved' : 'already-completed';
    },

    /** Complete the survey: the response and its outbound completion fact commit together. The caller then tries delivery. */
    async complete({ userId, commercial: commercialStanding, answers, sessionHash }) {
      if (!audienceAllows(campaign, userId)) return 'not-eligible';
      if (eligibilityOf(commercialStanding, campaign) !== 'participant') return 'not-eligible';
      if (windowOf(campaign, now()) !== 'open') return 'closed';
      if ((await store.response(userId, campaign))?.state === 'completed') return 'already-completed';
      if (missingForCompletion(survey, answers).length > 0) { await store.saveDraft(userId, campaign, answers, sessionHash); return 'incomplete'; }
      const activity = await activityReadiness({ campaign, store, userId, status: commercialStanding?.status });
      const organisation = campaign.survey === 'organisation-v1';
      const order = commercialStanding?.status?.order;
      const linkId = commercialStanding?.linkId;
      if (activity.state !== 'ready' || (organisation && (!commercialStanding.programmeCurrent || !order || !linkId))) {
        await store.saveDraft(userId, campaign, answers, sessionHash);
        return 'activity-unavailable';
      }
      const prerequisite = organisation ? { order, linkId, slot: activity.slot, organisationId: activity.organisationId } : undefined;
      const { result } = await store.complete(userId, campaign, answers, sessionHash, prerequisite);
      return result;
    },

    deleteAnswers(userId, sessionHash) { return store.deleteAnswers(userId, campaign, sessionHash); },

    /**
     * The person's explicit preview request, from the Origin-checked POST only: Wirt quotes the continuation and the
     * answer is kept until Wirt's known lapse, or the existing real cache limit for an unknown-validity snapshot.
     * A preview reserves nothing. Rendering a page never calls this.
     */
    async requestPreview({ userId, session, cadence, commercial: commercialStanding }) {
      if (!audienceAllows(campaign, userId)) return 'not-eligible';
      // The original reward preview has its own Works authorization. Later contributions grant quote creation
      // only to Contributor price option, while its authenticated form is still open for this account.
      if (campaign.survey !== 'beta-v1') {
        if (campaign.survey !== 'quote-review-v1') return 'not-eligible';
        if (!(await this.view({ userId, commercial: commercialStanding })).canSave) return 'not-eligible';
      }
      const answer = await commercial.rewardQuote({ session, cadence }).catch(() => ({ available: false, reason: 'unavailable' }));
      if (!answer.available) return answer.reason === 'not-quotable' ? 'not-quotable' : 'unavailable';
      const deadline = quoteRealDeadline(answer.quote);
      if (Number.isNaN(deadline)) return 'unavailable';
      if (deadline <= Date.parse(now())) return 'not-quotable';
      const lapses = deadline === Infinity ? later(3600) : new Date(deadline).toISOString();
      await store.savePreview(userId, cadence, answer.quote, lapses, await sha256Hex(session));
      return 'ready';
    },
    /** A preview already requested, read without any Wirt call. */
    preview: (userId, cadence) => store.preview(userId, cadence),

    /** Deliver due completions, for one account right after its completion or for every account from maintenance. */
    flush: options => delivery.flush(options),

    exportAccount: userId => store.exportAccount(userId),
    forgetAccount: userId => store.forgetAccount(userId)
  };
}

/** The existing durable outbox outlives campaign configuration for admitting new responses. */
export function createParticipationDelivery({ store, commercial, now = () => new Date().toISOString() }) {
  async function deliver(row) {
    const originalLinkId = row.survey === 'organisation-v1' ? row.linkId ?? undefined : undefined;
    const outcome = await commercial.deliverParticipation({ userId: row.userId, originalLinkId,
      completion: { campaign: row.campaign, version: row.version, eventId: row.eventId, completionId: row.responseId, completedAt: row.completedAt } })
      .catch(() => ({ kind: 'unknown' }));
    const attempts = row.attempts + 1;
    // The programme row's link identifies the original binding, including after a retry through another link.
    const linkId = originalLinkId === undefined ? outcome.linkId ?? null : null;
    if (ACCEPTED.has(outcome.kind)) {
      const recorded = await store.recordAttempt(row.responseId, { state: 'accepted', outcome: outcome.kind, attempts, status: outcome.status ?? null, linkId, rewardId: outcome.reward?.id || null, receipt: outcome.reward ?? null });
      return recorded ? outcome.kind : 'skipped';
    }
    if (outcome.kind === 'refused') {
      const recorded = await store.recordAttempt(row.responseId, { state: 'refused', outcome: 'refused', attempts, status: outcome.status ?? null, linkId });
      return recorded ? 'refused' : 'skipped';
    }
    const kind = RETRY.has(outcome.kind) ? outcome.kind : 'unknown';
    const delay = BACKOFF_SECONDS[Math.min(attempts, BACKOFF_SECONDS.length) - 1];
    const nextAttemptAt = new Date(Date.parse(now()) + delay * 1000).toISOString();
    const recorded = await store.recordAttempt(row.responseId, { state: 'pending', outcome: kind, attempts, nextAttemptAt, status: outcome.status ?? null, linkId });
    return recorded ? kind : 'skipped';
  }
  return {
    /** Deliver due completions for an account or scheduled maintenance, irrespective of current campaign admission. */
    async flush({ userId } = {}) {
      if (userId !== undefined) await store.wakeLinkWaits(userId).catch(() => undefined);
      const results = [];
      for (const row of await store.dueDeliveries(userId === undefined ? {} : { userId })) results.push(await deliver(row));
      return results;
    }
  };
}
