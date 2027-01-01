import { parseUtc } from '$lib/formatting/main/parse-utc';
import type { ReplayWindow } from '$lib/planning/types';

/** A replay window's start as `--start-time` takes it; null for a window that replays everything. */
export function replayStartToken(replayWindow: ReplayWindow): string | null {
	if (replayWindow.mode === 'full') return null;
	const parsed: Date = parseUtc(replayWindow.startTime);
	if (!Number.isFinite(parsed.getTime())) return null;
	return `${parsed.toISOString().slice(0, 19)}Z`;
}
