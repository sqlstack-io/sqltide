<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import FactRow from '$lib/presentation/components/fact-row.svelte';
	import ErrorView from '$lib/presentation/components/error-view.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { formatClock } from '$lib/formatting/main/format-clock';

	const app = getApp();
	const project = getProject();
	const status = $derived(app.status);
	const timingEntries = $derived(Object.entries(status?.timings ?? {}));
</script>

<AppTopbar title="Status" />

<div class="min-h-0 flex-1 overflow-y-auto px-[18px] py-4">
	<div class="grid max-w-[880px] gap-4" style:grid-template-columns="minmax(0,1fr) minmax(0,1fr)">
		<div class="rounded-[4px] border border-border p-4">
			<div class="text-muted-foreground pb-2 text-[12px] font-medium">
				Project compile
			</div>
			<div class="flex items-center gap-2 pb-3">
				<span
					class="h-[8px] w-[8px] rounded-full"
					style:background={status?.state === 'ok' ? 'var(--sb-success)' : 'var(--sb-error)'}
				></span>
				<span class="font-mono text-[13px]">{status?.state ?? 'unknown'}</span>
			</div>
			<FactRow label="compiled at" value={formatTimestamp(status?.compiledAt ?? null)} />
			<FactRow label="version" value={status?.versionKey ?? '—'} />
			{#each timingEntries as [name, ms] (name)}
				<FactRow label={name.replace('Ms', '')} value={`${ms} ms`} />
			{/each}
		</div>

		<div class="rounded-[4px] border border-border p-4">
			<div class="text-muted-foreground pb-2 text-[12px] font-medium">
				Warehouse
			</div>
			<div class="flex items-center gap-2 pb-3">
				<span
					class="h-[8px] w-[8px] rounded-full"
					style:background={status?.warehouseConnected ? 'var(--sb-success)' : 'var(--sb-error)'}
				></span>
				<span class="font-mono text-[13px]"
					>{status?.warehouseConnected ? 'connected' : 'unreachable'}</span
				>
			</div>
			<FactRow label="adapter" value={project.adapter} />
			<FactRow label="database" value={project.database} />
			<FactRow label="target" value={project.target} />
			<FactRow label="snapshot" value={project.capturedAt} />
			{#if status && !status.warehouseConnected}
				<FactRow label="last attempt" value={formatClock(status.warehouseLastAttemptAt)} />
				<FactRow label="next attempt" value={formatClock(status.warehouseNextAttemptAt)} />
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
