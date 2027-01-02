import type { Item } from '@sqlstack/dagnet-ui/command-assist';
import { describe, expect, it } from 'vitest';

import { startTimeItems, startTimeOf } from '$lib/plan-command/_helpers/start-time-values';

const at = (text: string): number => Date.parse(text);

describe('the times --start-time suggests', () => {
	it('given a day and six hours retained when listed then the earliest comes first and only the times still retained follow', () => {
		const items: Item[] = startTimeItems(at('2026-12-31T18:58:33.400Z'), at('2027-01-02T00:37:20Z'));

		expect(items.map((item) => [item.insert, item.facts.map((fact) => fact.text)])).toEqual([
			['2026-12-31T18:58:34Z', ['Earliest retained', '1d 6h ago']],
			['2027-01-01T23:37:00Z', ['1h ago']],
			['2027-01-01T18:37:00Z', ['6h ago']],
			['2027-01-01T00:37:00Z', ['1d ago']]
		]);
		expect(items.every((item) => item.label === item.insert)).toBe(true);
	});

	it('given retention that ends exactly six hours back when listed then six hours ago is left out', () => {
		const items: Item[] = startTimeItems(at('2027-01-01T18:37:00Z'), at('2027-01-02T00:37:59Z'));

		expect(items.map((item) => item.key)).toEqual(['earliest', '1h']);
	});

	it('given more than a week retained when listed then every time is offered', () => {
		const items: Item[] = startTimeItems(at('2026-12-20T00:00:00Z'), at('2027-01-02T00:00:00Z'));

		expect(items.map((item) => item.key)).toEqual(['earliest', '1h', '6h', '1d', '3d', '7d']);
		expect(items.at(-1)?.insert).toBe('2026-12-26T00:00:00Z');
	});
});

describe('a --start-time value written whole', () => {
	interface TestCase {
		readonly description: string;
		readonly typed: string;
		/** The time it means; null for a value `sqt` would not take. */
		readonly expected: number | null;
	}

	it.each<TestCase>([
		{ description: 'a date', typed: '2027-01-01', expected: at('2027-01-01T00:00:00Z') },
		{ description: 'a time with Z', typed: '2027-01-01T12:34:56Z', expected: at('2027-01-01T12:34:56Z') },
		{ description: 'a time without Z in lower case', typed: '2027-01-01t12:34:56', expected: at('2027-01-01T12:34:56Z') },
		{ description: 'a time with a fraction', typed: '2027-01-01T12:34:56.250Z', expected: at('2027-01-01T12:34:56Z') },
		{ description: 'single digits', typed: '2027-1-1T1:02:03Z', expected: at('2027-01-01T01:02:03Z') },
		{ description: 'a duration', typed: '6h', expected: null },
		{ description: 'a month', typed: '2027-01', expected: null },
		{ description: 'a day the month does not have', typed: '2027-02-31', expected: null },
		{ description: 'a time without seconds', typed: '2027-01-01T12:34', expected: null },
		{ description: 'an hour past 23', typed: '2027-01-01T25:00:00Z', expected: null },
		{ description: 'an offset', typed: '2027-01-01T12:34:56+01:00', expected: null },
		{ description: 'a space for the T', typed: '2027-01-01 12:34:56', expected: null }
	])('given $description when read then it means $expected', (testCase) => {
		expect(startTimeOf(testCase.typed)).toBe(testCase.expected);
	});
});
