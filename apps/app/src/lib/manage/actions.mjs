// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * Every Manage mutation, as one same-origin form post to `/manage/do`. Local outcomes redirect with a short
 * message code; Works authorization commits a document before external navigation. Each action goes through the contract that owns its consequence: repository admission through the
 * authorization service (which proves current GitHub administration at every call), funding through the commercial
 * consumer, the funding connection through the authorization service, and the console's own facts (selection, the
 * Free connection, departures, the choice of what stays) through the Manage store after the same admission check.
 * Allowances are enforced here, at the boundary where a selection is made, so a swap is the route when they are full.
 */
import { readBriefSettings, BRIEF_MODES, HISTORY_WINDOWS } from '../../../../shared/pr-brief/settings.mjs';
import { CONTEXT_MODULES } from '../../../../shared/pr-brief/contract.mjs';
import { documentHeaders } from '../routes.mjs';
import { escapeHtml } from '../format.mjs';
import { commercialStatus, loadManage, coordinatesNamespace } from './model.mjs';
import { readAnswers } from '../participation/survey.mjs';
import { participationOf } from '../participation/campaign.mjs';
import { holdsSlot, isRemoved } from './states.mjs';
import { worksDestinations, fmtDay } from './works.mjs';
import { recordAction, resultOfMessage } from './audit.mjs';
import { readLinkedPolicy, POLICY_NAME, publishPolicy, retryPublication, summarizePublication, applyRevision } from './linked-policies.mjs';
import { ROLE_KEYS, LOGIN, WRITE_CEILING, coordinates } from './people.mjs';
import { adoptedConfiguration } from './defaults.mjs';
import { sendJobStep } from '../../../../github-app/history-jobs.mjs';
import { SETUP_ROLES, SETUP_BELONGS } from './setup.mjs';
import { sha256Hex } from '../../../../github-app/commercial-wirt.mjs';
import { assertAdmissionService } from '../../../../github-app/admission.mjs';

