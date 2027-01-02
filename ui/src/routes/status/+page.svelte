<script lang="ts">
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import { fallbackLabel } from '$lib/status/main/fallback-label';
	import { plural } from '@sqlstack/ui-kit/counts';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import FactRow from '$lib/presentation/components/fact-row.svelte';
	import ErrorView from '$lib/presentation/components/error-view.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { formatClock } from '$lib/formatting/main/format-clock';
	import HealthTable from '@sqlstack/dagnet-ui/health-table.svelte';
	import { healthParts } from '$lib/status/main/health-parts';
	import { createAuditSchedulerState } from '$lib/quality-monitoring/main/create-audit-scheduler-state.svelte';
	import { createSensorsState } from '$lib/sensor-automation/main/create-sensors-state.svelte';

	const app = getApp();
	const project = getProject();
	const status = $derived(app.status);
	const timingEntries = $derived(Object.entries(status?.timings ?? {}));
	const scheduler = createAuditSchedulerState();
	const sensors = createSensorsState();
	$effect(() => scheduler.start());
	$effect(() => sensors.start());
	let now = $state<number>(Date.now());
	$effect(() => {
		const timer: ReturnType<typeof setInterval> = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(timer);
	});
	const parts = $derived(status ? healthParts(status, scheduler.payload, sensors.payload?.health ?? null) : []);
	/** A timing's API name in words: `compileInputsMs` reads "Compile inputs". */
	const timingLabel = (name: string) =>
		fallbackLabel(name.replace(/Ms$/, '').replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`));
</script>

<AppTopbar title="Status" />

<div class="min-h-0 flex-1 overflow-y-auto px-[18px] py-4">
	{#if status}
		<div class="mb-4">
			<HealthTable {now} report={{ server: { version: status.toolVersion, startedAt: status.startedAt ?? '' }, components: parts }} />
		</div>
	{/if}
	<div class="grid max-w-[880px] grid-cols-1 gap-4 md:grid-cols-2">
		<div class="rounded-[4px] border border-border p-4">
			<div class="text-muted-foreground pb-2 text-[12px] font-medium">
				Project compile
			</div>
			<div class="pb-3">
				<StatusLabel
					tone={status?.state === 'ok' ? 'var(--sb-success)' : 'var(--sb-error)'}
					label={status?.state === 'ok' ? 'Compiled' : fallbackLabel(status?.state ?? 'unknown')}
				/>
			</div>
			<FactRow label="Version" value={status?.toolVersion ?? '—'} />
			<FactRow label="Compiled at" value={formatTimestamp(status?.compiledAt ?? null)} />
			<FactRow label="Compile key" value={status?.versionKey ?? '—'} mono />
			{#each timingEntries as [name, ms] (name)}
				<FactRow label={timingLabel(name)} value={`${ms} ms`} />
			{/each}
		</div>

		<div class="rounded-[4px] border border-border p-4">
			<div class="text-muted-foreground pb-2 text-[12px] font-medium">
				Warehouse
			</div>
			<div class="pb-3">
				<StatusLabel
					tone={status?.warehouseConnected ? 'var(--sb-success)' : 'var(--sb-error)'}
					label={status?.warehouseConnected ? 'Connected' : 'Unreachable'}
				/>
			</div>
			<FactRow label="Adapter" value={project.adapter} />
			<FactRow label="Database" value={project.database} />
			<FactRow label="Target" value={project.target} />
			<FactRow label="Snapshot" value={formatTimestamp(project.capturedAt)} />
			{#if status && !status.warehouseConnected}
				<FactRow label="Last attempt" value={formatClock(status.warehouseLastAttemptAt)} />
				<FactRow label="Next attempt" value={formatClock(status.warehouseNextAttemptAt)} />
				<details class="pt-2 font-mono text-[11px]">
					<summary class="cursor-pointer text-muted-foreground hover:text-foreground">
						Full connection error
					</summary>
					<div class="mt-2">
						<ErrorView
							text={status.warehouseError ?? 'The connection attempt has not completed.'}
							maxHeight="13rem"
						/>
					</div>
				</details>
			{/if}
		</div>

		<div class="rounded-[4px] border border-border p-4" style:grid-column="1 / -1">
			<div class="text-muted-foreground pb-2 text-[12px] font-medium">
				Definitions
			</div>
			<div class="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[12px]">
				<span>{plural(project.pipelines.length, 'pipeline')}</span>
				<span>{plural(project.models.length, 'model')}</span>
				<span>{plural(project.sources.length, 'source')}</span>
				<span>{plural(project.audits.length, 'audit')}</span>
				<span>{plural(project.tests.length, 'test')}</span>
				<span>{plural(project.macros.length, 'macro')}</span>
			</div>
		</div>
	</div>
</div>
