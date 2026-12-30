// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * Read-only D1 access for the App experience. It reads what the managed App already
 * retains: repository standing and pathless numeric history. It writes nothing, serves
 * retained history under current repository access and retention/deletion rules, and never
 * infers names, authors or merge facts from numeric rows. History consent governs collection.
 */

import { historyCollectionPause, historyOriginCategory } from '../../../github-app/history-standing.mjs';
const batches = (values, size = 100) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size));
const boundedDays = value => Number.isSafeInteger(value) && value >= 1 && value <= 3660 ? value : null;
const parse = text => { try { return JSON.parse(text); } catch { return undefined; } };
const placeholders = list => list.map(() => '?').join(',');

/** The cap keeps one page from reading an unbounded window; a truncated read says so. */
export const ANALYSIS_READ_LIMIT = 4000;

export class D1AppReadStore {
  constructor(database, { now = () => new Date().toISOString() } = {}) {
    this.database = database;
    this.now = now;
  }
  statement(sql, ...values) { return this.database.prepare(sql).bind(...values); }

  /**
   * Persisted admission standing for the repositories the viewer may see, with the Manage facts the console and its
   * navigation badge derive explanatory states from: the explicit selection, the consent reasons, the writer standing,
   * the latest delivery's outcome (a policy failure holds a repository) and the offboarding clock.
   */
  async repositoryStandings(repositoryIds) {
    const standings = new Map();
    if (repositoryIds.length === 0) return standings;
    const now = this.now();
    for (const chunk of batches(repositoryIds)) {
      // Pick the latest delivery once for each selected repository. Separate correlated
      // lookups for its fields scanned the delivery ledger for every field and repository.
      const rows = await this.statement(`WITH selected_repositories AS (
        SELECT repository_id FROM repositories WHERE repository_id IN (${placeholders(chunk)})
      ), ranked_deliveries AS (
        SELECT repository_id, code, state, received_at,
          ROW_NUMBER() OVER (PARTITION BY repository_id ORDER BY received_at DESC, rowid) AS rank
        FROM deliveries WHERE repository_id IN (SELECT repository_id FROM selected_repositories)
      )
        SELECT r.repository_id, r.installation_id, r.state, r.access_state, r.history_enabled, r.retention_days, r.execution_consent_reason, r.execution_consent_origin, r.history_consent_reason,
        r.history_consent_origin, r.history_consent_actor_id, r.writer_standing, r.updated_at, r.settings_revision, r.visibility, i.state AS installation_state, i.offboarding_at, i.account_id, i.account_kind, s.selected_at,
        d.code AS last_delivery_code, d.state AS last_delivery_state, d.received_at AS last_delivery_at,
        EXISTS (SELECT 1 FROM deletion_tombstones t WHERE t.scope IN ('repository:' || r.repository_id, 'history:' || r.repository_id) AND t.reapply_until > ?) AS tombstoned
        FROM selected_repositories selected
        JOIN repositories r ON r.repository_id = selected.repository_id
        JOIN installations i ON i.installation_id = r.installation_id
        LEFT JOIN repository_selections s ON s.repository_id = r.repository_id
        LEFT JOIN ranked_deliveries d ON d.repository_id = r.repository_id AND d.rank = 1`, ...chunk, now).all();
      for (const row of rows.results ?? []) {
        const executionActive = row.state === 'active' && row.access_state === 'available' && row.installation_state === 'active' && row.execution_consent_reason === null;
        const pauseReason = historyCollectionPause(row);
        const historyConsented = row.history_consent_reason === null && !row.tombstoned;
        const historyReadable = historyConsented && ['active', 'pending-enable'].includes(row.state) && row.access_state === 'available' && row.installation_state === 'active' && !row.tombstoned;
        const historyEnabled = row.history_enabled === 1 && historyConsented && historyReadable && !pauseReason;
        const removed = ['offboarding', 'removed'].includes(row.state) || row.access_state === 'removed';
        standings.set(row.repository_id, {
          repositoryId: row.repository_id, installationId: row.installation_id, state: row.state, accessState: row.access_state, installationState: row.installation_state,
          executionActive, executionReason: row.execution_consent_reason ?? null, executionOrigin: row.execution_consent_origin ?? null, historyEnabled, historyReason: row.history_consent_reason ?? null,
          historyConsented, historyCollectionEnabled: row.history_enabled === 1, historyReadable, historyPauseReason: pauseReason,
          historyOrigin: historyOriginCategory(row.history_consent_origin), historyActorId: row.history_consent_actor_id ?? null,
          retentionDays: boundedDays(row.retention_days), tombstoned: Boolean(row.tombstoned), writerStanding: row.writer_standing ?? 'unverified', revision: row.settings_revision ?? 0,
          selected: Boolean(row.selected_at) && !removed, selectedAt: row.selected_at ?? null,
          // Recorded visibility and account kind: what the runtime's own allowance check can see without a viewer.
          visibility: row.visibility ?? null, accountId: row.account_id ?? null, accountKind: row.account_kind ?? null,
          lastDelivery: row.last_delivery_code || row.last_delivery_state ? { code: row.last_delivery_code ?? null, state: row.last_delivery_state ?? null, at: row.last_delivery_at ?? null } : null,
          // Offboarding removes the repository's retained data thirty days after it left; the clock starts at the removal.
          retainedUntil: removed ? new Date(Date.parse(row.offboarding_at ?? row.updated_at) + 30 * 86_400_000).toISOString() : null,
          status: historyEnabled ? 'history' : pauseReason && row.history_enabled === 1 && row.history_consent_reason === null ? 'history-paused' : executionActive ? 'labels-only' : 'history-off'
        });
      }
    }
    return standings;
  }

