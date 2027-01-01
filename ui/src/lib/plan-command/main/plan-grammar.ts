import { commandGrammar } from '@sqlstack/dagnet-ui/command';
import { PLAN_BINARY, PLAN_VERBS } from '$lib/plan-command/constants';
import type { PlanAction, PlanVerb } from '$lib/plan-command/types';

type PlanGrammar = ReturnType<typeof commandGrammar<PlanVerb, PlanAction>>;

let grammar: PlanGrammar | null = null;

/** `sqt`'s commands, read by their table. */
export function planGrammar(): PlanGrammar {
	grammar ??= commandGrammar<PlanVerb, PlanAction>(PLAN_BINARY, PLAN_VERBS);
	return grammar;
}
