<script lang="ts">
	// A build's plan under the shared Plan page's command line. The list of what changes is DagNet's shared
	// plan browser. Around it are the parts only a streaming build has: protected pipelines, where a
	// replay starts, its phases, and the order a direct build drops and recreates tables in.
	import { base } from '$app/paths';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import PlanBrowser from '@sqlstack/dagnet-ui/plan-browser.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import { plural } from '@sqlstack/ui-kit/counts';
	import ReplayWindowControl from '$lib/presentation/components/plan/replay-window.svelte';
	import { browsedBuildPlan } from '$lib/plan-view/main/browsed-build-plan';
	import { buildPlanBrowserHost } from '$lib/plan-view/main/build-plan-browser-host';
	import { createPlanView } from '$lib/plan-view/main/create-plan-view';
	import type { BrowsedBuildPlan, BuildPlanBrowserHost } from '$lib/plan-view/types';
	import type { Project } from '$lib/domain/types';
	import type { Plan, ReplayWindow } from '$lib/planning/types';

	type Props = {
		project: Project;
		plan: Plan;
		/** The command's `--select` words; none for `--all` and `--changed`. */
		selectors: string[];
		changed: boolean;
		/** The group of the plan's list that is open, kept in the address by the page. */
		section: string | null;
		replayWindow: ReplayWindow;
		countsLoading: boolean;
		/** What the person has typed for each protected pipeline. */
		confirmations: Record<string, string>;
		onsection: (key: string) => void;
		onreplaywindow: (next: ReplayWindow) => void;
		oncounts: () => void;
	};
	let { project, plan, selectors, changed, section, replayWindow, countsLoading, confirmations = $bindable(), onsection, onreplaywindow, oncounts }: Props = $props();
	const planView = createPlanView();
	const host: BuildPlanBrowserHost = buildPlanBrowserHost((path: string) => `${base}${path}`);
	const summary = $derived(planView.summary(plan));
	const browsed = $derived.by((): BrowsedBuildPlan => browsedBuildPlan(plan));
	const listed = $derived(Object.values(browsed.rows).some((rows) => rows.length > 0) || browsed.warnings.length > 0);
	const rootSources = $derived(planView.rootSources(project, summary.plannedModelNames));
	/** The plan stages, recreates and replays nothing: the selected models already match what is built. */
	const nothing = $derived(summary.plannedModelNames.length === 0 && summary.sourceRecreations.length === 0);
</script>

