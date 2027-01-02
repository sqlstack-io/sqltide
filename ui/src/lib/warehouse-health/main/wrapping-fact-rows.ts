import { createRawSnippet, type Snippet } from 'svelte';
import type { WarehouseFact } from '$lib/warehouse-health/types';

/** A value that breaks onto the next line where the shared fact list would end it in an ellipsis. */
function wrapping(value: string): Snippet {
	return createRawSnippet(() => ({
		render: () => '<span style="white-space: normal; overflow-wrap: anywhere"></span>',
		setup: (node: Element) => {
			node.textContent = value;
		}
	}));
}

/**
 * The page's facts as the shared fact list takes them, each value free to wrap. A narrow column then shows a
 * version or a memory reading on two lines, whole, instead of cutting it.
 */
export function wrappingFactRows(facts: WarehouseFact[]): (WarehouseFact & { content: Snippet })[] {
	return facts.map((fact: WarehouseFact) => ({ ...fact, content: wrapping(fact.value) }));
}