/** Plain words for the message codes a redirect carries in `m`. */
export const MESSAGES = Object.freeze({
  selected: { tone: 'ok', text: 'Selected. It holds a slot and isn\'t running yet: review its policy, then enable it.' },
  enabled: { tone: 'ok', text: 'Enabled. Size labels and the check run on its pull requests from now on. History stays a separate choice.' },
  admitted: { tone: 'ok', text: 'Execution consent recorded for the reviewed policy. History is unchanged. This operation did not apply or observe labels, comments or checks on GitHub.' },
  'admission-already-active': { tone: 'err', text: 'Execution is already admitted. No admission was recorded and the existing consent and settings revision are unchanged. Open repository settings to stop execution.' },
  'admission-unconfirmed': { tone: 'warn', text: 'Admission could not be confirmed. Inspect the recorded execution consent and settings revision before trying again; the request may have committed.' },
  'admission-stale': { tone: 'err', text: 'The repository, policy or service changed since inspection. This request did not admit execution. Inspect the current basis and try again.' },
  'admission-version-unavailable': { tone: 'err', text: 'This deployment did not supply its running version. Its operator must deliver the version-metadata binding before reviewed admission is available.' },
  stopped: { tone: 'ok', text: 'Stopped. Nothing runs or collects; its place is free. Consent, retained history and settings stay.' },
  released: { tone: 'ok', text: 'Released. It no longer holds a slot.' },
  swapped: { tone: 'ok', text: 'Swapped. The repository you picked stopped; the incoming one holds the slot as Pending enable.' },
  'history-on': { tone: 'ok', text: 'History is on from now. Past pull requests are not imported by this.' },
  'history-off': { tone: 'ok', text: 'Collection stopped. What exists is kept until you delete it.' },
  'history-deleted': { tone: 'ok', text: 'History deleted. A deletion record stops imports, queued work and restores from bringing it back.' },
  'brief-saved': { tone: 'ok', text: 'Pull-request message settings saved. Open pull requests are evaluated again where the deployment can.' },
  'allowance-full': { tone: 'err', text: 'Every private slot is taken. Swap one in, stop another repository, or add capacity to your plan.' },
  'not-connected': { tone: 'err', text: 'This organisation is not connected to your Free allowance. Connect it first; Free connects one organisation.' },
  'no-plan': { tone: 'err', text: 'No slot funds this organisation, so nothing can run there. Fund it with a slot, or another administrator can connect it on their Free account.' },
  'plan-unknown': { tone: 'err', text: 'The plan funding this namespace could not be established right now, so nothing was changed.' },
  'history-allowance-full': { tone: 'err', text: 'All public history places are in use. Switch another public repository to labels only first.' },
  'writer-undeclared': { tone: 'err', text: 'Confirm that no other writer manages size labels here before enabling.' },
  'not-selected': { tone: 'err', text: 'Select the repository first.' },
  unauthorized: { tone: 'err', text: 'GitHub does not confirm you administer that repository right now.' },
  'write-required': { tone: 'err', text: 'GitHub gives you read access to this repository, not write. Managing diffdevil on a repository needs write access on GitHub, so nothing was changed.' },
  stale: { tone: 'err', text: 'The settings changed since this page loaded. Nothing was written; look again and retry.' },
  unavailable: { tone: 'err', text: 'The repository is not reachable right now (removed, suspended or unknown), so nothing was changed.' },
  invalid: { tone: 'err', text: 'The settings were not valid. Nothing was written.' },
  bound: { tone: 'ok', text: 'Funded. Everyone who can read the organisation gets its plan\'s features. Your GitHub funding connection is kept while you fund it; disconnect it from Account at any time.' },
  'bind-refused': { tone: 'err', text: 'Works\' slot was not bound: GitHub does not confirm you administer that organisation right now, or someone else funds it.' },
  'organisation-already-bound': { tone: 'err', text: 'This organisation is already using another slot. Select a different organisation or review its current binding.' },
  'programme-unconfirmed': { tone: 'warn', text: 'Works could not confirm the current capacity. The binding request did not go through. Try again when Works can answer.' },
  'programme-slot-unavailable': { tone: 'warn', text: 'This capacity no longer supplies a bindable slot. Check its dates and standing in Plan & funding.' },
  unbound: { tone: 'ok', text: 'Released. The organisation has no plan until it is funded again; its repositories stop, history and settings stay.' },
  'not-funded': { tone: 'err', text: 'The plan is not funded right now, so a slot cannot be bound.' },
  reconnected: { tone: 'ok', text: 'Reconnected. diffdevil can confirm your organisation administration again; premium features resume where it is present.' },
  'reconnect-unconfirmed': { tone: 'err', text: 'The reconnect was not confirmed. Look at the connection standing before trying again.' },
  unlinked: { tone: 'ok', text: 'Unlinked. Works-funded benefits ended here at once; the subscription itself is managed at Works.' },
  linked: { tone: 'ok', text: 'Linked to Wolfsblvt Works.' },
  'link-pending': { tone: 'warn', text: 'The link didn\'t finish: Works didn\'t answer after you approved. Nothing was charged. Trying again continues the same link.' },
  'already-linked': { tone: 'warn', text: 'This account is already linked to Works.' },
  'commercial-unavailable': { tone: 'err', text: 'Works is not reachable from this deployment right now, so nothing was changed.' },
  'free-connected': { tone: 'ok', text: 'Connected. The organisation shares your Free allowance; nothing runs there until you select repositories.' },
  'free-disconnected': { tone: 'ok', text: 'Disconnected. The organisation\'s repositories stopped; their history and settings stay with it.' },
  'free-taken': { tone: 'err', text: 'That organisation is already connected on another administrator\'s Free account.' },
  'choice-saved': { tone: 'ok', text: 'Saved. It applies on the effective date; you can change it until then.' },
  'choice-applied': { tone: 'ok', text: 'Applied. The plan had already changed, so your choice is in effect now: below is what it kept and what stopped, with history and settings kept.' },
  'choice-over': { tone: 'err', text: 'That keeps more private repositories than the lower plan allows. Nothing was saved; choose fewer.' },
  'import-queued': { tone: 'ok', text: 'Import queued. It runs behind live pull requests and shows its progress here; labels and checks are not affected.' },
  'import-running': { tone: 'warn', text: 'An import is already in progress for this repository. Its progress is shown below.' },
  'recalculate-queued': { tone: 'ok', text: 'Recalculation queued. Retained observations are re-read under the current policy; nothing on GitHub is rewritten.' },
  'recalculate-running': { tone: 'warn', text: 'A recalculation is already in progress for this repository.' },
  'history-required': { tone: 'err', text: 'Turn on history first: imports and recalculation fill and re-read retained history.' },
  'queue-unavailable': { tone: 'warn', text: 'The job is recorded, but this deployment has no work queue to run it, so it waits.' },
  'job-paused': { tone: 'ok', text: 'Paused. What was collected stays; resuming continues from the same place.' },
  'job-resumed': { tone: 'ok', text: 'Resumed from where it stopped.' },
  'job-unknown': { tone: 'err', text: 'That job is not open any more.' },
  'default-applied': { tone: 'ok', text: 'Default applied as this repository\'s own settings. Later changes to the default don\'t reach it until you apply again.' },
  'default-unchanged': { tone: 'warn', text: 'The default was not applied: it changed since this page loaded. Look at the differences again.' },
  'no-default': { tone: 'err', text: 'This namespace has no default to apply. Set one in Defaults first.' },
  'not-pro-default': { tone: 'err', text: 'Applying a reusable default is Pro. Business repositories follow their linked policy from Policies.' },
  'return-dismissed': { tone: 'ok', text: 'Noted.' },
  'close-linked': { tone: 'err', text: 'Your account is linked to a Works plan. Whether closure may end or unlink the plan is not settled yet, so unlink it at Works first.' },
  'close-incomplete': { tone: 'err', text: 'Account closure could not be confirmed. Reload Account to check its current state before trying again.' },
  'confirm-mismatch': { tone: 'err', text: 'Type your account name exactly to confirm.' },
  'repository-mismatch': { tone: 'err', text: 'Type the repository name exactly to confirm.' },
  'default-saved': { tone: 'ok', text: 'Default saved as a new revision. A repository adopts it from its own settings.' },
  'default-removed': { tone: 'ok', text: 'Default removed. Repositories keep their own policy over the preset.' },
  'not-pro': { tone: 'err', text: 'A reusable default comes with Pro.' },
  'grant-connected': { tone: 'ok', text: 'This organisation is connected to your Pro grant. Choose which repositories to run.' },
  'grant-disconnected': { tone: 'ok', text: 'The organisation is disconnected. Its settings and history are kept.' },
  'grant-disconnected-cleanup-unconfirmed': { tone: 'warn', text: 'The organisation is disconnected. Cleanup of dormant GitHub authorization could not be confirmed.' },
  'not-github-administrator': { tone: 'err', text: 'Only a current GitHub administrator of this namespace can do this. Funding a plan or being named here doesn\'t make someone one.' },
  'not-business': { tone: 'err', text: 'Linked policies, automatic setup and delegated administration come with Business.' },
  'not-coordinator': { tone: 'err', text: 'Only the namespace\'s administrator or an Account administrator they named can do this.' },
  'policy-created': { tone: 'ok', text: 'Policy created as revision 1. Link repositories to it, then publish.' },
  'policy-saved': { tone: 'ok', text: 'Saved as a new revision. Linked repositories take it when you publish.' },
  'policy-removed': { tone: 'ok', text: 'Policy removed. Its repositories keep their current settings as plain repository settings.' },
  'policy-name-taken': { tone: 'err', text: 'This namespace already has a policy with that name. Nothing was created.' },
  'policy-invalid': { tone: 'err', text: 'The policy did not read as a valid policy document. Nothing was written.' },
  'policy-unknown': { tone: 'err', text: 'That policy does not exist.' },
  'policy-linked': { tone: 'ok', text: 'Linked. The policy\'s current revision is applied as the repository\'s App settings; its own .diffdevil.yml still wins for what it sets.' },
  'policy-linked-partly': { tone: 'ok', text: 'Linked and applied, partly: the repository file wins for the values it sets.' },
  'policy-link-queued': { tone: 'warn', text: 'Linked. Applying waits behind work on this repository; publish or retry when it has finished.' },
  'policy-link-failed': { tone: 'err', text: 'Linked, but the revision could not be applied; nothing was half-written. Publish again to retry.' },
  'policy-unlinked': { tone: 'ok', text: 'Unlinked. The repository keeps its current settings as plain repository settings; later revisions no longer reach it.' },
  'policy-mismatch': { tone: 'err', text: 'A repository links to a policy of its own namespace.' },
  'policy-published': { tone: 'ok', text: 'Published to every linked repository. Closed pull requests are untouched; history is re-read, not rewritten.' },
  'policy-published-partly': { tone: 'warn', text: 'Published. Some repositories are queued or failed; the result names each one, with Retry.' },
  'policy-published-none': { tone: 'warn', text: 'No repository is linked to this policy, so there was nothing to publish.' },
  'policy-retried': { tone: 'ok', text: 'Retried. The result below is what happened this time.' },
  'setup-saved': { tone: 'ok', text: 'Automatic setup saved as the namespace\'s setting. It keeps applying until a current administrator or Account administrator changes it or turns it off. History and the pull-request message stay separate choices per repository.' },
  'setup-saved-yours': { tone: 'ok', text: 'Automatic setup saved. It acts for you as Account administrator, only while you are one and only where GitHub gives you write. History and the pull-request message stay separate choices per repository.' },
  'setup-off': { tone: 'ok', text: 'Automatic setup is off. Newly granted repositories wait for you.' },
  'delegate-added': { tone: 'ok', text: 'Named. They manage diffdevil only on repositories they can write to on GitHub; where GitHub gives them read access only, they are refused. Funding and invoices are never theirs.' },
  'delegate-removed': { tone: 'ok', text: 'Removed. They no longer manage diffdevil here; what GitHub itself grants them is unchanged.' },
  'delegate-removed-setup': { tone: 'warn', text: 'Removed. They chose this namespace\'s automatic setup, so new repositories now wait until someone chooses it again in Policies.' },
  'delegate-unknown': { tone: 'err', text: 'GitHub knows no user with that login. Nothing was changed.' },
  'delegate-self': { tone: 'err', text: 'You already administer this namespace.' },
  'delegate-no-repositories': { tone: 'err', text: 'A Repository administrator needs at least one repository named.' },
  'survey-saved': { tone: 'ok', text: 'Saved. Finish the survey whenever you like before it closes; completing it is what earns the reward.' },
  'survey-completed': { tone: 'ok', text: 'Thank you. The survey is complete. Only the completion fact is queued for Wolfsblvt Works; your answers stay in diffdevil.' },
  'survey-already-completed': { tone: 'ok', text: 'This survey was already complete. Nothing was sent again.' },
  'survey-incomplete': { tone: 'err', text: 'Answer each question marked “needed to complete”. Your other answers are saved.' },
  'survey-activity-unavailable': { tone: 'warn', text: 'The activity prerequisite cannot be confirmed yet. Your draft is saved; no completion or reward was claimed.' },
  'survey-closed': { tone: 'err', text: 'The survey isn\'t open right now, so nothing was saved.' },
  'survey-not-eligible': { tone: 'err', text: 'This survey is for beta participants with a linked Works account, so nothing was saved.' },
  'survey-unavailable': { tone: 'err', text: 'No survey is running on this deployment.' },
  'survey-deleted': { tone: 'ok', text: 'Your answers are deleted. The completion and any reward it earned stay.' },
  'survey-dismissed': { tone: 'ok', text: 'Okay. The survey stays available from Plan & funding.' },
  'preview-ready': { tone: 'ok', text: 'Works quoted this continuation with your reward. A preview reserves nothing.' },
  'preview-not-quotable': { tone: 'warn', text: 'Works can\'t quote that continuation right now, for example while another payment is being confirmed. Nothing was reserved.' },
  'preview-unavailable': { tone: 'err', text: 'Works can\'t be reached for a price right now. Nothing was reserved.' },
  simulated: { tone: 'ok', text: 'Works stand-in: simulated.' },
  unknown: { tone: 'err', text: 'That action is not available.' }
});

