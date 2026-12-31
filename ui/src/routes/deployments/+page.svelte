<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import { deploymentStateLabel, deploymentStateTone } from '$lib/status/constants';
	import { base } from '$app/paths';
	import { onMount } from 'svelte';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import ErrorPreview from '$lib/presentation/components/error-preview.svelte';
	import { cleanupDeployments } from '$lib/api/main/deployments/cleanup-deployments';
	import { getApp } from '$lib/api/main/project/get-app';
	import { refreshDeployments } from '$lib/api/main/project/refresh-deployments';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import type { Deployment, DeploymentState } from '$lib/domain/types';
	import { can } from '$lib/auth/main/can';

	// Deployments are grouped by lifecycle state rather than listed flat: the
	// question is always "what is live, what is waiting, what is dead weight",
	// and a single sorted table answers none of those.
	const SECTIONS: { state: DeploymentState; label: string }[] = [
		{ state: 'active', label: 'Active' },
		{ state: 'staged', label: 'Staged' },
		{ state: 'superseded', label: 'Superseded' }
	];
	const columns: TableColumn[] = [
		{ id: 'deployment', label: 'Deployment', minWidth: 240 },
		{ id: 'models', label: 'Models', width: '130px' },
		{ id: 'data', label: 'Data', width: '130px' },
		{ id: 'when', label: 'When', width: '260px' },
		{ id: 'state', label: 'State', width: '150px' }
	];
	const problemColumns: TableColumn[] = [
		{ id: 'deployment', label: 'Deployment', minWidth: 240 },
		{ id: 'state', label: 'State', width: '170px' },
		{ id: 'missing', label: 'Missing', width: '180px' }
	];

	const PROBLEM_STATES: DeploymentState[] = [
		'incomplete',
		'metadata_missing',
		'physical_missing'
	];

	const app = getApp();
	const deployments: Deployment[] = $derived(app.deployments);
	let refreshing = $state<boolean>(true);
	let showInvalid = $state<boolean>(false);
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

	function inState(state: DeploymentState): Deployment[] {
		return deployments.filter((deployment) => deployment.state === state);
	}

	const problems: Deployment[] = $derived(
		deployments.filter((deployment) => PROBLEM_STATES.includes(deployment.state))
	);
	const supersededBytes: number = $derived(
		inState('superseded').reduce((total, deployment) => total + deployment.bytes, 0)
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
					? 'nothing was outside the retention window'
					: `removed ${result.removedRelations} relations across ${result.removedDeployments} deployments`;
			await refreshDeployments();
		} catch (error) {
			cleanupError = String(error);
		}
		cleaning = false;
	}
</script>

