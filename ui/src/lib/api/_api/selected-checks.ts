import { readApiResponse } from '$lib/api/_api/read-response';
import type { CheckRunResult } from '$lib/api/types';
import { authenticatedFetch } from '$lib/auth/main/authenticated-fetch';

/** Runs the audits or tests of the models a selection names, as `sqt audit` and `sqt test` choose them. */
export async function requestSelectedChecksRun(
	kind: 'audit' | 'test',
	select: string[],
	exclude: string[]
): Promise<(CheckRunResult & { name: string })[]> {
	const response: Response = await authenticatedFetch('/api/checks/run-selected', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ kind, select, exclude })
	});
	return readApiResponse<(CheckRunResult & { name: string })[]>(response, `${kind} run`);
}
