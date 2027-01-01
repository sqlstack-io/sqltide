import { describe, expect, it } from 'vitest';
import { NO_BUILD_SCOPE } from '$lib/plan-command/constants';
import { planCommandRequest } from '$lib/plan-command/main/plan-command-request';

describe('planCommandRequest', () => {
	it('given a build with a selection, an exclusion and a start time when read then each reaches the request', () => {
		expect(planCommandRequest(['build', '--select', 'pipeline:orders', 'order_totals', '--exclude', 'order_report', '--start-time', '2027-01-01T00:00:00Z'])).toEqual({
			verb: 'build',
			allModels: false,
			mixed: false,
			selectors: ['pipeline:orders', 'order_totals'],
			exclude: ['order_report'],
			changed: false,
			includeMissingUpstream: false,
			startTime: '2027-01-01T00:00:00Z',
			deploymentId: null
		});
	});

	it('given a test with no selection when read then it asks for the whole project', () => {
		expect(planCommandRequest(['test'])).toMatchObject({ verb: 'test', selectors: [], exclude: [] });
	});

	it('given a build that names nothing when read then it says what to add', () => {
		expect(planCommandRequest(['build'])).toEqual({ message: NO_BUILD_SCOPE, word: null, token: '' });
	});

	it('given an option that works in the terminal only when read then the refusal says what to run there', () => {
		expect(planCommandRequest(['build', '--select', 'orders', '--full-refresh'])).toEqual({
			message: '--full-refresh works in the terminal only: sqt build --full-refresh --select …',
			word: 3,
			token: '--full-refresh'
		});
	});

	it('given an option the command does not have when read then it is named', () => {
		expect(planCommandRequest(['audit', '--start-time', '2027-01-01'])).toMatchObject({ message: 'sqt audit has no option --start-time', word: 1 });
	});

	it('given a command the page does not take when read then it is named', () => {
		expect(planCommandRequest(['janitor'])).toEqual({ message: 'No command sqt janitor', word: 0, token: 'janitor' });
	});
});
