import { formatDuration } from '$lib/formatting/main/format-duration';
import { formatInteger } from '$lib/formatting/main/format-integer';
import { formatPercent } from '$lib/formatting/main/format-percent';
import { formatWarehouseBytes } from '$lib/warehouse-health/main/_format-warehouse-bytes';
import type { WarehouseFact, WarehouseHealth, WarehouseMemoryHealth } from '$lib/warehouse-health/types';

function count(value: number | null | undefined): string {
	return value === null || value === undefined ? '—' : formatInteger(value);
}

/** What the server process holds, then what it may use: the container's limit when it has one, the host's memory otherwise. */
function memoryFacts(memory: WarehouseMemoryHealth | null): WarehouseFact[] {
	if (memory === null) return [{ label: 'Server memory', value: 'Not reported' }];
	const server: WarehouseFact = { label: 'Server memory', value: formatWarehouseBytes(memory.residentBytes), mono: true, help: 'The memory the warehouse server process holds now.' };
	if (memory.basis !== 'cgroup') return [server, { label: 'Host memory', value: formatWarehouseBytes(memory.hostTotalBytes), mono: true }];
	const share: string = memory.pressureFraction === null ? '' : ` (${formatPercent(memory.pressureFraction)})`;
	return [server, { label: 'Container memory', value: `${formatWarehouseBytes(memory.cgroupUsedBytes)} used of ${formatWarehouseBytes(memory.cgroupLimitBytes)}${share}`, mono: true }];
}

/** The warehouse server's own facts and what it is doing now, as two fact lists of one shape. */
export function warehouseServerFacts(health: WarehouseHealth): { server: WarehouseFact[]; activity: WarehouseFact[] } {
	return {
		server: [
			{ label: 'Version', value: `${health.adapter}${health.version ? ` ${health.version}` : ''}`, mono: true },
			{ label: 'Database', value: health.database, mono: true },
			{ label: 'Running for', value: health.uptimeSeconds === null ? '—' : formatDuration(health.uptimeSeconds), mono: true },
			...memoryFacts(health.memory)
		],
		activity: [
			{ label: 'Queries running', value: count(health.activity?.activeQueries), mono: true },
			{ label: 'Merges running', value: count(health.activity?.activeMerges), mono: true },
			{ label: 'Mutations waiting', value: count(health.activity?.incompleteMutations), mono: true }
		]
	};
}
