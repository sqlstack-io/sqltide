import { describe, expect, it } from 'vitest';

import { checkResultShapes } from '$lib/quality-monitoring/main/check-result-shapes';

type Recorded = Parameters<typeof checkResultShapes>[0][number];

const PASSED: Recorded = { passed: true, failingRowCount: 0, driftReasons: [] };

describe('the shapes of result a list of checks prints', () => {
	it('given a failing count in the millions on a changed audit when listed then its shape keeps the separators, unit and mark', () => {
		const shapes: string = checkResultShapes([PASSED, null, { passed: false, failingRowCount: 1_234_567, driftReasons: ['definition_changed'] }]);

		expect(shapes.split('\n')).toEqual(['Passed', 'Not run', '0,000,000 rows · changed']);
	});

	it('given counts with the same number of digits when listed then they share one shape, and one row keeps its singular unit', () => {
		const failing: (rows: number) => Recorded = (rows: number): Recorded => ({ passed: false, failingRowCount: rows, driftReasons: [] });

		expect(checkResultShapes([failing(12), failing(47), failing(1)]).split('\n')).toEqual(['00 rows', '0 row']);
	});

	it('given a failed and a passed test on changed definitions, equal in length but not in width, when listed then both are kept', () => {
		const shapes: string = checkResultShapes([{ passed: false, driftReasons: ['execution_changed'] }, { passed: true, driftReasons: ['definition_changed'] }]);

		expect(shapes.split('\n')).toEqual(['Failed · changed', 'Passed · changed']);
	});

	it('given an audit inside its warm-up when listed then it reads as warming up, not as its recorded result', () => {
		const shapes: string = checkResultShapes([{ passed: false, failingRowCount: 3, deferredUntil: '2027-01-02 10:00:00.000', driftReasons: [] }]);

		expect(shapes).toBe('Warming up');
	});

	it('given no checks when listed then there is nothing to reserve room for', () => {
		expect(checkResultShapes([])).toBe('');
	});
});
