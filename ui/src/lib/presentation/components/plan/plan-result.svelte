<script lang="ts">
	// A build's plan as SQLTide draws it under the shared Plan page's command line: what the build stages or
	// recreates, its phases, each model's SQL change, and where its replay starts.
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { noun, plural } from '@sqlstack/ui-kit/counts';
	import ReplayWindowControl from '$lib/presentation/components/plan/replay-window.svelte';
	import SqlDiff from '$lib/presentation/components/sql-diff.svelte';
	import { createPlanView } from '$lib/plan-view/main/create-plan-view';
	import type { Project } from '$lib/domain/types';
	import type { Plan, ReplayWindow } from '$lib/planning/types';

	type Props = {
		project: Project;
		plan: Plan;
		/** The command's `--select` words; none for `--all` and `--changed`. */
		selectors: string[];
		changed: boolean;
		/** The models the command names. */
		selectedModels: string[];
		replayWindow: ReplayWindow;
		countsLoading: boolean;
		/** What the person has typed for each protected pipeline. */
		confirmations: Record<string, string>;
		onreplaywindow: (next: ReplayWindow) => void;
		oncounts: () => void;
	};
	let { project, plan, selectors, changed, selectedModels, replayWindow, countsLoading: replayCountsLoading, confirmations = $bindable(), onreplaywindow, oncounts }: Props = $props();
	const planView = createPlanView();
	const summary = $derived(planView.summary(plan));
	const rootSources = $derived(planView.rootSources(project, summary.plannedModelNames));
	/** The plan stages, recreates and replays nothing: the selected models already match what is built. */
	const nothing = $derived(summary.plannedModelNames.length === 0 && summary.sourceRecreations.length === 0);
</script>