{#if plan.protections.length > 0}
	<div
		class="protections mb-3 space-y-2 rounded-[4px] border px-3 py-2.5"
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
			build · staged as <code>{plan.deploymentId}</code>. Readers see it after you promote it.
		{:else if plan.mode === 'mixed'}
			build · virtual pipelines are staged as <code>{plan.deploymentId}</code> first. Direct pipelines are then rebuilt in the live database.
		{:else}
			build · tables are dropped and recreated in the live database. Readers see each model as soon as it finishes.
		{/if}
	</p>

	<div class="replay" class:paired={plan.replayRoots.length > 0}>
		<ReplayWindowControl
			{project}
			sources={rootSources}
			window={replayWindow}
			selectionSpecified={selectors.length > 0 || changed}
			rowsToReplay={summary.rowsToReplay}
			onchange={onreplaywindow}
		/>
		{#if plan.replayRoots.length}
			<section class="box" data-testid="plan-replay-roots">
				<header>
					<h3>Where the replay reads from</h3>
					{#if plan.replayRoots.some((root) => root.rowsToReplay === null)}
						<Button variant="link" size="inline" class="text-[12px]" disabled={countsLoading} onclick={oncounts}>{countsLoading ? 'Counting…' : 'Count rows'}</Button>
					{/if}
				</header>
				{#each plan.replayRoots as root (root.modelName)}
					<div class="item">
						<div class="mono wrap">{root.modelName}</div>
						<div class="faint wrap">
							reads <span class="mono">{root.drivingInputRelationName}</span> · starts by {root.boundaryMode.replace('_', ' ')}{#if planView.boundaryColumns(root)}{' '}on <span class="mono">{planView.boundaryColumns(root)}</span>{/if}{#if root.rowsToReplay !== null}{' '}· {planView.formatCompact(root.rowsToReplay)} rows{/if}
						</div>
						{#if root.hasAggregateSemantics}<div class="warn">This model aggregates, so a start time may not limit what it reads.</div>{/if}
						{#if Object.keys(root.settings).length}
							<div class="faint mono wrap">{Object.entries(root.settings).map(([name, value]) => `${name}=${value}`).join(' · ')}</div>
						{/if}
					</div>
				{/each}
			</section>
		{/if}
	</div>
{/if}

{#if listed}
	<div class="browser" data-testid="plan-browser">
		<PlanBrowser {host} plan={browsed} {section} onselect={onsection} />
	</div>
{/if}

{#if !nothing}
	<section class="own">
		<h3>Phases</h3>
		<div class="phases" class:two={plan.phases.length > 1}>
			{#each plan.phases as phase, phaseIndex (`${phase.mode}-${phaseIndex}`)}
				<div class="box">
					<header>
						<h4><span class="faint">{phaseIndex + 1}</span> {phase.mode}</h4>
						<span class="faint">{phase.effect === 'staged' ? 'staged until you promote it' : 'live as soon as each model finishes'}</span>
					</header>
					<p class="faint">
						Rebuilds {plural(phase.modelNames.length, 'model')}.
						{#if phase.contextModelNames.length}Reads {plural(phase.contextModelNames.length, 'model')} that {phase.contextModelNames.length === 1 ? 'stays as it is' : 'stay as they are'}.{/if}
						{plural(phase.relationNames.length, 'relation')}, {plural(phase.actions.length, 'step')}.
					</p>
					{#if phase.actions.length > 0}
						<details>
							<summary>Show the steps in order</summary>
							<ol class="steps">
								{#each phase.actions as action, actionIndex (`${action.action}-${action.logicalName}-${actionIndex}`)}
									<li><span class="faint">{action.phase}</span> · {action.action.replaceAll('_', ' ')} · <span class="mono wrap">{action.logicalName}{#if action.physicalName} → {action.physicalName}{/if}</span></li>
								{/each}
							</ol>
						</details>
					{/if}
				</div>
			{/each}
		</div>
	</section>
{/if}

{#if summary.hasDirectPhase}
	<div class="danger" data-testid="plan-direct-notice">
		<TriangleAlertIcon size={14} class="mt-[2px] shrink-0" color="var(--sb-error)" />
		<p><strong>A direct build cannot be undone.</strong> It drops each table before it recreates it. If it fails partway, the models it had dropped stay missing until a build succeeds.</p>
	</div>
	<div class="orders">
		{#each [{ title: 'Dropped, in this order', actions: plan.teardown ?? [], testid: 'plan-teardown' }, { title: 'Then created, in this order', actions: plan.creation ?? [], testid: 'plan-creation' }] as list (list.testid)}
			<section class="own" data-testid={list.testid}>
				<h3>{list.title}</h3>
				<ol class="box ordered">
					{#each list.actions as action (action.relationName)}
						<li><span class="mono wrap">{action.relationName}</span><span class="faint kind">{action.resourceKind === 'materialized_view' ? 'materialized view' : action.resourceKind}</span></li>
					{/each}
				</ol>
			</section>
		{/each}
	</div>
{/if}

{#if summary.riskyOwnership.length}
	<section class="own" data-testid="plan-ownership">
		<h3 class="err">Tables this build does not own</h3>
		<div class="box">
			{#each summary.riskyOwnership as item (item.relation)}
				<div class="item"><span class="mono wrap">{item.relation}</span> <span class="warn">{planView.ownershipLabel[item.ownership]}</span></div>
			{/each}
		</div>
	</section>
{/if}

<style>
	/* SQLTide's own parts end where the shared browser and the toolbar above it do (plan-browser.svelte). */
	.protections,
	.facts,
	.replay,
	.own,
	.danger,
	.orders {
		max-width: calc(230px + 24px + 1100px);
	}
	.facts {
		margin: 0 0 12px;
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
	.facts code,
	.mono {
		color: var(--foreground);
		font-family: var(--font-mono);
		font-size: 11.5px;
	}
	/* An identifier is never cut: it breaks onto the next line instead. */
	.wrap {
		overflow-wrap: anywhere;
	}
	.faint {
		color: var(--sb-text-faint);
		font-size: 12px;
	}
	.faint.mono {
		color: var(--sb-text-faint);
		font-size: 11px;
	}
	.warn {
		color: var(--sb-warning);
		font-size: 12px;
	}
	.replay {
		display: grid;
		gap: 16px;
		align-items: start;
		margin-bottom: 20px;
		grid-template-columns: minmax(0, 520px);
	}
	@media (min-width: 1024px) {
		.replay.paired {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
	.browser {
		margin-bottom: 24px;
	}
	.box {
		margin: 0;
		padding: 10px 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		list-style: none;
	}
	.box header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}
	.box p {
		margin: 4px 0 0;
	}
	h3,
	h4 {
		margin: 0;
		color: var(--muted-foreground);
		font-size: 12px;
		font-weight: 500;
	}
	h4 {
		color: var(--foreground);
		text-transform: capitalize;
	}
	h3.err {
		color: var(--sb-error);
	}
	.own {
		margin-bottom: 20px;
	}
	.own > h3 {
		margin-bottom: 8px;
	}
	.item {
		padding: 6px 0;
		border-bottom: 1px solid var(--border-subtle);
	}
	.item:last-child {
		border-bottom: 0;
		padding-bottom: 0;
	}
	.phases {
		display: grid;
		gap: 12px;
	}
	@media (min-width: 1024px) {
		.phases.two {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
	details {
		margin-top: 8px;
	}
	summary {
		color: var(--muted-foreground);
		cursor: pointer;
		font-size: 12px;
	}
	.steps {
		max-height: 240px;
		margin: 6px 0 0;
		padding: 4px 10px;
		overflow: auto;
		border-radius: var(--radius);
		background: var(--sb-inset);
		list-style: none;
	}
	.steps li {
		padding: 4px 0;
		border-bottom: 1px solid var(--border-subtle);
		font-size: 12px;
	}
	.steps li:last-child,
	.ordered li:last-child {
		border-bottom: 0;
	}
	.danger {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin-bottom: 20px;
		padding: 10px 12px;
		border: 1px solid color-mix(in srgb, var(--sb-error) 45%, var(--border));
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--sb-error) 7%, transparent);
		font-size: 12.5px;
		line-height: 1.45;
	}
	.danger p {
		margin: 0;
	}
	.danger strong {
		font-weight: 500;
	}
	.orders {
		display: grid;
		gap: 0 16px;
	}
	@media (min-width: 1024px) {
		.orders {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
	.ordered {
		padding: 0 12px;
		counter-reset: step;
	}
	.ordered li {
		display: flex;
		align-items: baseline;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--border-subtle);
		counter-increment: step;
	}
	.ordered li::before {
		width: 20px;
		flex: none;
		color: var(--sb-text-faint);
		content: counter(step);
		font-family: var(--font-mono);
		font-size: 11px;
		text-align: right;
	}
	.kind {
		margin-left: auto;
		flex: none;
	}
</style>
