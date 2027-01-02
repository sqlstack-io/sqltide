// TRIAL ONLY, not for merging: the choices the Plan page's "Try" switches make, remembered in this browser.
export type PlanWidth = 'fill' | 'today' | 'centred';
export type PlanGraphMode = 'short' | 'always' | 'never';

const WIDTH_KEY: string = 'sqltide-trial-plan-width-2';
const GRAPH_KEY: string = 'sqltide-trial-plan-graph';
const WIDTHS: PlanWidth[] = ['fill', 'today', 'centred'];
const GRAPHS: PlanGraphMode[] = ['short', 'always', 'never'];

export const planTrial: { width: PlanWidth; graph: PlanGraphMode } = $state({ width: 'fill', graph: 'short' });

/** Reads what this browser chose before; Fill and Short only until it has chosen. */
export function loadPlanTrial(): void {
	const width: string | null = localStorage.getItem(WIDTH_KEY);
	const graph: string | null = localStorage.getItem(GRAPH_KEY);
	if (WIDTHS.includes(width as PlanWidth)) planTrial.width = width as PlanWidth;
	if (GRAPHS.includes(graph as PlanGraphMode)) planTrial.graph = graph as PlanGraphMode;
}

export function choosePlanWidth(width: PlanWidth): void {
	planTrial.width = width;
	localStorage.setItem(WIDTH_KEY, width);
}

export function choosePlanGraph(graph: PlanGraphMode): void {
	planTrial.graph = graph;
	localStorage.setItem(GRAPH_KEY, graph);
}
