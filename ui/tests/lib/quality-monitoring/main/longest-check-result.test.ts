import { describe, expect, it } from 'vitest';

import { longestCheckResult } from '$lib/quality-monitoring/main/longest-check-result';

type Recorded = Parameters<typeof longestCheckResult>[0][number];

const PASSED: Recorded = { passed: true, failingRowCount: 0, driftReasons: [] };

describe('the longest result a list of checks prints', () => {
	it('given a failing count in the millions on a changed audit when sized then that whole result is the longest', () => {
		const longest: string = longestCheckResult([PASSED, null, { passed: false, failingRowCount: 1_234_567, driftReasons: ['definition_changed'] }]);

		expect(longest).toBe('1,234,567 rows · changed');
	});

	it('given one failing row when sized then the count keeps its singular unit', () => {
		const longest: string = longestCheckResult([{ passed: false, failingRowCount: 1, driftReasons: [] }]);

		expect(longest).toBe('1 row');
	});

	it('given an audit inside its warm-up when sized then it reads as warming up, not as its recorded result', () => {
		const longest: string = longestCheckResult([{ passed: false, failingRowCount: 3, deferredUntil: '2027-01-02 10:00:00.000', driftReasons: [] }]);

		expect(longest).toBe('Warming up');
	});

	it('given a failed test, which counts no rows, on a changed definition when sized then the word and the mark are both kept', () => {
		const longest: string = longestCheckResult([PASSED, { passed: false, driftReasons: ['execution_changed'] }]);

		expect(longest).toBe('Failed · changed');
	});

	it('given only checks that never ran when sized then the longest is the not-run word, and nothing for an empty list', () => {
		expect(longestCheckResult([null, null])).toBe('Not run');
		expect(longestCheckResult([])).toBe('');
	});
});
