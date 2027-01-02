import type { FlagSpec, RefusedFlag, VerbSpec } from '@sqlstack/dagnet-ui/command';
import { NO_BUILD_SCOPE, PLAN_BINARY, PLAN_VALUE_NEEDED, PLAN_VERBS } from '$lib/plan-command/constants';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import type { PlanAction, PlanCommandProblem, PlanCommandRequest, PlanVerb } from '$lib/plan-command/types';

/** The options a command gave, each read with its values. */
type OptionsRead = { switches: Set<string>; texts: Map<string, string>; select: string[]; exclude: string[] };

/**
 * What a command asks `sqt dev` for, or the first word of it the page can't take. `command` is its words after `sqt`.
 * The words are read as the terminal reads them, so the plan and the run are of the command on screen: every option
 * is taken with its value wherever it stands, or the command is refused. Nothing is left out.
 */
export function planCommandRequest(command: string[]): PlanCommandRequest | PlanCommandProblem {
	const verb: PlanVerb | undefined = PLAN_VERBS.find((spec) => spec.name === command[0])?.name;
	if (verb === undefined) return { message: `No command ${PLAN_BINARY} ${command[0] ?? ''}`.trimEnd(), word: command.length ? 0 : null, token: command[0] ?? '' };
	const read: OptionsRead | PlanCommandProblem = optionsRead(verb, command);
	if ('message' in read) return read;
	const request: PlanCommandRequest = {
		verb,
		allModels: read.switches.has('--all'),
		mixed: read.switches.has('--mixed'),
		selectors: read.select,
		exclude: read.exclude,
		changed: read.switches.has('--changed'),
		includeMissingUpstream: read.switches.has('--include-missing-upstream'),
		startTime: read.texts.get('--start-time') ?? null,
		deploymentId: read.texts.get('--deployment-id') ?? null
	};
	if (verb === 'build' && !request.allModels && !request.changed && !request.selectors.length) return { message: NO_BUILD_SCOPE, word: null, token: '' };
	return request;
}

/** Every option of the command with its values, or the first word that can't be taken and why. */
function optionsRead(verb: PlanVerb, command: string[]): OptionsRead | PlanCommandProblem {
	const read: OptionsRead = { switches: new Set(), texts: new Map(), select: [], exclude: [] };
	let word: number = 1;
	while (word < command.length) {
		const token: string = command[word];
		const name: string | null = optionNamed(verb, token);
		if (name === null) return { message: verb === 'test' ? 'Test file paths work in the terminal only. Put --select before a model name' : `Put --select before ${token}`, word, token };
		const spec: FlagSpec<PlanAction> | undefined = planGrammar().flagSpec(verb, name);
		if (spec === undefined) return { message: notTaken(verb, name), word, token };
		const attached: string | null = token.length > name.length ? token.slice(name.length + 1) : null;
		if (spec.type === 'bool') {
			if (attached !== null) return { message: `${spec.flag} takes no value`, word, token };
			read.switches.add(spec.flag);
			word += 1;
			continue;
		}
		// `--flag=value` carries its one value; otherwise the words up to the next option are its values, one unless it selects.
		const values: string[] = attached === null ? [] : [attached];
		let next: number = word + 1;
		while (attached === null && next < command.length && optionNamed(verb, command[next]) === null && (spec.type === 'selector' || !values.length)) values.push(command[next++]);
		if (!values.length || values.some((value) => !value.trim())) return { message: PLAN_VALUE_NEEDED[spec.flag] ?? `${spec.flag} needs a value after it`, word, token };
		if (spec.type === 'selector') (spec.dest === 'exclude' ? read.exclude : read.select).push(...values);
		else read.texts.set(spec.flag, values[0]);
		word = next;
	}
	return read;
}

/**
 * The option a word names, before any `=`, as the terminal decides it; null for a value. A word that starts with `-`
 * names an option unless it is a lone `-`, a negative number or a quoted phrase.
 */
function optionNamed(verb: PlanVerb, word: string): string | null {
	if (word.length < 2 || !word.startsWith('-')) return null;
	const name: string = word.includes('=') ? word.slice(0, word.indexOf('=')) : word;
	if (planGrammar().flagSpec(verb, name)) return name;
	return /^-(\d+|\d*\.\d+)$/.test(word) || word.includes(' ') ? null : name;
}

/** Why the page doesn't take an option that `sqt dev` doesn't run from here. */
function notTaken(verb: PlanVerb, name: string): string {
	const spec: VerbSpec<PlanVerb, PlanAction> = planGrammar().verbSpec(verb);
	const refused: RefusedFlag | undefined = spec.refused.find((flag) => flag.flag === name || flag.aliases.includes(name));
	if (refused) return refused.reason;
	// The terminal takes the start of an option's name when only one option starts so; the page asks for the whole name.
	const started: string[] = name.startsWith('--') ? [...spec.flags, ...spec.refused].map((flag) => flag.flag).filter((flag) => flag.startsWith(name)) : [];
	return started.length === 1 && planGrammar().flagSpec(verb, started[0]) ? `Write ${started[0]} in full` : `${PLAN_BINARY} ${verb} has no option ${name}`;
}
