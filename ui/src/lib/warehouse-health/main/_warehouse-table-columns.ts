import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
import type { WarehouseTableRow } from '$lib/warehouse-health/types';

/** The narrowest a number column is drawn, which fits a count in the thousands or a size such as `565 KiB`. */
const LEAST_WIDTH = 92;
/** A cell's side padding, and the most one character of a number takes at the table's text size. */
const CELL_PADDING = 30;
const CHARACTER_WIDTH = 8;

/** A width that shows the longest of `values` whole, so a large total is never cut to `123,45…`. */
function widthFor(values: string[]): string {
	const longest: number = values.reduce((most: number, value: string) => Math.max(most, value.length), 0);
	return `${Math.max(LEAST_WIDTH, longest * CHARACTER_WIDTH + CELL_PADDING)}px`;
}

/**
 * The columns of a list of warehouse tables. Three columns, so the list fits a phone: the count of data parts sits
 * under the size they hold. The two number columns are as wide as their longest value needs.
 */
export function warehouseTableColumns(rows: WarehouseTableRow[]): TableColumn[] {
	return [
		{ id: 'table', label: 'Table', minWidth: 130, truncate: false },
		{ id: 'rows', label: 'Rows', width: widthFor(rows.map((row) => row.rows)), align: 'right' },
		{ id: 'disk', label: 'On disk', width: widthFor(rows.flatMap((row) => [row.size, row.parts ?? ''])), align: 'right', title: 'Size on disk, and the active data parts that hold it' }
	];
}
