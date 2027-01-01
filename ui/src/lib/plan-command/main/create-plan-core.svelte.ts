import { tokenAt } from '@sqlstack/dagnet-ui/command';
import type { Assist } from '@sqlstack/dagnet-ui/command-assist';
import { noOwnPlan, type PageJob } from '@sqlstack/dagnet-ui/plan-page/host';
import { planState, type PlanState } from '@sqlstack/dagnet-ui/plan-page/state.svelte';
import { refusalReader } from '@sqlstack/dagnet-ui/refusal';
import type { Project } from '$lib/domain/types';
import { createPlanResource } from '$lib/plan-command/_helpers/create-plan-resource.svelte';
import { planCommandAssist } from '$lib/plan-command/_helpers/plan-command-assist';
import { planCommandClient } from '$lib/plan-command/_helpers/plan-command-client';
import { suggestedVocabulary } from '$lib/plan-command/_helpers/suggested-vocabulary.svelte';
import { PLAN_BINARY, PLAN_VERBS } from '$lib/plan-command/constants';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import type { CommandPlan, PlanAction, PlanVerb } from '$lib/plan-command/types';
import { PROJECT_SCOPE, SELECTORS } from '$lib/selection/constants';

type PlanCore = PlanState<PlanVerb, PlanAction, CommandPlan, never, PageJob, never, ReturnType<typeof noOwnPlan>, never>;
type PlanCoreReads = {
	project(): Project;
	/** The project's version, which a command is checked and planned against; null until `sqt dev` has one. */
	versionKey(): string | null;
	/** Whether this person may build here. */
	allowed(): boolean;
	/** What they lack when they may not. */
	refusal: string;
	/** In the recorded demo, the commands it has plans for; null in `sqt dev`. */
	demo: (() => string[]) | null;
	/** The time now, which the page keeps. */
	now(): number;
	/** The page's address, and its path below the app's base. */
	url(): URL;
	path(): string;
	/** Goes to a path of the app; `replace` keeps the history entry and the caret. */
	open(path: string, replace: boolean): Promise<void>;
};

/**
 * The shared Plan page's state for `sqt`: its command line, suggestions, checks and plans, read through
 * `sqt dev`. SQLTide has no jobs, so every command is run as typed.
 */
export function createPlanCore(reads: PlanCoreReads): PlanCore {
	const vocabulary: ReturnType<typeof suggestedVocabulary> = suggestedVocabulary(reads.versionKey);
	const nodes: { key: string; kind: string }[] = $derived(reads.project().models.map((model) => ({ key: model.name, kind: model.kind })));
	const client: ReturnType<typeof planCommandClient> = planCommandClient({ modelNames: () => reads.project().models.map((model) => model.name), allowed: reads.allowed, refusal: reads.refusal });
	return planState<PlanVerb, PlanAction, CommandPlan, never, PageJob, never, ReturnType<typeof noOwnPlan>, never>({
		app: {
			get scope() {
				return PROJECT_SCOPE;
			},
			get now() {
				return reads.now();
			},
			get snapshot() {
				const id: string | null = reads.versionKey();
				return id === null ? undefined : { id };
			},
			can: reads.allowed,
			refusal: () => reads.refusal,
			client
		},
		resource: (load) => createPlanResource(() => load(client, PROJECT_SCOPE)),
		get url() {
			return reads.url();
		},
		get path() {
			return reads.path();
		},
		replaceUrl: (path) => void reads.open(path, true),
		open: (path) => reads.open(path, false),
		binary: PLAN_BINARY,
		verbs: PLAN_VERBS,
		parseCommand: planGrammar().parseCommand,
		commandTokens: planGrammar().commandTokens,
		withVerb: planGrammar().withVerb,
		commandJob: () => null,
		adhocDespiteJob: () => false,
		ownPlanKind: () => null,
		jobCommandTokens: () => [],
		ownPlan: noOwnPlan,
		assist: (text, caret, at) => {
			const assist: Assist | null = planCommandAssist().assist(text, caret, { nodes, vocabulary: vocabulary.value, target: reads.project().target, can: reads.allowed, commands: !reads.demo, now: Date.parse(at.today), cursors: null });
			// `sqt` takes models only after `--select`, so a name picked for a word that follows no option brings the option with it.
			return assist?.kind === 'selector' && tokenAt(text, caret).previousFlag === null ? { ...assist, items: assist.items.map((item) => ({ ...item, insert: `--select ${item.insert}` })) } : assist;
		},
		cursorsOf: () => null,
		valuesPending: (word) => vocabulary.pending && word.endsWith(':') && word.slice(0, -1) in SELECTORS.VALUES_OF,
		refusedRange: planCommandAssist().refusedRange,
		refusalOf: refusalReader(PLAN_BINARY),
		adhocErrorText: (error) => error,
		mergePage: (plan) => plan,
		noBuildPlan: 'sqt dev answered this build with no plan.',
		demo: reads.demo && (() => Promise.resolve((reads.demo?.() ?? []).map((command) => planGrammar().commandTokens(command)))),
		newRunId: () => crypto.randomUUID(),
		trackLaunch: () => {}
	});
}
