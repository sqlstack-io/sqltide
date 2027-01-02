import { describe, expect, it } from 'vitest';

import type { Graph } from '$lib/lineage/types';
import { compactGraphExtent } from '$lib/lineage/main/compact-graph-extent';

function graphOf(ids: string[], edges: [string, string][]): Graph {
	return { nodes: ids.map((id) => ({ id })), edges: edges.map(([source, target]) => ({ id: `${source}>${target}`, source, target })) } as unknown as Graph;
}

describe('the size of a graph of compact cards before it is drawn', () => {
	it('given a chain of five when measured then it is five columns wide and one card tall', () => {
		const graph: Graph = graphOf(['a', 'b', 'c', 'd', 'e'], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e']]);

		expect(compactGraphExtent(graph)).toEqual({ width: 5 * 186 + 4 * 96, height: 56 });
	});

	it('given a card that reads a near and a far card when measured then it stands after the far one', () => {
		// a -> b -> d and a -> d: d is in the third column, with c beside b in the second.
		const graph: Graph = graphOf(['a', 'b', 'c', 'd'], [['a', 'b'], ['a', 'c'], ['b', 'd'], ['a', 'd']]);

		expect(compactGraphExtent(graph)).toEqual({ width: 3 * 186 + 2 * 96, height: 2 * 56 + 22 });
	});

	it('given an edge to a card that is not drawn or a cycle when measured then neither adds a column', () => {
		const graph: Graph = graphOf(['a', 'b'], [['a', 'b'], ['b', 'a'], ['gone', 'a']]);

		expect(compactGraphExtent(graph)).toEqual({ width: 2 * 186 + 96, height: 56 });
	});

	it('given no cards when measured then there is no size', () => {
		expect(compactGraphExtent(graphOf([], []))).toBeNull();
	});
});
