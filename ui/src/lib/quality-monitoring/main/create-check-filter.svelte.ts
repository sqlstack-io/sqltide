import { createSelection, type SelectionState } from '@sqlstack/dagnet-ui/selection/state.svelte';
import type { Audit, Project, SqlTest } from '$lib/domain/types';
import type { CheckFilter, CheckResultFilter } from '$lib/quality-monitoring/types';

type Outcome = { passed: boolean; deferredUntil?: string | null } | null | undefined;

type OpenCheck = { outcome: Outcome; models: string[] };

const RESULTS: { value: CheckResultFilter; label: string }[] = [
	{ value: 'all', label: 'All' },
	{ value: 'failing', label: 'Failing' },
	{ value: 'passing', label: 'Passing' }
];

// A check that has never run, or is still warming up, is neither passing nor failing, so it only shows under "All".
function resultIs(outcome: Outcome, result: CheckResultFilter): boolean {
	if (result === 'all') return true;
	if (!outcome || outcome.deferredUntil) return false;
	return result === 'passing' ? outcome.passed : !outcome.passed;
}

/** What the Quality toolbar lists: the audits and tests that pass its search box, model selection, result filter and "Attached to". */
export function createCheckFilter(project: Project, showsTests: () => boolean): CheckFilter {
	let query = $state<string>('');
	let result = $state<CheckResultFilter>('all');
	let attached = $state<string[]>([]);
	const open = $derived<OpenCheck[]>(
		showsTests()
			? project.tests.map((test) => ({ outcome: test.result, models: test.targets }))
			: project.audits.map((audit) => ({ outcome: audit.result, models: audit.referencedModels }))
	);
	const models = $derived.by<CheckFilter['models']>(() => {
		const counts: Map<string, number> = new Map();
		for (const check of open) for (const model of check.models) counts.set(model, (counts.get(model) ?? 0) + 1);
		return [...counts].map(([value, count]) => ({ value, count })).sort((left, right) => left.value.localeCompare(right.value));
	});
	const checked = $derived<ReadonlySet<string>>(new Set(models.map((model) => model.value)));
	// The models whose checks are listed: a selection, as `sqt` reads one, counted among the models that have checks.
	const selection: SelectionState = createSelection({ url: true, within: () => checked });

	function listed(name: string, models: string[]): boolean {
		const text: string = query.trim().toLowerCase();
		if (text && ![name, ...models].some((value) => value.toLowerCase().includes(text))) return false;
		if (attached.length > 0 && !models.some((model) => attached.includes(model))) return false;
		return models.length === 0 ? selection.hasName(null) : models.some((model) => selection.hasName(model));
	}

	const audits = $derived<Audit[]>(project.audits.filter((audit) => resultIs(audit.result, result) && listed(audit.name, audit.referencedModels)));
	const tests = $derived<SqlTest[]>(project.tests.filter((test) => resultIs(test.result, result) && listed(test.name, test.targets)));
	// "All" counts checks, which are known with the project; passing and failing wait for the recorded results.
	const results = $derived<CheckFilter['results']>(
		RESULTS.map((option) => ({ ...option, count: option.value === 'all' || project.checkResultsArrived ? open.filter((check) => resultIs(check.outcome, option.value)).length : undefined }))
	);

	return {
		selection,
		get query() {
			return query;
		},
		set query(value: string) {
			query = value;
		},
		get result() {
			return result;
		},
		set result(value: CheckResultFilter) {
			result = value;
		},
		get attached() {
			return attached;
		},
		set attached(value: string[]) {
			attached = value;
		},
		get audits() {
			return audits;
		},
		get tests() {
			return tests;
		},
		get models() {
			return models;
		},
		get results() {
			return results;
		},
		get resultsArrived() {
			return project.checkResultsArrived;
		}
	};
}
