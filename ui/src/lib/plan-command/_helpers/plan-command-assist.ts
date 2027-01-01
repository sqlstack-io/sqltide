import { commandAssist, type AssistData } from '@sqlstack/dagnet-ui/command-assist';
import { PLAN_BINARY, PLAN_VERBS } from '$lib/plan-command/constants';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import type { PlanAction, PlanList, PlanVerb } from '$lib/plan-command/types';
import { SELECTORS } from '$lib/selection/constants';

type PlanAssist = ReturnType<typeof commandAssist<PlanVerb, PlanAction, PlanList, AssistData<PlanList, PlanAction>>>;

let assist: PlanAssist | null = null;

/** What the command line suggests at the caret, and where a refused word sits in it. */
export function planCommandAssist(): PlanAssist {
	assist ??= commandAssist<PlanVerb, PlanAction, PlanList, AssistData<PlanList, PlanAction>>({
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
		valueFlags: []
	});
	return assist;
}
