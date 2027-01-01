import { readApiResponse } from '$lib/api/_api/read-response';
import { apiFetch } from '$lib/auth/main/api-fetch';

type PlanRequestOptions = {
	allModels?: boolean;
	mixed?: boolean;
	selectors: string[];
	exclude?: string[];
	changed?: boolean;
	includeMissingUpstream?: boolean;
	startTime: string | null;
	deploymentId?: string | null;
	includeReplayCounts?: boolean;
	signal?: AbortSignal;
};

export async function requestPlan(options: PlanRequestOptions): Promise<Record<string, unknown>> {
	const params: URLSearchParams = new URLSearchParams();
	if (options.allModels) params.set('all', 'true');
	if (options.mixed) params.set('mixed', 'true');
	for (const selector of options.selectors) params.append('select', selector);
	for (const excluded of options.exclude ?? []) params.append('exclude', excluded);
	if (options.changed) params.set('changed', 'true');
	if (options.includeMissingUpstream) params.set('include_missing_upstream', 'true');
	if (options.startTime !== null) params.set('start', options.startTime);
	if (options.deploymentId) params.set('deployment', options.deploymentId);
	if (options.includeReplayCounts) params.set('counts', 'true');
	const response: Response = await apiFetch(`/api/plan?${params}`, { signal: options.signal });
	return readApiResponse<Record<string, unknown>>(response, 'plan request');
}
