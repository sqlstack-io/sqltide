import { afterEach, describe, expect, it, vi } from 'vitest';

import {
	requestProjectReload,
	requestWarehouseRefresh
} from '$lib/api/_api/project-actions';

describe('project action API', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('given a reload request when sent then the project reload endpoint receives a post', async () => {
		const fetchMock: ReturnType<typeof vi.fn> = vi.fn(() =>
			Promise.resolve(new Response('{"compile":{"state":"ok"}}'))
		);
		vi.stubGlobal('fetch', fetchMock);

		await requestProjectReload();

		expect(fetchMock).toHaveBeenCalledWith('/api/reload', { cache: 'no-store', method: 'POST' });
	});

	it('given a snapshot refresh when sent then warehouse recovery receives a post', async () => {
		const fetchMock: ReturnType<typeof vi.fn> = vi.fn(() =>
			Promise.resolve(new Response('{"warehouse":{"connected":false}}'))
		);
		vi.stubGlobal('fetch', fetchMock);

		await requestWarehouseRefresh();

		expect(fetchMock).toHaveBeenCalledWith('/api/warehouse/refresh', { cache: 'no-store', method: 'POST' });
	});
});
