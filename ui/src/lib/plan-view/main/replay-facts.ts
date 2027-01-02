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
	// `replay <name>, <how much>`: the name is a source, or the model the rebuilt models read in its place.
	const said: RegExpExecArray | null = shared === null ? null : /^replay ([A-Za-z0-9_]+), (.+)$/.exec(shared);
	const ofSource: boolean = said !== null && sources.some((source) => source.name === said[1]);
	// `from <time>` follows the name directly; any other amount is set off by a comma.
	const replays: string | null = said ? `${ofSource ? 'source' : 'model'} ${said[1]}${said[2].startsWith('from ') ? '' : ','} ${said[2]}` : shared && shared.slice('replay '.length);
	const oldest: number[] = sources.map((source) => (source.live.oldestEventAt ? parseUtc(source.live.oldestEventAt).getTime() : Number.NaN)).filter((time) => Number.isFinite(time));
	const now: number = parseUtc(capturedAt).getTime();
	if (!oldest.length || !Number.isFinite(now)) return { replays, retains: null };
	// The earliest, because each source replays from the later of the start time and its own oldest row. To the
	// millisecond, as the plan and the command line's suggestion write it.
	const since: number = Math.min(...oldest);
	const held: string = `${formatDuration(Math.max(0, Math.floor((now - since) / 1000)))}, since ${new Date(since).toISOString().slice(0, 23).replace('T', ' ')} UTC`;
	// The one source is named once: when the replay sentence has just named it, this one says "It".
	const named: boolean = ofSource && sources.length === 1;
	const holder: string = sources.length > 1 ? `The ${sources.length} sources retain up to` : named ? 'It retains' : `Source ${sources[0].name} retains`;
	return { replays, retains: `${holder} ${held}` };
}
