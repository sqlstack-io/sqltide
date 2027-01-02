import type { Audit } from '$lib/domain/types';
import { checkResultLabel, checkResultTone } from '$lib/status/constants';
import type { CheckResult } from '$lib/status/types';

export type AuditOutcomeLabel = { label: string; tone: string; changed?: boolean };

function resultOf(audit: Audit): CheckResult {
	if (!audit.result) return 'not_run';
	if (audit.result.deferredUntil) return 'warming_up';
	if (audit.result.passed) return 'passed';
	return audit.severity === 'warning' ? 'warning' : 'failed';
}

/**
 * An audit's outcome in SQLTide's own words, for the shared check list: an audit that never ran is "Not run",
 * one still inside its warm-up is "Warming up", and a result recorded before the audit's definition changed
 * is marked as changed. Null leaves the list's own word.
 */
export function auditOutcomeLabel(audit: Audit): AuditOutcomeLabel | null {
	const result: CheckResult = resultOf(audit);
	const changed: boolean = (audit.result?.driftReasons.length ?? 0) > 0;
	if (result !== 'not_run' && result !== 'warming_up' && !changed) return null;
	return { label: checkResultLabel[result], tone: checkResultTone[result], ...(changed ? { changed: true } : {}) };
}
