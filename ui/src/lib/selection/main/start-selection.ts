// Lets DagNet's shared selection bar read `--select` text through `sqt dev`, with SQLTide's own kinds.

import { goto } from '$app/navigation';
import { base } from '$app/paths';
import { page } from '$app/state';
import BoxIcon from '@lucide/svelte/icons/box';
import WorkflowIcon from '@lucide/svelte/icons/workflow';
import { useSelectionHost } from '@sqlstack/dagnet-ui/selection/host';
import { setSelectorKinds } from '@sqlstack/dagnet-ui/selection/selector-syntax';
import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
import { requestSelection, requestSelectionVocabulary } from '$lib/selection/_api/selection';
import { PROJECT_SCOPE, SELECTOR_KINDS, SELECTORS } from '$lib/selection/constants';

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
		evaluateSelection: (_scope, request) => requestSelection(request),
		selectionVocabulary: () => requestSelectionVocabulary(),
		suggestions: SELECTORS,
		icons: { pipeline: WorkflowIcon, model: BoxIcon },
		cli: 'sqt',
		get canLaunch() {
			return canAnyPipeline('build.direct.run') || canAnyPipeline('deployment.create');
		},
		launchRefusal: () => null,
		plan: (selection) => {
			const url: URL = new URL(`${base}/plan`, page.url);
			for (const token of selection.select.split(/\s+/).filter(Boolean)) url.searchParams.append('select', token);
			void goto(url);
		},
		to: (path) => `${base}${path}`
	});
}
