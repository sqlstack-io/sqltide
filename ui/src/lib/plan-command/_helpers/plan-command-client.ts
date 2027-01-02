import type { PageJob, PlanAnswer, PlanCheck, PlanPageClient } from '@sqlstack/dagnet-ui/plan-page/host';
import { fetchPlan } from '$lib/api/main/planning/fetch-plan';
import { planCommandRequest } from '$lib/plan-command/main/plan-command-request';
import type { CommandPlan, PlanAction, PlanCommandProblem, PlanCommandRequest, PlanVerb } from '$lib/plan-command/types';
import { readSelection } from '$lib/selection/main/read-selection';

type PlanCommandReads = {
	/** Every model's name, which `--all` selects. */
	modelNames(): string[];
	/** Whether this person may build here, and what they lack when they may not. */
	allowed(): boolean;
	refusal: string;
};

type Selected = { keys: string[]; error: string | null };
type CheckOf = (selection: string[], error: string | null, word?: { word: number; token: string } | null) => PlanCheck<PlanVerb, PlanAction>;

/** The most models one selection read brings, as `sqt dev` pages them. */
const SELECTION_LIMIT = 10_000;

/**
 * The shared Plan page's calls to `sqt dev`: what a command selects, and a build's plan. Nothing is paged or
 * cancelled, SQLTide has no jobs, and the page starts its own runs, so the rest refuse.
 */
export function planCommandClient(reads: PlanCommandReads): PlanPageClient<PlanVerb, PlanAction, CommandPlan, never, PageJob, never> {
	return {
		async checkAdhocRun(_scope, request): Promise<PlanCheck<PlanVerb, PlanAction>> {
			const allowed: boolean = reads.allowed();
			const asked: PlanCommandRequest | PlanCommandProblem = planCommandRequest(request.command);
			const verb: PlanVerb | null = 'verb' in asked ? asked.verb : null;
			// The options the command sets, which the page shows as chips beside the plan's views. A start time is not
			// among them: the plan's own chip says where the replay starts.
			const options: Record<string, unknown> = 'verb' in asked ? { all: asked.allModels, changed: asked.changed, mixed: asked.mixed, include_missing_upstream: asked.includeMissingUpstream, deployment_id: asked.deploymentId } : {};
			const settings: Record<string, unknown> = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== false && value !== null));
			const check: CheckOf = (selection, error, word = null) => ({
				verb,
				selection,
				writeSet: verb === 'build' ? selection : [],
				settings,
				variables: [],
				permissions: [{ action: 'run.adhoc', allowed, reason: allowed ? null : reads.refusal }],
				error,
				errorLocation: word && { ...word, start: 0, end: word.token.length },
				launchable: !error && allowed,
				stillRunning: []
			});
			if ('message' in asked) return check([], asked.message, asked.word === null ? null : { word: asked.word, token: asked.token });
			// What `--changed` selects is the plan's to say.
			if (asked.changed && !asked.selectors.length) return check([], null);
			const selected: Selected = await selectionOf(asked, reads.modelNames());
			if (selected.error === null) return check(selected.keys, null);
			const named: string | undefined = /'([^']+)'/.exec(selected.error)?.[1];
			const word: number = named === undefined ? -1 : request.command.findIndex((token) => token.split(',').some((part) => part.replace(/^\+|\+$/g, '') === named));
			return check([], named !== undefined && /^Unknown selected/.test(selected.error) ? `Nothing matches \`${named}\`` : selected.error, word < 0 ? null : { word, token: request.command[word] });
		},
		async planBuild(_scope, command, options): Promise<PlanAnswer<CommandPlan>> {
			const asked: PlanCommandRequest | PlanCommandProblem = planCommandRequest(command);
			if ('message' in asked) return { plan: null, error: asked.message };
			try {
				const plan: CommandPlan = await fetchPlan({ ...asked, signal: options?.signal });
				// A plan with nothing to stage or recreate has nothing for Run to start; the page's foot says so.
				const idle: boolean = !plan.phases.some((phase) => phase.modelNames.length) && !plan.sourceRecreations.length;
				return { plan: idle ? { ...plan, blockedReason: 'Nothing changes, so there is nothing to build' } : plan, error: null };
			} catch (caught) {
				if (options?.signal?.aborted) throw caught;
				return { plan: null, error: caught instanceof Error ? caught.message : String(caught) };
			}
		},
		planRows: () => Promise.reject(new Error('A SQLTide plan has no pages')),
		cancelPlan: async () => {},
		leavePlan: () => {},
		getJob: async () => null,
		launchAdhocRun: () => Promise.reject(new Error('The Plan page starts its own runs')),
		launchJob: () => Promise.reject(new Error('SQLTide has no jobs')),
		launchJobFromScratch: () => Promise.reject(new Error('SQLTide has no jobs'))
	};
}

/** The models a command names, less the ones it leaves out, or why `sqt dev` refuses the selection. */
async function selectionOf(asked: PlanCommandRequest, everyModel: string[]): Promise<Selected> {
	const whole: boolean = !asked.selectors.length;
	if (whole && !asked.exclude.length) return { keys: everyModel, error: null };
	// With nothing named, every model is selected: the exclusions are read on their own and taken away.
	const answer: Awaited<ReturnType<typeof readSelection>> = await readSelection(whole ? { select: asked.exclude.join(' '), limit: SELECTION_LIMIT } : { select: asked.selectors.join(' '), exclude: asked.exclude.join(' '), limit: SELECTION_LIMIT });
	if (answer.error) return { keys: [], error: answer.error.message };
	if (!whole) return { keys: answer.keys, error: null };
	const left: Set<string> = new Set(answer.keys);
	return { keys: everyModel.filter((name) => !left.has(name)), error: null };
}