/** What each action is called in the administrative record. */
const ACTION_WORDS = Object.freeze({ select: 'Selected to operate', enable: 'Enabled labels and the check', admit: 'Requested admission for the reviewed policy', stop: 'Stopped operating', release: 'Released the slot', swap: 'Swapped in', 'delete-history': 'Deleted history', brief: 'Saved the pull-request message settings',
  fund: 'Funded with a slot', 'release-slot': 'Released the funding slot', link: 'Started the Wolfsblvt Works link', unlink: 'Unlinked Wolfsblvt Works', reconnect: 'Reconnected the funding connection', disconnect: 'Disconnected the funding connection', 'free-connect': 'Connected as the Free organisation', 'free-disconnect': 'Disconnected the Free organisation', 'plan-choice': 'Saved what stays on the lower plan',
  'grant-connect': 'Connected the Pro grant organisation', 'grant-disconnect': 'Disconnected the Pro grant organisation',
  'default-save': 'Saved the namespace default', 'default-remove': 'Removed the namespace default', 'policy-create': 'Created a policy', 'policy-save': 'Saved a policy revision', 'policy-remove': 'Removed a policy', 'policy-link': 'Linked to a policy', 'policy-unlink': 'Unlinked from its policy', 'policy-publish': 'Published a policy revision', 'policy-retry': 'Retried a publication', 'setup-save': 'Chose automatic setup', 'setup-off': 'Turned automatic setup off', 'delegate-add': 'Named an administrator', 'delegate-remove': 'Removed an administrator' });

const MANAGE_PATH = /^\/manage(?:\/[A-Za-z0-9._\/-]*)?(?:\?[A-Za-z0-9=&%._-]*)?$/u;
function backOf(form, fallback = '/manage') { const value = form.get('back'); return typeof value === 'string' && MANAGE_PATH.test(value) ? value : fallback; }
// The survey invitation can be dismissed from any signed-in page; it returns to that same-origin path.
const APP_PATH = /^\/(?!\/)[A-Za-z0-9._\/-]*(?:\?[A-Za-z0-9=&%._-]*)?$/u;
function appBackOf(form) { const value = form.get('back'); return typeof value === 'string' && APP_PATH.test(value) ? value : '/'; }
export function withMessage(path, code) {
  const url = new URL(path, 'http://manage.invalid');
  url.searchParams.set('m', code);
  return `${url.pathname}${url.search}`;
}
const redirect = (location, headers = {}) => new Response(null, { status: 303, headers: documentHeaders({ location, ...headers }) });
/** End the POST navigation before Works' own authentication redirects; the commercial consumer validates this URL. */
function worksContinuation(begun) {
  const destination = escapeHtml(begun.authorizationUrl);
  const body = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0;url=${destination}"><title>Opening Works · diffdevil App</title><link rel="stylesheet" href="/auth/continue.css"></head><body><main class="continue"><p>Opening Wolfsblvt Works to link your account.</p><a class="btn btn-primary" href="${destination}">Continue to Works</a></main></body></html>`;
  return new Response(body, { status: 200, headers: documentHeaders({ 'content-type': 'text/html; charset=utf-8', ...begun.headers }) });
}
const actionError = (code, status = 400) => Object.assign(new Error(code), { code, status });
const integer = value => { const number = Number(value); return Number.isSafeInteger(number) && number > 0 ? number : undefined; };
const sameOrigin = (request, runtime) => runtime.config.allowedOrigins.includes(request.headers.get('origin'));

/** Which message a refused admission call earns. */
function admissionMessage(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code === 'E_ADMISSION_UNAUTHORIZED' || code === 'E_SESSION_UNAVAILABLE') return 'unauthorized';
  if (code === 'E_ADMISSION_WRITE_REQUIRED') return 'write-required';
  if (code === 'E_ADMISSION_STALE') return 'stale';
  if (code === 'E_ADMISSION_UNCONFIRMED') return 'admission-unconfirmed';
  if (code === 'E_ADMISSION_ALREADY_ACTIVE') return 'admission-already-active';
  if (code === 'E_ADMISSION_VERSION_UNAVAILABLE') return 'admission-version-unavailable';
  if (code === 'E_ADMISSION_POLICY_UNAVAILABLE') return 'unavailable';
  if (code === 'E_ADMISSION_WRITER_UNRESOLVED') return 'writer-undeclared';
  if (['E_ADMISSION_UNAVAILABLE', 'E_ADMISSION_TOMBSTONED', 'E_ADMISSION_UNKNOWN_REPOSITORY'].includes(code)) return 'unavailable';
  return 'invalid';
}

