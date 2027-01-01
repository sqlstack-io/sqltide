import { base } from '$app/paths';
import { planGrammar } from '$lib/plan-command/main/plan-grammar';
import type { PlanVerb } from '$lib/plan-command/types';

type PlanLink = {
	verb?: PlanVerb;
	select?: string[];
	exclude?: string[];
	/** Options without a value, such as `--changed`. */
	flags?: string[];
	/** Where the build's replay starts; left out, it replays everything retained. */
	startTime?: string | null;
};

/** The Plan page's address for a command, as links from other pages open it. */
export function planCommandHref(link: PlanLink): string {
	const flags: Record<string, string | true> = Object.fromEntries((link.flags ?? []).map((flag) => [flag, true]));
	if (link.startTime) flags['--start-time'] = link.startTime;
	const command: string = planGrammar().buildCommand({ verb: link.verb ?? 'build', select: link.select ?? [], exclude: link.exclude ?? [], flags });
	return `${base}/plan?cmd=${encodeURIComponent(command)}`;
}
