import { startBuild } from '$lib/api/main/build/start-build';
import { runCheck } from '$lib/api/main/quality/run-check';
import type { BuildStartResult } from '$lib/api/types';
import type { CommandPlan, PlanCommandRequest } from '$lib/plan-command/types';

/**
 * Starts what the command on the Plan page asks for and answers with the page that shows it: the build's run,
 * or the Quality page once the tests or audits have run. `confirmations` are the protected pipelines' typed words.
 */
export async function runPlanCommand(asked: PlanCommandRequest, plan: CommandPlan | null, confirmations: string[]): Promise<string | null> {
	if (asked.verb !== 'build') {
		await runCheck({ kind: 'selected', check: asked.verb, select: asked.selectors, exclude: asked.exclude });
		return asked.verb === 'test' ? '/quality?tab=tests' : '/quality';
	}
	if (!plan?.fingerprint) return null;
	const started: BuildStartResult = await startBuild(
		asked.selectors,
		asked.startTime,
		confirmations,
		plan.mode === 'virtual' ? plan.deploymentId : null,
		asked.changed,
		asked.includeMissingUpstream,
		{ allModels: asked.allModels, mixed: asked.mixed, fingerprint: plan.fingerprint, mixedDeploymentId: plan.mode === 'mixed' ? plan.deploymentId : null },
		asked.exclude
	);
	return `/runs/${started.invocationId}?live=1`;
}