/** The brief settings the Operation form posts: bounded App controls, validated by the shared reader. */
export function briefSettingsFromForm(form) {
  const mode = form.get('mode');
  if (!BRIEF_MODES.includes(mode)) throw actionError('E_BRIEF_MODE');
  const modules = CONTEXT_MODULES.filter(id => form.getAll('modules').includes(id));
  const priority = String(form.get('priority') ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const window = Number(form.get('historyWindowDays'));
  return readBriefSettings({ mode, modules, ...(priority.length ? { priority } : {}), historyWindowDays: HISTORY_WINDOWS.includes(window) ? window : undefined, finalSummary: form.get('finalSummary') === 'on' });
}

export async function handleManageAction(request, { runtime, session, viewer, executionContext }) {
  if (request.method !== 'POST') return redirect('/manage');
  if (!sameOrigin(request, runtime)) return new Response('The request did not come from the App.', { status: 403, headers: documentHeaders({ 'content-type': 'text/plain; charset=utf-8' }) });
  let form;
  try { form = await request.formData(); } catch { return redirect(withMessage('/manage', 'invalid')); }
  const action = String(form.get('action') ?? '');
  const back = backOf(form);
  const cookie = session.session, origin = request.headers.get('origin');
  const mutation = { session: cookie, method: 'POST', origin };
  let fundingTarget = null;
  const sessionHash = await sha256Hex(cookie);
  const repositoryOf = () => {
    const fullName = String(form.get('repository') ?? '');
    const repository = viewer.repositories.find(candidate => candidate.fullName === fullName);
    if (!repository) throw actionError('E_UNKNOWN_REPOSITORY', 404);
    return repository;
  };
  const admission = repositoryId => runtime.auth.readAdmission({ session: cookie, repositoryId }).then(result => result.body);
  const update = (repositoryId, settings) => runtime.auth.updateAdmission({ session: cookie, repositoryId, method: 'POST', origin, settings }).then(result => result.body);
  /**
   * The administrative record: every action that has words is recorded with its outcome, where it happened (the
   * repository, or the namespace), and the acting person. `event` may name the account, place, words and detail;
   * otherwise they follow from the form. Recording never changes the answer.
   */
  const audit = async (code, event = {}) => {
    const words = event.what ?? ACTION_WORDS[action];
    if (!words) return;
    // Funding names another account only when the commercial service established the target and relevant authority.
    // A refusal before that point belongs to the signed-in account, regardless of submitted selectors.
    if (['link', 'unlink', 'reconnect', 'disconnect', 'fund', 'release-slot'].includes(action)) {
      const where = fundingTarget ? fundingTarget.display ?? `organisation ${fundingTarget.id}` : viewer.login;
      event = { ...event, accountId: fundingTarget?.id ?? viewer.userId, repositoryId: null, where };
    }
    const repository = event.repositoryId !== undefined ? null : viewer.repositories.find(candidate => candidate.fullName === String(form.get('repository') ?? ''));
    const repositoryId = event.repositoryId ?? repository?.repositoryId ?? null;
    let accountId = event.accountId ?? null;
    if (accountId === null && repositoryId !== null) { try { accountId = (await runtime.namespaceOf({ repositoryId })) ?? null; } catch { accountId = null; } }
    if (accountId === null) accountId = integer(form.get('namespace')) ?? integer(form.get('organisation')) ?? viewer.userId;
    const qualifier = action === 'operate' ? ({ run: 'Set to run', labels: 'Set to labels only', 'labels-history': 'Set to labels and history', stop: 'Stopped operating' })[String(form.get('mode') ?? '')] : action === 'history' ? (form.get('enabled') === 'on' ? 'Turned history on' : 'Stopped history collection') : action === 'swap' ? `Swapped in instead of ${String(form.get('outgoing') ?? '')}` : null;
    await recordAction(runtime, { viewer, sessionHash, accountId, repositoryId, where: event.where ?? repository?.fullName ?? String(form.get('namespaceLogin') || viewer.login), what: qualifier ?? words, ...(event.result ? { result: event.result, reason: event.reason ?? null } : resultOfMessage(MESSAGES, code)), detail: event.detail ?? null });
  };
  const done = async (code, event, to) => { runtime.cache.clear(); await audit(code, event); return redirect(withMessage(to ?? back, code)); };
  const flushCommercialReport = reportLinkId => {
    if (!reportLinkId || typeof runtime.commercial?.flushReports !== 'function') return;
    // The mutation and its report are already committed. Keep the redirect prompt; a failed delivery remains in the
    // existing outbox for its normal retry/reconciliation path and cannot change the action's answer.
    const delivery = Promise.resolve().then(() => runtime.commercial.flushReports(reportLinkId)).catch(() => undefined);
    if (executionContext?.waitUntil) executionContext.waitUntil(delivery);
    else return delivery;
  };
  const fresh = () => loadManage({ viewer, session, runtime, fresh: true });
  /** The Business namespace a coordination action names, or the refusal code. Coordination belongs to the owner or an Account administrator they named. */
  const coordinated = async accountId => {
    const model = await fresh();
    const namespace = model.namespaces.find(candidate => candidate.accountId === accountId);
    // A namespace this person neither administers on GitHub nor was named for, funded by them or not, is refused as such.
    if (!namespace) return { refusal: Number.isSafeInteger(accountId) ? 'not-coordinator' : 'invalid' };
    if (namespace.plan !== 'Business') return { refusal: 'not-business' };
    if (!coordinatesNamespace(namespace)) return { refusal: 'not-coordinator' };
    return { namespace, model };
  };
  /**
   * The role a person chooses, changes or turns off automatic setup under, established for this action: the namespace's
   * administrator on GitHub (an organisation's administration read from GitHub again; a personal account is its own),
   * otherwise a current Account administrator. Null when neither holds now.
   */
  const setupRole = async namespace => {
    if (namespace.administration?.kind === 'owner' && (namespace.kind !== 'org' || await session.reads.organizationRole(namespace.login).catch(() => 'unknown') === 'admin')) return 'owner';
    return coordinates(await runtime.manage.delegation(namespace.accountId, viewer.userId).catch(() => null)) ? 'account-admin' : null;
  };
  /**
   * Naming or removing people belongs to the namespace's current GitHub administration, read from GitHub again for this
   * action: never to whoever funds the plan, nor to an Account administrator named here.
   */
  const administered = async accountId => {
    const found = await coordinated(accountId);
    if (found.refusal) return found;
    if (found.namespace.administration?.kind !== 'owner') return { refusal: 'not-github-administrator' };
    if (found.namespace.kind === 'org' && await session.reads.organizationRole(found.namespace.login).catch(() => 'unknown') !== 'admin') return { refusal: 'not-github-administrator' };
    return found;
  };
  /** The message code that refuses selecting `repository`, or null when its scope's plan and private allowance allow it. */
  const allowanceRefusal = async repository => {
    const model = await fresh();
    const namespace = model.namespaces.find(candidate => candidate.login === repository.owner);
    if (!namespace) return 'unauthorized';
    if (namespace.funding.kind === 'personal-pro' && namespace.funding.authority !== 'present') return 'plan-unknown';
    const planRefusal = { Unconnected: 'not-connected', Unfunded: 'no-plan', Unknown: 'plan-unknown' }[namespace.plan];
    if (planRefusal) return planRefusal;
    if (!repository.private || holdsSlot(repository)) return null;
    return namespace.capacity.kind !== 'slots' || namespace.capacity.inSlot.length + namespace.capacity.waiting.length < namespace.capacity.of ? null : 'allowance-full';
  };
  const allowanceAllows = async repository => (await allowanceRefusal(repository)) === null;
  const stopRepository = async (repository, { keepSelection = false } = {}) => {
    const current = await admission(repository.repositoryId);
    await update(repository.repositoryId, { revision: current.revision, execution: false });
    if (!keepSelection) await runtime.manage.deselect(repository.repositoryId, sessionHash);
  };
  try {
    switch (action) {
      case 'select': {
        const repository = repositoryOf();
        await admission(repository.repositoryId);
        const refusal = await allowanceRefusal(repository);
        if (refusal) return done(refusal);
        await runtime.manage.select(repository.repositoryId, viewer.userId, sessionHash);
        return done('selected');
      }
      case 'admit': {
        const repository = repositoryOf();
        let expected;
        try { expected = JSON.parse(String(form.get('inspection') ?? '')); } catch { return done('invalid'); }
        assertAdmissionService(expected?.service, runtime.config.admissionService);
        if (!holdsSlot(repository) && !repository.standing?.selected) return done('not-selected');
        const result = await runtime.auth.admitRepository({ ...mutation, repositoryId: repository.repositoryId,
          basis: expected.basis, writerDeclared: form.get('writer') === 'declared' });
        return done('admitted', { what: 'Admitted execution for the reviewed policy', result: 'applied',
          reason: `Settings revision ${result.body.operation.revision}; GitHub effects unobserved`,
          detail: JSON.stringify({ ...result.body.operation, service: runtime.config.admissionService }) }, `${back}?admission=review`);
      }
      case 'enable': {
        const repository = repositoryOf();
        const current = await admission(repository.repositoryId);
        if (!holdsSlot(repository) && !repository.standing?.selected) {
          const refusal = await allowanceRefusal(repository);
          if (refusal) return done(refusal);
          await runtime.manage.select(repository.repositoryId, viewer.userId, sessionHash);
        }
        const declared = form.get('writer') === 'declared';
        if (!declared && !['detected', 'administrator-declared'].includes(current.writer.confidence)) return done('writer-undeclared');
        await update(repository.repositoryId, { revision: current.revision, execution: true, ...(declared ? { writer: { confidence: 'administrator-declared' } } : {}) });
        return done('enabled');
      }
      case 'stop': { await stopRepository(repositoryOf()); return done('stopped'); }
      case 'operate': {
        // The Operation switch of a running repository: Running / Stopped, or Labels + history / Labels only / Stopped.
        const repository = repositoryOf();
        const mode = String(form.get('mode') ?? '');
        if (mode === 'stop') { await stopRepository(repository); return done('stopped'); }
        if (!['run', 'labels', 'labels-history'].includes(mode)) return done('invalid');
        const current = await admission(repository.repositoryId);
        if (current.state !== 'active' || current.execution.reason !== null) {
          if (!holdsSlot(repository) && !repository.standing?.selected) { const refusal = await allowanceRefusal(repository); if (refusal) return done(refusal); await runtime.manage.select(repository.repositoryId, viewer.userId, sessionHash); }
          if (!['detected', 'administrator-declared'].includes(current.writer.confidence)) return done('writer-undeclared');
          await update(repository.repositoryId, { revision: current.revision, execution: true });
        }
        if (mode === 'labels-history' && !current.history.enabled) {
          const model = await fresh();
          const places = model.namespaces.find(candidate => candidate.login === repository.owner)?.capacity.publicHistory;
          if (places?.of !== null && places?.of !== undefined && places.used >= places.of) return done('history-allowance-full');
          const latest = await admission(repository.repositoryId);
          await update(repository.repositoryId, { revision: latest.revision, history: { enabled: true, retentionDays: runtime.config.retentionDays } });
          return done('history-on');
        }
        if (mode === 'labels' && current.history.enabled) { const latest = await admission(repository.repositoryId); await update(repository.repositoryId, { revision: latest.revision, history: { enabled: false, stopCollecting: true } }); return done('history-off'); }
        return done('enabled');
      }
      case 'release': { const repository = repositoryOf(); await admission(repository.repositoryId); await runtime.manage.deselect(repository.repositoryId, sessionHash); return done('released'); }
      case 'swap': {
        const incoming = repositoryOf();
        const outgoing = viewer.repositories.find(candidate => candidate.fullName === String(form.get('outgoing') ?? ''));
        if (!outgoing || outgoing.owner !== incoming.owner && !(await fresh()).namespaces.some(namespace => namespace.capacity.pooled && namespace.capacity.inSlot.some(held => held.repositoryId === outgoing.repositoryId))) throw actionError('E_UNKNOWN_REPOSITORY', 404);
        await admission(incoming.repositoryId);
        const planRefusal = await allowanceRefusal({ ...incoming, private: false });
        if (planRefusal) return done(planRefusal);
        await stopRepository(outgoing);
        await runtime.manage.select(incoming.repositoryId, viewer.userId, sessionHash);
        return done('swapped');
      }
      case 'history': {
        const repository = repositoryOf();
        const enabled = form.get('enabled') === 'on';
        const current = await admission(repository.repositoryId);
        if (enabled && repository.private && !repository.standing?.selected) {
          const refusal = await allowanceRefusal(repository);
          if (refusal) return done(refusal);
        }
        if (enabled && !repository.private) {
          const model = await fresh();
          const namespace = model.namespaces.find(candidate => candidate.login === repository.owner);
          const places = namespace?.capacity.publicHistory;
          if (places?.of !== null && places?.of !== undefined && !repository.standing?.historyEnabled && places.used >= places.of) return done('history-allowance-full');
        }
        if (enabled) await runtime.manage.select(repository.repositoryId, viewer.userId, sessionHash);
        await update(repository.repositoryId, { revision: current.revision, history: enabled ? { enabled: true, retentionDays: runtime.config.retentionDays } : { enabled: false, stopCollecting: true } });
        if (!enabled && !repository.standing?.executionActive) await runtime.manage.deselect(repository.repositoryId, sessionHash);
        return done(enabled ? 'history-on' : 'history-off');
      }
      case 'delete-history': {
        const repository = repositoryOf();
        if (String(form.get('confirm') ?? '') !== repository.name) return done('repository-mismatch');
        await admission(repository.repositoryId);
        const revision = form.get('revision');
        if (revision === null || !/^\d+$/u.test(String(revision))) return done('stale');
        await runtime.appStore.deleteHistory(repository.repositoryId, { revision: Number(revision) });
        return done('history-deleted');
      }
      case 'brief': {
        const repository = repositoryOf();
        const current = await admission(repository.repositoryId);
        let brief;
        try { brief = briefSettingsFromForm(form); } catch { return done('invalid'); }
        const stored = current.configuration.value ?? { repository: {} };
        await update(repository.repositoryId, { revision: current.revision, configuration: { repository: stored.repository ?? {}, brief } });
        return done('brief-saved');
      }
      case 'fund': {
        if (!runtime.commercial) return done('commercial-unavailable');
        const organisationId = integer(form.get('organisation')), slot = String(form.get('slot') ?? '');
        if (!organisationId || !slot) return done('invalid');
        const result = await runtime.commercial.bind({ ...mutation, slot, organisationId });
        fundingTarget = result.organisation ?? null;
        await flushCommercialReport(result.reportLinkId);
        return done(result.body.ok ? 'bound' : result.body.code === 'organisation-already-bound' ? 'organisation-already-bound' : 'bind-refused');
      }
      case 'release-slot': {
        if (!runtime.commercial) return done('commercial-unavailable');
        const organisationId = integer(form.get('organisation'));
        if (!organisationId) return done('invalid');
        const result = await runtime.commercial.unbind({ ...mutation, organisationId });
        // The idempotent no-binding answer changes nothing and must not invent an applied release record.
        if (!result.changed) { runtime.cache.clear(); return redirect(withMessage(back, 'unbound')); }
        fundingTarget = result.organisation ?? null;
        await flushCommercialReport(result.reportLinkId);
        return done('unbound');
      }
      case 'link': {
        if (!runtime.commercial) return done('commercial-unavailable');
        const begun = await runtime.commercial.beginLink(mutation);
        if (begun.outcome === 'authorize') {
          await runtime.manage.recordDeparture(viewer.userId, { purpose: 'link', fromPath: back, sessionHash,
            snapshot: begun.attemptStateHash ? { attemptStateHash: begun.attemptStateHash } : null });
          runtime.cache.clear();
          return worksContinuation(begun);
        }
        return done(begun.outcome === 'linked' ? 'linked' : 'link-pending');
      }
      case 'unlink': {
        if (!runtime.commercial) return done('commercial-unavailable');
        await runtime.commercial.unlink(mutation);
        return done('unlinked');
      }
      case 'reconnect': {
        if (!runtime.commercial?.reconnectFundingAuthorization) {
          if (!(await fresh()).grantConnection) return done('commercial-unavailable');
          await runtime.auth.reconnectService(mutation);
          return done('reconnected');
        }
        const result = await runtime.commercial.reconnectFundingAuthorization(mutation);
        await flushCommercialReport(result.reportLinkId);
        return done(result.body.ok ? 'reconnected' : 'reconnect-unconfirmed');
      }
      case 'disconnect': {
        if (!runtime.commercial?.revokeFundingAuthorization) {
          if (!(await fresh()).grantConnection) return done('commercial-unavailable');
          const revoked = await runtime.auth.revokeAuthorization(mutation);
          runtime.cache.clear();
          return redirect('/sign-in?reason=E_FUNDING_DISCONNECTED', revoked.headers);
        }
        // Disconnecting removes the retained GitHub grant, which also ends this browser's session; sign-in explains why.
        const result = await runtime.commercial.revokeFundingAuthorization(mutation);
        await flushCommercialReport(result.reportLinkId);
        runtime.cache.clear();
        return redirect(`/sign-in?reason=E_FUNDING_DISCONNECTED${result.body.authorityReconciliation === 'required' ? '&reconcile=required' : ''}`, result.headers);
      }
      case 'dismiss-return': { await runtime.manage.clearDeparture(viewer.userId, sessionHash); return done('return-dismissed'); }
      case 'grant-connect': {
        const organisationId = integer(form.get('organisation'));
        const model = await fresh();
        const namespace = model.namespaces.find(candidate => candidate.accountId === organisationId && candidate.kind === 'org');
        if (!model.personalPro || !(namespace?.funding.kind === 'unfunded' || namespace?.funding.kind === 'free-awaiting-pro' && namespace.funding.owned)) return done('not-funded');
        const previousOrganisationId = model.includedConnection?.organisationId ?? null;
        if ((integer(form.get('previousOrganisation')) ?? null) !== previousOrganisationId) return done('stale');
        if (model.serviceConnection === 'disconnected') return done('reconnect-unconfirmed');
        const observed = await runtime.auth.organisationAuthority({ session: cookie, organisationId });
        if (observed.userId !== viewer.userId || observed.authority !== 'present') return done('not-github-administrator');
        if (!(await runtime.entitlement.viewerAccess(session.actor)).personalPro) return done('not-funded');
        if (!await runtime.manage.connectFree(viewer.userId, organisationId, sessionHash, { personalPro: true, previousOrganisationId })) {
          return done((await runtime.manage.freeConnection(viewer.userId))?.organisationId === (previousOrganisationId ?? undefined) ? 'free-taken' : 'stale');
        }
        return done('grant-connected');
      }
      case 'grant-disconnect': {
        const model = await fresh();
        const organisationId = integer(form.get('organisation')) ?? model.includedConnection?.organisationId;
        if (!organisationId || runtime.entitlement.grantUserId === null) return done('not-funded');
        if (organisationId !== model.includedConnection?.organisationId) {
          const namespace = model.namespaces.find(candidate => candidate.accountId === organisationId && ['personal-pro', 'free-awaiting-pro'].includes(candidate.funding.kind));
          if (!namespace) return done('not-funded');
          const observed = await runtime.auth.organisationAuthority({ session: cookie, organisationId });
          if (observed.userId !== viewer.userId || observed.authority !== 'present') return done('not-github-administrator');
        }
        const connection = await runtime.manage.freeConnectionOf(organisationId);
        const disconnected = await runtime.manage.disconnectGrantOrganisation({ organisationId, grantUserId: runtime.entitlement.grantUserId, actorId: viewer.userId, sessionHash });
        if (!disconnected) return done('not-funded');
        if (connection?.personalPro) {
          try { await runtime.maintainGrantAuthorization(runtime.entitlement.grantUserId); }
          catch { return done('grant-disconnected-cleanup-unconfirmed', { result: 'applied', reason: 'Connection released; dormant authorization cleanup unconfirmed' }); }
        }
        return done('grant-disconnected');
      }
      case 'free-connect': {
        const organisationId = integer(form.get('organisation'));
        const model = await fresh();
        const namespace = model.namespaces.find(candidate => candidate.accountId === organisationId && candidate.kind === 'org');
        if (!namespace || model.viewerPlan !== 'Free') return done('invalid');
        // The organisation it replaces stops running; its history and settings stay, and its selections wait for a connection.
        if (model.freeConnected && model.freeConnected.accountId !== organisationId) for (const repository of model.freeConnected.repositories) if (repository.standing?.executionActive) await stopRepository(repository, { keepSelection: true });
        if (!await runtime.manage.connectFree(viewer.userId, organisationId, sessionHash)) return done('free-taken');
        return done('free-connected');
      }
      case 'free-disconnect': {
        const model = await fresh();
        if (model.personalPro) return done('invalid');
        if (model.freeConnected) for (const repository of model.freeConnected.repositories) if (repository.standing?.executionActive) await stopRepository(repository, { keepSelection: true });
        await runtime.manage.disconnectFree(viewer.userId, sessionHash);
        return done('free-disconnected');
      }
      case 'plan-choice': {
        const organisation = integer(form.get('organisation')) ?? null;
        const keep = form.getAll('keep').map(integer).filter(Boolean);
        const target = ['free', 'pro'].includes(String(form.get('target'))) ? String(form.get('target')) : 'free';
        const from = String(form.get('from') ?? '').toLowerCase();
        if (!['pro', 'business'].includes(from)) return done('invalid');
        const model = await fresh();
        // The choice covers the scopes this plan funds: the personal account and the organisations on its slots or Free connection.
        const bound = new Set((model.commercial?.status?.capacity ?? []).map(slot => slot.binding?.organisationId).filter(Boolean));
        const accounts = model.namespaces.filter(namespace => namespace.accountId !== null && (namespace.kind === 'user' || bound.has(namespace.accountId) || ['own-slot', 'paused', 'free-connected'].includes(namespace.funding.kind))).map(namespace => namespace.accountId);
        const kept = model.namespaces.flatMap(namespace => namespace.repositories.filter(repository => keep.includes(repository.repositoryId) && repository.private).map(repository => ({ repository, namespace })));
        const limit = target === 'free' ? runtime.allowances.free.private : runtime.allowances.proOrganisation.private;
        if (limit !== null) {
          if (target === 'free' && kept.filter(({ namespace }) => namespace.kind === 'user' || namespace.accountId === organisation).length > limit) return done('choice-over');
          if (target === 'pro') for (const namespace of model.namespaces.filter(candidate => candidate.kind === 'org')) if (kept.filter(entry => entry.namespace === namespace).length > limit) return done('choice-over');
        }
        await runtime.manage.savePlanChoice(viewer.userId, { organisation, keep: kept.map(({ repository }) => repository.repositoryId), target, from, on: String(form.get('on') ?? '') || null, accounts }, sessionHash);
        // When the reduction has already taken effect, the choice applies now rather than at a date that has passed.
        const applied = runtime.operating ? await runtime.operating.applyDueChoice(viewer.userId) : null;
        return done(applied ? 'choice-applied' : 'choice-saved');
      }
      case 'import': case 'recalculate': {
        const repository = repositoryOf();
        const current = await admission(repository.repositoryId);
        if (!current.history.enabled || current.history.reason !== null) return done('history-required');
        let scopeLimit = null;
        if (action === 'import') {
          const scope = await runtime.importScope(repository.repositoryId);
          if (scope.unknown) return done('plan-unknown');
          scopeLimit = scope.limit;
        }
        const { job, created } = await runtime.jobs.request({ repositoryId: repository.repositoryId, installationId: current.installationId, kind: action, scopeLimit, actorId: viewer.userId });
        if (!created) return done(`${action}-running`);
        return done(await sendJobStep(runtime.queue, job, job.sequence, { now: runtime.now }) === 'sent' ? `${action}-queued` : 'queue-unavailable');
      }
      case 'job-pause': case 'job-resume': {
        const repository = repositoryOf();
        await admission(repository.repositoryId);
        const job = await runtime.jobs.job(String(form.get('job') ?? ''));
        if (!job || job.repositoryId !== repository.repositoryId) return done('job-unknown');
        if (action === 'job-pause') return done(await runtime.jobs.pauseByPerson(job.jobId) ? 'job-paused' : 'job-unknown');
        const resumed = await runtime.jobs.resume(job.jobId);
        if (!resumed) return done('job-unknown');
        return done(await sendJobStep(runtime.queue, resumed, resumed.sequence, { now: runtime.now }) === 'sent' ? 'job-resumed' : 'queue-unavailable');
      }
      case 'default-apply': {
        // Pro adopts the namespace default from the repository's own settings: its sections become this repository's App settings.
        const repository = repositoryOf();
        const current = await admission(repository.repositoryId);
        const model = await fresh();
        const namespace = model.namespaces.find(candidate => candidate.login === repository.owner);
        if (!namespace || namespace.plan !== 'Pro' || namespace.accountId === null) return done('not-pro-default');
        if (model.personalPro && await runtime.entitlement.planOfRepository(repository.repositoryId) !== 'pro') return done('not-pro-default');
        const namespaceDefault = await runtime.manage.namespaceDefault(namespace.accountId);
        if (!namespaceDefault) return done('no-default');
        if (namespaceDefault.revision !== Number(form.get('defaultRevision'))) return done('default-unchanged');
        await update(repository.repositoryId, { revision: current.revision, configuration: adoptedConfiguration(current.configuration.value, namespaceDefault) });
        await runtime.manage.recordAdoption(repository.repositoryId, { accountId: namespace.accountId, revision: namespaceDefault.revision, actorId: viewer.userId });
        return done('default-applied');
      }
      case 'sign-out-everywhere': {
        await runtime.manage.revokeUserSessions(viewer.userId, sessionHash);
        runtime.cache.clear();
        return redirect('/sign-in?reason=E_SIGNED_OUT_EVERYWHERE', { 'Set-Cookie': '__Host-diffdevil-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' });
      }
      case 'close-account': {
        if (String(form.get('confirm') ?? '') !== viewer.login) return done('confirm-mismatch');
        const model = await fresh();
        if (model.commercial?.status?.linked) return done('close-linked');
        // The database supplies the complete personal population, including rows absent from this viewer.
        const revoked = await runtime.auth.closeAccount(mutation);
        runtime.cache.clear();
        return redirect('/sign-in?reason=E_ACCOUNT_CLOSED', revoked.headers);
      }
      case 'default-save': case 'default-remove': {
        const accountId = integer(form.get('namespace'));
        const model = await fresh();
        const namespace = model.namespaces.find(candidate => candidate.accountId === accountId);
        if (!namespace) return done('invalid');
        if (!['Pro', 'Business'].includes(namespace.plan)) return done('not-pro');
        if (action === 'default-remove') { await runtime.manage.removeNamespaceDefault(accountId, sessionHash); return done('default-removed'); }
        const { readNamespaceDefault } = await import('./defaults.mjs');
        let parsed;
        try { parsed = readNamespaceDefault(String(form.get('document') ?? '')); } catch { return done('invalid'); }
        const saved = await runtime.manage.saveNamespaceDefault(accountId, { configuration: parsed.configuration, policyId: parsed.policyId, actorId: viewer.userId, expectedRevision: Number(form.get('revision') ?? 0), sessionHash });
        return done(saved === undefined ? 'stale' : 'default-saved');
      }
      // ── Business: named linked policies, publishing, automatic setup, delegated administration ──
      case 'policy-create': {
        const accountId = integer(form.get('namespace'));
        const { refusal, namespace } = await coordinated(accountId);
        if (refusal) return done(refusal, { accountId, where: String(form.get('namespaceLogin') ?? '') || viewer.login });
        const name = String(form.get('name') ?? '').trim();
        if (!POLICY_NAME.test(name)) return done('invalid', { accountId, where: namespace.login });
        let parsed;
        try { parsed = readLinkedPolicy(String(form.get('document') ?? '')); } catch { return done('policy-invalid', { accountId, where: namespace.login }); }
        const policyId = await runtime.manage.createLinkedPolicy({ accountId, name, configuration: parsed.configuration, enginePolicyId: parsed.policyId, actorId: viewer.userId, sessionHash });
        if (!policyId) return done('policy-name-taken', { accountId, where: namespace.login });
        return done('policy-created', { accountId, where: namespace.login, what: `Created the policy ${name} (revision 1)` }, `/manage/policies?ns=${encodeURIComponent(namespace.login)}&policy=${policyId}`);
      }
      case 'policy-save': case 'policy-remove': case 'policy-publish': {
        const policy = await runtime.manage.linkedPolicy(String(form.get('policy') ?? ''));
        if (!policy) return done('policy-unknown');
        const { refusal, namespace } = await coordinated(policy.accountId);
        if (refusal) return done(refusal, { accountId: policy.accountId, where: viewer.login });
        const place = { accountId: policy.accountId, where: `${namespace.login} · ${policy.name}` };
        const home = `/manage/policies?ns=${encodeURIComponent(namespace.login)}&policy=${policy.policyId}`;
        if (action === 'policy-remove') { await runtime.manage.removeLinkedPolicy(policy.policyId); return done('policy-removed', { ...place, what: `Removed the policy ${policy.name}` }, `/manage/policies?ns=${encodeURIComponent(namespace.login)}`); }
        if (action === 'policy-save') {
          let parsed;
          try { parsed = readLinkedPolicy(String(form.get('document') ?? '')); } catch { return done('policy-invalid', place, home); }
          const name = String(form.get('name') ?? '').trim();
          if (name && !POLICY_NAME.test(name)) return done('invalid', place, home);
          const saved = await runtime.manage.saveLinkedPolicy(policy.policyId, { configuration: parsed.configuration, enginePolicyId: parsed.policyId, actorId: viewer.userId, expectedRevision: Number(form.get('revision') ?? 0), ...(name && name !== policy.name ? { name } : {}) });
          if (saved === undefined) return done(name && name !== policy.name ? 'policy-name-taken' : 'stale', place, home);
          return done('policy-saved', { ...place, what: `Saved ${name || policy.name} as revision ${saved}` }, home);
        }
        const publication = await publishPolicy({ runtime, cookie, origin, viewer, policy });
        const summary = summarizePublication(publication);
        await recordAction(runtime, { viewer, accountId: policy.accountId, where: place.where, what: `Published ${policy.name} revision ${policy.revision}`, result: summary.result, reason: summary.text, detail: { publicationId: publication.publicationId, results: publication.results.map(result => ({ repositoryId: result.repositoryId, state: result.state })) } });
        for (const result of publication.results.filter(result => result.state !== 'applied')) await recordAction(runtime, { viewer, accountId: policy.accountId, repositoryId: result.repositoryId, where: viewer.repositories.find(candidate => candidate.repositoryId === result.repositoryId)?.fullName ?? `repository ${result.repositoryId}`, what: `Publish ${policy.name} revision ${policy.revision}`, result: result.state, reason: result.reason, detail: result.detail });
        runtime.cache.clear();
        return redirect(withMessage(`${home}&publication=${publication.publicationId}`, summary.total === 0 ? 'policy-published-none' : summary.retryable ? 'policy-published-partly' : 'policy-published'));
      }
      case 'policy-retry': {
        const publication = await runtime.manage.publication(String(form.get('publication') ?? ''));
        const policy = publication ? await runtime.manage.linkedPolicy(publication.policyId) : null;
        if (!publication || !policy) return done('policy-unknown');
        const { refusal, namespace } = await coordinated(policy.accountId);
        if (refusal) return done(refusal, { accountId: policy.accountId, where: viewer.login });
        const retried = await retryPublication({ runtime, cookie, origin, publication });
        const summary = summarizePublication(retried);
        await recordAction(runtime, { viewer, accountId: policy.accountId, where: `${namespace.login} · ${policy.name}`, what: `Retried publishing ${policy.name} revision ${publication.revision}`, result: summary.result, reason: summary.text, detail: { publicationId: retried.publicationId, results: retried.results.map(result => ({ repositoryId: result.repositoryId, state: result.state })) } });
        for (const result of retried.results.filter(result => publication.results.some(previous => previous.repositoryId === result.repositoryId && previous.state !== 'applied' && previous.state !== 'partly'))) {
          await recordAction(runtime, { viewer, accountId: policy.accountId, repositoryId: result.repositoryId, where: viewer.repositories.find(candidate => candidate.repositoryId === result.repositoryId)?.fullName ?? `repository ${result.repositoryId}`, what: `Publish ${policy.name} revision ${publication.revision}`, result: result.state, reason: result.reason, detail: { ...result.detail, publicationId: retried.publicationId } });
        }
        runtime.cache.clear();
        return redirect(withMessage(`/manage/policies?ns=${encodeURIComponent(namespace.login)}&policy=${policy.policyId}&publication=${retried.publicationId}`, 'policy-retried'));
      }
      case 'policy-link': case 'policy-unlink': {
        const repository = repositoryOf();
        await admission(repository.repositoryId);
        const accountId = await runtime.namespaceOf({ repositoryId: repository.repositoryId });
        const model = await fresh();
        const namespace = model.namespaces.find(candidate => candidate.accountId === accountId);
        if (!namespace || namespace.plan !== 'Business') return done('not-business');
        if (action === 'policy-unlink') { await runtime.manage.unlinkRepository(repository.repositoryId, sessionHash); return done('policy-unlinked'); }
        const policy = await runtime.manage.linkedPolicy(String(form.get('policy') ?? ''));
        if (!policy) return done('policy-unknown');
        if (policy.accountId !== accountId) return done('policy-mismatch');
        await runtime.manage.linkRepository(repository.repositoryId, policy.policyId, viewer.userId, sessionHash);
        const result = await applyRevision({ runtime, cookie, origin, policy, repositoryId: repository.repositoryId });
        const code = { applied: 'policy-linked', partly: 'policy-linked-partly', queued: 'policy-link-queued', failed: 'policy-link-failed' }[result.state] ?? 'policy-linked';
        return done(code, { what: `Linked to the policy ${policy.name} (revision ${policy.revision})`, result: result.state, reason: result.reason, detail: result.detail });
      }
      case 'setup-save': case 'setup-off': {
        const accountId = integer(form.get('namespace'));
        const { refusal, namespace } = await coordinated(accountId);
        if (refusal) return done(refusal, { accountId, where: viewer.login });
        const place = { accountId, where: namespace.login };
        const home = `/manage/policies?ns=${encodeURIComponent(namespace.login)}#automatic-setup`;
        // Choosing, changing or turning off automatic setup needs authority over the namespace now, not when the page loaded.
        const role = await setupRole(namespace);
        if (!role) return done('not-coordinator', place, home);
        const previous = await runtime.manage.automaticSetup(accountId);
        const before = previous ? `the setting chosen by ${previous.actorLogin ?? `GitHub user ${previous.actorId}`}${SETUP_ROLES[previous.actorRole] ? ` as ${SETUP_ROLES[previous.actorRole]}` : ''} on ${fmtDay(previous.savedAt) ?? 'an unrecorded date'}` : null;
        const off = () => done('setup-off', { ...place, ...(before ? { result: 'applied', reason: `Turned off ${before}. Newly granted repositories wait for a person.` } : {}) }, home);
        if (action === 'setup-off') { await runtime.manage.removeAutomaticSetup(accountId, sessionHash); return off(); }
        const policyId = String(form.get('policy') ?? '') || null;
        const policy = policyId ? await runtime.manage.linkedPolicy(policyId) : null;
        if (policyId && (!policy || policy.accountId !== accountId)) return done('policy-unknown', place, home);
        const enableExecution = form.get('enable') === 'on', writerDeclared = form.get('writer') === 'declared';
        if (enableExecution && !writerDeclared) return done('writer-undeclared', place, home);
        if (!policy && !enableExecution) { await runtime.manage.removeAutomaticSetup(accountId, sessionHash); return off(); }
        await runtime.manage.saveAutomaticSetup(accountId, { policyId: policy?.policyId ?? null, enableExecution, writerDeclared, actorId: viewer.userId, actorLogin: viewer.login, actorRole: role, sessionHash });
        const standing = SETUP_BELONGS[role] === 'namespace'
          ? `It is ${namespace.login}'s setting: it keeps applying after ${viewer.login} leaves or stops administering, until a current administrator or Account administrator changes it or turns it off.`
          : `It acts for ${viewer.login} as Account administrator, on each new repository only while they are one and GitHub gives them write there.`;
        const replaced = before && !(previous.actorId === viewer.userId && previous.actorRole === role) ? ` It replaces ${before}.` : '';
        return done(role === 'owner' ? 'setup-saved' : 'setup-saved-yours', { ...place, what: `Chose automatic setup as ${SETUP_ROLES[role]}: ${[policy ? `link to ${policy.name}` : 'no policy', enableExecution ? 'enable labels and the check' : 'leave disabled'].join(', ')}; history and the pull-request message stay off`, result: 'applied', reason: `${standing}${replaced}` }, home);
      }
      case 'delegate-add': case 'delegate-remove': {
        const accountId = integer(form.get('namespace'));
        const { refusal, namespace } = await administered(accountId);
        if (refusal) return done(refusal, { accountId, where: viewer.login });
        const place = { accountId, where: namespace.login };
        const home = `/manage/people?ns=${encodeURIComponent(namespace.login)}`;
        if (action === 'delegate-remove') {
          const userId = integer(form.get('user'));
          const existing = userId ? await runtime.manage.delegation(accountId, userId) : null;
          if (!existing) return done('invalid', place, home);
          await runtime.manage.revokeDelegation(accountId, userId, sessionHash);
          // Automatic setup they chose as Account administrator stops acting with the delegation; say so where it happened.
          const setup = await runtime.manage.automaticSetup(accountId);
          const setupStops = setup?.actorId === userId && setup.actorRole === 'account-admin';
          return done(setupStops ? 'delegate-removed-setup' : 'delegate-removed', { ...place, what: `Removed ${existing.login} as ${existing.role === 'account-admin' ? 'Account administrator' : 'Repository administrator'}`, ...(setupStops ? { result: 'applied', reason: `Automatic setup was chosen by ${existing.login}; new repositories now wait until someone chooses it again.` } : {}) }, home);
        }
        const login = String(form.get('login') ?? '').trim(), role = String(form.get('role') ?? '');
        if (!LOGIN.test(login) || !ROLE_KEYS.includes(role)) return done('invalid', place, home);
        const repositories = form.getAll('repositories').map(integer).filter(id => id && namespace.repositories.some(repository => repository.repositoryId === id));
        if (role === 'repository-admin' && repositories.length === 0) return done('delegate-no-repositories', place, home);
        const user = await session.reads.userByLogin(login).catch(() => null);
        if (!user) return done('delegate-unknown', place, home);
        if (user.id === viewer.userId) return done('delegate-self', place, home);
        await runtime.manage.grantDelegation({ accountId, userId: user.id, login: user.login, role, repositories: role === 'repository-admin' ? repositories : null, grantedBy: viewer.userId, sessionHash });
        return done('delegate-added', { ...place, what: `Named ${user.login} ${role === 'account-admin' ? 'Account administrator' : `Repository administrator of ${repositories.map(id => namespace.repositories.find(repository => repository.repositoryId === id)?.name ?? id).join(', ')}`}`, result: 'applied', reason: WRITE_CEILING }, home);
      }
      case 'survey-save': case 'survey-complete': {
        const participation = participationOf(runtime, form.get('campaign'));
        if (!participation) return done('survey-unavailable');
        const answers = readAnswers(participation.survey, form);
        const refreshProgramme = action === 'survey-complete' && participation.campaign.survey === 'organisation-v1'
          && participation.campaign.participantUserId === viewer.userId;
        const commercialStanding = await commercialStatus({ session, runtime, fresh: true, refreshProgramme });
        const result = action === 'survey-save' ? await participation.saveDraft({ userId: viewer.userId, sessionHash, commercial: commercialStanding, answers })
          : await participation.complete({ userId: viewer.userId, sessionHash, commercial: commercialStanding, answers });
        // Delivery is tried once right away; an unanswered attempt stays in the outbox for the next visit and maintenance.
        if (result === 'completed') {
          const delivery = participation.flush({ userId: viewer.userId }).catch(() => undefined);
          if (participation.campaign.survey !== 'beta-v1' && executionContext?.waitUntil) executionContext.waitUntil(delivery);
          else await delivery;
        }
        return done({ saved: 'survey-saved', completed: 'survey-completed', 'already-completed': 'survey-already-completed', incomplete: 'survey-incomplete', 'activity-unavailable': 'survey-activity-unavailable', closed: 'survey-closed', 'not-eligible': 'survey-not-eligible' }[result] ?? 'unknown');
      }
      case 'reward-preview': {
        // A preview creates a Wirt quote, so it is made only here, by the person's same-origin POST; rendering Plan & funding never creates one.
        const participation = participationOf(runtime, form.get('campaign'));
        if (!participation) return done('survey-unavailable');
        const cadence = String(form.get('cadence') ?? '');
        if (!['monthly', 'annual'].includes(cadence)) return done('invalid');
        const standing = participation.campaign.survey === 'quote-review-v1' ? await commercialStatus({ session, runtime, fresh: true }) : undefined;
        const result = await participation.requestPreview({ userId: viewer.userId, session: cookie, cadence, commercial: standing });
        runtime.cache.clear();
        if (participation.campaign.survey !== 'beta-v1') return done({ ready: 'preview-ready', 'not-quotable': 'preview-not-quotable', 'not-eligible': 'survey-not-eligible' }[result] ?? 'preview-unavailable');
        return redirect(withMessage(`/manage/plan?preview=${cadence}`, { ready: 'preview-ready', 'not-quotable': 'preview-not-quotable' }[result] ?? 'preview-unavailable'));
      }
      case 'survey-delete': {
        const participation = participationOf(runtime, form.get('campaign'));
        if (!participation) return done('survey-unavailable');
        await participation.deleteAnswers(viewer.userId, sessionHash);
        return done('survey-deleted');
      }
      case 'survey-dismiss': {
        if (!runtime.participation) return done('survey-unavailable');
        await runtime.participation.dismiss(viewer.userId, sessionHash);
        runtime.cache.clear();
        return redirect(withMessage(appBackOf(form), 'survey-dismissed'));
      }
      case 'fixture-simulate': {
        if (runtime.commercialSource !== 'fixture') return done('unknown');
        const outcome = runtime.commercial.simulate(String(form.get('kind') ?? ''));
        runtime.cache.clear();
        return redirect(outcome === 'linked' ? '/manage/plan?works-link=linked' : '/manage/plan');
      }
      default: return done('unknown');
    }
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : '';
    runtime.cache.clear();
    if (code.startsWith('E_COMMERCIAL_') || code === 'E_SERVICE_RECONNECT_UNCONFIRMED') {
      const refused = ({ E_COMMERCIAL_ALREADY_LINKED: 'already-linked', E_COMMERCIAL_LINK_PENDING: 'link-pending',
        E_COMMERCIAL_PROGRAMME_UNCONFIRMED: 'programme-unconfirmed', E_COMMERCIAL_PROGRAMME_SLOT_UNAVAILABLE: 'programme-slot-unavailable',
        E_COMMERCIAL_NOT_FUNDED: 'not-funded', E_SERVICE_RECONNECT_UNCONFIRMED: 'reconnect-unconfirmed' })[code] ?? 'commercial-unavailable';
      // Even a retained pending link is an unfinished request, not an applied action. Keep only fixed product copy;
      // commercial exceptions can contain authorization destinations or provider payloads.
      return done(refused, { result: 'failed', reason: MESSAGES[refused].text });
    }
    if (code === 'E_UNKNOWN_REPOSITORY') return new Response('Not in your repositories.', { status: 404, headers: documentHeaders({ 'content-type': 'text/plain; charset=utf-8' }) });
    const refused = action === 'close-account' ? 'close-incomplete' : action === 'admit' && code === 'E_ADMISSION_STALE' ? 'admission-stale' : admissionMessage(error);
    // A refused request is kept as it happened: who asked for what, and why it did not happen.
    await audit(refused, { what: action === 'admit' ? 'Requested admission for the reviewed policy' : undefined,
      result: code === 'E_ADMISSION_UNCONFIRMED' ? 'requested' : 'failed', reason: `${MESSAGES[refused]?.text ?? refused}${code ? ` (${code})` : ''}` });
    return redirect(withMessage(back, refused));
  }
}

/**
 * Leaving for Works: record what the person was doing (purpose, where from, the applied order) so the return can say
 * what it waits for, then send them to the Works destination in the diffdevil frame. A GET, because the exits are links.
 */
export async function handleDeparture(request, { runtime, session, viewer }) {
  const url = new URL(request.url);
  const destinations = worksDestinations(runtime.config.worksOrigin);
  const to = url.searchParams.get('to') ?? '';
  const destination = runtime.commercialSource === 'fixture' ? `${runtime.config.origin}/manage/works-stand-in?dest=${encodeURIComponent(to)}` : destinations[to];
  if (!destination) return redirect(withMessage('/manage/plan', 'commercial-unavailable'));
  const purpose = ['change-plan', 'renewal', 'pay', 'add-slot', 'browse'].includes(url.searchParams.get('purpose')) ? url.searchParams.get('purpose') : 'browse';
  const from = url.searchParams.get('from');
  let snapshot = null;
  try { const status = runtime.commercial ? (await runtime.commercial.status({ session: session.session })).body : null; snapshot = status ? { order: status.order ?? null, capacity: (status.capacity ?? []).length, standing: status.commercial?.standing ?? null, tier: status.commercial?.tier ?? null, plan: status.plan } : null; } catch { snapshot = null; }
  await runtime.manage.recordDeparture(viewer.userId, { purpose, fromPath: typeof from === 'string' && MANAGE_PATH.test(from) ? from : null, snapshot, sessionHash: await sha256Hex(session.session) });
  runtime.cache.clear();
  return redirect(destination);
}
