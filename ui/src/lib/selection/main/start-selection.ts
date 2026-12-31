// Lets DagNet's shared selection bar read `--select` text through `sqt dev`, with SQLTide's own kinds.

import { goto } from '$app/navigation';
import { base } from '$app/paths';
import { page } from '$app/state';
import BoxIcon from '@lucide/svelte/icons/box';
import WorkflowIcon from '@lucide/svelte/icons/workflow';
import { useSelectionHost } from '@sqlstack/dagnet-ui/selection/host';
import { setSelectorKinds } from '@sqlstack/dagnet-ui/selection/selector-syntax';
import type { SelectionVocabulary } from '@sqlstack/dagnet-ui/selection/types';
import { toSelectionEvaluation } from '@sqlstack/dagnet-ui/selection/wire';
import { selectorSuggestions } from '@sqlstack/dagnet-ui/selector-suggest';
import { readApiResponse } from '$lib/api/_api/read-response';
import { apiFetch } from '$lib/auth/main/api-fetch';
import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';

/** The kinds `sqt --select` reads before `:`. */
const SELECTOR_KINDS: readonly string[] = ['pipeline', 'model', 'kind'];

const SELECTORS = selectorSuggestions<string>([
	{ type: 'pipeline', hint: 'every model of a pipeline', values: { list: 'pipelines', group: 'Pipelines' } },
	{ type: 'model', hint: 'a model, by name' },
	{ type: 'kind', hint: 'every table or every view model', values: { list: 'kinds', group: 'Kinds' } }
]);

/** The one scope `sqt dev` serves: its project. */
const PROJECT_SCOPE = { locationId: 'project' };

type WireEvaluation = Parameters<typeof toSelectionEvaluation>[0];

/** Called once as the app starts, before a page creates a selection. */
export function startSelection(): void {
	setSelectorKinds(SELECTOR_KINDS);
	useSelectionHost({
		get url() {
			return page.url;
		},
		goto: (url, options) => goto(url, options),
		scope: PROJECT_SCOPE,
		readOnly: import.meta.env.VITE_SQLTIDE_DEMO === '1',
		recentKey: 'sqltide.selection.recent',
		supports: () => true,
		async evaluateSelection(_scope, request) {
			const query = new URLSearchParams({ limit: String(request.limit) });
			if (request.select) query.set('select', request.select);
			if (request.exclude) query.set('exclude', request.exclude);
			if (request.offset) query.set('offset', String(request.offset));
			const response: Response = await apiFetch(`/api/selection?${query}`);
			return toSelectionEvaluation(await readApiResponse<WireEvaluation>(response, 'selection'));
		},
		async selectionVocabulary(): Promise<SelectionVocabulary> {
			const response: Response = await apiFetch('/api/selection/vocabulary');
			const wire = await readApiResponse<Record<string, unknown>>(response, 'selection vocabulary');
			// The shared type indexes its lists by any name, which a literal with `snapshotId` beside them can't state.
			return { snapshotId: wire.snapshot_id ?? null, tags: [], pipelines: wire.pipelines, kinds: wire.kinds } as unknown as SelectionVocabulary;
		},
		suggestions: SELECTORS,
		icons: { pipeline: WorkflowIcon, model: BoxIcon },
		cli: 'sqt',
		get canLaunch() {
			return canAnyPipeline('build.direct.run') || canAnyPipeline('deployment.create');
		},
		launchRefusal: () => null,
		plan: (selection) => {
			const url = new URL(`${base}/plan`, page.url);
			for (const token of selection.select.split(/\s+/).filter(Boolean)) url.searchParams.append('select', token);
			void goto(url);
		},
		to: (path) => `${base}${path}`
	});
}
