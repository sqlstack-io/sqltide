import type { Fact, Item } from '@sqlstack/dagnet-ui/command-assist';
import { formatDuration } from '$lib/formatting/main/format-duration';

/** How far back the command line offers to start a replay. */
const AGO: readonly (readonly [label: string, milliseconds: number])[] = [
	['1h', 3_600_000],
	['6h', 6 * 3_600_000],
	['1d', 86_400_000],
	['3d', 3 * 86_400_000],
	['7d', 7 * 86_400_000]
];

/** A time as `--start-time` takes it, to the second. */
export const startTimeToken = (milliseconds: number): string => `${new Date(milliseconds).toISOString().slice(0, 19)}Z`;

/** The time a `--start-time` value written whole means; null for anything `sqt` would not take as one. */
export function startTimeOf(value: string): number | null {
	const match: RegExpExecArray | null = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.(\d{1,6}))?Z?)?$/i.exec(value);
	if (!match) return null;
	const [year, month, day, hour, minute, second] = match.slice(1, 7).map((part) => Number(part ?? 0));
	const time: number = Date.UTC(year, month - 1, day, hour, minute, second);
	// `Date.UTC` rolls 31 February over into March; `sqt` refuses it.
	return new Date(time).getUTCDate() === day && hour < 24 && minute < 60 && second < 60 ? time : null;
}

/** How long the sources have kept rows for, in a few words. */
export const retainedFact = (retainedFrom: number, now: number): Fact => ({ text: `${formatDuration(Math.max(0, Math.floor((now - retainedFrom) / 1000)))} retained` });

/**
 * The times `--start-time` suggests: the earliest one the sources still hold, then 1h, 6h, 1d, 3d and 7d ago, each
 * only while the sources reach back that far. Every row inserts a real timestamp and says what it means.
 */
export function startTimeItems(retainedFrom: number, now: number): Item[] {
	// The earliest second that is wholly retained, and times ago counted from the minute, so the list holds still.
	const earliest: number = Math.ceil(retainedFrom / 1000) * 1000;
	const minute: number = Math.floor(now / 60_000) * 60_000;
	const item: (key: string, time: number, facts: Fact[]) => Item = (key, time, facts) => ({ key, label: startTimeToken(time), insert: startTimeToken(time), facts, tags: [], detail: [] });
	return [
		item('earliest', earliest, [{ text: 'Earliest retained' }, { text: `${formatDuration(Math.max(0, Math.floor((now - earliest) / 1000)))} ago` }]),
		...AGO.filter(([, milliseconds]) => minute - milliseconds > earliest).map(([label, milliseconds]) => item(label, minute - milliseconds, [{ text: `${label} ago` }]))
	];
}