{#if plan.protections.length > 0}
	<div
		class="mb-3 space-y-2 rounded-[4px] border px-3 py-2.5"
		style:border-color="color-mix(in srgb, var(--sb-warning) 45%, var(--border))"
		style:background="color-mix(in srgb, var(--sb-warning) 7%, transparent)"
		data-testid="plan-protections"
	>
		{#each plan.protections as protection (protection.pipelineName)}
			<div class="grid gap-1.5 sm:grid-cols-[1fr_260px] sm:items-end">
				<div>
					<div class="text-[12.5px] font-medium" style:color="var(--sb-warning)">
						Protected pipeline: <span class="font-mono">{protection.pipelineName}</span>
					</div>
					<div class="text-muted-foreground pt-0.5 text-[12px]">{protection.warning}</div>
				</div>
				<label class="text-muted-foreground grid gap-1 text-[11.5px]">
					<span>Type <code>{protection.confirmation}</code> to run</span>
					<input
						value={confirmations[protection.pipelineName] ?? ''}
						oninput={(event) => (confirmations[protection.pipelineName] = event.currentTarget.value)}
						spellcheck="false"
						class="bg-[var(--sb-inset)] text-foreground rounded-[4px] border border-border px-2.5 py-1.5 font-mono text-[11.5px] outline-none focus:border-[var(--sb-warning)]"
					/>
				</label>
			</div>
		{/each}
	</div>
{/if}

{#if nothing}
	<p class="facts plain" data-testid="plan-nothing"><strong>Nothing changes</strong> · the models this command selects match what is built</p>
{:else}
<p class="facts" data-testid="plan-facts">
	<strong data-testid="plan-build-mode">{plan.mode}</strong>
	{#if plan.mode === 'virtual'}
		build · staged as <code>{plan.deploymentId}</code>, published when promoted
	{:else if plan.mode === 'mixed'}
		build · virtual pipelines staged as <code>{plan.deploymentId}</code>, then direct pipelines changed in place
	{:else}
		build · changed in place
	{/if}
</p>
{/if}

	<div class="grid grid-cols-1 gap-5 pt-4 xl:grid-cols-[minmax(0,1fr)_380px]">
		<div class="flex min-w-0 flex-col gap-5">
			{#if !nothing}
			<div>
				<div
					class="rounded-[4px] border p-3"
					style:border-color={summary.hasDirectPhase
						? 'color-mix(in srgb, var(--sb-error) 45%, var(--border))'
						: 'color-mix(in srgb, var(--primary) 45%, var(--border))'}
				>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						{plan.mode === 'direct'
							? 'Will be dropped and recreated'
							: plan.mode === 'virtual'
								? 'Will be staged'
								: 'Runs in two phases'}
					</div>
					<div class="font-display text-[22px] font-semibold leading-none">
						{summary.plannedModelNames.length}
						<span class="text-muted-foreground text-[13px] font-normal">{noun(summary.plannedModelNames.length, 'model')}</span>
						<span class="text-muted-foreground text-[13px] font-normal"
							>· {plural(summary.plannedRelationNames.length, 'relation')}</span
						>
					</div>
					{#if plan.mode === 'virtual'}
						<div class="flex flex-wrap gap-1.5 pt-2">
							{#each summary.plannedModelNames as name (name)}
								<code class="sb-tag code">{name}</code>
							{/each}
						</div>
					{/if}
					<div class="text-muted-foreground pt-2 font-mono text-[11px]">
						{#if plan.mode === 'virtual'}
							{@const named = summary.plannedModelNames.filter((name) => selectedModels.includes(name)).length}
							{named} selected · {summary.plannedModelNames.length - named} downstream of selection
						{:else if plan.mode !== 'direct'}
							{plan.executionOrder.join(' → ')}
						{:else if selectors.length === 0 && !changed}
							{summary.planEntries.length} · all models
						{:else if changed}
							{summary.changedCount} changed
							{#if summary.sourceDriftCount > 0}
								· {summary.sourceDriftCount} for source drift
							{/if}
							· {summary.downstreamCount} downstream of changed models
						{:else}
							{summary.selectedCount} selected · {summary.downstreamCount} downstream of selection
						{/if}
						{#if summary.missingUpstreamCount > 0}
							· {summary.missingUpstreamCount} missing upstream
						{/if}
						{#if summary.sourceRecreations.length > 0}
							· {summary.sourceRecreations.length}
							{summary.sourceRecreations.length === 1 ? 'source' : 'sources'} recreated
						{/if}
					</div>
				</div>
			</div>

			{/if}

			{#if summary.sourceRecreations.length > 0}
				<div data-testid="plan-source-recreations">
					<div
						class="text-muted-foreground flex items-baseline gap-2 pb-2 text-[12px] font-medium"
					>
						Sources recreated
						<span class="normal-case tracking-normal">— declared Kafka settings changed</span>
					</div>
					<div class="overflow-hidden rounded-[4px] border border-border">
						{#each summary.sourceRecreations as recreation (recreation.relationName)}
							<div
								class="border-b border-[var(--border-subtle)] px-2.5 py-2 last:border-b-0"
								title={recreation.message}
							>
								<div class="flex items-center gap-2.5">
									<span class="code truncate text-[11px]">{recreation.sourceName}</span>
									<span class="text-[var(--sb-text-faint)] ml-auto shrink-0 font-mono text-[10px]">
										source
									</span>
								</div>
								<div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 pt-1.5 font-mono text-[10.5px]">
									<span class="text-[var(--sb-text-faint)]">recreated</span>
									<span class="flex min-w-0 flex-wrap gap-x-2">
										<span class="code truncate">{recreation.relationName}</span>
										<span class="text-[var(--sb-text-faint)]">Kafka</span>
										<span class="code truncate">{recreation.landingViewName}</span>
										<span class="text-[var(--sb-text-faint)]">MV</span>
									</span>
									<span class="text-[var(--sb-text-faint)]">kept</span>
									<span class="flex min-w-0 flex-wrap gap-x-2">
										<span class="code truncate">{recreation.landingRelationName}</span>
										<span style:color="var(--sb-success)">rows kept</span>
									</span>
									<span class="text-[var(--sb-text-faint)]">settings</span>
									<span class="flex min-w-0 flex-wrap gap-1.5">
										{#each recreation.driftedSettings as setting (setting)}
											<code class="sb-tag code">{setting}</code>
										{/each}
									</span>
									{#if recreation.selectedPipeline !== null}
										<span class="text-[var(--sb-text-faint)]">rebuilds</span>
										<span class="flex min-w-0 flex-wrap gap-x-2">
											<span class="code truncate">pipeline:{recreation.selectedPipeline}</span>
											{#if recreation.otherReaderPipelines.length > 0}
												<span class="text-[var(--sb-text-faint)]">
													{recreation.otherReaderPipelines.join(', ')} keep reading {recreation.landingRelationName}
												</span>
											{/if}
										</span>
									{/if}
								</div>
								<div class="text-[var(--sb-text-faint)] pt-1.5 font-mono text-[10px] leading-relaxed">
									Resumes from the committed offsets of consumer group
									<code class="text-muted-foreground">{recreation.consumerGroup}</code>; a topic where the
									group has none follows the Kafka engine's offset reset policy.
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			{#if !nothing}
			<div>
				<div
					class="text-muted-foreground pb-2 text-[12px] font-medium"
				>
					Execution phases
				</div>
				<div class="grid grid-cols-1 gap-3 {plan.phases.length > 1 ? 'lg:grid-cols-2' : ''}">
					{#each plan.phases as phase, phaseIndex (`${phase.mode}-${phaseIndex}`)}
						<div class="rounded-[4px] border border-border p-3">
							<div class="flex items-baseline gap-2">
								<span class="font-mono text-[10px] text-[var(--sb-text-faint)]">{phaseIndex + 1}</span>
								<strong class="text-[11.5px] font-medium">{phase.mode}</strong>
								<span class="text-muted-foreground ml-auto font-mono text-[10px]">
									{phase.effect === 'staged' ? 'staged' : 'applied immediately'}
								</span>
							</div>
							<div class="text-muted-foreground pt-1 font-mono text-[10.5px]">
								{plural(phase.modelNames.length, 'model')} · {phase.contextModelNames.length} context · {plural(phase.relationNames.length, 'relation')} · {plural(phase.actions.length, 'action')}
							</div>
							{#if phase.deploymentId !== null}
								<div class="truncate pt-1 font-mono text-[10px] text-[var(--sb-text-faint)]">
									{phase.deploymentId}
								</div>
							{/if}
							{#if phase.actions.length > 0}
								<details class="pt-2">
									<summary class="text-muted-foreground cursor-pointer font-mono text-[10px]">
										view ordered actions
									</summary>
									<div class="mt-1 max-h-48 overflow-auto rounded-[3px] bg-[var(--sb-inset)] px-2 py-1">
										{#each phase.actions as action, actionIndex (`${action.action}-${action.logicalName}-${actionIndex}`)}
											<div class="border-b border-[var(--border-subtle)] py-1 font-mono text-[10px] last:border-b-0">
												<span class="text-[var(--sb-text-faint)]">{action.phase}</span>
												· {action.action} · {action.logicalName}
												{#if action.physicalName} → {action.physicalName}{/if}
											</div>
										{/each}
									</div>
								</details>
							{/if}
						</div>
					{/each}
				</div>
			</div>

			{/if}

			{#if summary.planEntries.length > 0}
			<div>
				<div
					class="text-muted-foreground pb-2 text-[12px] font-medium"
				>
					Model SQL baselines
				</div>
				<div class="overflow-hidden rounded-[4px] border border-border">
					{#each summary.planEntries as entry (entry.modelName)}
						<div class="border-b border-[var(--border-subtle)] px-2.5 py-2 last:border-b-0">
							<div class="flex items-center gap-2.5">
								<span class="code truncate text-[11px]">{entry.modelName}</span>
								<span class="text-[var(--sb-text-faint)] font-mono text-[10px]">
									{planView.reasonBadge(entry.reason)}
								</span>
								{#if entry.sqlChange}
									<span
										class="ml-auto shrink-0 font-mono text-[10px]"
									style:color={planView.sqlChangeColour[entry.sqlChange.status]}
									>
									{planView.sqlChangeLabel[entry.sqlChange.status]}
									</span>
								{:else}
									<span class="text-[var(--sb-text-faint)] ml-auto font-mono text-[10px]">
										not compared
									</span>
								{/if}
							</div>
							{#if entry.sqlChange?.warning}
								<div class="pt-1 font-mono text-[10px]" style:color="var(--sb-warning)">
									{entry.sqlChange.warning}
								</div>
							{/if}
							{#if entry.sqlChange?.unifiedDiff}
								<details class="pt-1">
									<summary class="text-muted-foreground cursor-pointer font-mono text-[10px]">
										view SQL diff
									</summary>
									<div class="mt-1">
										<SqlDiff diff={entry.sqlChange.unifiedDiff} maxHeight="14rem" />
									</div>
								</details>
							{/if}
						</div>
					{/each}
				</div>
			</div>
			{/if}


			<!-- destructive notice -->
			{#if summary.hasDirectPhase}
			<div
				class="flex items-start gap-2.5 rounded-[4px] border px-3 py-2.5"
				style:border-color="color-mix(in srgb, var(--sb-error) 45%, var(--border))"
				style:background="color-mix(in srgb, var(--sb-error) 7%, transparent)"
			>
				<TriangleAlertIcon size={14} class="mt-[2px] shrink-0" color="var(--sb-error)" />
				<div class="text-[12px] leading-snug">
					<span class="font-medium">The direct phase is destructive and does not roll back.</span>
					A failure after teardown leaves the graph incomplete.
				</div>
			</div>
			{/if}

			<!-- teardown / creation -->
			{#if summary.hasDirectPhase}
			<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<div>
					<div
						class="text-muted-foreground flex items-baseline gap-2 pb-2 text-[12px] font-medium"
					>
						Teardown <span class="normal-case tracking-normal">— reverse dependency order</span>
					</div>
					<div class="overflow-hidden rounded-[4px] border border-border">
						{#each plan.teardown ?? [] as action, index (action.relationName)}
							<div
								class="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-2.5 py-1.5 last:border-b-0"
							>
								<span class="text-[var(--sb-text-faint)] w-5 shrink-0 text-right font-mono text-[10px]"
									>{index + 1}</span
								>
								<span class="code truncate text-[11px]">{action.relationName}</span>
								<span class="text-[var(--sb-text-faint)] ml-auto shrink-0 font-mono text-[10px]"
									>{action.resourceKind === 'materialized_view' ? 'MV' : action.resourceKind}</span
								>
							</div>
						{/each}
					</div>
				</div>
				<div>
					<div
						class="text-muted-foreground flex items-baseline gap-2 pb-2 text-[12px] font-medium"
					>
						Creation <span class="normal-case tracking-normal">— dependency order</span>
					</div>
					<div class="overflow-hidden rounded-[4px] border border-border">
						{#each plan.creation ?? [] as action, index (action.relationName)}
							<div
								class="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-2.5 py-1.5 last:border-b-0"
							>
								<span class="text-[var(--sb-text-faint)] w-5 shrink-0 text-right font-mono text-[10px]"
									>{index + 1}</span
								>
								<span class="code truncate text-[11px]">{action.relationName}</span>
								<span class="text-[var(--sb-text-faint)] ml-auto shrink-0 font-mono text-[10px]"
									>{action.resourceKind === 'materialized_view' ? 'MV' : action.resourceKind}</span
								>
							</div>
						{/each}
					</div>
				</div>
			</div>
			{/if}

		</div>

		<!-- ── right rail ──────────────────────────────────────────────────── -->
		<div class="flex flex-col gap-4">
			{#if !nothing}
			<ReplayWindowControl
				{project}
				sources={rootSources}
				window={replayWindow}
				selectionSpecified={selectors.length > 0 || changed}
				rowsToReplay={summary.rowsToReplay}
				onchange={onreplaywindow}
			/>
			{/if}

			<!-- replay roots: where the rebuild reads from and what bounds it -->
			{#if plan.replayRoots.length}
				<div class="rounded-[4px] border border-border p-3">
					<div class="flex items-center pb-1.5">
						<div class="text-[12px] text-muted-foreground font-medium">
							Replay roots
						</div>
						{#if plan.replayRoots.some((root) => root.rowsToReplay === null)}
							<button
								class="text-primary ml-auto font-mono text-[10px] hover:underline disabled:opacity-50"
								disabled={replayCountsLoading}
								onclick={oncounts}
							>
								{replayCountsLoading ? 'Counting…' : 'Load exact counts'}
							</button>
						{/if}
					</div>
					{#each plan.replayRoots as root (root.modelName)}
						<div class="border-b border-[var(--border-subtle)] py-1.5 last:border-b-0">
							<div class="code text-[11px]">{root.modelName}</div>
							<div class="text-[var(--sb-text-faint)] pt-0.5 font-mono text-[10px] leading-relaxed">
								reads {root.drivingInputRelationName} · {root.boundaryMode}
								{#if planView.boundaryColumns(root)}
									on <span class="code">{planView.boundaryColumns(root)}</span>
								{/if}
								{#if root.rowsToReplay !== null}
									· {planView.formatCompact(root.rowsToReplay)} rows
								{/if}
							</div>
							{#if root.hasAggregateSemantics}
								<div class="pt-0.5 font-mono text-[10px]" style:color="var(--sb-warning)">
									aggregate — a start time may not bound it
								</div>
							{/if}
							{#if Object.keys(root.settings).length}
								<div class="pt-0.5 font-mono text-[10px] text-[var(--sb-text-faint)]">
									replay settings · {Object.entries(root.settings)
										.map(([name, value]) => `${name}=${value}`)
										.join(' · ')}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}

			<!-- planner warnings straight from the server plan -->
			{#if summary.plannerWarnings.length}
				<div
					class="rounded-[4px] border p-3"
					style:border-color="color-mix(in srgb, var(--sb-warning) 45%, var(--border))"
				>
					<div
						class="pb-1.5 text-[12px] font-medium"
						style:color="var(--sb-warning)"
					>
						Planner warnings
					</div>
					{#each summary.plannerWarnings as warning, index (index)}
						<div class="border-b border-[var(--border-subtle)] py-1.5 last:border-b-0">
							<p class="font-mono text-[10.5px] leading-relaxed">
								{#if warning.relatedModel}<span class="code text-[11px]">{warning.relatedModel}</span
									>{(/^[a-z]/).test(warning.message) ? ' ' : ': '}{/if}{warning.message}
							</p>
						</div>
					{/each}
				</div>
			{/if}

			<!-- ownership hazards get their own loud block -->
			{#if summary.riskyOwnership.length}
				<div
					class="rounded-[4px] border p-3"
					style:border-color="color-mix(in srgb, var(--sb-error) 45%, var(--border))"
				>
					<div
						class="pb-1.5 text-[12px] font-medium"
						style:color="var(--sb-error)"
					>
						Ownership hazards
					</div>
					{#each summary.riskyOwnership as item (item.relation)}
						<div class="border-b border-[var(--border-subtle)] py-1.5 last:border-b-0">
							<div class="code text-[11px]">{item.relation}</div>
							<div class="pt-0.5 font-mono text-[10px]" style:color="var(--sb-warning)">
								{planView.ownershipLabel[item.ownership]}
							</div>
						</div>
					{/each}
				</div>
			{/if}

		</div>
	</div>

<style>
	.facts {
		margin: 0 0 10px;
		color: var(--muted-foreground);
		font-size: 12.5px;
	}
	.facts strong {
		color: var(--foreground);
		font-weight: 500;
		text-transform: capitalize;
	}
	.facts.plain strong {
		text-transform: none;
	}
	.facts code {
		color: var(--foreground);
		font-family: var(--font-mono);
		font-size: 11.5px;
	}
</style>
