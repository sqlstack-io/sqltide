// Lets DagNet's shared selection bar read `--select` text through `sqt dev`, with SQLTide's own kinds.

import { goto } from '$app/navigation';
import { base } from '$app/paths';
import { page } from '$app/state';
import { useSelectionHost } from '@sqlstack/dagnet-ui/selection/host';
import { setSelectorKinds } from '@sqlstack/dagnet-ui/selection/selector-syntax';
import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import { requestSelection, requestSelectionVocabulary } from '$lib/selection/_api/selection';
import { PROJECT_SCOPE, SELECTOR_ICONS, SELECTOR_KINDS, SELECTORS } from '$lib/selection/constants';

/** A selection's two texts as the terms a command takes. */
function termsOf(selection: { select: string; exclude: string }): { select: string[]; exclude: string[] } {
	return { select: selection.select.split(/\s+/).filter(Boolean), exclude: selection.exclude.split(/\s+/).filter(Boolean) };
}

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
		icons: SELECTOR_ICONS,
		cli: 'sqt',
		nodeNoun: 'model',
		copyCommand: {
			label: 'sqt build --select …',
			format: (selection) => planGrammar().buildCommand({ verb: 'build', ...termsOf(selection), flags: {} })
		},
		get canLaunch() {
			return canAnyPipeline('build.direct.run') || canAnyPipeline('deployment.create');
		},
		launchRefusal: () => null,
		plan: (selection) => {
			void goto(planCommandHref(termsOf(selection)));
		},
		to: (path) => `${base}${path}`
	});
}
