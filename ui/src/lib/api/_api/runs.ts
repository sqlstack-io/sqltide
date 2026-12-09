import { readApiResponse } from '$lib/api/_api/read-response';
import type { RunRecord } from '$lib/api/types';
import { apiFetch } from '$lib/auth/main/api-fetch';

export async function requestRuns(signal?: AbortSignal): Promise<RunRecord[]> {
	const response: Response = await apiFetch('/api/runs', { signal });
	return readApiResponse<RunRecord[]>(response, 'runs request');
}
