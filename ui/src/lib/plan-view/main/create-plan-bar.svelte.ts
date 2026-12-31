import { untrack } from 'svelte';
import { selectionHost } from '@sqlstack/dagnet-ui/selection/host';
import { createSelection } from '@sqlstack/dagnet-ui/selection/state.svelte';
import type { ParsedPlanLocation } from '$lib/plan-view/types';
import type { Selector } from '$lib/planning/types';

type PlanBarOptions = {
	location(): ParsedPlanLocation;
	setSelectors(selectors: Selector[], exclude: string[]): void;
	setExclude(exclude: string[]): void;
};

type PlanBar = {
	readonly selection: ReturnType<typeof createSelection>;
	/** The models `--exclude` names, as `sqt` reads them; empty until read. */
	readonly excludedModels: string[];
};

const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** The bar holds the text being typed; the plan follows it once the server has read it without a problem. */
export function createPlanBar(options: PlanBarOptions): PlanBar {
	const selection: ReturnType<typeof createSelection> = createSelection({
		initial: untrack(() => ({
			select: options.location().selectors.join(' '),
			exclude: options.location().exclude.join(' ')
		}))
	});
	let excludedModels: string[] = $state.raw([]);
	// The bar and the URL each re-run only their own effect, so neither writes the other's stale text back.
	$effect(() => {
		const typed: string[] = words(selection.select);
		const typedExclude: string[] = words(selection.exclude);
		if (selection.evaluating || selection.problem) return;
		untrack(() => {
			const { selectors, exclude } = options.location();
			if (typed.join(' ') !== selectors.join(' ')) options.setSelectors(typed, typedExclude);
			else if (typedExclude.join(' ') !== exclude.join(' ')) options.setExclude(typedExclude);
		});
	});
	$effect(() => {
		const select: string = options.location().selectors.join(' ');
		const exclude: string = options.location().exclude.join(' ');
		untrack(() => {
			if (select !== words(selection.select).join(' ')) selection.select = select;
			if (exclude !== words(selection.exclude).join(' ')) selection.exclude = exclude;
		});
	});
	$effect(() => {
		const select: string = options.location().exclude.join(' ');
		excludedModels = [];
		if (!select) return;
		let current: boolean = true;
		void selectionHost()
			.evaluateSelection({ locationId: 'project' }, { select, exclude: '', limit: 1000 })
			.then((evaluation) => {
				if (current && !evaluation.error) excludedModels = evaluation.keys;
			})
			.catch(() => {});
		return () => (current = false);
	});
	return {
		selection,
		get excludedModels() {
			return excludedModels;
		}
	};
}
