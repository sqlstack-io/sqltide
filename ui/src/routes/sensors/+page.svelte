<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { sensorStatusLabel } from '$lib/status/constants';
	import { tickLabel } from '$lib/status/main/tick-label';
	import { goto } from '$app/navigation';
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
		{ id: 'sensor', label: 'Sensor', minWidth: 260, truncate: false },
		{ id: 'reacts', label: 'Reacts to', minWidth: 200, truncate: false },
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

	type StatusFilter = 'all' | 'running' | 'stopped';

	let query = $state<string>('');
	let status = $state<StatusFilter>('all');
	const all = $derived(sensors.payload?.sensors ?? []);
	const runningCount = $derived(all.filter((sensor) => sensor.effectiveStatus === 'running').length);
	const filtered = $derived.by((): SensorSummary[] => {
		const text: string = query.trim().toLowerCase();
		return all.filter(
			(sensor) =>
				(status === 'all' || (sensor.effectiveStatus === 'running') === (status === 'running')) &&
				(!text || [sensor.name, sensor.description ?? '', sourceLabel(sensor)].some((value) => value.toLowerCase().includes(text)))
		);
	});

	/** Opens a sensor's page from anywhere on its row, leaving its own links and buttons alone. */
	function openRow(event: MouseEvent, name: string): void {
		if ((event.target as HTMLElement).closest('a, button')) return;
		void goto(`${base}/sensors/${name}`);
	}
</script>

<AppTopbar title="Sensors" />

<ListToolbar
	bind:query
	loading={sensors.payload === null}
	placeholder="Search sensors"
	total="{filtered.length} of {plural(all.length, 'sensor')}"
	counts={[
		{ tone: 'var(--sb-success)', count: runningCount, label: 'running', reserve: true },
		{ tone: 'var(--sb-text-faint)', count: all.length - runningCount, label: 'stopped', reserve: true },
		{ tone: 'var(--sb-error)', count: sensors.payload?.deadLetterCount ?? 0, label: (sensors.payload?.deadLetterCount ?? 0) === 1 ? 'dead letter' : 'dead letters' }
	]}
>
	{#snippet filters()}
		<SegmentedFilter
			bind:value={status}
			loading={sensors.payload === null}
			label="Status"
			options={[
				{ value: 'all', label: 'All' },
				{ value: 'running', label: 'Running', count: runningCount },
				{ value: 'stopped', label: 'Stopped', count: all.length - runningCount }
			]}
		/>
	{/snippet}
	{#snippet actions()}
		{#if sensors.payload !== null}
			<span class="health" data-testid="sensor-health">
				<StatusLabel
					tone={sensors.payload.health.latestError ? 'var(--sb-error)' : 'var(--sb-success)'}
					label="Dispatcher {sensors.payload.health.state.replaceAll('_', ' ')}"
				/>
			</span>
		{/if}
	{/snippet}
</ListToolbar>

{#if sensors.payload?.health.latestError || sensors.actionError !== null || sensors.error !== null}
	<div class="notes">
		{#if sensors.error !== null}<PanelNote error>{sensors.error}</PanelNote>{/if}
		{#if sensors.payload?.health.latestError}<PanelNote error>The dispatcher's last error: {sensors.payload.health.latestError}</PanelNote>{/if}
		{#if sensors.actionError !== null}<span data-testid="sensor-action-error"><PanelNote error>{sensors.actionError}</PanelNote></span>{/if}
	</div>
{/if}

<div class="min-h-0 flex-1 overflow-y-auto">
	{#if sensors.payload !== null || sensors.loading}
		<DataTable phone={{ sensor: 'title', status: 'status', reacts: 'wide' }} {columns} rows={filtered} key={(sensor) => sensor.name} loading={sensors.payload === null} empty={all.length ? 'No sensors match the filter.' : 'No sensors yet.'} label="Sensors">
			{#snippet row(sensor)}
				<tr class:sb-row-off={sensor.effectiveStatus !== 'running'} data-testid={`sensor-row-${sensor.name}`} onclick={(event) => openRow(event, sensor.name)}>
					<td>
						<div class="cell-name">
							<span title={manageAllowed ? (sensor.effectiveStatus === 'running' ? 'Stop: it reacts to nothing until started' : 'Start') : manageHint}>
								<button
									class="sb-toggle"
									class:on={sensor.effectiveStatus === 'running'}
									disabled={sensors.busy || !manageAllowed}
									onclick={() => void sensors.setStatus(sensor.name, nextStatus(sensor))}
									aria-label="Toggle {sensor.name}"
								></button>
							</span>
							<div class="min-w-0">
								<a href={`${base}/sensors/${sensor.name}`} title={sensor.name}>{sensor.name}</a>
								{#if sensor.description}<div class="cell-desc description">{sensor.description}</div>{/if}
							</div>
						</div>
					</td>
					<td>
						<span class="reacts">
							{#if sensor.kind === 'polling'}<TimerIcon size={14} />{:else}<RadioIcon size={14} />{/if}
							{sourceLabel(sensor)}
						</span>
					</td>
					<td>
						<StatusLabel
							tone={sensor.effectiveStatus === 'running' ? 'var(--sb-success)' : 'var(--sb-text-faint)'}
							label={sensorStatusLabel[sensor.effectiveStatus] ?? sensor.effectiveStatus}
						/>
						{#if sensor.override !== null}<div class="cell-desc">Set in the UI</div>{/if}
					</td>
					<td class="muted">
						{#if sensor.lastTick !== null}
							<StatusLabel muted tone={tickTone(sensor.lastTick.status)} label={tickLabel(sensor.lastTick.status)} />
							<div class="cell-desc">{formatTimestamp(sensor.lastTick.startedAt)}</div>
						{:else}
							Never
						{/if}
					</td>
					<td class="muted" title="{sensor.retryPolicy.maxAttempts} attempts, {sensor.retryPolicy.backoffSeconds}s apart">
						<span class="code">{sensor.retryPolicy.maxAttempts}× / {sensor.retryPolicy.backoffSeconds}s</span>
					</td>
				</tr>
			{/snippet}
		</DataTable>
	{/if}
</div>

<style>
	/* A sensor's description is shown nowhere else, so it wraps rather than ending in an ellipsis. */
	/* Two classes, so this beats the shared list's one-line rule whichever stylesheet loads last. */
	.cell-desc.description {
		white-space: normal;
	}
	.notes {
		display: grid;
		gap: 4px;
		padding: 8px 20px;
		border-bottom: 1px solid var(--border);
	}
	.health {
		display: inline-flex;
		align-items: center;
		margin-left: 6px;
	}
	.reacts {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--muted-foreground);
	}
</style>
