import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestApi } from '$lib/auth/_api/api-fetch';

describe('API fetch', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('given a read when requested then the browser cache is bypassed', async () => {
		const fetchMock: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue(new Response('[]'));
		vi.stubGlobal('fetch', fetchMock);

		await requestApi('/api/runs');

		expect(fetchMock).toHaveBeenCalledWith('/api/runs', { cache: 'no-store' });
	});

	it('given request options when requested then they are kept and the cache mode is forced', async () => {
		const fetchMock: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue(new Response('{}'));
		vi.stubGlobal('fetch', fetchMock);
		const controller: AbortController = new AbortController();

		await requestApi('/api/reload', { method: 'POST', cache: 'force-cache', signal: controller.signal });

		expect(fetchMock).toHaveBeenCalledWith('/api/reload', {
			method: 'POST',
			cache: 'no-store',
			signal: controller.signal
		});
	});
});
