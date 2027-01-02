import { commandAssist, type AssistData } from '@sqlstack/dagnet-ui/command-assist';
import { retainedFact, startTimeItems } from '$lib/plan-command/_helpers/start-time-values';
import { PLAN_BINARY, PLAN_VERBS, START_TIME_TITLE } from '$lib/plan-command/constants';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import type { PlanAction, PlanList, PlanVerb } from '$lib/plan-command/types';
import { SELECTORS } from '$lib/selection/constants';

/** What the suggestions read: the shared data, and since when the sources of what the command selects hold rows. */
export type PlanAssistData = AssistData<PlanList, PlanAction> & { retainedFrom: number | null };
type PlanAssist = ReturnType<typeof commandAssist<PlanVerb, PlanAction, PlanList, PlanAssistData>>;

let assist: PlanAssist | null = null;

/** What the command line suggests at the caret, and where a refused word sits in it. */
export function planCommandAssist(): PlanAssist {
	assist ??= commandAssist<PlanVerb, PlanAction, PlanList, PlanAssistData>({
		binary: PLAN_BINARY,
		verbs: PLAN_VERBS,
		verbSpec: planGrammar().verbSpec,
		flagSpec: planGrammar().flagSpec,
		parseCommand: planGrammar().parseCommand,
		commandJob: () => null,
		selectorOf: (key) => key,
		// The selection bar's suggestions index their lists by any name; the command line's vocabulary names its two.
		suggest: (typed, vocabulary, names) => SELECTORS.suggest(typed, vocabulary as Parameters<typeof SELECTORS.suggest>[1], names),
		valuesOf: SELECTORS.VALUES_OF as Readonly<Record<string, PlanList>>,
		takesSelector: () => true,
		listedKinds: [],
		withheld: '',
		variables: { projectFile: 'sqltide_project.toml', hiddenTitle: '', readUndeclared: '', readers: () => [] },
		valueFlags: [
			{
				flag: '--start-time',
				gate: 'run.adhoc',
				// The times worth starting a replay from. A source that holds no rows yet has none to offer.
				list: (_parts, _job, data) =>
					data.retainedFrom === null
						? null
						: { title: START_TIME_TITLE, items: startTimeItems(data.retainedFrom, data.now ?? Date.now()), miss: () => 'Write a time as `2027-01-01T00:00:00Z`, or pick one' },
				count: (data) => (data.retainedFrom === null ? null : retainedFact(data.retainedFrom, data.now ?? Date.now())),
				overrides: () => null
			}
		]
	});
	return assist;
}
