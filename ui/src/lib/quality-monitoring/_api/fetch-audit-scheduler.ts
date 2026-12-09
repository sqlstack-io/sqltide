import { readApiResponse } from '$lib/api/main/response/read-api-response';
import type { AuditSchedulerPayload } from '$lib/quality-monitoring/types';
import { apiFetch } from '$lib/auth/main/api-fetch';

export async function fetchAuditScheduler(signal?: AbortSignal): Promise<AuditSchedulerPayload> {
	const response: Response = await apiFetch('/api/audit-scheduler', { signal });
	return readApiResponse<AuditSchedulerPayload>(response, 'audit scheduler');
}