  async historyReadableRepositories(repositoryIds) {
    const standings = await this.repositoryStandings(repositoryIds);
    return repositoryIds.filter(id => standings.get(id)?.historyReadable);
  }

  /** Retained consented analyses inside [from, to), including repositories whose collection is paused. */
  async analyses(repositoryIds, from, to) {
    const enabled = await this.historyReadableRepositories(repositoryIds);
    if (enabled.length === 0) return { records: [], truncated: false, repositories: enabled };
    const now = this.now();
    const rows = [];
    for (const chunk of batches(enabled, 50)) {
      const result = await this.statement(`SELECT id, repository_id, pull_request, comparison_id, policy_id, schema_version, engine_version, report_version, metric_version, base_sha, head_sha, observed_at, projection_json, coverage_json, results_json, gaps_json
        FROM history_records WHERE repository_id IN (${placeholders(chunk)}) AND state='published' AND observed_at>=? AND observed_at<? AND (expires_at IS NULL OR expires_at>?)
        ORDER BY observed_at DESC, id DESC LIMIT ?`, ...chunk, from, to, now, ANALYSIS_READ_LIMIT + 1).all();
      rows.push(...(result.results ?? []));
    }
    rows.sort((a, b) => b.observed_at.localeCompare(a.observed_at) || b.id - a.id);
    const truncated = rows.length > ANALYSIS_READ_LIMIT;
    return { records: await this.hydrate(rows.slice(0, ANALYSIS_READ_LIMIT)), truncated, repositories: enabled };
  }

  /** Every retained analysis of one pull request, oldest first: its development across analysed heads. */
  async pullRequestAnalyses(repositoryId, pullRequest) {
    const enabled = await this.historyReadableRepositories([repositoryId]);
    if (enabled.length === 0) return [];
    const result = await this.statement(`SELECT id, repository_id, pull_request, comparison_id, policy_id, schema_version, engine_version, report_version, metric_version, base_sha, head_sha, observed_at, projection_json, coverage_json, results_json, gaps_json
      FROM history_records WHERE repository_id=? AND pull_request=? AND state='published' AND (expires_at IS NULL OR expires_at>?) ORDER BY observed_at ASC, id ASC LIMIT 500`, repositoryId, pullRequest, this.now()).all();
    return this.hydrate(result.results ?? []);
  }

