import type { CommandParts, RefusedFlag, VerbSpec } from '@sqlstack/dagnet-ui/command';
import { NO_BUILD_SCOPE, PLAN_BINARY, PLAN_VERBS } from '$lib/plan-command/constants';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import type { PlanAction, PlanCommandProblem, PlanCommandRequest, PlanVerb } from '$lib/plan-command/types';

/** What a command asks `sqt dev` for, or the first word of it the page can't take. `command` is its words after `sqt`. */
export function planCommandRequest(command: string[]): PlanCommandRequest | PlanCommandProblem {
	const verb: PlanVerb | undefined = PLAN_VERBS.find((spec) => spec.name === command[0])?.name;
	if (verb === undefined) return { message: `No command ${PLAN_BINARY} ${command[0] ?? ''}`.trimEnd(), word: command.length ? 0 : null, token: command[0] ?? '' };
	const refused: PlanCommandProblem | null = refusedWord(verb, command);
	if (refused !== null) return refused;
	const parts: CommandParts<PlanVerb> = planGrammar().parseCommand([PLAN_BINARY, ...command].map(quoted).join(' '));
	const flags: Record<string, string | true> = parts.flags;
	const request: PlanCommandRequest = {
		verb,
		allModels: flags['--all'] === true,
		mixed: flags['--mixed'] === true,
		selectors: parts.select,
		exclude: parts.exclude,
		changed: flags['--changed'] === true,
		includeMissingUpstream: flags['--include-missing-upstream'] === true,
		startTime: textOf(flags['--start-time']),
		deploymentId: textOf(flags['--deployment-id'])
	};
	if (verb === 'build' && !request.allModels && !request.changed && !request.selectors.length) return { message: NO_BUILD_SCOPE, word: null, token: '' };
	return request;
}

/** The first option the command's verb doesn't take on this page, with why. */
function refusedWord(verb: PlanVerb, command: string[]): PlanCommandProblem | null {
	const spec: VerbSpec<PlanVerb, PlanAction> = planGrammar().verbSpec(verb);
	for (let word = 1; word < command.length; word++) {
		const token: string = command[word];
		if (!token.startsWith('-') || /^-\d/.test(token)) continue;
		const name: string = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
		if (planGrammar().flagSpec(verb, name)) continue;
		const known: RefusedFlag | undefined = spec.refused.find((refused) => refused.flag === name || refused.aliases.includes(name));
		return { message: known?.reason ?? `${PLAN_BINARY} ${verb} has no option ${name}`, word, token };
	}
	return null;
}

/** An option's value, for an option that was given one. */
function textOf(value: string | true | undefined): string | null {
	return typeof value === 'string' ? value : null;
}

/** A word as the grammar reads it back. */
function quoted(word: string): string {
	return word && !/[\s'"\\]/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}
