import type { ServerStatus } from '$lib/api/types';
import type { AuditSchedulerHealth } from '$lib/quality-monitoring/types';
import type { SensorSchedulerHealth } from '$lib/sensor-automation/types';

/** One part of the server as the shared health table draws it. */
export type HealthPart = {
	component: 'server' | 'compile' | 'warehouse' | 'audit_scheduler' | 'sensor_dispatcher';
	name: string;
	locationId: null;
	status: 'healthy' | 'degraded' | 'unavailable';
	since: string | null;
	reason: string | null;
	lastSuccess: string | null;
};

type Scheduler = (AuditSchedulerHealth | SensorSchedulerHealth) & { since?: string | null };

/** The warehouse's clock writes "2027-01-01 10:00:00.000" in UTC; the table reads ISO instants. */
const instant = (stamp: string | null | undefined): string | null =>
	!stamp ? null : /[TZ+]/.test(stamp) ? stamp : `${stamp.replace(' ', 'T')}Z`;

function scheduler(component: HealthPart['component'], name: string, health: Scheduler, off: string | null): HealthPart {
	const failing: boolean = health.consecutiveErrors > 0 || health.state === 'backing_off';
	const reason: string | null = failing
		? (health.latestError ?? `Retrying after ${health.consecutiveErrors} failed ticks`)
		: health.state === 'blocked'
			? 'Blocked'
			: off;
	return {
		component,
		name,
		locationId: null,
		status: failing || health.state === 'blocked' ? 'degraded' : 'healthy',
		since: instant(health.since),
		reason,
		lastSuccess: instant(health.lastSuccessfulTick)
	};
}

/** The server's parts, in the order they depend on each other. A scheduler not yet read is left out. */
export function healthParts(
	status: ServerStatus,
	audits: { enabled: boolean; health: Scheduler } | null,
	sensors: Scheduler | null
): HealthPart[] {
	const parts: HealthPart[] = [
		{ component: 'server', name: 'Server', locationId: null, status: 'healthy', since: status.startedAt, reason: null, lastSuccess: null },
		{
			component: 'compile',
			name: 'Project compile',
			locationId: null,
			status: status.state === 'ok' ? 'healthy' : 'degraded',
			since: status.compileSince,
			reason: status.state === 'ok' ? null : (status.error?.message ?? 'The project does not compile'),
			lastSuccess: status.compileLastSuccessAt ?? (status.state === 'ok' ? status.compiledAt : null)
		},
		{
			component: 'warehouse',
			name: 'Warehouse',
			locationId: null,
			status: status.warehouseConnected ? 'healthy' : 'unavailable',
			since: status.warehouseSince,
			reason: status.warehouseConnected ? null : (status.warehouseError?.split('\n')[0] ?? 'The connection attempt has not completed'),
			lastSuccess: status.warehouseLastSuccessAt
		}
	];
	if (audits) parts.push(scheduler('audit_scheduler', 'Audit scheduler', audits.health, audits.enabled ? null : 'Off'));
	if (sensors) parts.push(scheduler('sensor_dispatcher', 'Sensor dispatcher', sensors, sensors.state === 'standby' ? 'Standby' : null));
	return parts;
}
