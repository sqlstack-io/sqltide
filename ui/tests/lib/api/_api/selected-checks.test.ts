import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestSelectedChecksRun } from '$lib/api/_api/selected-checks';
import type { CheckRunResult } from '$lib/api/types';

describe('selected checks API', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('given a selection when its audits are run then the kind, the selection and the exclusions are posted', async () => {
		const fetchMock: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValueOnce(new Response('[{"name":"fresh_orders","passed":true}]'));
		vi.stubGlobal('fetch', fetchMock);

		const results: (CheckRunResult & { name: string })[] = await requestSelectedChecksRun('audit', ['pipeline:orders'], ['order_report']);

		expect(results).toEqual([{ name: 'fresh_orders', passed: true }]);
		expect(fetchMock).toHaveBeenCalledWith('/api/checks/run-selected', {
			cache: 'no-store',
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ kind: 'audit', select: ['pipeline:orders'], exclude: ['order_report'] })
		});
	});
});
