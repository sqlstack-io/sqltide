import { readApiResponse } from '$lib/api/main/response/read-api-response';
import type { TopicsPayload } from '$lib/topic-browser/types';
import { apiFetch } from '$lib/auth/main/api-fetch';

export async function fetchTopics(signal: AbortSignal): Promise<TopicsPayload> {
	const response: Response = await apiFetch('/api/topics', { signal });
	return readApiResponse<TopicsPayload>(response, 'topics request');
}
