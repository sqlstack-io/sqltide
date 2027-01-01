import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestSelection, requestSelectionVocabulary } from '$lib/selection/_api/selection';

function stubFetch(payload: unknown): ReturnType<typeof vi.fn> {
	const fetchMock: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload)));
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

function requestedUrl(fetchMock: ReturnType<typeof vi.fn>): URL {
	return new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost');
}

describe('selection API', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('given a selection with an exclusion when evaluated then only the parts given are sent', async () => {
		const fetchMock: ReturnType<typeof vi.fn> = stubFetch({
			snapshot_id: 's1',
			count: 1,
			keys: ['orders_clean'],
			next_offset: null,
			error: null
		});

		const evaluation: Awaited<ReturnType<typeof requestSelection>> = await requestSelection({
			select: 'order_events',
			exclude: 'order_event_facts',
			offset: 0,
			limit: 50
		});

		const url: URL = requestedUrl(fetchMock);
		expect(url.pathname).toBe('/api/selection');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			limit: '50',
			select: 'order_events',
			exclude: 'order_event_facts'
		});
		expect(evaluation).toMatchObject({ snapshotId: 's1', count: 1, keys: ['orders_clean'], error: null });
	});

	it('given the server vocabulary when read then the snapshot and lists come back in the bar shape', async () => {
		stubFetch({
			snapshot_id: 's2',
			pipelines: [{ value: 'order_events', count: 2 }],
			kinds: [{ value: 'view', count: 1 }],
			tags: []
		});

		const vocabulary: Awaited<ReturnType<typeof requestSelectionVocabulary>> = await requestSelectionVocabulary();

		expect(vocabulary).toEqual({
			snapshotId: 's2',
			tags: [],
			pipelines: [{ value: 'order_events', count: 2 }],
			kinds: [{ value: 'view', count: 1 }]
		});
	});
});
