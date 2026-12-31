<script lang="ts">
	import { base } from '$app/paths';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { RUN_MODE_LABEL } from '$lib/domain/constants';
	import { runLabel } from '$lib/status/main/run-label';
	import { runTone } from '$lib/status/main/run-tone';
	import { onMount } from 'svelte';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import ErrorPreview from '$lib/presentation/components/error-preview.svelte';
	import { cancelBuild } from '$lib/api/main/build/cancel-build';
	import { fetchBuildFeed } from '$lib/api/main/build/fetch-build-feed';
	import { getProject } from '$lib/api/main/project/get-project';
	import type { BuildFeed, RunRecord, RunStatus } from '$lib/api/types';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import type { Project } from '$lib/domain/types';
	import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
	import { runsInScope, type RunScope } from '$lib/run-presentation/main/runs-in-scope';
	import { createRunHistoryState } from '$lib/run-presentation/main/create-run-history-state.svelte';

	const project: Project = getProject();
	const cancelAllowed = $derived(canAnyPipeline('build.cancel'));
	const history = createRunHistoryState();

	// Recorded CLI invocation history from `_sqltide_invocations`. Runs
	// happen out-of-band in a shell, so poll while the page is visible — a
	// build finished in another terminal should appear without re-navigating.
	let loadError = $state<string | null>(null);
	let ownedInvocationId = $state<string | null>(null);
	let ownedCancellationStatus = $state<RunStatus | null>(null);
	let ownedCancellationError = $state<string | null>(null);
	let cancellingInvocationId = $state<string | null>(null);

	const POLL_MS = 10_000;

	const runs = $derived(history.runs);
	const visibleError = $derived(history.error ?? loadError);

	async function refreshOwnership(): Promise<void> {
		try {
			const ownership: BuildFeed = await fetchBuildFeed(0);
			ownedInvocationId = ownership.running ? ownership.invocationId : null;
			ownedCancellationStatus = ownership.running ? (ownership.cancellationStatus ?? null) : null;
			ownedCancellationError = ownership.running ? (ownership.cancellationError ?? null) : null;
			loadError = null;
		} catch (error) {
			loadError = (error as Error).message;
		}
	}

	async function cancelOwned(invocationId: string): Promise<void> {
		if (!window.confirm('Cancel this build? A direct closure may be partially rebuilt; rerunning is safe.')) return;
		if (cancellingInvocationId !== null) return;
		cancellingInvocationId = invocationId;
		try {
			await cancelBuild(invocationId);
			await Promise.all([history.refresh(), refreshOwnership()]);
		} catch (error) {
			loadError = error instanceof Error ? error.message : String(error);
		} finally {
			cancellingInvocationId = null;
		}
	}

	onMount(() => {
		const stopHistory: () => void = history.start();
		void refreshOwnership();
		const timer: ReturnType<typeof setInterval> = setInterval(() => {
			if (!document.hidden) void Promise.all([history.refresh(), refreshOwnership()]);
		}, POLL_MS);
		return () => {
			clearInterval(timer);
			stopHistory();
		};
	});

	let scope = $state<RunScope>('builds');
	type StatusFilter = 'all' | 'succeeded' | 'failed';
	let statusFilter = $state<StatusFilter>('all');

	const scopedRuns = $derived(runsInScope(runs ?? [], scope));
	const succeededCount = $derived(scopedRuns.filter((run) => run.status === 'succeeded').length);
	const failedCount = $derived(
		scopedRuns.filter(
			(run) =>
				run.status === 'failed' ||
				run.status === 'presumed_failed' ||
				run.status === 'cancellation_failed'
		).length
	);

	const visibleRuns = $derived(
		scopedRuns.filter((run) => {
			if (statusFilter === 'all') return true;
			if (statusFilter === 'succeeded') return run.status === 'succeeded';
			return (
				run.status === 'failed' ||
				run.status === 'presumed_failed' ||
				run.status === 'cancellation_failed'
			);
		})
	);

	const TAB_DEFS: { value: StatusFilter; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'succeeded', label: 'Succeeded' },
		{ value: 'failed', label: 'Failed' }
	];

	function tabCount(key: StatusFilter): number | null {
		if (runs === null) return null;
		if (key === 'all') return scopedRuns.length;
		if (key === 'succeeded') return succeededCount;
		return failedCount;
	}

	const SCOPE_DEFS: { key: RunScope; label: string }[] = [
		{ key: 'builds', label: 'Builds' },
		{ key: 'audits', label: 'Audits' },
		{ key: 'tests', label: 'Tests' },
		{ key: 'deployments', label: 'Deployments' },
		{ key: 'destruction', label: 'Destruction' },
		{ key: 'maintenance', label: 'Maintenance' },
		{ key: 'other', label: 'Other' },
		{ key: 'all', label: 'All history' }
	];

	function scopeCount(key: RunScope): number | null {
		return runs === null ? null : runsInScope(runs, key).length;
	}

	const columns: TableColumn[] = [
		{ id: 'id', label: 'ID', width: '110px' },
		{ id: 'command', label: 'Command', minWidth: 260, truncate: false },
		{ id: 'mode', label: 'Mode', width: '90px' },
		{ id: 'nodes', label: 'Nodes', width: '70px', align: 'right' },
		{ id: 'version', label: 'Version', width: '90px' },
		{ id: 'status', label: 'Status', width: '170px', truncate: false },
		{ id: 'created', label: 'Created at', width: '170px' },
		{ id: 'duration', label: 'Duration', width: '90px', align: 'right' }
	];

	function scopeLabel(key: RunScope): string {
		return SCOPE_DEFS.find((item) => item.key === key)?.label.toLowerCase() ?? 'runs';
	}
