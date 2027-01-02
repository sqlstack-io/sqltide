<script lang="ts">
	import { goto } from '$app/navigation';
	import { base } from '$app/paths';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import CopyButton from '@sqlstack/dagnet-ui/copy-button.svelte';
	import { plural } from '@sqlstack/ui-kit/counts';
	import type { ChoiceOption } from '@sqlstack/ui-kit/list/choice';
	import ChoiceFilter from '@sqlstack/ui-kit/list/choice-filter.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import PageTabs from '@sqlstack/ui-kit/list/page-tabs.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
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

	type Kind = Exclude<RunScope, 'all'>;
	type StatusFilter = 'all' | 'running' | 'succeeded' | 'failed' | 'cancelled';

	const KINDS: { value: Kind; label: string }[] = [
		{ value: 'builds', label: 'Builds' },
		{ value: 'audits', label: 'Audits' },
		{ value: 'tests', label: 'Tests' },
		{ value: 'deployments', label: 'Deployments' },
		{ value: 'destruction', label: 'Destruction' },
		{ value: 'maintenance', label: 'Maintenance' },
		{ value: 'other', label: 'Other' }
	];
	const STATUSES: Record<Exclude<StatusFilter, 'all'>, RunStatus[]> = {
		running: ['running', 'cancelling', 'unresponsive'],
		succeeded: ['succeeded'],
		failed: ['failed', 'presumed_failed', 'cancellation_failed'],
		cancelled: ['cancelled']
	};
	const STATUS_TABS: { value: StatusFilter; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'running', label: 'Running' },
		{ value: 'succeeded', label: 'Succeeded' },
		{ value: 'failed', label: 'Failed' },
		{ value: 'cancelled', label: 'Cancelled' }
	];

	// Scheduled audits outnumber everything else, so the list opens on builds; clearing the filter shows all history.
	let kind = $state<Kind | ''>('builds');
	let statusFilter = $state<StatusFilter>('all');
	let query = $state<string>('');

	const commandOf = (run: RunRecord): string => (run.displayCommand?.startsWith('sqt ') ? run.displayCommand : `sqt ${run.displayCommand ?? run.command}`);
	const kindOptions = $derived<ChoiceOption<Kind>[]>(KINDS.map((item) => ({ ...item, count: runsInScope(runs ?? [], item.value).length })));
	const kindRuns = $derived(runsInScope(runs ?? [], kind || 'all'));
	const searchedRuns = $derived.by((): RunRecord[] => {
		const text: string = query.trim().toLowerCase();
		return text ? kindRuns.filter((run) => commandOf(run).toLowerCase().includes(text) || run.invocationId.toLowerCase().includes(text)) : kindRuns;
	});
	const inStatus = (run: RunRecord, status: StatusFilter): boolean => status === 'all' || STATUSES[status].includes(run.status);
	const visibleRuns = $derived(searchedRuns.filter((run) => inStatus(run, statusFilter)));
	const kindWord = $derived(KINDS.find((item) => item.value === kind)?.label.toLowerCase() ?? 'runs');

	const columns: TableColumn[] = [
		{ id: 'run', label: 'Run', width: '140px' },
		{ id: 'what', label: 'What', minWidth: 320, truncate: false },
		{ id: 'status', label: 'Status', width: '280px', truncate: false },
		{ id: 'started', label: 'Started', width: '180px', truncate: false },
		{ id: 'took', label: 'Took', width: '90px', align: 'right' }
	];

	/** The facts of a run under its command: its mode, how much it selected and the version that ran it. */
	function factsOf(run: RunRecord): string {
		return [RUN_MODE_LABEL[run.mode] ?? run.mode, `${run.selectedNodeCount} selected`, run.toolVersion ? `v${run.toolVersion}` : null].filter(Boolean).join(' · ');
	}

	/** Opens a run from anywhere on its row, leaving its own links and buttons alone. */
	function openRow(event: MouseEvent, invocationId: string): void {
		if ((event.target as HTMLElement).closest('a, button')) return;
		void goto(`${base}/runs/${invocationId}`);
	}
</script>

<AppTopbar title="Runs" onrefresh={() => Promise.all([history.refresh(), refreshOwnership()])} />

