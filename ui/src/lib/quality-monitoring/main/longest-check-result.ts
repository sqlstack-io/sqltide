import { plural } from '@sqlstack/ui-kit/counts';
import { checkResultLabel } from '$lib/status/constants';

type RecordedResult = { passed: boolean; failingRowCount?: number; deferredUntil?: string | null; driftReasons: readonly unknown[] } | null;

// What the Result column prints for one check.
function resultText(result: RecordedResult): string {
	const changed: string = result?.driftReasons.length ? ' · changed' : '';
	if (!result) return checkResultLabel.not_run;
	if (result.deferredUntil) return checkResultLabel.warming_up + changed;
	if (result.passed) return checkResultLabel.passed + changed;
	return (result.failingRowCount === undefined ? checkResultLabel.failed : plural(result.failingRowCount, 'row')) + changed;
}

/**
 * The longest text the Result column of a list of checks prints, such as a failing count in the millions on a check
 * whose definition changed. Every row's Result cell reserves room for it, so the column is as wide as its widest
 * result and none runs over the next column.
 */
export function longestCheckResult(results: readonly RecordedResult[]): string {
	return results.map(resultText).reduce((longest, text) => (text.length > longest.length ? text : longest), '');
}
