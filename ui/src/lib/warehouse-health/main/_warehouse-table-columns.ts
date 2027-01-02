import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
import type { WarehouseTableRow } from '$lib/warehouse-health/types';

/** The narrowest a number column is drawn, which fits a count in the thousands or a size such as `565 KiB`. */
const LEAST_WIDTH = 92;
/** A cell's side padding, and the most one character takes at the table's text size. */
const CELL_PADDING = 30;
const CHARACTER_WIDTH = 8;
/** The name column is as wide as its longest name needs, within these limits, when the list has room to spare. */
const LEAST_NAME_WIDTH = 200;
const MOST_NAME_WIDTH = 440;

function longest(values: string[]): number {
	return values.reduce((most: number, value: string) => Math.max(most, value.length), 0);
}

/** A width that shows the longest of `values` whole, so a large total is never cut to `123,45…`. */
function numberWidth(values: string[]): number {
	return Math.max(LEAST_WIDTH, longest(values) * CHARACTER_WIDTH + CELL_PADDING);
}

/**
 * The columns of a list of warehouse tables, for a list `available` pixels wide. The count of data parts sits under
 * the size they hold, and the two number columns are as wide as their longest value needs. On a wide list the name
 * column is only as wide as its names, so the numbers stay beside them and the rest of the row is left empty. On a
 * narrow list, such as a phone's, the name column takes what the numbers leave.
 */
export function warehouseTableColumns(rows: WarehouseTableRow[], available: number): TableColumn[] {
	const rowsWidth: number = numberWidth(rows.map((row) => row.rows));
	const diskWidth: number = numberWidth(rows.flatMap((row) => [row.size, row.parts ?? '']));
	const nameWidth: number = Math.min(MOST_NAME_WIDTH, Math.max(LEAST_NAME_WIDTH, longest(rows.flatMap((row) => [row.name, row.detail ?? ''])) * CHARACTER_WIDTH + CELL_PADDING));
	const numbers: TableColumn[] = [
		{ id: 'rows', label: 'Rows', width: `${rowsWidth}px`, align: 'right' },
		{ id: 'disk', label: 'On disk', width: `${diskWidth}px`, align: 'right', title: 'Size on disk, and the active data parts that hold it' }
	];
	if (available <= nameWidth + rowsWidth + diskWidth) return [{ id: 'table', label: 'Table', minWidth: 130, truncate: false }, ...numbers];
	return [{ id: 'table', label: 'Table', width: `${nameWidth}px`, truncate: false }, ...numbers, { id: 'rest', label: '' }];
}
