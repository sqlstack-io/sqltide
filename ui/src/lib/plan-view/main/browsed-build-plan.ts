import type { PlanWarning as BrowsedWarning } from '@sqlstack/dagnet-ui/plan';
import { lineClass, type DiffLine } from '@sqlstack/dagnet-ui/plan-index';
import { sharedReplay } from '$lib/planning/main/shared-replay';
import { STRUCTURED_PLAN_WARNING_CODES } from '$lib/planning/constants';
import type { Plan, PlanChangeRow } from '$lib/planning/types';
import type { BrowsedBuildPlan, BuildPlanEntry } from '$lib/plan-view/types';

type SourceRecreation = Plan['sourceRecreations'][number];

/** The planner's reason for a model the command's `--start-time` alone would rebuild. */
const START_TIME_REASON = 'start time requested';

/**
 * Why a model is rebuilt, without the start time when the line above the list already states it and
 * the model has another reason. A model rebuilt for the start time alone still says so.
 */
function ownReason(reason: string | null, startStated: boolean): string | null {
	if (reason === null || !startStated) return reason;
	const others: string[] = reason.split('; ').filter((part) => part !== START_TIME_REASON);
	return others.length ? others.join('; ') : reason;
}

/** A row's diffs as one list of lines; each diff of another object opens with that object's name. */
function diffLines(row: PlanChangeRow): DiffLine[] | null {
	const lines: DiffLine[] = row.diffs.flatMap((diff) => [
		...(row.diffs.length > 1 || diff.name !== row.name ? [{ text: diff.name, cls: 'hunk' as const }] : []),
		...diff.lines.map((text) => ({ text, cls: lineClass(text) }))
	]);
	return lines.length ? lines : null;
}

/** A recreated source as a row: what changed, then what is recreated, kept and resumed. */
function sourceEntry(recreation: SourceRecreation): BuildPlanEntry {
	const others: string = recreation.otherReaderPipelines.length
		? `; ${recreation.otherReaderPipelines.join(', ')} keep reading ${recreation.landingRelationName}`
		: '';
	return {
		name: recreation.sourceName,
		value: 'recreated',
		detail: [
			`Kafka settings changed: ${recreation.driftedSettings.join(', ')}`,
			`recreates ${recreation.relationName} and ${recreation.landingViewName}`,
			`keeps ${recreation.landingRelationName} and its rows`,
			...(recreation.selectedPipeline === null ? [] : [`rebuilds pipeline:${recreation.selectedPipeline}${others}`]),
			`resumes from the committed offsets of consumer group ${recreation.consumerGroup}`
		],
		diff: null
	};
}

/**
 * A build's plan as the shared plan browser reads it: the rows `sqt plan` lists, each model's
 * warnings with its row, and the other warnings on their own.
 */
export function browsedBuildPlan(plan: Plan): BrowsedBuildPlan {
	const shown: Plan['warnings'] = plan.warnings.filter(
		(warning) => plan.sourceRecreations.length === 0 || !STRUCTURED_PLAN_WARNING_CODES.has(warning.code)
	);
	const listed: Set<string> = new Set([...plan.changes.create, ...plan.changes.rebuild].map((row) => row.name));
	const warnings: BrowsedWarning[] = [];
	const ofModel: Map<string, BrowsedWarning[]> = new Map();
	for (const warning of shown) {
		const model: string | null = warning.relatedModel;
		if (model !== null && listed.has(model)) {
			const mine: BrowsedWarning = { severity: 'warning', message: warning.message, model_name: model };
			warnings.push(mine);
			ofModel.set(model, [...(ofModel.get(model) ?? []), mine]);
		} else if (model !== null && /^[a-z]/.test(warning.message)) {
			// A message that carries on from the model's name reads as one sentence.
			warnings.push({ severity: 'warning', message: `${model} ${warning.message}` });
		} else {
			warnings.push({ severity: 'warning', message: warning.message, ...(model === null ? {} : { model_name: model }) });
		}
	}
	const claimed: Set<string> = new Set();
	// A replay every model shares is said once above the list, as `sqt plan` says it once in a heading.
	const shared: string | null = sharedReplay(plan);
	// The row's short column says which of `sqt plan`'s sections it is from. Its reason goes in the
	// column that wraps, with what happens to it when that differs from row to row.
	const entry: (row: PlanChangeRow, section: string) => BuildPlanEntry = (row, section) => {
		const model: boolean = section !== 'supporting object';
		const own: BrowsedWarning[] = !model || claimed.has(row.name) ? [] : (ofModel.get(row.name) ?? []);
		if (model) claimed.add(row.name);
		const sql: BrowsedWarning[] = row.warning === null ? [] : [{ severity: 'warning', message: row.warning, model_name: row.name }];
		return {
			name: row.name,
			value: section,
			detail: [[ownReason(row.reason, model && shared !== null), model && row.action === shared ? null : row.action].filter(Boolean).join(' · ')],
			warnings: [...own, ...sql],
			diff: diffLines(row)
		};
	};
	return {
		warnings,
		changed: null,
		rows: {
			create: plan.changes.create.map((row) => entry(row, 'create')),
			rebuild: plan.changes.rebuild.map((row) => entry(row, 'rebuild')),
			supporting: plan.changes.supporting.map((row) => entry(row, 'supporting object')),
			sources: plan.sourceRecreations.map(sourceEntry)
		}
	};
}
