import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
import { describe, expect, it } from 'vitest';

import { warehouseTableColumns } from '$lib/warehouse-health/main/_warehouse-table-columns';
import type { WarehouseTableRow } from '$lib/warehouse-health/types';

function row(rows: string, size: string, name = 'orders'): WarehouseTableRow {
	return { key: rows, name, href: null, detail: null, rows, size, parts: '7 parts' };
}

function widthOf(columns: TableColumn[], id: string): number {
	return Number.parseInt(columns.find((column) => column.id === id)?.width ?? '', 10);
}

const PHONE = 311;
const WIDE = 1100;

describe('the columns of a list of warehouse tables', () => {
	it('given counts in the thousands when sized then the number columns keep their least width', () => {
		const columns: TableColumn[] = warehouseTableColumns([row('19,632', '315 KiB')], PHONE);

		expect(widthOf(columns, 'rows')).toBe(92);
		expect(widthOf(columns, 'disk')).toBe(92);
	});

	it('given a total in the hundreds of millions when sized then its column is wide enough to show it whole', () => {
		const columns: TableColumn[] = warehouseTableColumns([row('19,632', '315 KiB'), row('123,456,789', '1.2 GiB')], PHONE);

		// 112px is what the browser needs for `123,456,789` at the table's text size.
		expect(widthOf(columns, 'rows')).toBeGreaterThanOrEqual(112);
		expect(widthOf(columns, 'disk')).toBe(92);
	});

	it('given a phone-wide list when sized then the name column takes what the numbers leave and nothing follows them', () => {
		const columns: TableColumn[] = warehouseTableColumns([row('19,632', '315 KiB')], PHONE);

		expect(columns.map((column) => column.id)).toEqual(['table', 'rows', 'disk']);
		expect(columns[0].width).toBeUndefined();
	});

	it('given a wide list when sized then the name column is as wide as its names and the numbers sit beside it', () => {
		const short: TableColumn[] = warehouseTableColumns([row('19,632', '315 KiB')], WIDE);
		const long: TableColumn[] = warehouseTableColumns([row('19,632', '315 KiB', 'a_model_with_a_rather_long_name_in_the_project')], WIDE);

		expect(short.map((column) => column.id)).toEqual(['table', 'rows', 'disk', 'rest']);
		expect(widthOf(short, 'table')).toBe(200);
		expect(widthOf(long, 'table')).toBeGreaterThan(widthOf(short, 'table'));
		expect(widthOf(long, 'table')).toBeLessThanOrEqual(440);
	});
});
