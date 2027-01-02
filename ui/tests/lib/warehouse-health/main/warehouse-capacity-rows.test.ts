import { describe, expect, it } from 'vitest';

import { warehouseCapacityRows } from '$lib/warehouse-health/main/warehouse-capacity-rows';
import type { WarehouseCapacityRow, WarehouseDiskHealth, WarehouseHealth } from '$lib/warehouse-health/types';

const GIB = 1024 ** 3;

function disk(parts: Partial<WarehouseDiskHealth>): WarehouseDiskHealth {
	return { name: 'default', path: '/var/lib/clickhouse/', type: 'Local', totalBytes: 64 * GIB, freeBytes: 16 * GIB, unreservedBytes: 16 * GIB, keepFreeBytes: 0, status: 'healthy', ...parts };
}

function healthWith(disks: WarehouseDiskHealth[], inodes: WarehouseHealth['inodes']): WarehouseHealth {
	return { disks, inodes } as unknown as WarehouseHealth;
}

const NO_INODES: WarehouseHealth['inodes'] = { total: null, free: null, status: 'unknown' };

describe('the rows of the capacity table', () => {
	it('given a disk a quarter free when read then the row says three quarters are in use, and how much is free', () => {
		const [row]: WarehouseCapacityRow[] = warehouseCapacityRows(healthWith([disk({})], NO_INODES));

		expect(row).toMatchObject({ name: 'Disk default', usedShare: 0.75, used: '48 GiB', free: '16 GiB', total: '64 GiB', where: 'Local · /var/lib/clickhouse/', reserved: null });
	});

	it('given space the warehouse holds back when read then free is what it can still write, and the held space is said once', () => {
		const [row]: WarehouseCapacityRow[] = warehouseCapacityRows(healthWith([disk({ freeBytes: 16 * GIB, unreservedBytes: 12 * GIB })], NO_INODES));

		expect(row).toMatchObject({ usedShare: 0.8125, used: '52 GiB', free: '12 GiB', reserved: '4.0 GiB' });
	});

	it('given file entries when read then they are a row of the same shape after the disks', () => {
		const rows: WarehouseCapacityRow[] = warehouseCapacityRows(healthWith([disk({})], { total: 1000, free: 900, status: 'warning' }));

		expect(rows.map((row) => row.key)).toEqual(['disk:default', 'file-entries']);
		expect(rows[1]).toMatchObject({ name: 'File entries', usedShare: 0.1, used: '100', free: '900', total: '1,000', status: 'warning', where: null });
		expect(rows[1].help).toContain('inode');
	});

	it('given a disk whose size is unknown when read then its share is unknown, not zero', () => {
		const [row]: WarehouseCapacityRow[] = warehouseCapacityRows(healthWith([disk({ totalBytes: null, path: null, type: null })], NO_INODES));

		expect(row).toMatchObject({ usedShare: null, used: '—', total: '—', where: null });
	});

	it('given no file entry reading when read then there is no row for it', () => {
		expect(warehouseCapacityRows(healthWith([], NO_INODES))).toEqual([]);
	});
});