</script>

<AppTopbar title="Runs" onrefresh={() => Promise.all([history.refresh(), refreshOwnership()])} />

<div class="flex min-h-0 flex-1 flex-col">
	<div class="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-[18px]">
		{#each SCOPE_DEFS as item (item.key)}
			<button
				class="relative shrink-0 px-3 py-2.5 text-[12.5px] transition-colors {scope === item.key
					? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-t after:bg-primary after:content-[\'\']'
					: 'text-muted-foreground hover:text-foreground'}"
				onclick={() => (scope = item.key)}
			>
				{item.label}
				{#if scopeCount(item.key) !== null}
					<span class="pl-1 font-mono text-[10.5px] text-[var(--sb-text-faint)]">{scopeCount(item.key)}</span>
				{/if}
			</button>
		{/each}
		<div class="ml-auto shrink-0 py-1.5">
			<SegmentedFilter
				bind:value={statusFilter}
				options={TAB_DEFS.map((tab) => ({ ...tab, count: tabCount(tab.value) ?? undefined }))}
				loading={runs === null}
				label="Filter runs by status"
			/>
		</div>
	</div>

	{#if visibleError && runs === null}
		<div class="p-[18px]">
			<p class="text-[12.5px]" style:color="var(--sb-error)">{visibleError}</p>
		</div>
	{:else}
		<DataTable
			{columns}
			rows={visibleRuns}
			key={(run) => run.invocationId}
			loading={runs === null}
			empty={runs !== null && runs.length === 0
				? 'No runs yet.'
				: `No ${statusFilter === 'all' ? '' : `${statusFilter} `}${scopeLabel(scope)}.`}
			label="Runs"
			class="static"
		>
			{#snippet row(run)}
				{@const displayedStatus =
					ownedInvocationId === run.invocationId && ownedCancellationStatus !== null
						? ownedCancellationStatus
						: run.status}
				{@const displayedError =
					ownedInvocationId === run.invocationId && ownedCancellationError !== null
						? ownedCancellationError
						: run.errorMessage}
				<tr>
					<td>
						<a
							href="{base}/runs/{run.invocationId}"
							class="code text-primary text-[12px] hover:underline"
							title={run.invocationId}>{run.invocationId.slice(0, 8)}</a
						>
					</td>
					<td>
						<div class="code pt-0.5 text-[12px]">
							{run.displayCommand?.startsWith('sqt ')
								? run.displayCommand
								: `sqt ${run.displayCommand ?? run.command}`}
						</div>
						{#if displayedError}
							<ErrorPreview
								text={displayedError}
								title="Run error"
								subtitle={`${run.command} · ${run.invocationId}`}
								class="max-w-[480px] pt-1"
							/>
						{/if}
					</td>
					<td class="text-[12.5px]">{RUN_MODE_LABEL[run.mode] ?? run.mode}</td>
					<td class="code text-[11.5px]">{run.selectedNodeCount}</td>
					<td class="code text-muted-foreground text-[11.5px]">{run.toolVersion ?? '—'}</td>
					<td>
						<StatusLabel tone={runTone(displayedStatus)} label={runLabel(displayedStatus)} />
						{#if run.totalStatements !== null && run.completedOperationCount !== null}
							<div class="text-[var(--sb-text-faint)] pt-1 font-mono text-[10px]">
								{run.completedOperationCount}/{run.totalStatements}
								{run.command === 'audit' ? 'audits' : 'statements'}
								{#if run.currentStep} · {run.currentStep}{/if}
							</div>
						{/if}
						{#if run.status === 'unresponsive' || run.status === 'presumed_failed'}
							<div class="text-[var(--sb-text-faint)] pt-1 font-mono text-[10px]">
								no signal for {run.lastSignalAgeSeconds}s
								{#if run.currentStep === null} · last activity {run.lastActivity ?? 'unknown'}{/if}
							</div>
							{#if run.status === 'presumed_failed'}
								<div class="text-[var(--sb-text-faint)] pt-1 text-[10px]">The process may have been killed. Rerunning is safe.</div>
							{/if}
						{/if}
						{#if ownedInvocationId === run.invocationId && displayedStatus === 'running'}
							<button class="mt-1 font-mono text-[10px] underline disabled:opacity-50" style:color="var(--sb-warning)" disabled={cancellingInvocationId !== null || !cancelAllowed} title={cancelAllowed ? undefined : 'Requires the build.cancel permission'} onclick={() => void cancelOwned(run.invocationId)}>{cancellingInvocationId === run.invocationId ? 'Cancelling...' : 'Cancel'}</button>
						{/if}
					</td>
					<td>
						<div class="text-[12px]">{formatTimestamp(run.startedAt)}</div>
						<div class="text-[var(--sb-text-faint)] font-mono text-[10.5px]">
							{formatAgo(run.startedAt, project.capturedAt)}
						</div>
					</td>
					<td class="text-muted-foreground code text-[11.5px]">{formatDuration(run.durationMs / 1000)}</td>
				</tr>
			{/snippet}
		</DataTable>
	{/if}
</div>
