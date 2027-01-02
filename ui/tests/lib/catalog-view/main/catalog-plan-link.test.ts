import { describe, expect, it } from 'vitest';
import { catalogPlanLink } from '$lib/catalog-view/main/catalog-plan-link';

describe('catalogPlanLink', () => {
	it('given a list nothing narrows and no selection, when planned, then every model is asked for', () => {
		expect(catalogPlanLink({ select: '', exclude: '', evaluating: false, failed: null }, [{ key: 'orders' }, { key: 'order_facts' }], false)).toEqual({ select: [], exclude: [], flags: ['--all'] });
	});

	it('given a narrowed list and an exclusion, when planned, then the listed models are selected and the exclusion kept', () => {
		expect(catalogPlanLink({ select: 'pipeline:orders', exclude: 'order_kpis  order_report', evaluating: false, failed: null }, [{ key: 'orders' }, { key: 'order_facts' }], true)).toEqual({
			select: ['model:orders', 'model:order_facts'],
			exclude: ['order_kpis', 'order_report'],
			flags: []
		});
	});

	it('given a selection the list has not narrowed by yet, when planned, then the selection is sent as typed and not every model', () => {
		expect(catalogPlanLink({ select: '+orders kind:view', exclude: '', evaluating: false, failed: null }, [{ key: 'orders' }, { key: 'order_facts' }], false)).toEqual({ select: ['+orders', 'kind:view'], exclude: [], flags: [] });
	});

	it('given no plan that could open, when planned, then there is no link', () => {
		const listed: { key: string }[] = [{ key: 'orders' }];
		expect(catalogPlanLink({ select: 'orders', exclude: '', evaluating: true, failed: null }, listed, true)).toBeNull();
		expect(catalogPlanLink({ select: '', exclude: 'orders', evaluating: false, failed: null }, listed, false)).toBeNull();
		// The selection could not be read, so a search alone narrows the list: the link would drop what was typed.
		expect(catalogPlanLink({ select: 'large_orders', exclude: '', evaluating: false, failed: 'The server did not answer' }, listed, true)).toBeNull();
		expect(catalogPlanLink({ select: 'large_orders', exclude: '', evaluating: false, failed: 'The server did not answer' }, listed, false)).toBeNull();
		expect(catalogPlanLink({ select: 'orders', exclude: '', evaluating: false, failed: null }, [], true)).toBeNull();
	});
});
