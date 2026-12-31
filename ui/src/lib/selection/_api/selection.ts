import type { SelectionVocabulary } from '@sqlstack/dagnet-ui/selection/types';
import { toSelectionEvaluation } from '@sqlstack/dagnet-ui/selection/wire';
import { readApiResponse } from '$lib/api/main/response/read-api-response';
import { apiFetch } from '$lib/auth/main/api-fetch';

type WireEvaluation = Parameters<typeof toSelectionEvaluation>[0];
type SelectionRequest = { select?: string; exclude?: string; offset?: number; limit: number };
type WireVocabulary = { snapshot_id?: string | null; pipelines?: unknown; kinds?: unknown };

export async function requestSelection(
	request: SelectionRequest
): Promise<ReturnType<typeof toSelectionEvaluation>> {
	const query: URLSearchParams = new URLSearchParams({ limit: String(request.limit) });
	if (request.select) query.set('select', request.select);
	if (request.exclude) query.set('exclude', request.exclude);
	if (request.offset) query.set('offset', String(request.offset));
	const response: Response = await apiFetch(`/api/selection?${query}`);
	return toSelectionEvaluation(await readApiResponse<WireEvaluation>(response, 'selection'));
}

export async function requestSelectionVocabulary(): Promise<SelectionVocabulary> {
	const response: Response = await apiFetch('/api/selection/vocabulary');
	const wire: WireVocabulary = await readApiResponse<WireVocabulary>(response, 'selection vocabulary');
	// The shared type indexes its lists by any name, which a literal with `snapshotId` beside them can't state.
	return {
		snapshotId: wire.snapshot_id ?? null,
		tags: [],
		pipelines: wire.pipelines,
		kinds: wire.kinds
	} as unknown as SelectionVocabulary;
}