<AppTopbar title="Deployments">
	{#if problems.length > 0}
		<Button
			aria-pressed={showInvalid}
			onclick={() => (showInvalid = !showInvalid)}
		>
			{showInvalid ? 'Hide invalid' : `Show invalid (${problems.length})`}
		</Button>
	{/if}
</AppTopbar>

<div class="min-h-0 flex-1 overflow-y-auto px-[18px] py-4">
	{#if cleanupError !== null}
		<div class="pb-3">
			<ErrorPreview text={cleanupError} title="Cleanup failed" clamp="line-clamp-3" class="max-w-full" />
		</div>
	{:else if cleanupSummary !== null}
		<div class="text-muted-foreground pb-3 text-[12px]">{cleanupSummary}</div>
	{/if}

	{#if refreshing && deployments.length === 0}
		<div class="text-muted-foreground p-6 text-[12.5px]">Loading deployments…</div>
	{:else}
		{#if inState('active').length === 0}
			<div class="text-muted-foreground mb-3 rounded-[4px] border border-border px-3 py-2.5 text-[12px]">
				<div class="font-mono text-[11.5px] font-medium text-foreground">No active deployments</div>
				{#if deployments.length === 0 || deployments.length === problems.length}
					<div class="pt-1 leading-relaxed">
						Virtual builds create deployments here. Direct builds do not create deployments; find
						them in <a href="{base}/runs" class="text-primary hover:underline">Runs</a>.
					</div>
				{/if}
				{#if problems.length > 0 && !showInvalid}
					<div class="pt-1 font-mono text-[10.5px] text-[var(--sb-text-faint)]">
						{problems.length} invalid {problems.length === 1 ? 'deployment is' : 'deployments are'}
						hidden. Use Show invalid ({problems.length}) above to review.
					</div>
				{/if}
			</div>
		{/if}

		{#each SECTIONS as section (section.state)}
			{@const rows = inState(section.state)}
			{#if rows.length > 0}
				<div class="flex items-baseline gap-2 pb-1.5 pt-4 first:pt-0">
					<span
						class="text-[12px] font-medium"
						style:color={section.state === 'staged'
							? 'var(--sb-warning)'
							: section.state === 'active'
								? 'var(--sb-secondary)'
								: 'var(--sb-text-faint)'}>{section.label}</span
					>
					{#if section.state === 'superseded'}
						<span class="text-[var(--sb-text-faint)] ml-auto code text-[10.5px]"
							>{rows.length} · {formatBytes(supersededBytes)} reclaimable</span
						>
						<button
							class="rounded-[3px] border border-border px-2.5 py-1 font-mono text-[10.5px] transition-colors disabled:opacity-50 hover:bg-[var(--sb-hover)]"
							onclick={() => void cleanup()}
							disabled={cleaning || !cleanupAllowed}
							title={cleanupAllowed
								? `Remove deployments outside the ${CLEANUP_RETENTION_DAYS} day retention window`
								: 'Requires the target-scoped deployment.cleanup permission'}
						>
							{cleaning ? 'Cleaning…' : 'Clean up'}
						</button>
					{/if}
				</div>

				<div class="overflow-hidden rounded-[var(--radius)] border border-border" data-testid="deployment-table-{section.state}">
					<DataTable
						{columns}
						{rows}
						key={(deployment) => deployment.deploymentId}
						empty="No deployments."
						label="{section.label} deployments"
						class="static"
						embedded
					>
						{#snippet row(deployment)}
							<tr>
								<td>
									<a
										href="{base}/deployments/{deployment.deploymentId}"
										class="text-primary code text-[12.5px] font-medium hover:underline"
										>{deployment.deploymentId}</a
									>
									<div class="text-[var(--sb-text-faint)] code pt-0.5 text-[10.5px]">
										{deployment.rootNames.join(', ') || 'No recorded roots'}
									</div>
								</td>
								<td class="text-[12.5px]">
									{plural(deployment.modelCount, 'model')}
									<div class="text-[var(--sb-text-faint)] pt-0.5 text-[11.5px]">
										{plural(deployment.relationCount, 'relation')}
									</div>
								</td>
								<td class="text-[12.5px]">
									{formatCompact(deployment.rows)} rows
									<div class="text-[var(--sb-text-faint)] pt-0.5 text-[11.5px]">
										{formatBytes(deployment.bytes)}
									</div>
								</td>
								<td class="text-muted-foreground text-[12.5px]">
									{#if deployment.publishedAt}
										Published {formatTimestamp(deployment.publishedAt)}
									{:else if deployment.createdAt}
										Built {formatTimestamp(deployment.createdAt)}
									{:else}
										<span class="text-[var(--sb-text-faint)]">—</span>
									{/if}
								</td>
								<td>
									<StatusLabel
										tone={deploymentStateTone[deployment.state]}
										label={deploymentStateLabel[deployment.state] ?? deployment.state}
									/>
								</td>
							</tr>
						{/snippet}
					</DataTable>
				</div>
			{/if}
		{/each}

		{#if showInvalid && problems.length > 0}
			<div class="flex items-baseline gap-2 pb-1.5 pt-5">
				<span
					class="text-[12px] font-medium"
					style:color="var(--sb-error)">Invalid</span
				>
			</div>
			<div class="overflow-hidden rounded-[var(--radius)] border border-border">
				<DataTable
					columns={problemColumns}
					rows={problems}
					key={(deployment) => deployment.deploymentId}
					empty="No invalid deployments."
					label="Invalid deployments"
					class="static"
					embedded
				>
					{#snippet row(deployment)}
						<tr>
							<td class="code text-[12.5px]">
								<a
									href="{base}/deployments/{deployment.deploymentId}"
									class="text-primary hover:underline">{deployment.deploymentId}</a
								>
							</td>
							<td>
								<StatusLabel
									tone={deploymentStateTone[deployment.state]}
									label={deploymentStateLabel[deployment.state] ?? deployment.state}
								/>
							</td>
							<td class="text-muted-foreground text-[12.5px]">
								{plural(deployment.missingRelationNames.length, 'relation')}
							</td>
						</tr>
					{/snippet}
				</DataTable>
			</div>
		{/if}
	{/if}
</div>
