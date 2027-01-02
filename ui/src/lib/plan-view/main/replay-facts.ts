import type { Source } from '$lib/domain/types';
import { formatDuration } from '$lib/formatting/main/format-duration';
import { parseUtc } from '$lib/formatting/main/parse-utc';
import { sharedReplay } from '$lib/planning/main/shared-replay';
import type { ReplayFacts } from '$lib/plan-view/types';
import type { Plan } from '$lib/planning/types';

/**
 * What a build replays and how much its sources hold, for the one line above the plan's list. `sources` are the
 * sources the planned models read from, and `capturedAt` is when the page last read them.
 */
export function replayFacts(plan: Plan, sources: Source[], capturedAt: string): ReplayFacts {
	const shared: string | null = sharedReplay(plan);
	const oldest: number[] = sources.map((source) => (source.live.oldestEventAt ? parseUtc(source.live.oldestEventAt).getTime() : Number.NaN)).filter((time) => Number.isFinite(time));
	const now: number = parseUtc(capturedAt).getTime();
	if (!oldest.length || !Number.isFinite(now)) return { replays: shared && shared.slice('replay '.length), retains: null };
	// The earliest, because each source replays from the later of the start time and its own oldest row.
	const since: number = Math.min(...oldest);
	const held: string = `${formatDuration(Math.max(0, Math.floor((now - since) / 1000)))}, since ${new Date(since).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
	// The replay's own sentence has just named the source when it reads straight from it.
	const named: boolean = shared !== null && shared.startsWith(`replay ${sources[0].name},`);
	const holder: string = sources.length > 1 ? `The ${sources.length} sources retain up to` : named ? 'It retains' : `Source ${sources[0].name} retains`;
	return { replays: shared && shared.slice('replay '.length), retains: `${holder} ${held}` };
}
