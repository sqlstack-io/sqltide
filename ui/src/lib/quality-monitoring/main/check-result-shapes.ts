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
 * Every shape of result the Result column of a list of checks prints, one per line, each digit drawn as a zero:
 * "Passed", "Not run", "0,000,000 rows · changed". Each row's Result cell reserves the width of the widest line, so
 * the column is as wide as its widest result and none runs over the next column. Two results of the same length can
 * differ in width ("Failed · changed", "Passed · changed"), so every shape is kept, not only the longest.
 */
export function checkResultShapes(results: readonly RecordedResult[]): string {
	return [...new Set(results.map((result) => resultText(result).replace(/\d/g, '0')))].join('\n');
}
