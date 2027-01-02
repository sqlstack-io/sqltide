import { formatInteger } from '$lib/formatting/main/format-integer';
import { formatPercent } from '$lib/formatting/main/format-percent';
import { formatWarehouseBytes } from '$lib/warehouse-health/main/_format-warehouse-bytes';
import type { WarehouseCapacityRow, WarehouseDiskHealth, WarehouseHealth } from '$lib/warehouse-health/types';

const FILE_ENTRIES_HELP = 'Each file and folder on the data disk takes one entry (an inode). A warehouse writes many small files, so a disk can run out of entries before it runs out of space.';

function count(value: number | null): string {
	return value === null ? '—' : formatInteger(value);
}

function share(used: number | null, total: number | null): number | null {
	return used === null || total === null || total <= 0 ? null : Math.max(0, Math.min(1, used / total));
}

/** `48 GiB used of 64 GiB (75%) · 16 GiB free`, without the share when it is not known. */
function reading(used: string, total: string, free: string, usedShare: number | null): string {
	return `${used} used of ${total}${usedShare === null ? '' : ` (${formatPercent(usedShare)})`} · ${free} free`;
}

function diskRow(disk: WarehouseDiskHealth): WarehouseCapacityRow {
	// What the warehouse can still write is the unreserved space; the rest of the disk is in use or held back.
	const free: number | null = disk.unreservedBytes ?? disk.freeBytes;
	const used: number | null = disk.totalBytes === null || free === null ? null : Math.max(0, disk.totalBytes - free);
	const reserved: number = disk.freeBytes !== null && disk.unreservedBytes !== null ? disk.freeBytes - disk.unreservedBytes : 0;
	return {
		key: `disk:${disk.name}`,
		name: `Disk ${disk.name}`,
		help: null,
		where: [disk.type, disk.path].filter((part) => part !== null && part !== '').join(' · ') || null,
		status: disk.status,
		usedShare: share(used, disk.totalBytes),
		used: formatWarehouseBytes(used),
		free: formatWarehouseBytes(free),
		total: formatWarehouseBytes(disk.totalBytes),
		reading: reading(formatWarehouseBytes(used), formatWarehouseBytes(disk.totalBytes), formatWarehouseBytes(free), share(used, disk.totalBytes)),
		reserved: reserved > 0 ? formatWarehouseBytes(reserved) : null
	};
}

/**
 * The rows of the capacity table: each disk's space, then the data disk's file entries. Every row has the same
 * shape, in use, free and total, so a reader compares them at a glance.
 */
export function warehouseCapacityRows(health: WarehouseHealth): WarehouseCapacityRow[] {
	const rows: WarehouseCapacityRow[] = health.disks.map(diskRow);
	const { total, free }: WarehouseHealth['inodes'] = health.inodes;
	if (total === null && free === null) return rows;
	const used: number | null = total === null || free === null ? null : Math.max(0, total - free);
	rows.push({
		key: 'file-entries',
		name: 'File entries',
		help: FILE_ENTRIES_HELP,
		where: null,
		status: health.inodes.status,
		usedShare: share(used, total),
		used: count(used),
		free: count(free),
		total: count(total),
		reading: reading(count(used), count(total), count(free), share(used, total)),
		reserved: null
	});
	return rows;
}
