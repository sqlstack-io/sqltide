import { readApiResponse } from '$lib/api/_api/read-response';
import type { RunStatement } from '$lib/api/types';
import { apiFetch } from '$lib/auth/main/api-fetch';

export async function requestRunStatement(
	invocationId: string,
	statementSequence: number
): Promise<RunStatement> {
	const response: Response = await apiFetch(
		`/api/runs/${encodeURIComponent(invocationId)}/statements/${statementSequence}`
	);
	return readApiResponse<RunStatement>(response, 'run statement');
}
