import { afterEach, describe, expect, it } from 'vitest';

import { domainFormatters } from '$lib/formatting/_helpers/format';

describe('configured timestamp timezone', () => {
	afterEach(() => domainFormatters.configureTimeZone('UTC'));

	it('given a London timezone when formatting a summer instant then applies daylight saving time', () => {
		domainFormatters.configureTimeZone('Europe/London');

		expect(domainFormatters.formatTimestamp('2026-08-25T14:30:00Z')).toBe(
			'2026-08-25 15:30:00'
		);
		expect(domainFormatters.formatClock('2026-08-25T14:30:00Z')).toBe('15:30:00');
	});
});

describe('formatDuration', () => {
	interface TestCase {
		readonly description: string;
		readonly seconds: number;
		readonly expected: string;
	}

	it.each<TestCase>([
		{ description: 'seconds short of a whole hour carry into the hour', seconds: 2 * 3600 + 59 * 60 + 53, expected: '3h' },
		{ description: 'an hour and minutes that round down keep both parts', seconds: 2 * 3600 + 59 * 60 + 20, expected: '2h 59m' },
		{ description: 'a fraction short of a whole minute carries into the minute', seconds: 299.6, expected: '5m' },
		{ description: 'a fraction short of sixty seconds reads as a minute', seconds: 59.6, expected: '1m' },
		{ description: 'seconds short of a whole hour read as an hour', seconds: 3599.7, expected: '1h' },
		{ description: 'minutes short of a whole day carry into the day', seconds: 86400 - 20, expected: '1d' },
		{ description: 'hours short of a whole day carry into the day', seconds: 2 * 86400 - 600, expected: '2d' },
		{ description: 'a fraction short of a second reads as a second', seconds: 0.9996, expected: '1.0s' },
		{ description: 'a fraction short of ten seconds reads as whole seconds', seconds: 9.97, expected: '10s' },
		{ description: 'minutes and seconds keep both parts', seconds: 125, expected: '2m 5s' },
		{ description: 'days and hours keep both parts', seconds: 86400 + 5 * 3600, expected: '1d 5h' },
		{ description: 'a short lag keeps a tenth of a second', seconds: 3.44, expected: '3.4s' },
		{ description: 'a span under a second is in milliseconds', seconds: 0.25, expected: '250ms' }
	])('given $description when formatted then it reads $expected', (testCase) => {
		expect(domainFormatters.formatDuration(testCase.seconds)).toBe(testCase.expected);
	});
});

describe('formatAgo', () => {
	interface TestCase {
		readonly description: string;
		readonly instant: string;
		readonly expected: string;
	}

	it.each<TestCase>([
		{ description: 'an instant before the reference reads as time ago', instant: '2026-08-25T14:25:00Z', expected: '5m ago' },
		{ description: 'an instant after the reference reads as just now', instant: '2026-08-25T14:32:10Z', expected: 'just now' }
	])('given $description', (testCase: TestCase) => {
		expect(domainFormatters.formatAgo(testCase.instant, '2026-08-25T14:30:00Z')).toBe(testCase.expected);
	});
});