<div class="flex min-h-0 flex-1 flex-col">
	<PageTabs bind:value={statusFilter} tabs={STATUS_TABS.map((tab) => ({ ...tab, count: runs === null ? undefined : searchedRuns.filter((run) => inStatus(run, tab.value)).length }))} />
	<ListToolbar bind:query loading={runs === null} placeholder="Search commands and run IDs" total="{visibleRuns.length} of {plural(runs?.length ?? 0, 'run')}">
		{#snippet filters()}
			<ChoiceFilter label="Kind" bind:value={kind} options={kindOptions} all="All history" />
		{/snippet}
	</ListToolbar>

	{#if visibleError && runs === null}
		<div class="px-5 py-3"><PanelNote error>{visibleError}</PanelNote></div>
	{:else}
		<DataTable phone={{ run: 'title', status: 'status', what: 'wide' }}
			{columns}
			rows={visibleRuns}
			key={(run) => run.invocationId}
			loading={runs === null}
			empty={runs !== null && runs.length === 0 ? 'No runs yet.' : `No ${statusFilter === 'all' ? '' : `${statusFilter} `}${kindWord}.`}
			label="Runs"
		>
			{#snippet row(run)}
				{@const displayedStatus = ownedInvocationId === run.invocationId && ownedCancellationStatus !== null ? ownedCancellationStatus : run.status}
				{@const displayedError = ownedInvocationId === run.invocationId && ownedCancellationError !== null ? ownedCancellationError : run.errorMessage}
				<tr onclick={(event) => openRow(event, run.invocationId)}>
					<td>
						<div class="run-id"><a href="{base}/runs/{run.invocationId}" class="code" title={run.invocationId}>{run.invocationId.slice(0, 8)}</a><CopyButton value={run.invocationId} label="Copy run ID" /></div>
					</td>
					<td>
						<div class="code command">{commandOf(run)}</div>
						<div class="cell-desc">{factsOf(run)}</div>
						{#if displayedError}
							<ErrorPreview text={displayedError} title="Run error" subtitle={`${run.command} · ${run.invocationId}`} class="max-w-[480px] pt-1" />
						{/if}
					</td>
					<td>
						<StatusLabel tone={runTone(displayedStatus)} label={runLabel(displayedStatus)} />
						{#if run.totalStatements !== null && run.completedOperationCount !== null}
							<div class="cell-desc">
								{run.completedOperationCount} of {run.totalStatements}
								{run.command === 'audit' ? 'audits' : 'statements'}{#if run.currentStep}{' · '}{run.currentStep}{/if}
							</div>
						{/if}
						{#if run.status === 'unresponsive' || run.status === 'presumed_failed'}
							<div class="cell-desc">
								No signal for {run.lastSignalAgeSeconds}s{#if run.currentStep === null}{' · '}last activity {run.lastActivity ?? 'unknown'}{/if}
							</div>
							{#if run.status === 'presumed_failed'}
								<div class="cell-desc wraps">The process may have been killed. Rerunning is safe.</div>
							{/if}
						{/if}
						{#if ownedInvocationId === run.invocationId && displayedStatus === 'running'}
							<!-- A disabled button shows no hover text, so the reason sits on a span around it. -->
							<span class="mt-1 inline-flex" title={cancelAllowed ? undefined : 'Requires the build.cancel permission'}>
								<Button variant="outline" size="sm" disabled={cancellingInvocationId !== null || !cancelAllowed} onclick={() => void cancelOwned(run.invocationId)}>{cancellingInvocationId === run.invocationId ? 'Cancelling…' : 'Cancel'}</Button>
							</span>
						{/if}
					</td>
					<td>
						<time class="muted" datetime={run.startedAt}>{formatAgo(run.startedAt, project.capturedAt)}</time>
						<div class="cell-desc">{formatTimestamp(run.startedAt)}</div>
					</td>
					<td class="num muted">{formatDuration(run.durationMs / 1000)}</td>
				</tr>
			{/snippet}
		</DataTable>
	{/if}
</div>

<style>
	.run-id {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.run-id a:hover {
		color: var(--primary);
		text-decoration: underline;
	}
	.command {
		overflow-wrap: anywhere;
	}
	/* Two classes, so this beats the shared list's one-line rule whichever stylesheet loads last. */
	.cell-desc.wraps {
		white-space: normal;
	}
</style>
