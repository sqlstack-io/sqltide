import BoxIcon from '@lucide/svelte/icons/box';
import WorkflowIcon from '@lucide/svelte/icons/workflow';
import { selectorSuggestions, type SelectorIcons } from '@sqlstack/dagnet-ui/selector-suggest';

/** The kinds `sqt --select` reads before `:`. */
export const SELECTOR_KINDS: readonly string[] = ['pipeline', 'model', 'kind'];

export const SELECTORS = selectorSuggestions<string>([
	{ type: 'pipeline', hint: 'every model of a pipeline', values: { list: 'pipelines', group: 'Pipelines' } },
	{ type: 'model', hint: 'a model, by name' },
	{ type: 'kind', hint: 'every table or every view model', values: { list: 'kinds', group: 'Kinds' } }
]);

/** The one scope `sqt dev` serves: its project. */
export const PROJECT_SCOPE = { locationId: 'project' };

/** The icons suggestions show for SQLTide's own selector kinds. */
export const SELECTOR_ICONS: SelectorIcons = { pipeline: WorkflowIcon, model: BoxIcon };
