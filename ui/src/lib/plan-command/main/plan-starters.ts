import FileDiffIcon from '@lucide/svelte/icons/file-diff';
import FlaskConicalIcon from '@lucide/svelte/icons/flask-conical';
import HistoryIcon from '@lucide/svelte/icons/history';
import ListFilterIcon from '@lucide/svelte/icons/list-filter';
import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
import WorkflowIcon from '@lucide/svelte/icons/workflow';
import type { PlanStarter } from '@sqlstack/dagnet-ui/plan-page/plan-empty.svelte';
import { plural } from '@sqlstack/ui-kit/counts';
import type { Project } from '$lib/domain/types';

/** The starting points the Plan page offers before a command is entered, worded for this project's pipelines. */
export function planStarters(project: Project): PlanStarter[] {
	const direct: number = project.pipelines.filter((pipeline) => pipeline.mode === 'direct').length;
	const replayed: string | null = project.pipelines.find((pipeline) => pipeline.sourceName !== null)?.name ?? null;
	const changed: PlanStarter =
		direct === 0
			? { label: 'Build what changed', about: 'Every model; the plan stages only the ones that changed.', command: 'sqt build --all', open: false, icon: FileDiffIcon }
			: {
					label: 'Build what changed',
					about:
						direct === project.pipelines.length
							? 'Models changed since their last build, and the models that read them.'
							: 'Direct-mode models changed since their last build, and the models that read them. Virtual models are left as they are.',
					command: 'sqt build --changed',
					open: false,
					icon: FileDiffIcon
				};
	return [
		changed,
		{ label: 'Build a pipeline', about: `One of ${plural(project.pipelines.length, 'pipeline')}, with everything that reads it.`, command: 'sqt build --select pipeline:', open: true, icon: WorkflowIcon },
		{ label: 'Build a selection', about: 'Models by name, pipeline or kind.', command: 'sqt build --select ', open: true, icon: ListFilterIcon },
		{ label: 'Test a selection', about: 'The tests of the models you pick.', command: 'sqt test --select ', open: true, icon: FlaskConicalIcon },
		{ label: 'Audit a selection', about: 'The audits of the models you pick, on live data.', command: 'sqt audit --select ', open: true, icon: ShieldCheckIcon },
		...(replayed ? [{ label: 'Replay from a time', about: 'A pipeline rebuilt from a start time, not from everything retained.', command: `sqt build --select pipeline:${replayed} --start-time `, open: true, icon: HistoryIcon }] : [])
	];
}
