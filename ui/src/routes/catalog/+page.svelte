<script lang="ts">
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { base } from '$app/paths';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import { plural } from '@sqlstack/ui-kit/counts';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import StatusPill from '$lib/presentation/components/status-pill.svelte';
	import AnchorBadge from '$lib/presentation/components/anchor-badge.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { auditCounts } from '$lib/domain/main/quality/audit-counts';
	import { auditsForModel } from '$lib/domain/main/quality/audits-for-model';
	import { auditsPassing } from '$lib/status/main/audits-passing';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import type { Model, Project } from '$lib/domain/types';

	const project: Project = getProject();
	const app = getApp();

	// Catalog is the FLAT index across pipelines — the search surface. Pipelines is
	// where structure is read. Whether both earn a slot at 11 models is an open
	// question recorded in the plan doc.
	type KindFilter = 'all' | 'table' | 'view' | 'aggregate' | 'anchor' | 'drift';

	let query = $state<string>('');
	let kind = $state<KindFilter>('all');

	/**
	 * Which deployment currently backs each logical relation, and how many other
	 * deployments still hold a copy on disk. Only meaningful in virtual mode.
	 */
	const backingByRelation: Map<string, { deploymentId: string; retained: number }> = $derived.by(
		() => {
			const result = new Map<string, { deploymentId: string; retained: number }>();
			for (const deployment of app.deployments) {
				for (const logicalName of deployment.activeBindingNames) {
					result.set(logicalName, { deploymentId: deployment.deploymentId, retained: 0 });
				}
			}
			for (const deployment of app.deployments) {
				for (const relationName of deployment.physicalRelationNames) {
					const parts: string[] = relationName.split('__');
					const logicalName: string = parts.length > 2 ? parts.slice(0, -1).join('__') : relationName;
					const entry: { deploymentId: string; retained: number } | undefined = result.get(logicalName);
					if (entry !== undefined) entry.retained += 1;
				}
			}
			return result;
		}
	);

	function shortDeployment(deploymentId: string): string {
		return deploymentId.split('_').at(-1) ?? deploymentId;
	}

	function matchesKind(model: Model): boolean {
		switch (kind) {
			case 'table':
				return model.kind === 'table' && !model.isAggregate;
			case 'view':
				return model.kind === 'view';
			case 'aggregate':
				return model.isAggregate;
			case 'anchor':
				return model.anchor === 'eligible';
			case 'drift':
				return !model.live.inSyncWithCompiled;
			default:
				return true;
		}
	}

	const filtered = $derived(
		project.models.filter((model) => {
			const needle: string = query.trim().toLowerCase();
			const haystack: string = `${model.name} ${model.relationName} ${model.pipeline} ${model.storage.engine ?? ''}`;
			return matchesKind(model) && (needle === '' || haystack.toLowerCase().includes(needle));
		})
	);

	const columns: TableColumn[] = [
		{ id: 'model', label: 'Model', minWidth: 260, truncate: false },
		{ id: 'pipeline', label: 'Pipeline', minWidth: 180, truncate: false },
		{ id: 'backing', label: 'Backed by', width: '190px' },
		{ id: 'engine', label: 'Engine', width: '170px' },
		{ id: 'replay', label: 'Replay', width: '110px' },
		{ id: 'audits', label: 'Audits', width: '130px' },
		{ id: 'rows', label: 'Rows', width: '80px', align: 'right' },
		{ id: 'disk', label: 'Disk', width: '90px', align: 'right' },
		{ id: 'status', label: 'Status', width: '100px' },
		{ id: 'newest', label: 'Newest row', width: '110px', align: 'right' }
	];

	const chips: { value: KindFilter; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'table', label: 'Streaming tables' },
		{ value: 'aggregate', label: 'Aggregates' },
		{ value: 'view', label: 'Terminal views' },
		{ value: 'anchor', label: 'Replay anchors' },
		{ value: 'drift', label: 'Drift' }
	];
</script>

<AppTopbar title="Catalog" />

<div class="flex min-h-0 flex-1 flex-col">
	<ListToolbar
		bind:query
		placeholder="Search models and relations"
		total={filtered.length === project.models.length
			? plural(project.models.length, 'model')
			: `${filtered.length} of ${project.models.length}`}
	>
		{#snippet filters()}
			<SegmentedFilter bind:value={kind} options={chips} label="Model kind" />
		{/snippet}
	</ListToolbar>

	<DataTable
		columns={columns}
		rows={filtered}
		key={(model) => model.name}
		empty="No models match that filter."
		label="Models"
		class="static"
	>
		{#snippet row(model)}
				{@const counts = auditCounts(auditsForModel(project, model.name))}
				<tr>
					<td>
						<a
							href="{base}/catalog/{model.name}"
							class="text-primary code text-[12.5px] font-medium hover:underline">{model.name}</a
						>
					</td>
					<td>
						<a
							href="{base}/pipelines/{model.pipeline}"
							class="text-muted-foreground hover:text-foreground text-[12px] hover:underline"
							>{model.pipeline}</a
						>
					</td>
					<td class="code text-[11px]">
						{#if backingByRelation.get(model.relationName)}
							{@const backing = backingByRelation.get(model.relationName)}
							<a
								href="{base}/deployments/{backing?.deploymentId}"
								class="text-primary hover:underline">{shortDeployment(backing?.deploymentId ?? '')}</a
							>
							{#if (backing?.retained ?? 0) > 1}
								<span class="text-[var(--sb-text-faint)]"
									>&nbsp;+{(backing?.retained ?? 1) - 1} retained</span
								>
							{/if}
						{:else}
							<span class="text-[var(--sb-text-faint)]">—</span>
						{/if}
					</td>
					<td>
						<span class="sb-tag code">{model.storage.engine ?? 'VIEW'}</span>
					</td>
					<td><AnchorBadge anchor={model.anchor} /></td>
					<td>
						{#if counts.total === 0}
							<span class="text-[var(--sb-text-faint)] code text-[11px]">—</span>
						{:else if !project.checkResultsArrived}
							<span class="text-muted-foreground text-[12px]">{plural(counts.total, 'audit')}</span>
						{:else}
							<span
								class="text-[12px]"
								style:color={counts.failing
									? 'var(--sb-error)'
									: counts.warning
										? 'var(--sb-warning)'
										: counts.passing === counts.total
											? 'var(--sb-success)'
											: 'var(--muted-foreground)'}>{auditsPassing(counts)}</span
							>
						{/if}
					</td>
					<td class="text-muted-foreground code text-[11.5px]"
						>{model.kind === 'view' ? '—' : formatCompact(model.live.rows)}</td
					>
					<td class="text-muted-foreground code text-[11.5px]"
						>{model.kind === 'view' ? '—' : formatBytes(model.live.diskBytes)}</td
					>
					<td><StatusPill status={model.status} /></td>
					<td class="text-muted-foreground code text-[11.5px]"
						>{formatAgo(model.live.newestRowAt, project.capturedAt)}</td
					>
				</tr>
		{/snippet}
	</DataTable>
</div>
