// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Node-side access to the shared engine and repository-owned specimens. Rendered
 * measurements come from the same engine the CLI ships.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  analyzeDiff, readReport, compilePolicy, createPlan, evaluatePolicy, explainPolicy, readPolicyYaml, formatReport, unwrap,
  type Report, type NumericMeasurement, type CompiledPolicy, type PolicyResult,
} from '@wolfsblvt/diffdevil';
import { repositoryRoot } from './repository-root';

export { repositoryRoot };
export function readRepositoryFile(relative: string): string {
  return readFileSync(join(repositoryRoot, relative), 'utf8');
}

/** The policy document exactly as parsed from YAML, before compilation. */
export function policyDocumentFromYaml(text: string, name = '.diffdevil.yml'): unknown {
  return unwrap(readPolicyYaml(text, { name })).document;
}
/** Compile an already parsed policy document (used to evaluate one variation of a repository policy). */
export function policyFromDocument(document: unknown, name = '.diffdevil.yml'): CompiledPolicy {
  return unwrap(compilePolicy(document as Parameters<typeof compilePolicy>[0], { sourceName: name }));
}
export function policyFromYaml(text: string, name = '.diffdevil.yml'): CompiledPolicy {
  return unwrap(compilePolicy(unwrap(readPolicyYaml(text, { name })).document, { sourceName: name }));
}
export function reportFromDiff(text: string): Report { return unwrap(analyzeDiff(text)); }
export function reportFromSaved(text: string): Report { return unwrap(readReport(JSON.parse(text))); }
export function evaluate(policy: CompiledPolicy, report: Report): PolicyResult { return unwrap(evaluatePolicy(policy, report)); }
export function human(report: Report): string { return unwrap(formatReport(report, 'human')).stdout; }
export function agent(report: Report): string { return unwrap(formatReport(report, 'agent')).stdout; }
export { createPlan, explainPolicy, unwrap };

export function exact(measurement: NumericMeasurement): number | undefined {
  return measurement.status === 'exact' ? measurement.value : undefined;
}
export function display(measurement: NumericMeasurement): string {
  switch (measurement.status) {
    case 'exact': return new Intl.NumberFormat('en').format(measurement.value);
    case 'bounded': return `${measurement.lower}–${measurement.upper}`;
    case 'unknown': return measurement.lower !== undefined ? `≥ ${measurement.lower}` : 'unknown';
    case 'unmeasurable': return 'undefined';
  }
}
export const evidenceGlyph = { exact: '=', bounded: '≈', unknown: '?', unmeasurable: '∅' } as const;

/** The hero specimen: one edit block, two lines replaced and one added. */
export const heroPatch = [
  'diff --git a/src/Foo.cs b/src/Foo.cs',
  '--- a/src/Foo.cs', '+++ b/src/Foo.cs',
  '@@ -41,2 +41,3 @@',
  '-    var limit = ReadLimit(config);',
  '-    return Clamp(value, 0, limit);',
  '+    var limit = ReadLimit(options);',
  '+    Guard.NonNegative(limit);',
  '+    return Clamp(value, minimum, limit);',
  '',
].join('\n');