  /**
   * How much named analytical history is retained per repository, and since when. A repository
   * with no retained record falls back to its older pathless analyses; the earliest retained
   * observation bounds which windows a comparison may honestly cover.
   */
  async analyticalCoverage(repositoryIds) {
    const counts = new Map();
    let first = null, latest = null;
    const enabled = await this.historyReadableRepositories(repositoryIds);
    if (enabled.length === 0) return { counts, first, latest };
    const now = this.now();
    for (const chunk of batches(enabled, 50)) {
      const rows = await this.statement(`SELECT repository_id, COUNT(*) AS records, MIN(updated_at) AS first, MAX(updated_at) AS latest FROM analytical_pull_requests
        WHERE repository_id IN (${placeholders(chunk)}) AND (expires_at IS NULL OR expires_at>?) GROUP BY repository_id`, ...chunk, now).all();
      for (const row of rows.results ?? []) {
        counts.set(row.repository_id, row.records);
        if (row.first && (!first || row.first < first)) first = row.first;
        if (row.latest && (!latest || row.latest > latest)) latest = row.latest;
      }
    }
    return { counts, first, latest };
  }

  /** Observation bounds of the retained history for the scope: first and latest analysis time. */
  async observationBounds(repositoryIds) {
    const enabled = await this.historyReadableRepositories(repositoryIds);
    if (enabled.length === 0) return { first: null, latest: null };
    let first = null, latest = null;
    for (const chunk of batches(enabled, 50)) {
      const row = await this.statement(`SELECT MIN(observed_at) AS first, MAX(observed_at) AS latest FROM history_records WHERE repository_id IN (${placeholders(chunk)}) AND state='published'`, ...chunk).first();
      if (row?.first && (!first || row.first < first)) first = row.first;
      if (row?.latest && (!latest || row.latest > latest)) latest = row.latest;
    }
    return { first, latest };
  }

  async hydrate(rows) {
    const files = new Map(), effects = new Map();
    for (const chunk of batches(rows.map(row => row.id))) {
      const [fileRows, effectRows] = await Promise.all([
        this.statement(`SELECT history_id, ordinal, values_json FROM history_file_rows WHERE history_id IN (${placeholders(chunk)}) ORDER BY history_id, ordinal`, ...chunk).all(),
        this.statement(`SELECT history_id, ordinal, effect_json FROM history_effect_rows WHERE history_id IN (${placeholders(chunk)}) ORDER BY history_id, ordinal`, ...chunk).all()
      ]);
      for (const row of fileRows.results ?? []) { if (!files.has(row.history_id)) files.set(row.history_id, []); files.get(row.history_id).push({ ordinal: row.ordinal, ...(parse(row.values_json) ?? {}) }); }
      for (const row of effectRows.results ?? []) { if (!effects.has(row.history_id)) effects.set(row.history_id, []); effects.get(row.history_id).push(parse(row.effect_json) ?? { kind: 'unknown' }); }
    }
    return rows.map(row => ({
      id: row.id, repositoryId: row.repository_id, pullRequest: row.pull_request, comparisonId: row.comparison_id, policyId: row.policy_id,
      schemaVersion: row.schema_version, engineVersion: row.engine_version, reportVersion: row.report_version, metricVersion: row.metric_version,
      base: row.base_sha, head: row.head_sha, observedAt: row.observed_at,
      projection: parse(row.projection_json) ?? {}, fileSet: parse(row.coverage_json) ?? {}, results: parse(row.results_json) ?? [], gaps: parse(row.gaps_json) ?? [],
      files: files.get(row.id) ?? [], effects: effects.get(row.id) ?? []
    }));
  }
}
