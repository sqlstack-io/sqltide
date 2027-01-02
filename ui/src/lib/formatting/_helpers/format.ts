/**
 * Formatting helpers. All relative times are computed against an explicit
 * reference instant (the project's `capturedAt`) rather than `Date.now()`, so
 * the UI is deterministic and screenshots are stable.
 */

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function formatInteger(value: number): string {
	return value.toLocaleString('en-US');
}

/** Compact row counts for dense tables: 41.2M, 118.4M, 5.4k. */
function formatCompact(value: number): string {
	if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
	if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
	return String(value);
}

function formatBytes(bytes: number): string {
	if (bytes <= 0) return '—';
	const units: string[] = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
	let value: number = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/**
 * Sub-minute precision matters for streaming lag, so seconds stay visible. A span is rounded to its smaller unit
 * before it is split, so a part never reads as a whole of the next: 2h 59m 53s is `3h`, not `2h 60m`.
 */
function formatDuration(seconds: number): string {
	if (!Number.isFinite(seconds)) return '—';
	const milliseconds: number = Math.round(seconds * 1000);
	if (milliseconds < 1000) return `${milliseconds}ms`;
	if (seconds < 9.95) return `${seconds.toFixed(1)}s`;
	const wholeSeconds: number = Math.round(seconds);
	if (wholeSeconds < 60) return `${wholeSeconds}s`;
	if (wholeSeconds < 3600) return parts(wholeSeconds, 60, 'm', 's');
	const wholeMinutes: number = Math.round(seconds / 60);
	if (wholeMinutes < 24 * 60) return parts(wholeMinutes, 60, 'h', 'm');
	return parts(Math.round(seconds / 3600), 24, 'd', 'h');
}

/** `total` small units as large and small ones, the small left out when there are none. */
function parts(total: number, perLarge: number, large: string, small: string): string {
	const rest: number = total % perLarge;
	return rest ? `${Math.floor(total / perLarge)}${large} ${rest}${small}` : `${Math.floor(total / perLarge)}${large}`;
}

/** Whole-day spans, used for retention and coverage tracks. */
function formatDaySpan(days: number): string {
	if (days >= 365) {
		const years: number = days / 365;
		return `${years.toFixed(years >= 10 ? 0 : 1)}y`;
	}
	if (days >= 1) return `${Math.round(days)}d`;
	return formatDuration(days * 86400);
}

/**
 * Every timestamp in the system is UTC, but warehouse strings arrive zone-less
 * ('2026-08-04 12:34:56.789'). Bare `new Date()` reads those as browser-local
 * time, shifting comparisons by the UTC offset — which made fresh check
 * results render as 'in the future'. Normalize before parsing.
 */
function parseUtc(instant: string): Date {
	const isoShaped: string = instant.includes('T') ? instant : instant.replace(' ', 'T');
	const zoned: string = /(?:[Zz]|[+-]\d\d:?\d\d)$/.test(isoShaped)
		? isoShaped
		: `${isoShaped}Z`;
	return new Date(zoned);
}

function millisBetween(from: string, to: string): number {
	return parseUtc(to).getTime() - parseUtc(from).getTime();
}

function secondsBetween(from: string, to: string): number {
	return millisBetween(from, to) / MS_PER_SECOND;
}

function daysBetween(from: string, to: string): number {
	return millisBetween(from, to) / MS_PER_DAY;
}

/** "2s ago", "4h 12m ago", and "just now" for an instant at or after `reference`. `null` renders as an em dash. */
function formatAgo(instant: string | null, reference: string): string {
	if (!instant) return '—';
	const seconds: number = secondsBetween(instant, reference);
	// A check run from the page is newer than the snapshot the page compares against.
	if (seconds < 1) return 'just now';
	return `${formatDuration(seconds)} ago`;
}

/** Wall-clock time only — for dense tables where the date is implied. */
let displayTimeZone = 'UTC';

function configureTimeZone(timeZone: string): void {
	displayTimeZone = timeZone;
}

function zonedTimestampParts(instant: string): Record<string, string> {
	return Object.fromEntries(
		new Intl.DateTimeFormat('en-GB', {
			timeZone: displayTimeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(parseUtc(instant))
			.map((part: Intl.DateTimeFormatPart): [string, string] => [part.type, part.value])
	);
}

function formatClock(instant: string | null): string {
	if (!instant) return '—';
	const parts: Record<string, string> = zonedTimestampParts(instant);
	return `${parts.hour}:${parts.minute}:${parts.second}`;
}

/** `2026-08-02 12:04:31` — no timezone suffix; the warehouse timezone is stated once. */
function formatTimestamp(instant: string | null): string {
	if (!instant) return '—';
	const parts: Record<string, string> = zonedTimestampParts(instant);
	return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function formatDate(instant: string | null): string {
	if (!instant) return '—';
	const parts: Record<string, string> = zonedTimestampParts(instant);
	return `${parts.year}-${parts.month}-${parts.day}`;
}

function formatRate(rowsPerSecond: number): string {
	if (rowsPerSecond >= 1000) return `${(rowsPerSecond / 1000).toFixed(1)}k/s`;
	if (rowsPerSecond >= 1) return `${Math.round(rowsPerSecond)}/s`;
	if (rowsPerSecond <= 0) return 'idle';
	return `${rowsPerSecond.toFixed(1)}/s`;
}

function formatPercent(fraction: number): string {
	return `${Math.round(fraction * 100)}%`;
}

/** Compact graph labels show the engine family; details retain the complete expression. */
function formatEngineFamily(engine: string | null): string {
	if (engine === null) return 'TABLE';
	const argumentStart: number = engine.indexOf('(');
	return (argumentStart === -1 ? engine : engine.slice(0, argumentStart)).trim() || 'TABLE';
}

/** Clamp helper used by every track/slider geometry calculation. */
function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

export const domainFormatters = {
	formatInteger,
	formatCompact,
	formatBytes,
	formatDuration,
	formatDaySpan,
	parseUtc,
	millisBetween,
	secondsBetween,
	daysBetween,
	formatAgo,
	configureTimeZone,
	formatClock,
	formatTimestamp,
	formatDate,
	formatRate,
	formatPercent,
	formatEngineFamily,
	clamp
};
