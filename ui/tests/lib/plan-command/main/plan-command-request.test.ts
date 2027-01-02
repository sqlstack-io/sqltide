import { describe, expect, it } from 'vitest';
import { NO_BUILD_SCOPE } from '$lib/plan-command/constants';
import { planCommandRequest } from '$lib/plan-command/main/plan-command-request';
import type { PlanCommandProblem, PlanCommandRequest, PlanVerb } from '$lib/plan-command/types';
import cases from './plan-command-cases.json';

/** What `sqt`'s own parser reads from a command; null when it refuses the command. */
type CliReading = { select: string[]; exclude: string[]; paths?: string[] | null; all_models?: boolean; mixed?: boolean; changed?: boolean; include_missing_upstream?: boolean; start_time?: string | null; deployment_id?: string | null } | null;
type Case = { command: string[]; cli: CliReading };

/** The terminal's reading of a command as the request the page would send for it. */
function requestOf(row: Case): PlanCommandRequest {
	return {
		verb: row.command[0] as PlanVerb,
		allModels: row.cli?.all_models ?? false,
		mixed: row.cli?.mixed ?? false,
		selectors: row.cli?.select ?? [],
		exclude: row.cli?.exclude ?? [],
		changed: row.cli?.changed ?? false,
		includeMissingUpstream: row.cli?.include_missing_upstream ?? false,
		startTime: row.cli?.start_time ?? null,
		deploymentId: row.cli?.deployment_id ?? null
	};
}

/** Whether the page refuses a command and names one of its words, or none, as the cause. */
function refusedAtWord(command: string[]): boolean {
	const read: PlanCommandRequest | PlanCommandProblem = planCommandRequest(command);
	return 'message' in read && read.token === (read.word === null ? '' : command[read.word]);
}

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

	it('given each command the table says the page takes when read then every request is what the terminal reads', () => {
		const taken: Case[] = cases.takenByBoth;
		expect(taken.map((row) => planCommandRequest(row.command))).toEqual(taken.map(requestOf));
	});

	it('given each command the table says the page refuses when read then every one is refused at one of its words', () => {
		const refused: Case[] = [...cases.refusedByBoth, ...cases.refusedByPageOnly];
		const misread: string[] = refused.filter((row) => !refusedAtWord(row.command)).map((row) => row.command.join(' '));
		expect(misread).toEqual([]);
	});

	it('given an option with its value missing before another option when read then the option is named, not dropped', () => {
		expect(planCommandRequest(['build', '--select', 'orders', '--start-time', '--mixed'])).toEqual({ message: '--start-time needs a time after it, as 2027-01-01T00:00:00Z', word: 3, token: '--start-time' });
		expect(planCommandRequest(['test', '--select', '--exclude', 'order_report'])).toEqual({ message: '--select needs a model name, pipeline: or kind: after it', word: 1, token: '--select' });
	});

	it('given a word that follows no option when read then the refusal says where it belongs', () => {
		expect(planCommandRequest(['build', '--all', 'orders'])).toEqual({ message: 'Put --select before orders', word: 2, token: 'orders' });
		expect(planCommandRequest(['test', 'tests/orders.sql'])).toMatchObject({ message: 'Test file paths work in the terminal only. Put --select before a model name', word: 1 });
	});

	it('given a switch with a value or an option cut short when read then the refusal says how to write it', () => {
		expect(planCommandRequest(['build', '--mixed=true', '--all'])).toMatchObject({ message: '--mixed takes no value', word: 1 });
		expect(planCommandRequest(['build', '--sel', 'orders'])).toMatchObject({ message: 'Write --select in full', word: 1 });
	});

	it('given a command the page does not take when read then it is named', () => {
		expect(planCommandRequest(['janitor'])).toEqual({ message: 'No command sqt janitor', word: 0, token: 'janitor' });
	});
});
