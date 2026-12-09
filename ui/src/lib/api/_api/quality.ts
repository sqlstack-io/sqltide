import { readApiResponse } from '$lib/api/_api/read-response';
import type { CheckRunResult, CheckStatusRecord } from '$lib/api/types';
import { authenticatedFetch } from '$lib/auth/main/authenticated-fetch';
import { apiFetch } from '$lib/auth/main/api-fetch';

export async function requestCheckStatuses(): Promise<CheckStatusRecord[]> {
	const response: Response = await apiFetch('/api/checks/status');
	return readApiResponse<CheckStatusRecord[]>(response, 'checks status request');
}

export async function requestCheckRun(
	kind: 'audit' | 'test',
	name: string
): Promise<CheckRunResult> {
	const response: Response = await authenticatedFetch('/api/checks/run', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ kind, name })
	});
	return readApiResponse<CheckRunResult>(response, 'check run');
}

export async function requestAuditBatchRun(
	names: string[]
): Promise<(CheckRunResult & { name: string })[]> {
	const response: Response = await authenticatedFetch('/api/audits/run', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ names })
	});
	return readApiResponse<(CheckRunResult & { name: string })[]>(response, 'audit batch run');
}
