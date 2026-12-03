// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/** Use the producer's explicit programme provenance and the admission's exact prerequisite key. */
export function organisationProgramme(campaign, status) {
  if (!campaign.programmeKey) return null;
  const matching = status?.fundedComponents?.filter(value => value.funding === 'works-programme' && value.programmeKey === campaign.programmeKey);
  return matching?.length === 1 ? matching[0] : null;
}

/** The existing product facts a later contribution can rely on. Missing facts never become activity. */
export async function activityReadiness({ campaign, store, userId, status }) {
  const ready = context => ({ state: 'ready', reason: null, ...context });
  const waiting = reason => ({ state: 'waiting', reason });
  if (campaign.survey === 'beta-v1') return ready();
  // Campaign admission carries Wirt's canonical journey proof. This response attests the separate contribution,
  // not machine verification of commercial history; no new journey-attestation API or local ledger is selected.
  if (campaign.survey === 'return-v1') return ready();
  if (campaign.survey === 'quote-review-v1') {
    const previews = await Promise.all(['monthly', 'annual'].map(cadence => store.preview(userId, cadence)));
    const preview = previews.find(value => value?.quote?.quoteId);
    // A quote reviewed directly at Works is equally valid contribution material. The App cache is context, not
    // an eligibility authority or a demand to create another quote before giving feedback.
    return ready({ preview: preview ?? null });
  }
  if (campaign.survey === 'organisation-v1') {
    const component = organisationProgramme(campaign, status);
    if (!component) return waiting('Works has not confirmed the programme capacity for this contribution. You can save your draft.');
    if (component.state !== 'active' || !component.funded) return waiting(component.state === 'queued'
      ? 'The programme capacity has yet to start.' : 'The programme capacity is no longer active.');
    if (!component.baseFunded || !['pro', 'business'].includes(status.plan)) {
      return waiting('The programme calendar is running. Works has not confirmed compatible base coverage for binding an organisation.');
    }
    const slot = status.capacity?.find(value => value.slot === component.id && value.funding === 'grant' && !value.componentUnavailable);
    if (!slot) return waiting('Works has not supplied a bindable slot for this programme.');
    if (!slot.binding) return { ...waiting('Active unbound. The funded calendar continues. Bind the organisation you administer from Plan & funding.'), href: '/manage/plan#organisation-capacity' };
    if (slot.binding.authority === 'absent') return { ...waiting('GitHub reports that you do not currently administer the bound organisation. Review the binding in Plan & funding.'), href: '/manage/plan#organisation-capacity' };
    if (slot.binding.authority !== 'present') return { ...waiting('Current GitHub administration could not be confirmed. Check your funding connection in Account and try again.'), href: '/manage/account' };
    if (!Number.isSafeInteger(slot.binding.organisationId) || slot.binding.organisationId <= 0) return waiting('The App could not confirm the bound organisation’s identity.');
    return ready({ slot: slot.slot, organisationId: slot.binding.organisationId, display: slot.binding.display });
  }
  // The structured account records walkthrough/ordinary-use feedback. The short operational recovery ledger is
  // neither a complete activity record nor an eligibility authority; its pruning must not refuse genuine use.
  return ready();
}

/** Account identity is checked on every read and write; fixture names and posted fields have no authority. */
export function audienceAllows(campaign, userId) {
  return campaign.survey === 'beta-v1' || (Number.isSafeInteger(userId) && userId === campaign.participantUserId);
}
