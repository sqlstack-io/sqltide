import { requestAuditBatchRun, requestCheckRun } from '$lib/api/_api/quality';
import { requestSelectedChecksRun } from '$lib/api/_api/selected-checks';
import type { CheckRunResult } from '$lib/api/types';

export async function runCheck(
	request:
		| { kind: 'audit' | 'test'; name: string }
		| { kind: 'audits'; names: string[] }
		| { kind: 'selected'; check: 'audit' | 'test'; select: string[]; exclude: string[] }
): Promise<CheckRunResult | (CheckRunResult & { name: string })[]> {
	if (request.kind === 'audits') return requestAuditBatchRun(request.names);
	if (request.kind === 'selected') return requestSelectedChecksRun(request.check, request.select, request.exclude);
	return requestCheckRun(request.kind, request.name);
}
