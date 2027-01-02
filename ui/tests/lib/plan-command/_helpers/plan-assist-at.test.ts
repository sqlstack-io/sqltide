import type { Assist } from '@sqlstack/dagnet-ui/command-assist';
import { describe, expect, it } from 'vitest';

import type { Project } from '$lib/domain/types';
import { planAssistAt } from '$lib/plan-command/_helpers/plan-assist-at';

/** A project whose one source holds rows since 18:58:33.271. */
const PROJECT: Project = { target: 'local', models: [], sources: [{ name: 'orders_stream', live: { oldestEventAt: '2026-12-31 18:58:33.271' } }] } as unknown as Project;
const NOW: number = Date.parse('2027-01-02T00:37:20Z');

function assistFor(startTime: string): Assist | null {
	const text: string = `sqt build --select orders --start-time ${startTime}`;
	return planAssistAt(text, text.length, { project: PROJECT, picked: [], nodes: [], vocabulary: null, target: 'local', can: () => true, commands: false, now: NOW });
}

describe('what the command line says of a typed start time', () => {
	interface TestCase {
		readonly description: string;
		readonly typed: string;
		/** The warning lines of the list. */
		readonly expected: string[];
	}

	it.each<TestCase>([
		{ description: 'a millisecond before the oldest row', typed: '2026-12-31T18:58:33.270Z', expected: ['Nothing is retained before `2026-12-31T18:58:33.271Z`'] },
		{ description: 'the oldest row itself', typed: '2026-12-31T18:58:33.271Z', expected: [] },
		{ description: 'later in the same second', typed: '2026-12-31T18:58:33.500Z', expected: [] },
		{ description: 'the start of that second', typed: '2026-12-31T18:58:33Z', expected: ['Nothing is retained before `2026-12-31T18:58:33.271Z`'] }
	])('given $description when typed whole then it is finished and warns $expected', (testCase) => {
		const assist: Assist | null = assistFor(testCase.typed);

		expect(assist?.finished).toBe(true);
		expect((assist?.notes ?? []).filter((note) => note.tone === 'warn').map((note) => note.text)).toEqual(testCase.expected);
	});

	it('given nothing typed after the option when read then the first suggestion is the oldest row to the millisecond', () => {
		const assist: Assist | null = assistFor('');

		expect(assist?.title).toBe('Start time');
		expect(assist?.items[0].insert).toBe('2026-12-31T18:58:33.271Z');
		expect(assist?.finished).toBeUndefined();
	});

	it('given part of a time when read then the plan waits for the rest', () => {
		const assist: Assist | null = assistFor('2026-12-31T18');

		expect(assist?.title).toBe('Start time');
		expect(assist?.finished).toBeUndefined();
	});
});
