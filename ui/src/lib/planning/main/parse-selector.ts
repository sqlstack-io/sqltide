import type { Selector } from '$lib/planning/types';

export function parseSelector(token: string): Selector | null {
	const trimmed: string = token.trim();
	return trimmed || null;
}
