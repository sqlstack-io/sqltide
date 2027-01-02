<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { deploymentStateLabel } from '$lib/status/constants';
	import { base } from '$app/paths';
	import { onMount } from 'svelte';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import ErrorPreview from '$lib/presentation/components/error-preview.svelte';
	import { cleanupDeployments } from '$lib/api/main/deployments/cleanup-deployments';
	import { getApp } from '$lib/api/main/project/get-app';
	import { refreshDeployments } from '$lib/api/main/project/refresh-deployments';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import type { Deployment, DeploymentState } from '$lib/domain/types';
	import { can } from '$lib/auth/main/can';
	import DeploymentRow from './deployment-row.svelte';

	// One list in lifecycle order: what is live, what is waiting, what is dead weight, then what is broken.
	const STATE_ORDER: DeploymentState[] = [
		'active',
		'staged',
		'superseded',
		'incomplete',
		'metadata_missing',
		'physical_missing'
	];
	const PROBLEM_STATES: DeploymentState[] = ['incomplete', 'metadata_missing', 'physical_missing'];
	const columns: TableColumn[] = [
		{ id: 'deployment', label: 'Deployment', minWidth: 300, truncate: false },
		{ id: 'data', label: 'Data', width: '150px' },
		{ id: 'when', label: 'When', width: '260px' },
		{ id: 'state', label: 'State', width: '190px' }
	];

	type StateFilter = 'all' | 'active' | 'staged' | 'superseded' | 'invalid';

	const app = getApp();
	const deployments: Deployment[] = $derived(app.deployments);
	let refreshing = $state<boolean>(true);
	const POLL_MS: number = 30_000;

	async function refreshInventory(): Promise<void> {
		if (deployments.length === 0) refreshing = true;
		await refreshDeployments();
		refreshing = false;
	}

	onMount(() => {
		void refreshInventory();
		const timer: ReturnType<typeof setInterval> = setInterval(() => {
			if (!document.hidden) void refreshInventory();
		}, POLL_MS);
		return () => clearInterval(timer);
	});

	function inFilter(deployment: Deployment, filter: StateFilter): boolean {
		if (filter === 'all') return true;
		if (filter === 'invalid') return PROBLEM_STATES.includes(deployment.state);
		return deployment.state === filter;
	}

	function countIn(filter: StateFilter): number {
		return deployments.filter((deployment) => inFilter(deployment, filter)).length;
	}

	let query = $state<string>('');
	let stateFilter = $state<StateFilter>('all');
	const loading: boolean = $derived(refreshing && deployments.length === 0);
	const ordered: Deployment[] = $derived(
		STATE_ORDER.flatMap((state) => deployments.filter((deployment) => deployment.state === state))
	);
	const filtered: Deployment[] = $derived.by((): Deployment[] => {
		const text: string = query.trim().toLowerCase();
		return ordered.filter(
			(deployment) =>
				inFilter(deployment, stateFilter) &&
				(!text ||
					[deployment.deploymentId, ...deployment.rootNames].some((value) =>
						value.toLowerCase().includes(text)
					))
		);
	});
	const liveCount: number = $derived(countIn('active'));
	const noLive: boolean = $derived(!loading && liveCount === 0);
	const invalidCount: number = $derived(countIn('invalid'));
	const supersededCount: number = $derived(countIn('superseded'));
	const supersededBytes: number = $derived(
		deployments
			.filter((deployment) => deployment.state === 'superseded')
			.reduce((total, deployment) => total + deployment.bytes, 0)
	);

	let cleaning = $state<boolean>(false);
	let cleanupError = $state<string | null>(null);
	let cleanupSummary = $state<string | null>(null);
	const cleanupAllowed = $derived(can('deployment.cleanup'));

	// Retention matches the janitor's own default; anything newer is protected
	// as a rollback target, so this only ever removes what is already dead.
	const CLEANUP_RETENTION_DAYS: number = 7;

	async function cleanup(): Promise<void> {
		cleaning = true;
		cleanupError = null;
		cleanupSummary = null;
		try {
			const result: Awaited<ReturnType<typeof cleanupDeployments>> = await cleanupDeployments(
				CLEANUP_RETENTION_DAYS
			);
			cleanupSummary =
				result.removedRelations === 0
					? 'Nothing was outside the retention window'
					: `Removed ${plural(result.removedRelations, 'relation')} across ${plural(result.removedDeployments, 'deployment')}`;
			await refreshDeployments();
		} catch (error) {
			cleanupError = String(error);
		}
		cleaning = false;
	}
</script>

<AppTopbar title="Deployments" />

<ListToolbar
	bind:query
	{loading}
	placeholder="Search deployments and roots"
	total="{filtered.length} of {plural(deployments.length, 'deployment')}"
>
	{#snippet filters()}
		<SegmentedFilter
			bind:value={stateFilter}
			{loading}
			label="State"
			options={[
				{ value: 'all', label: 'All', count: deployments.length },
				{ value: 'active', label: deploymentStateLabel.active, count: liveCount },
				{ value: 'staged', label: deploymentStateLabel.staged, count: countIn('staged') },
				{ value: 'superseded', label: deploymentStateLabel.superseded, count: supersededCount },
				{ value: 'invalid', label: 'Invalid', count: invalidCount, title: 'Incomplete, metadata missing, tables missing or no tables recorded' }
			]}
		/>
	{/snippet}
	{#snippet actions()}
		{#if supersededCount > 0}
			<span class="reclaim">
				<span>{formatBytes(supersededBytes)} reclaimable</span>
				<!-- A disabled button shows no hover text, so the reason sits on a span around it. -->
				<span
					class="inline-flex"
					title={cleanupAllowed
						? `Remove deployments outside the ${CLEANUP_RETENTION_DAYS} day retention window`
						: 'Requires the target-scoped deployment.cleanup permission'}
				>
					<Button onclick={() => void cleanup()} disabled={cleaning || !cleanupAllowed}>
						{cleaning ? 'Cleaning…' : 'Clean up'}
					</Button>
				</span>
			</span>
		{/if}
	{/snippet}
</ListToolbar>

{#if cleanupError !== null || cleanupSummary !== null || noLive}
	<div class="notes">
		{#if cleanupError !== null}
			<ErrorPreview text={cleanupError} title="Cleanup failed" clamp="line-clamp-3" class="max-w-full" />
		{:else if cleanupSummary !== null}
			<PanelNote>{cleanupSummary}</PanelNote>
		{/if}
		{#if noLive}
			<PanelNote>
				No live deployments.
				{#if deployments.length === invalidCount}
					Virtual builds create deployments here. Direct builds do not create deployments; find them in
					<a href="{base}/runs" class="text-primary hover:underline">Runs</a>.
				{/if}
			</PanelNote>
		{/if}
	</div>
{/if}

<div class="min-h-0 flex-1 overflow-y-auto">
	<DataTable phone={{ deployment: 'title', state: 'status' }}
		{columns}
		rows={filtered}
		key={(deployment) => deployment.deploymentId}
		{loading}
		empty={deployments.length ? 'No deployments match the filter.' : 'No deployments yet.'}
		label="Deployments"
		class="static"
	>
		{#snippet row(deployment)}
			<DeploymentRow {deployment} />
		{/snippet}
	</DataTable>
</div>

<style>
	.notes {
		display: grid;
		gap: 4px;
		padding: 8px 20px;
		border-bottom: 1px solid var(--border);
	}
	.reclaim {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		margin-left: 6px;
		color: var(--muted-foreground);
		font-size: 12px;
	}
</style>
