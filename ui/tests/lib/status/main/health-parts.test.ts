import { describe, expect, it } from 'vitest';
import type { ServerStatus } from '$lib/api/types';
import type { AuditSchedulerHealth } from '$lib/quality-monitoring/types';
import type { SensorSchedulerHealth } from '$lib/sensor-automation/types';
import { healthParts, type HealthPart } from '$lib/status/main/health-parts';

const STATUS: ServerStatus = {
	state: 'ok',
	toolVersion: '0.78.0',
	versionKey: 'abc123',
	compiledAt: '2027-01-01T09:00:00+00:00',
	timings: null,
	error: null,
	warehouseConnected: true,
	warehouseError: null,
	warehouseState: 'connected',
	warehouseLastAttemptAt: null,
	warehouseNextAttemptAt: null,
	startedAt: '2027-01-01T08:00:00+00:00',
	compileSince: '2027-01-01T08:00:05+00:00',
	compileLastSuccessAt: '2027-01-01T09:00:00+00:00',
	warehouseSince: '2027-01-01T08:00:07+00:00',
	warehouseLastSuccessAt: '2027-01-01T09:30:00+00:00'
};
const WORKING: AuditSchedulerHealth = { state: 'idle', consecutiveErrors: 0, latestError: null, backoffSeconds: 0, nextTickSeconds: 10, lastSuccessfulTick: '2027-01-01 09:29:50.123', runningAuditCount: 0, since: '2027-01-01T08:00:09+00:00' };
const STANDBY: SensorSchedulerHealth = { state: 'standby', consecutiveErrors: 0, latestError: null, backoffSeconds: 0, nextTickSeconds: 10, lastSuccessfulTick: null, lastEvaluatedCount: 0, leaseHeld: false, since: '2027-01-01T08:00:10+00:00' };

describe('healthParts', () => {
	it('given a server where everything works, when its parts are listed, then each is healthy with its own since and last success', () => {
		const parts: HealthPart[] = healthParts(STATUS, { enabled: true, health: WORKING }, STANDBY);
		expect(parts.map((part) => [part.name, part.status, part.since, part.lastSuccess])).toEqual([
			['Server', 'healthy', '2027-01-01T08:00:00+00:00', null],
			['Project compile', 'healthy', '2027-01-01T08:00:05+00:00', '2027-01-01T09:00:00+00:00'],
			['Warehouse', 'healthy', '2027-01-01T08:00:07+00:00', '2027-01-01T09:30:00+00:00'],
			// The warehouse's clock writes no zone; the table is given the same instant in UTC.
			['Audit scheduler', 'healthy', '2027-01-01T08:00:09+00:00', '2027-01-01T09:29:50.123Z'],
			['Sensor dispatcher', 'healthy', '2027-01-01T08:00:10+00:00', null]
		]);
		expect(parts.map((part) => part.reason)).toEqual([null, null, null, null, 'Standby']);
	});

	it('given a compile that fails and a warehouse that cannot be reached, when parts are listed, then each says why in one line', () => {
		const parts: HealthPart[] = healthParts(
			{ ...STATUS, state: 'failing', error: { message: 'Unknown column quantity in orders', path: null, line: null, column: null }, warehouseConnected: false, warehouseError: 'Connection refused\n  at socket.connect' },
			null,
			null
		);
		expect(parts.map((part) => [part.name, part.status, part.reason])).toEqual([
			['Server', 'healthy', null],
			['Project compile', 'degraded', 'Unknown column quantity in orders'],
			['Warehouse', 'unavailable', 'Connection refused']
		]);
	});

	it('given a scheduler that is backing off, blocked or switched off, when it is listed, then its state and reason follow', () => {
		const backingOff: HealthPart = healthParts(STATUS, { enabled: true, health: { ...WORKING, state: 'backing_off', consecutiveErrors: 3, latestError: 'Timeout reading audits' } }, null)[3];
		expect([backingOff.status, backingOff.reason]).toEqual(['degraded', 'Timeout reading audits']);
		const blocked: HealthPart = healthParts(STATUS, { enabled: true, health: { ...WORKING, state: 'blocked' } }, null)[3];
		expect([blocked.status, blocked.reason]).toEqual(['degraded', 'Blocked']);
		const off: HealthPart = healthParts(STATUS, { enabled: false, health: { ...WORKING, state: 'disabled' } }, null)[3];
		expect([off.status, off.reason]).toEqual(['healthy', 'Off']);
	});

	it('given a server that reports no times, when its parts are listed, then a working compile still shows when it last compiled', () => {
		const parts: HealthPart[] = healthParts({ ...STATUS, startedAt: null, compileSince: null, compileLastSuccessAt: null, warehouseSince: null, warehouseLastSuccessAt: null }, null, null);
		expect(parts.map((part) => [part.since, part.lastSuccess])).toEqual([[null, null], [null, '2027-01-01T09:00:00+00:00'], [null, null]]);
	});
});
