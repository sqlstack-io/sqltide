import { describe, expect, it } from 'vitest';
import { planCommandHref } from '$lib/plan-command/main/plan-command-href';

function commandOf(href: string): string | null {
	return new URL(href, 'https://example.test').searchParams.get('cmd');
}

describe('planCommandHref', () => {
	it('given pipelines when linking then the Plan page opens with a build of them', () => {
		expect(commandOf(planCommandHref({ select: ['pipeline:orders', 'pipeline:customers'] }))).toBe('sqt build --select pipeline:orders pipeline:customers');
	});

	it('given options without a value when linking then the command carries them', () => {
		expect(commandOf(planCommandHref({ flags: ['--changed', '--include-missing-upstream'] }))).toBe('sqt build --changed --include-missing-upstream');
	});

	it('given a start time when linking then the build replays from it', () => {
		expect(commandOf(planCommandHref({ select: ['orders'], startTime: '2027-01-01T00:00:00Z' }))).toBe('sqt build --select orders --start-time 2027-01-01T00:00:00Z');
	});

	it('given an audit when linking then the command is an audit', () => {
		expect(commandOf(planCommandHref({ verb: 'audit', select: ['orders'], exclude: ['order_report'] }))).toBe('sqt audit --select orders --exclude order_report');
	});
});
