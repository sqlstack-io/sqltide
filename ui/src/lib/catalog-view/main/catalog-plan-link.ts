/** What a plan link takes: the terms to select and exclude, and options without a value. */
type PlanTerms = { select: string[]; exclude: string[]; flags: string[] };

/** The selection bar's two texts, whether the server is still reading them, and why reading them failed. */
type BarSelection = { select: string; exclude: string; evaluating: boolean; failed: string | null };

const terms = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/**
 * What the Catalog's Execute plans, or null when there is no plan to open. A narrowed list plans the models it
 * shows, keeping the selection bar's exclusions, which a build applies after it adds what reads from those models.
 * A list nothing narrows plans the selection as typed, or every model when there is none. There is nothing to open
 * while the selection is being read or when reading it failed, since the list then shows models the selection may
 * leave out; nor for an exclusion without a selection, or for a list narrowed to nothing.
 */
export function catalogPlanLink(selection: BarSelection, shown: readonly { key: string }[], narrowed: boolean): PlanTerms | null {
	const select: string[] = terms(selection.select);
	const exclude: string[] = terms(selection.exclude);
	if (selection.evaluating || selection.failed !== null || (select.length === 0 && exclude.length > 0) || (narrowed && shown.length === 0)) return null;
	if (narrowed) return { select: shown.map((node) => `model:${node.key}`), exclude, flags: [] };
	return { select, exclude, flags: select.length === 0 ? ['--all'] : [] };
}
