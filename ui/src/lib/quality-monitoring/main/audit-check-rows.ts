import type { CheckOutcome, CheckRow } from '@sqlstack/dagnet-ui/checks';
import type { Audit } from '$lib/domain/types';

/** An audit as the shared check list draws it, with the audit itself for the host's own cells and panel. */
export type AuditCheckRow = CheckRow & { audit: Audit };

function outcomeOf(audit: Audit): CheckOutcome {
	// The shared list has no "warming up": the nearest of its outcomes is "Insufficient data".
	if (audit.result?.deferredUntil) return 'insufficient';
	if (audit.result?.passed) return 'pass';
	return audit.severity === 'warning' ? 'warn' : 'fail';
}

/** The audits as shared check rows. An audit that never ran has no latest evaluation, which the list reads as "Skipped". */
export function auditCheckRows(audits: Audit[]): AuditCheckRow[] {
	return audits.map((audit: Audit): AuditCheckRow => {
		const result: Audit['result'] = audit.result;
		return {
			id: audit.name,
			name: audit.name,
			definition: audit.generic ? (audit.genericName ?? 'Generic') : 'Singular',
			evaluationMode: 'violations',
			latest: result
				? {
						// SQLTide records neither; the list does not read them.
						id: '',
						fingerprintRunId: '',
						evaluatedAt: result.checkedAt,
						outcome: outcomeOf(audit),
						violationCount: result.deferredUntil ? null : result.failingRowCount,
						measuredValue: null,
						evidenceCount: result.sampleRows.length,
						evidenceTruncated: result.failingRowCount > result.sampleRows.length,
						ignored: false
					}
				: null,
			recentOutcomes: null,
			audit
		};
	});
}
