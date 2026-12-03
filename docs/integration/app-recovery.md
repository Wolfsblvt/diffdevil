# Reapply later App obligations

## Meaning

This is the product-owned recovery and checkpoint interface for an isolated App
database. Older-point replay applies later deletion, expiry, history opt-out and
service/Works disconnect facts using the original ISO barrier (version 1) or a
native D1 export cut from a healthy current source (version 2). After loss of the
serving D1, a separately qualified whole current image can supply the complete
current state, including unique payloads created after the older point. The
whole-image consumer prepares that import and holds Works relationships for
current evidence. Actual survivor availability and completeness require operating
qualification.

## Preserve the original point and isolation

Keep the original archive, source, schema/migration ledger, compiled distribution,
configuration, seal and signing interpretation. `apps/github-app/recovery.mjs`
targets the App schema through migration `0016`; verify that compatibility before
use. Newer source does not reinterpret or replace the original point.

The [selected single Wirt target](app-commercial-link.md#wirt-environment-selection)
is part of that interpretation: producer origin, client, callback/receiver,
continuation and signing dependencies must describe the same relationship as the
restored link/grant, applied order and report history. Production and staging
commercial records and acknowledgements are independent. A mirrored Wirt staging
service is a development environment, not proof of an independently recoverable
production point or authority to replay production state there.

Current-answer reconciliation applies to the selected producer for those restored
links. It does not translate them to another environment. Before any deliberate
target change, the delivery owner resolves the actual retained state and its
compatible preservation/disposition under the [staging and production admission
contract](app-staging.md#recovery-and-retained-test-state). An unavailable original
producer is not permission to use staging, resurrect a historical registration or
redirect reports to a different commercial history. Keep the affected restore
isolated and return the actual missing producer/state dependency through its
existing recovery custody. This adds no target registry or new recovery platform.

Run against a separate restored copy, before any HTTP reader, Queue, cron, import
or participation delivery starts. Isolation prohibits inbound serving and unrelated
processing; the explicitly supplied commercial reconciliation can make outbound
Works calls and reports under the operator's actual grant. The entry is an offline
product API, not a public endpoint or an automatic serving interlock. It neither
imports a point nor starts a Worker. A failed or incomplete replay stays isolated.

## History deletion at the database boundary

History deletion commits repository-scoped measurement/child removal, owned check
and repair removal, history withdrawal, stopped open history jobs and its deletion
tombstone in one D1 batch transaction. Completed repository offboarding likewise
joins its measurement removal to its existing final deletion batch. A failed
statement rolls back that whole transition; a capture can retain the unchanged
state or the completed deletion, rather than partially erased history with no
deletion fact. This uses D1's [transactional batch contract](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch).
It does not make external provider effects transactional.

The ordinary history-deletion form carries the displayed settings revision.
Deletion checks that revision on every destructive statement and advances it only
within the same commit. Repeating that same form recognises the immediately
preceding committed deletion and returns success without changing its time,
lifetime, revision or later rows. Any later settings commit, including explicit
history reconsent, keeps the old form stale and untouched. A caller retrying a
completed deletion without a new revision also reuses the completed event. Recovery
replay supplies the original `deletedAt` and `reapplyUntil`, preserves any longer
retained lifetime and does not overwrite a known later explicit positive choice.
A fresh current-revision form can still deliberately delete again.
The existing deletion-consent origin records the live submitted revision, so a
different settings commit cannot impersonate that request even at the same time.
Ordinary admission, consent and App readbacks project the `history-deletion`
category. Raw configuration exports and recovery snapshots retain the exact
request identity for retry and replay.

No schema, recovery-input format or original-point interpretation changes here.
Migration-0016 points remain compatible. An old source's capture from between its
separate deletion commits still has the diagnosed missing-intent gap; newer source
cannot invent that lost request.

## Personal account closure at the database boundary

The supported personal account-closure route also commits its complete local
transition in one APP_DB batch: personal history/children/checks/repairs and open
history jobs, repository stops and deselection, Manage and participation erasure,
and local grant/session/artifact revocation. Organisation history and settings
remain. Confirmation and the linked-Works-account refusal still precede closure.
APP_DB supplies every locally retained repository whose installation belongs to
the numeric user, including unavailable, removed and offboarding rows omitted by
a cached GitHub/viewer projection. Current GitHub update authority is checked for
live reachable controls; unavailable/offboarding personal history still receives
immediate local erasure without restoring provider reach or waiting for grace.
The batch proves the supplied set equals that complete local population and checks
each revision, ownership and authority-requiring reach before erasing anything.
A changed or omitted target refuses the complete set. Repository
revisions advance once for the joined execution/history withdrawal.
The initiating session must also still be active at commit, including for an
account with no personal repositories. It ends last in that same transaction;
the raw deletion origin identifies this closure's settings commit so a refused
request cannot end sessions belonging to a later sign-in. Ordinary readers still
see the `history-deletion` category; raw exports and recovery retain the origin.

Closure and Works establishment share the existing attempt's database boundary.
An active link or consumed unfinished attempt refuses closure. An expired attempt
without an exchanged grant can be retired; an attempt holding a grant/unknown
remote outcome cannot expire away. Closure retires unconsumed attempts in its own
transaction; a delayed callback or intent creation cannot cross the ended session.
The [commercial contract](app-commercial-link.md#closure-and-in-flight-establishment)
owns same-intent reconciliation. Browser-owned Manage/participation inserts carry
the initiating session predicate, so an old request cannot recreate erased facts
even after a new sign-in. Existing-row updates and policy-child inserts require
their surviving parent; organisation-owned audit facts remain.

The closure statement count is fixed, using JSON-bound targets and set-based
policy-child removal rather than one transaction per repository or policy.
[D1's query, binding, memory and whole-batch duration limits](https://developers.cloudflare.com/d1/platform/limits/)
still apply; a limit/error rolls back the whole closure and produces the existing
indeterminate acknowledgement. It asserts no partial deletion. A lost commit response may also produce it, but
the committed closure has already ended its sessions and cannot run again through
the spent session. A new sign-in and later explicit reconsent remain new choices.
No background completion job or general command journal is introduced.

The healthy-current-source input carries this complete committed state through
the unchanged migration-0016 interpretation. Repeated isolated replay preserves
the original deletion time/lifetime; a later current sign-in/reconsent is carried
as current state. The separately supplied `account-closed` duty retains its
existing input/replay contract: that durable input already owns the complete
intent, so interrupted replay stays isolated and retries the same original event.
This is not unconditional recovery of every in-flight App command, a capacity
benchmark, or independent custody of later duties after loss of the current source.

## Complete input through an exact barrier

The trusted recovery custodian supplies this versioned contract:

```js
const point = {
  id: 'immutable-point-coordinate',
  capturedAt: '2026-10-01T00:00:00.000Z',
  supportedUntil: '2026-10-31T00:00:00.000Z'
};
const through = '2026-10-05T00:00:00.000Z';
const input = {
  kind: 'diffdevil.app-recovery-input', version: 1, point,
  coverage: {
    from: point.capturedAt, through, tombstoneRetentionDays: 37,
    sources: [/* actual independently recovered source boundaries */]
  },
  events: [/* complete later duties, ordered by original time */]
};
```

`coverage.sources` contains exactly one entry for each `duty`: `deletion-expiry`,
`history-consent`, `service-disconnect`, `works-disconnect`, `execution-selection`
and `delegation-setup`. Each entry names its
actual `authority`, complete-read `checkpoint`, independently retrieved
`recoveryEvidence` coordinate, and the same `through`. Those are trusted evidence
references, not a certificate manufactured by the consumer. Shape validation cannot
authenticate them, discover omitted events, prove external custody or certify an
empty interval. Establish those facts through the actual source/transport first.
Never fill missing facts with invented absence statements.

Coverage starts inclusively at the point timestamp (same-time commit ordering may
be unknown), ends at the selected barrier and cannot exceed the original supported
lifetime. `readRecoveryInput(input, point, through)` refuses mismatched points,
missing duties, stale boundaries, invalid identities/times, duplicate event IDs,
unordered streams and unsupported events before target writes. Input is copied and
its SHA-256 binds the checkpoint. This does not authenticate the artifact.

The actual declared `tombstoneRetentionDays` guarantee must cover the full original
supported restore window **plus seven days**. Each deletion event must carry that
same window-plus-margin lifetime from its original time. The healthy-source exporter
uses the actual App's37-day tombstone guarantee, which supports a30-day window;
it refuses a longer unsupported horizon. Other inputs need their actual guarantee,
not an invented longer deadline. Validation is not independent custody proof.

Every event has stable `id`, original ISO UTC `at`, and:

| `type` | Other fields | Consequence |
| --- | --- | --- |
| `history-deleted` | `repositoryId`, `reapplyUntil` | Existing complete history deletion and stopped history jobs; execution remains separate. |
| `repository-deleted` | `repositoryId`, `reapplyUntil` | Existing completed offboarding deletion of repository-owned state. |
| `history-disabled` | `repositoryId`, boolean `deselect` | Actual history-off `stopCollecting` pause: retain consent reason, apply its actual policy/settings meaning, and deselect only when the original action did. Retained data is not deleted. |
| `history-retention` | `repositoryId`, `retentionDays` (1–3660) | Reapply only the future-record setting. Existing rows retain their original expiry. |
| `service-disconnected` | numeric `userId` | Existing account disconnect, revoke restored grant/sessions/artifacts. |
| `works-disconnected` | `linkId` | Existing permanent link end, remove bindings/grant/disclosure, supersede pending reports, preserve attempts. |
| `participation-answers-deleted` | `userId`, `campaign: { key, version }` | Existing answer deletion; retain the completion/reward event, delete empty drafts. |
| `account-closed` | `userId`, `repositoryIds`, `reapplyUntil` | Stop/deselect/delete the closure's personal repository targets, forget Manage/participation facts and grants; end stale restored personal Works links. Organisation history remains. |
| `sessions-revoked` | `userId` | Existing sign-out-everywhere revocation, independent of the service connection. |
| `free-organisation-disconnected` | `userId`, `repositoryIds` | Disconnect the Free organisation and stop its named execution targets while retaining selection and history. |
| `repository-stopped` | `repositoryId` | Actual execution-consent withdrawal and deselection; history is not deliberately deleted. |
| `repository-released` | `repositoryId` | Actual deselection/in-grace release; do not invent completed offboarding or another consent withdrawal. |
| `delegation-removed` | `accountId`, `userId` | Revoke the existing delegation. Automatic setup chosen under that delegation loses its authority through the ordinary runtime check. |
| `automatic-setup-disabled` | `accountId` | Remove the existing automatic-setup choice. |

Deletion lifetimes cover the supported window plus seven days from the original event. Replay preserves
those times and never shortens a longer retained tombstone. Ordinary measurement
expiry runs at `through` without pruning unrelated delivery/attempt evidence.
Include historical deletion events even when the deleted row no longer exists.
The consumer only restricts or erases state; it never grants consent or reconnects
service. Later explicit reconsent and current authority use their ordinary routes.

The deletion source includes answer deletion and account closure; the service source
includes session revocation and Free organisation disconnect. Closure's personal
targets and Free disconnect's affected targets come from the actual operation, not
inference from stale restored reach. A closure establishes that no personal Works
link was active when admitted, so stale restored links for that account end too.
An unsupported duty must not silently disappear from an input.

## Invoke, checkpoint and retry

```js
import { replayRecoveryObligations } from '../../apps/github-app/recovery.mjs';
const receipt = await replayRecoveryObligations({
  database: isolatedRestoredD1, input, point, through,
  checkpoint: commitProtectedCheckpoint,
  commercial: configuredAppCommercialService
});
```

The awaited `checkpoint` writer durably commits the supplied object or rejects.
Use the recovery operation's admitted protected output route, not stdout, a public
log or this disposable checkout. A first `applying` checkpoint commits before any
target mutation; each applied event commits its ID. A failure records an
`incomplete` prefix and throws `E_RECOVERY_REPLAY`. If output itself fails, the last
committed prefix remains; retain isolation, repair the cause and rerun the same
input. Replay does not accept a checkpoint as authority to skip effects.

Checkpoint kind is `diffdevil.app-recovery-checkpoint`, version 1, with `point`,
`inputSha256`, `coverage`, `phase`, applied event IDs, `commercial` counts and a
product `code`. Preserve its privacy boundary: numeric identities and custody
coordinates are not automatically public. No grant/source contents are emitted.

Every active restored link is held before replay. The existing
`commercial.reconcileAfterRestore()` applies current authenticated Works answers;
the consumer also checks actual D1 hold state. Unavailable answers or an absent
commercial service with active links return `incomplete` /
`E_RECOVERY_COMMERCIAL_UNAVAILABLE`, including the service's thrown
`E_COMMERCIAL_UNAVAILABLE`. They never become current commercial answers.
Original link attempts are not replayed, replaced, renewed or deleted. Real
reconciliation can issue ordinary product reports and needs its own operating
authority; tests use local doubles only.

`phase: replayed` establishes application of the supplied input through its exact
barrier and resolved commercial holds. It does not prove independently complete
input, current GitHub authority, a compiled HTTP App encounter or serving recovery.
Reconcile duties after that barrier and exercise the matching App/current grants
before any separately authorized serving transition.

## One-time input from a healthy current source

`apps/github-app/recovery-input.mjs: exportHealthyRecoveryInput` supplies the
coordinated rollback route. The operator first establishes actual current App health
and identity, then uses the existing native consistent whole-D1 capture and
isolated-import route to produce an **immutable current copy**. Keep its writers
stopped while reading it. An old point, a merely existing database, or independent
GitHub/Works answers are not that source. The API does not perform provider capture
or prove health from a caller's description.

For a serving cutover, **live App writers remain stopped from the immutable
current-source capture through restored cutover**. If the live source changes before
cutover, discard that input and export a new complete barrier. Immutability of the
captured copy does not establish continuity of the live App after capture. The
operator must prove the held writer window or the newer complete export before
serving; the supplied evidence strings and a green replay do not prove either.
For an isolated, non-serving drill, the original service may resume after its
bounded consistent capture. That drill remains as-of the capture barrier and gives
no authority to serve the restored copy later.

```js
import { exportHealthyRecoveryInput } from '../../apps/github-app/recovery-input.mjs';
const input = await exportHealthyRecoveryInput({
  database: immutableCurrentD1,
  point: { ...originalPoint, databaseId: originalDatabaseId },
  source: {
    mode: 'immutable-current-copy', databaseId: originalDatabaseId,
    capturedAt: currentSnapshotTime, snapshotId: currentSnapshotCoordinate,
    healthEvidence: actualAppHealthAndIdentityReceipt,
    consistencyEvidence: nativeCaptureAndIsolatedImportReceipt,
    interpretation: compatibleSourceSchemaAndOriginalSealReceipt
  },
  checkpoint: commitProtectedInput
});
```

These references name actual operating evidence; they do not certify themselves.
Database identity must match the original point, timestamp is the exact `through`
boundary, and the original supported window still applies. This route transfers
actual complete current state and logical observation membership through that
boundary, without guessing historical event times.

The exporter commits `diffdevil.healthy-source-export-checkpoint` / `phase: reading`
before credential-bearing reads. Each selected table is read completely and checked
against its actual count in the immutable copy. A D1 error, limit or count mismatch
refuses; it never silently truncates or paginates a moving live database. Only after
all reads does the complete versioned recovery input commit and return. An initial
reading checkpoint is not an input and the consumer refuses it. This API belongs
inside an admitted protected operator process: do not invoke it through a
value-returning agent tool, print its return, or put it in a public artifact/log.

`currentState` includes complete current repository/installation,
authorization/session/service, Manage/Business configuration/audit, history-job/lens,
participation and commercial tables. It contains sensitive account data, survey
answers and existing **sealed** grants/verifiers, rather than only non-secret event
coordinates. Preserve existing protected capture/input custody and seal
interpretation. It creates no new grant, credential, permission or recurring archive.
The operator qualifies source/current interpretation and matching seal; column
parity alone cannot prove them.

Replay validates every selected table/column/count and logical membership shape
against the target before its first write. It removes old numerical history
records/size observations absent from the actual current source, then copies current
privacy/control state in foreign-key order. Current numerical observations are not
imported: retained old comparisons keep the original point's interpretation, subject
to actual current removal and expiry. Original commercial attempts remain; current
rows supersede matching attempt identities. This carries current positive choices
and still-protected grants from their actual authority rather than inventing
replacement consent or forcing routine reconfirmation. Every restored active
commercial link is then held for current Works reconciliation.

Current membership also reconciles all six point-retained operational tables:
`app_checks`, `repairs`, `execution_attempts`, `operational_results`,
`execution_leases` and `deliveries`. Child attempts are removed before deliveries.
This preserves the actual live history-deletion and repository-deletion boundaries,
including privacy-bearing repair projections, while retaining point rows still
present in the current source. It imports no post-point operational payload.
History file/effect children follow their retained history record; unreferenced size
facts are removed. The focused schema test requires every migrated product table
to have one explicit copied, membership-reconciled or child-cleanup disposition.

Current history-job **purpose, scope, selected policy and request provenance survive**;
cursor, counts, lease and completion cannot vouch for observations absent from the
point. Replay resets cursor/progress for every current job and advances its sequence
to refuse old step messages. A narrower safe rewind cannot be established from the
current page/index and point membership, so imports restart at page one within their
original scope; recalculation rediscovers targets and capture from the restored data.
Retained comparisons are skipped by ordinary duplicate-safe acquisition.

The latest queued/running request returns to the ordinary queue; current person or
service pauses remain. A latest completed request becomes `paused` with reason
`recovery-rollback`, explained in Manage, and can use ordinary Resume. Recovery does
not automatically start a completed unbounded import again. Older completed runs
become stopped; older requests still open after a retry keep their current control
state. Existing failed/stopped requests keep their terminal control state.
All unsupported progress is cleared. Current history-off/deletion, repository Stop,
selection and access still govern whether a request may run. No request is fabricated
when none exists, and replay sends no Queue messages or provider reads for rebuilding
history. Ordinary admitted continuation rechecks consent, plan/allowance and access.

The complete protected input is recoverable before target mutation. If publication
is interrupted after table deletion or insertion, keep the target isolated and
repeat with that same complete input. This route is not atomic across all target
tables and cannot run alongside target consumers. The live-writer cutover rule above
still applies after a successful replay. `coverage.mode: healthy-source-rollback` stays
in the replay receipt and never becomes source-loss recovery proof.

## Native current-source cut and a separate evaluation clock

The ISO input and invocation above remain version 1, unchanged. When native export
provides an opaque bookmark without an evidenced inverse UTC timestamp, use the
explicit version 2 variant through the same exporter and consumer. Completeness
means all selected committed state **at that native cut**, inclusively, rather than
all commands completed by a guessed wall-clock instant. Post-cut changes are not
claimed present. A bookmark's lexical order or request/response time does not
establish an exact commit timestamp. [D091](../DECISIONS.md#d091-distinguish-a-native-recovery-cut-from-its-observation-and-evaluation-clocks)
preserves this choice and its rejected alternative.

The operating custodian must establish a genuinely current, whole consistent
capture and a completed immutable imported copy, verify the actual whole SQL
SHA-256, and qualify source/database identity, schema and original seal
interpretation plus protected input custody. A historical SQL file copied again
with a new date is not this source. Supply the actual request, first-response and
capture-completion observations with their trustworthy operating evidence. All
three must be ordered inside the **original** supported interval. If their actual
bounds cannot establish that eligibility, this variant refuses admission; it does
not replace the original point or extend either its support or later-duty clocks.
The evidence references below are trusted custodian inputs. Shape validation binds
them to the artifact but cannot authenticate them, verify an unprovided SQL file,
prove completeness/custody, or turn arbitrary caller dates into observations.

```js
const input = await exportHealthyRecoveryInput({
  database: immutableCurrentD1,
  point: { ...originalPoint, databaseId: originalDatabaseId },
  source: {
    mode: 'immutable-current-native-copy', databaseId: originalDatabaseId,
    cut: {
      kind: 'd1-export', databaseId: originalDatabaseId,
      bookmark: actualOpaqueExportBookmark, sqlSha256: verifiedWholeSqlSha256
    },
    snapshotId: immutableCopyCoordinate,
    healthEvidence: actualAppHealthAndIdentityReceipt,
    consistencyEvidence: wholeNativeCaptureAndCompletedImmutableImportReceipt,
    custodyEvidence: admittedProtectedInputCustodyReceipt,
    interpretation: {
      source: compatibleSourceReceipt,
      schema: compatibleSchemaAndMigrationReceipt,
      originalSeal: originalSealInterpretationReceipt
    },
    captureObservations: {
      requestedAt: actualRequestUtc,
      firstResponseAt: actualFirstResponseUtc,
      completedAt: actualCaptureCompletionUtc,
      evidence: trustworthyCaptureObservationReceipt
    }
  },
  checkpoint: commitProtectedInput
});
const receipt = await replayRecoveryObligations({
  database: isolatedRestoredD1, input, point: input.point,
  checkpoint: commitProtectedCheckpoint,
  commercial: configuredAppCommercialService
});
```

The exporter commits the version 2 `reading` checkpoint before credential-bearing
reads, then the complete version 2 input only after the same table/column/count and
membership reads as version 1. `currentState` retains its kind with version 2 and
the native source above. `coverage` retains `from`, `mode`, the actual retention
guarantee and all six duty sources, but carries `cut` instead of `through`. Each
duty source binds that same cut, the immutable snapshot's authority, the bookmark
as its checkpoint and the consistency receipt. There is no native
`source.capturedAt`, `coverage.through`, duty-source `through`, or replay `through`
argument. Such ISO substitutions refuse. Version 2 requires the complete current
state and an empty `events` array: actual current choices, deletion tombstones and
membership carry the obligations without inventing event times. The existing
table projection, schema validation and replay engine serve both formats. A
version 1 reader refuses version 2 before writes; relabeling the artifact as
version 1 cannot make its native state supported.

At entry to **each** native replay attempt, the consumer samples actual UTC once
using its runtime clock. Callers cannot supply the evaluation instant. It must be
no earlier than completed capture and within the original supported interval, or
the attempt refuses before output or target mutation. The version 2 first durable
`applying` checkpoint records `evaluationAt` along with the original point, full
input digest and native coverage. Every subsequent checkpoint retains that same
instant, even when asynchronous work takes time. Trustworthy runtime UTC remains
an operating dependency; this library does not authenticate the host clock.

History expiry, authorization maintenance, history-job rewind/update times and
every restored active commercial link's hold use that frozen evaluation clock.
Original source times, request provenance, deletion times and reapply lifetimes
are preserved. Retrying the same protected complete input samples a fresh eligible
clock and reapplies state, maintenance and holds; a prior acknowledgement or
checkpoint never skips effects or extends deletion. Output refusal precedes target
mutation. Interrupted publication records `incomplete` when possible and stays
isolated until the same complete input can be replayed successfully. A later
attempt outside the original support interval refuses even if an older receipt
said `replayed`.

Both current positive and negative choices and all current commercial relationships
travel in the complete input. Every restored active link remains held for actual
authenticated answers from its original configured Wirt producer. Unavailable or
merely acknowledged answers stay incomplete; no credential is sent merely to
prove recovery. Current GitHub authority remains a separate observation. The
consumer neither reconnects a provider nor selects another producer.

A non-serving capture may release live writers after capture. Serving still needs
the complete continuously held frontier from capture through cutover, or a new
complete barrier if it changed. Before a separately admitted serving transition,
run fresh maintenance and current-authority reconciliation: an old evaluation
receipt is not evidence that expiring state or provider authority is current. The
native variant supplies healthy-current rollback, never independent input after
loss of that current source, real capture/installation proof, or serving admission.

## Recover a surviving whole current image

When a qualified complete current image survives loss of the serving D1, import
that image into an empty isolated target under the matched App build. Use the
whole import directly. Replaying membership onto an older point would lose unique
later measurements, checks, delivery results and job progress. Import the schema,
dependencies and payloads together, including active and ended relationships,
consumed attempts and in-flight work. The original archive point and its support
and reapplication clocks continue to govern that archive.

Before opening the App binding, independently establish the incident eligibility,
image provenance and coverage through the required acknowledged or committed
frontier. Verify the import against the admitted image, including source and
target identities, complete typed state and matching build, schema, seals and
configuration. The digest identifies the imported artifact. The frontier and
import readback identify the separate evidence supporting that artifact and
target. A new export digest or timestamp cannot establish what survived the loss.

```js
const receipt = await prepareCurrentImageRecovery({
  database: verifiedIsolatedAppDb,
  survivor: { databaseId: originalId, imageSha256, qualification, frontier, interpretation },
  target: { databaseId: isolatedId, imageSha256: importedImageSha256, importedAt, readback, interpretation: importedInterpretation },
  checkpoint: commitProtectedPreparationReceipt,
});
```

Import `prepareCurrentImageRecovery` from `apps/github-app/current-recovery.mjs`.
Supply opaque evidence coordinates in `qualification`, `frontier` and `readback`.
Both interpretations name the matched `source`, `schema`, `seal` and
`configuration` by reference. The consumer checks the supplied join and commits
the preparation checkpoint before local writes. It samples actual UTC for each
preparation attempt. It holds active Works links, expires history and stored
authorization on their existing deadlines, and completes due local offboarding
through the ordinary deletion transaction. The rest of the imported state carries
forward directly, including unresolved external outcomes and their retry handles.
An incomplete checkpoint keeps the target isolated. Repeat interrupted local
preparation against the same target before beginning commercial reconciliation.

For each held Works link, use `reconcileCurrentImageLink({ linkId, checkpoint, resume })`
on the ordinary commercial service composed for that link's original producer.
The operator matches the producer from the preserved configuration before making
requests. Use the committed report checkpoint for `resume` after interruption.
The function pulls the current answer for this exact link and account, applies its
order, stages a report without restored labels or assumed organisation authority,
and commits the exact report identity and body digest before sending. A lost
response can be retried with that same report after a fresh matching pull.
`recorded` and byte-matching `duplicate` support release only when the App reads
back the matching sent report and releases that hold. An unconfirmed, divergent,
older or out-of-order result keeps the link held. A different current projection
during a retry requires reconciliation of the staged report before a fresh
attempt. A terminal authenticated answer ends the link through the ordinary path.
Each link is independent. The App's configured producer selection and fresh
GitHub access checks still govern ordinary use.

Allow only controlled isolated reads while qualifying HTTP. Keep production
ingress, callbacks, Queue, scheduled maintenance and other writers held until the
required reconciliation and a separate serving decision. A prepared receipt
proves local preparation only. Before a separately authorised serving change,
re-observe current GitHub and commercial authority and reconcile interrupted
external operations using their original identities and provider outcomes.

## What remains unavailable after database loss

The current App stores deletion tombstones, history choices and service disconnects
in D1. GitHub's current reach cannot reconstruct App-local deletion or opt-out.
Works' current-link pull independently answers commercial standing when the original
identity/grant/signing route remains usable, but not the other duties. A surviving
current D1 can answer its own state while it survives; a copy in the same lost
database/old point cannot answer post-point obligations. Zero captured rows are not
later absence evidence.

An old point only names links established by that point. A qualifying whole
current image includes the later links, grants and applied/report history that a
pull of the old links cannot discover. If no complete current image survives, the
remaining decision is how to provide independently durable current state through
the required commit frontier. Actual provider eligibility, completeness, custody
and a real isolated restore remain operating evidence.

## Qualification

After dependency restore and `npm run build`:

```sh
node --test apps/github-app/recovery.test.mjs apps/github-app/d1-state.test.mjs
```

Sanitized local D1 tests exercise actual migrations/stores, input refusals before
writes, deletion/opt-out/expiry, revocation, preserved attempts, checkpoint failure,
replay and real commercial hold state. The twin-copy healthy-source specimen also
exercises complete input commit, partial projection refusal, interrupted metadata
publication and recovery, output refusal before source reads and count mismatch.
Additional twin-copy regressions seed every operational table, compare actual live
history/repository deletion with restored membership, classify the migrated schema,
and exercise advanced import/recalculation progress over omitted post-point
measurements. The rewound import reacquires a missing numerical comparison through
the ordinary job/collection path; current pauses, off/deletion and scoped requests
remain distinct. Provider traffic is synthetic and all D1 copies are disposable.
Native-cut regressions also exercise observation/identity/digest/custody refusals,
complete two-link transfer, frozen and fresh attempt clocks, evaluation-time expiry
and job rewind, output/count/partial-input refusal, interrupted publication and
retry without shifted deletion lifetimes. Runtime UTC is controlled only by the
test harness; the public replay API accepts no evaluation-clock override.
Existing `commercial.test.mjs` separately
qualifies the signed Works consumer's current/ended/unavailable answers. Neither
proves independent production custody or a real restored HTTP App. Those remain
with the recovery operator and its original source/interpretation envelope.

After `npm run app:build`, run `node apps/app/qa/current-image-recovery.mjs` for
the compiled App over a separate local copy of a complete stopped D1 image. The
fixture carries a pre-existing sign-in and retained analytics through import,
serves authorised measurements, refuses anonymous requests and withholds the
private repository when the GitHub double revokes access. The recovery and
commercial test suites exercise post-point payload/lifetime preservation,
two independent Works holds and report retry by exact identity. The local image
and provider doubles exercise the consumer without admitting a real survivor.
