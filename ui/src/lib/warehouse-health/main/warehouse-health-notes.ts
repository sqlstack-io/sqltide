import { warehouseHealthSummary } from '$lib/warehouse-health/main/_warehouse-health-summary';
import type { WarehouseHealth } from '$lib/warehouse-health/types';

/**
 * What a reader should know before the capacity table: what the reading found, what it could not read, and that
 * it is an older reading when the newest one failed. A warning that is also the finding is said once.
 */
export function warehouseHealthNotes(health: WarehouseHealth): string[] {
	const finding: string | null = warehouseHealthSummary(health);
	const stale: string[] = health.stale ? ['The newest reading failed. This is the last one that worked.'] : [];
	return [...new Set([...(finding === null ? [] : [finding]), ...health.warnings, ...stale])];
}
