import type { Graph } from '$lib/lineage/types';

/** A compact card and the gaps the ungrouped layout leaves between cards (presentation's flow-layout.ts). */
const CARD_WIDTH = 186;
const CARD_HEIGHT = 56;
const COLUMN_GAP = 96;
const ROW_GAP = 22;

/**
 * The size an ungrouped graph of compact cards takes at zoom 1, before it is drawn: a column for each
 * step of its longest path, as tall as its fullest column. Null for a graph with no cards.
 */
export function compactGraphExtent(graph: Graph): { width: number; height: number } | null {
	if (!graph.nodes.length) return null;
	const ids: Set<string> = new Set(graph.nodes.map((node) => node.id));
	const inputs: Map<string, string[]> = new Map();
	for (const edge of graph.edges) {
		if (ids.has(edge.source) && ids.has(edge.target)) inputs.set(edge.target, [...(inputs.get(edge.target) ?? []), edge.source]);
	}
	const columns: Map<string, number> = new Map();
	// A card stands one column after the last of the cards it reads. A cycle's back edge is not followed.
	const columnOf: (id: string, path: Set<string>) => number = (id, path) => {
		const known: number | undefined = columns.get(id);
		if (known !== undefined) return known;
		const before: number[] = (inputs.get(id) ?? []).filter((input) => !path.has(input)).map((input) => columnOf(input, new Set([...path, id])));
		const column: number = before.length ? Math.max(...before) + 1 : 0;
		columns.set(id, column);
		return column;
	};
	const filled: Map<number, number> = new Map();
	for (const id of ids) {
		const column: number = columnOf(id, new Set());
		filled.set(column, (filled.get(column) ?? 0) + 1);
	}
	const rows: number = Math.max(...filled.values());
	return { width: filled.size * CARD_WIDTH + (filled.size - 1) * COLUMN_GAP, height: rows * CARD_HEIGHT + (rows - 1) * ROW_GAP };
}
