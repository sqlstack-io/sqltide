import { formatPercent } from '$lib/formatting/main/format-percent';
import type { WarehouseHealth } from '$lib/warehouse-health/types';

/** What the capacity panel's "?" says: where the readings come from and when a part warns. */
export function warehouseCapacityHelp(health: WarehouseHealth): string {
	const source: string = "Read from the warehouse's system tables once per snapshot. SQLTide keeps no history of these readings and changes nothing.";
	if (health.capacityWarningFraction === null || health.capacityCriticalFraction === null) return source;
	return `${source} A part warns at or below ${formatPercent(health.capacityWarningFraction)} free and is critical at or below ${formatPercent(health.capacityCriticalFraction)}.`;
}
