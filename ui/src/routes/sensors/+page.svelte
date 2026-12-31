<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { sensorStatusLabel } from '$lib/status/constants';
	import { tickLabel } from '$lib/status/main/tick-label';
	import { base } from '$app/paths';
	import RadioIcon from '@lucide/svelte/icons/radio';
	import TimerIcon from '@lucide/svelte/icons/timer';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import { can } from '$lib/auth/main/can';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import { createSensorsState } from '$lib/sensor-automation/main/create-sensors-state.svelte';
	import { tickTone } from '$lib/sensor-automation/main/tick-tone';
	import type { SensorSummary } from '$lib/sensor-automation/types';

	const sensors = createSensorsState();

	$effect(() => sensors.start());

	const columns: TableColumn[] = [
		{ id: 'sensor', label: 'Sensor', minWidth: 260 },
		{ id: 'reacts', label: 'Reacts to', minWidth: 200 },
		{ id: 'status', label: 'Status', width: '170px' },
		{ id: 'tick', label: 'Last tick', width: '200px' },
		{ id: 'retry', label: 'Retry', width: '110px' }
	];
	const manageAllowed = $derived(can('automation.manage'));
	const manageHint = 'Requires the target-scoped automation.manage permission';

	function sourceLabel(sensor: SensorSummary): string {
		if (sensor.kind === 'polling') {
			return `every ${sensor.minimumIntervalSeconds ?? 0}s`;
		}
		return sensor.eventType ?? 'event';
	}

	function nextStatus(sensor: SensorSummary): string {
		return sensor.effectiveStatus === 'running' ? 'stopped' : 'running';
	}

	const runningCount = $derived(
		(sensors.payload?.sensors ?? []).filter((sensor) => sensor.effectiveStatus === 'running')
			.length
	);
</script>

<AppTopbar title="Sensors" />

{#if sensors.payload !== null}
	<div class="flex items-center gap-2.5 border-b border-border px-4 py-2.5" data-testid="sensor-health">
		<StatusLabel
			tone={sensors.payload.health.latestError ? 'var(--sb-error)' : 'var(--sb-success)'}
			label="Dispatcher {sensors.payload.health.state.replaceAll('_', ' ')}"
		/>
		{#if sensors.payload.health.latestError}
			<span
				class="max-w-[380px] truncate font-mono text-[10.5px]"
				style:color="var(--sb-error)"
				title={sensors.payload.health.latestError}
			>
				{sensors.payload.health.latestError}
			</span>
		{/if}
		{#if sensors.actionError !== null}
			<span
				class="max-w-[380px] truncate font-mono text-[10.5px]"
				style:color="var(--sb-error)"
				data-testid="sensor-action-error"
			>
				{sensors.actionError}
			</span>
		{/if}
		<div class="text-muted-foreground ml-auto flex items-center gap-3 text-[12.5px]">
			<span>{plural(sensors.payload.sensors.length, 'sensor')}</span>
			<span>·</span>
			<span style="color:var(--sb-success)">{runningCount} running</span>
			{#if sensors.payload.deadLetterCount > 0}
				<span>·</span>
				<span style="color:var(--sb-error)">
					{plural(sensors.payload.deadLetterCount, 'dead letter')}
				</span>
			{/if}
		</div>
	</div>
{/if}

<div class="min-h-0 flex-1 overflow-y-auto">
	{#if sensors.error !== null}
		<div class="px-4 py-3 text-[12.5px]" style:color="var(--sb-error)">
			{sensors.error}
		</div>
	{/if}
	{#if sensors.payload !== null}
		<DataTable
			{columns}
			rows={sensors.payload.sensors}
			key={(sensor) => sensor.name}
			empty="No sensors."
			label="Sensors"
			class="static"
		>
			{#snippet row(sensor)}
				<tr
					class="group"
					class:sb-row-off={sensor.effectiveStatus !== 'running'}
					data-testid={`sensor-row-${sensor.name}`}
				>
					<td>
						<div class="flex items-center gap-3">
							<button
								class="relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors disabled:opacity-50"
								style:background={sensor.effectiveStatus === 'running'
									? 'var(--sb-success)'
									: 'var(--border-strong)'}
								disabled={sensors.busy || !manageAllowed}
								onclick={() => void sensors.setStatus(sensor.name, nextStatus(sensor))}
								title={manageAllowed
									? sensor.effectiveStatus === 'running'
										? 'Stop'
										: 'Start'
									: manageHint}
								aria-label="Toggle {sensor.name}"
							>
								<span
									class="absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all"
									style:left={sensor.effectiveStatus === 'running' ? '16px' : '2px'}
								></span>
							</button>
							<a
								class="hover:text-primary text-foreground text-[13px] font-medium"
								href={`${base}/sensors/${sensor.name}`}
							>
								{sensor.name}
							</a>
						</div>
						{#if sensor.description}
							<div class="text-[var(--sb-text-faint)] mt-0.5 max-w-[420px] truncate pl-[44px] text-[10.5px]">
								{sensor.description}
							</div>
						{/if}
					</td>
					<td>
						<span class="sb-tag">
							{#if sensor.kind === 'polling'}
								<TimerIcon size={11} class="sb-tag-ico" />
							{:else}
								<RadioIcon size={11} class="sb-tag-ico" />
							{/if}
							{sourceLabel(sensor)}
						</span>
					</td>
					<td>
						<StatusLabel
							tone={sensor.effectiveStatus === 'running' ? 'var(--sb-success)' : 'var(--sb-text-faint)'}
							label={sensorStatusLabel[sensor.effectiveStatus] ?? sensor.effectiveStatus}
						/>
						{#if sensor.override !== null}
							<span class="text-[var(--sb-text-faint)] text-[11.5px]"> (override)</span>
						{/if}
					</td>
					<td>
						{#if sensor.lastTick !== null}
							<StatusLabel tone={tickTone(sensor.lastTick.status)} label={tickLabel(sensor.lastTick.status)} />
							<div class="text-[var(--sb-text-faint)] pt-0.5 text-[11.5px]">
								{formatTimestamp(sensor.lastTick.startedAt)}
							</div>
						{:else}
							<span class="text-[var(--sb-text-faint)] text-[12.5px]">Never</span>
						{/if}
					</td>
					<td>
						<span class="code text-[12px]"
							>{sensor.retryPolicy.maxAttempts}× / {sensor.retryPolicy.backoffSeconds}s</span
						>
					</td>
				</tr>
			{/snippet}
		</DataTable>
	{:else if sensors.loading}
		<div class="text-[var(--sb-text-faint)] px-4 py-3 text-[12.5px]">Loading…</div>
	{/if}
</div>
