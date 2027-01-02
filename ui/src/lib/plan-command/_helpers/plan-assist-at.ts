import { tokenAt } from '@sqlstack/dagnet-ui/command';
import type { Assist } from '@sqlstack/dagnet-ui/command-assist';
import { rootSourcesFor } from '$lib/domain/main/planning/root-sources-for';
import type { Project, Source } from '$lib/domain/types';
import { parseUtc } from '$lib/formatting/main/parse-utc';
import { planCommandAssist, type PlanAssistData } from '$lib/plan-command/_helpers/plan-command-assist';
import { startTimeOf, startTimeToken } from '$lib/plan-command/_helpers/start-time-values';
import { START_TIME_TITLE } from '$lib/plan-command/constants';

/** What the suggestions read of the page besides the project: the models the command selects so far. */
type PlanAssistPage = Omit<PlanAssistData, 'retainedFrom' | 'cursors'> & { project: Project; picked: readonly string[] };

/**
 * Since when the sources of the models the command selects hold rows: the earliest of them, because each source
 * replays from the later of the start time and its own oldest row. Every source while the command selects nothing.
 */
function retainedFrom(project: Project, picked: readonly string[]): number | null {
	const sources: Source[] = picked.length ? rootSourcesFor(project, picked) : project.sources;
	const times: number[] = sources.map((source) => (source.live.oldestEventAt ? parseUtc(source.live.oldestEventAt).getTime() : Number.NaN)).filter((time) => Number.isFinite(time));
	return times.length ? Math.min(...times) : null;
}

/** What the command line suggests at the caret, with `sqt`'s own reading of a typed start time and a bare model name. */
export function planAssistAt(text: string, caret: number, page: PlanAssistPage): Assist | null {
	const { project, picked, ...data } = page;
	const retained: number | null = retainedFrom(project, picked);
	const assist: Assist | null = planCommandAssist().assist(text, caret, { ...data, cursors: null, retainedFrom: retained });
	if (assist?.kind === 'value' && assist.title === START_TIME_TITLE) {
		// A time written whole is finished as typed: the plan takes it, and Enter keeps it rather than picking a row.
		const typed: number | null = startTimeOf(text.slice(assist.start, assist.end));
		if (typed === null) return assist;
		const early: boolean = retained !== null && typed < retained;
		return {
			...assist,
			finished: true,
			done: true,
			unsure: true,
			typed: '',
			miss: null,
			notes: early ? [{ tone: 'warn', text: `Nothing is retained before \`${startTimeToken(Math.ceil((retained ?? 0) / 1000) * 1000)}\`` }, ...assist.notes] : assist.notes
		};
	}
	// `sqt` takes models only after `--select`, so a name picked for a word that follows no option brings the option with it.
	return assist?.kind === 'selector' && tokenAt(text, caret).previousFlag === null ? { ...assist, items: assist.items.map((item) => ({ ...item, insert: `--select ${item.insert}` })) } : assist;
}
