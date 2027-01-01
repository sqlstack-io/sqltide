<script lang="ts">
	// Every button that builds, tests or audits opens this page with its command. `sqt dev` says what the command
	// selects and, for a build, plans it. Nothing runs until Run is pressed. The command line, its suggestions,
	// the empty state and the Run bar are DagNet's shared Plan page; the plan of a streaming build is SQLTide's own.
	import { goto } from '$app/navigation';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import PlayIcon from '@lucide/svelte/icons/play';
	import SquareTerminalIcon from '@lucide/svelte/icons/square-terminal';
	import type { CommandParts } from '@sqlstack/dagnet-ui/command';
	import PlanEmpty from '@sqlstack/dagnet-ui/plan-page/plan-empty.svelte';
	import PlanView from '@sqlstack/dagnet-ui/plan-page/plan-view.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import { plural } from '@sqlstack/ui-kit/counts';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { fetchPlan } from '$lib/api/main/planning/fetch-plan';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
	import { demoPlanCommands } from '$lib/demo/main/demo-plan-commands';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { parseUtc } from '$lib/formatting/main/parse-utc';
	import { PLAN_BINARY, PLAN_VERBS } from '$lib/plan-command/constants';
	import { createPlanCore } from '$lib/plan-command/main/create-plan-core.svelte';
	import { planCheckRows } from '$lib/plan-command/main/plan-check-rows';
	import { planCommandRequest } from '$lib/plan-command/main/plan-command-request';
	import { planGrammar } from '$lib/plan-command/main/plan-grammar';
	import { planStarters } from '$lib/plan-command/main/plan-starters';
	import { runPlanCommand } from '$lib/plan-command/main/run-plan-command';
	import type { CommandPlan, PlanCheckRow, PlanCommandProblem, PlanCommandRequest, PlanVerb } from '$lib/plan-command/types';
	import { createPlanView } from '$lib/plan-view/main/create-plan-view';
	import type { ReplayWindow } from '$lib/planning/types';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import PlanGraph from '$lib/presentation/components/plan/plan-graph.svelte';
	import PlanResult from '$lib/presentation/components/plan/plan-result.svelte';
	import { SELECTOR_ICONS } from '$lib/selection/constants';
	import { readSelection } from '$lib/selection/main/read-selection';
	import { checkResultLabel, checkResultTone } from '$lib/status/constants';

	const app = getApp();
	const project = getProject();
	const planView = createPlanView();
	const DEMO: boolean = import.meta.env.VITE_SQLTIDE_DEMO === '1';
	const buildAllowed = $derived(canAnyPipeline('build.direct.run') || canAnyPipeline('deployment.create'));
	const warehouseConnected = $derived(app.status?.warehouseConnected ?? false);
	let now = $state<number>(Date.now());
	$effect(() => {
		const timer: ReturnType<typeof setInterval> = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const core = createPlanCore({
		project: () => project,
		// A reload of the project's files changes its version, and the command is checked and planned again.
		versionKey: () => app.status?.versionKey ?? null,
		allowed: () => buildAllowed,
		refusal: 'Requires build.direct.run or deployment.create',
		demo: DEMO ? demoPlanCommands : null,
		now: () => now,
		url: () => page.url,
		path: () => page.url.pathname.slice(base.length) || '/',
		open: (path, replace) => goto(`${base}${path}`, replace ? { replaceState: true, keepFocus: true, noScroll: true } : undefined)
	});

	/** What the command on screen asks for; null while it is one the page can't take. */
	const asked = $derived.by((): PlanCommandRequest | null => {
		const request: PlanCommandRequest | PlanCommandProblem = planCommandRequest(planGrammar().commandTokens(core.cmd));
		return 'verb' in request ? request : null;
	});
	const replayWindow = $derived.by((): ReplayWindow => {
		const start: number = asked?.startTime ? Date.parse(asked.startTime) : Number.NaN;
		return Number.isFinite(start) ? { mode: 'from', startTime: new Date(start).toISOString() } : { mode: 'full' };
	});
	/** Writes the replay window's start into the command, where the plan reads it. */
	function setReplayWindow(next: ReplayWindow): void {
		const parts: CommandParts<PlanVerb> = planGrammar().parseCommand(core.cmd);
		const start: string | null = planView.replayStartToken(next);
		const { ['--start-time']: _dropped, ...flags } = parts.flags;
		core.cmd = planGrammar().buildCommand({ ...parts, flags: start === null ? flags : { ...flags, '--start-time': start } });
	}

	/** The models the command leaves out, which the plan's graph marks. */
	let excluded = $state<{ text: string; keys: string[] }>({ text: '', keys: [] });
	$effect(() => {
		const text: string = (asked?.exclude ?? []).join(' ');
		if (text === excluded.text) return;
		if (!text) return void (excluded = { text, keys: [] });
		void readSelection({ select: text, limit: 10_000 }).then((answer) => {
			if ((asked?.exclude ?? []).join(' ') === text) excluded = { text, keys: answer.error ? [] : answer.keys };
		});
	});

	/** A plan read again with exact replay counts, shown in place of the plan it counted. */
	let counted = $state.raw<{ of: CommandPlan; plan: CommandPlan } | null>(null);
	let counting = $state<boolean>(false);
	const shownPlan = $derived(core.plan && counted?.of === core.plan ? counted.plan : core.plan);
	async function loadCounts(): Promise<void> {
		const plan: CommandPlan | null = core.plan;
		if (!plan || !asked) return;
		counting = true;
		try {
			counted = { of: plan, plan: await fetchPlan({ ...asked, deploymentId: plan.deploymentId, includeReplayCounts: true }) };
		} finally {
			counting = false;
		}
	}

	// ---- run ----
	let confirmations = $state<Record<string, string>>({});
	const accepted = $derived((core.plan?.protections ?? []).filter((protection) => confirmations[protection.pipelineName] === protection.confirmation));
	const unconfirmed = $derived((core.plan?.protections ?? []).length - accepted.length);
	// With nothing selected or left out, `sqt test` and `sqt audit` run every check, a test of a macro included.
	const checkRows = $derived(core.shown?.verb && core.shown.verb !== 'build' ? planCheckRows(project, core.shown.verb, asked && !asked.selectors.length && !asked.exclude.length ? null : core.picked) : []);
	/** Why Run waits on something only this page knows; the shared page says the rest. */
	const ownBlock = $derived.by((): string | null => {
		if (!warehouseConnected) return 'Waiting for the warehouse connection';
		if (core.verb === 'build') return unconfirmed ? `Type the confirmation for ${plural(unconfirmed, 'protected pipeline')} above` : null;
		return core.shown && !checkRows.length ? `No ${core.verb}s are attached to these models` : null;
	});
	let running = $state<boolean>(false);
	let runError = $state<string | null>(null);
	async function execute(): Promise<void> {
		if (!asked || running) return;
		running = true;
		runError = null;
		try {
			const next: string | null = await runPlanCommand(asked, core.plan, accepted.map((protection) => protection.confirmation));
			if (next !== null) await goto(`${base}${next}`);
		} catch (caught) {
			runError = caught instanceof Error ? caught.message : String(caught);
		} finally {
			running = false;
		}
	}

	const starters = $derived(planStarters(project));
	const planCommandLink = (command: string[]): string => `${base}/plan?cmd=${encodeURIComponent([PLAN_BINARY, ...command].join(' '))}`;
	let view = $state<'plan' | 'graph'>('plan');
	const tab = $derived(view === 'graph' && core.shown?.verb !== 'build' ? 'plan' : view);
	const viewHost = {
		binary: PLAN_BINARY,
		verbs: PLAN_VERBS,
		demo: DEMO,
		get target() {
			return project.target;
		},
		to: (path: string) => `${base}${path}`,
		icons: SELECTOR_ICONS,
		nodeNoun: 'model',
		planningTitle: 'Planning…',
		placeholder: 'sqt build --select pipeline:orders',
		withheldVariable: 'Variable',
		withoutNodes: (command: string, keys: string[]) => `${command.trimEnd()} --exclude ${keys.join(' ')}`,
		memberWillRun: () => null
	};
	/** How long ago a check ran. One that ran after the page last read the project reads "just now". */
	function ranAgo(checkedAt: string): string {
		return formatAgo(checkedAt, parseUtc(checkedAt) > parseUtc(project.capturedAt) ? checkedAt : project.capturedAt);
	}
	const checkColumns: TableColumn[] = [
		{ id: 'check', label: 'Name', minWidth: 220 },
		{ id: 'models', label: 'Attached to', width: '34%' },
		{ id: 'last', label: 'Last result', width: '200px' }
	];
</script>

<AppTopbar title="Plan" />

<PlanView
	{core}
	host={viewHost}
	{tab}
	tabs={core.shown?.verb === 'build' ? [{ value: 'plan' as const, label: 'Plan' }, { value: 'graph' as const, label: 'Graph' }] : core.shown?.verb ? [{ value: 'plan' as const, label: core.shown.verb === 'test' ? 'Tests' : 'Audits', count: checkRows.length }] : []}
	wide={tab === 'graph'}
	tabReady={tab === 'graph' && !!shownPlan}
	onview={(next) => (view = next)}
>
	{#snippet notice()}{/snippet}
	{#snippet notInDemo()}
		<div class="not-in-demo" data-testid="plan-not-in-demo">
			<h2>This plan is not in the demo</h2>
			<p>The demo shows plans recorded from the playground project. Run <code>sqt playground</code> to plan any command.</p>
			<ul>
				{#each core.demoPlans ?? [] as command (command.join(' '))}
					<li><a class="mono" href={planCommandLink(command)}>{PLAN_BINARY} {command.join(' ')}</a></li>
				{/each}
			</ul>
		</div>
	{/snippet}
	{#snippet empty()}
		<!-- `sqt build` alone names nothing to build, so only a test or an audit offers the whole project. -->
		<PlanEmpty binary={PLAN_BINARY} icon={SquareTerminalIcon} {starters} whole={core.wholeAsk === 'build' ? null : core.wholeAsk} onstart={core.startFrom} onwhole={() => (core.wholeOk = true)} />
	{/snippet}
	{#snippet ownPlan()}{/snippet}
	{#snippet timings()}{/snippet}
	{#snippet tabBody()}
		{#if shownPlan}
			<div class="graph"><PlanGraph {project} plan={shownPlan} excluded={excluded.keys} selected={core.picked} /></div>
		{/if}
	{/snippet}
	{#snippet browser(plan)}
		<PlanResult
			{project}
			plan={counted?.of === plan ? counted.plan : plan}
			selectors={asked?.selectors ?? []}
			changed={asked?.changed ?? false}
			section={core.section}
			{replayWindow}
			countsLoading={counting}
			bind:confirmations
			onsection={(key) => (core.section = key)}
			onreplaywindow={setReplayWindow}
			oncounts={() => void loadCounts()}
		/>
	{/snippet}
	{#snippet nodes()}
		<DataTable class="static compact" embedded columns={checkColumns} rows={checkRows} key={(row: PlanCheckRow) => row.name} rowHeight={32} empty={core.shown?.verb === 'test' ? 'No tests are attached to these models.' : 'No audits are attached to these models.'}>
			{#snippet row(check: PlanCheckRow)}
				<tr>
					<td class="name">{check.name}</td>
					<td class="faint">{#each check.models as model, index (model)}{index ? ', ' : ''}<a class="mono" href="{base}/catalog/{encodeURIComponent(model)}">{model}</a>{/each}</td>
					<td><StatusLabel tone={checkResultTone[check.outcome]} label={checkResultLabel[check.outcome]} muted={check.outcome === 'not_run'} />{#if check.checkedAt}<span class="faint when">{ranAgo(check.checkedAt)}</span>{/if}</td>
				</tr>
			{/snippet}
		</DataTable>
	{/snippet}
	{#snippet run(button)}
		{#if runError}<span class="run-error" role="alert" data-testid="plan-run-error">{runError}</span>{:else if button.ready && ownBlock}<span class="faint" data-testid="plan-run-waits">{ownBlock}</span>{/if}
		<Button
			variant={button.ready && !ownBlock ? 'default' : 'outline'}
			size="bar"
			disabled={!button.ready || !!ownBlock || running}
			title={button.ready ? (ownBlock ?? undefined) : button.reason}
			onclick={() => void execute()}
			data-testid="plan-run"><PlayIcon class="size-3.5 fill-current stroke-none" />{running ? 'Starting…' : 'Run'}</Button
		>
	{/snippet}
</PlanView>

<style>
	.graph {
		display: grid;
		min-height: 320px;
		flex: 1;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.not-in-demo {
		padding: 48px 24px;
		text-align: center;
	}
	.not-in-demo h2 {
		margin: 0 0 6px;
		font-size: 15px;
		font-weight: 600;
	}
	.not-in-demo p {
		margin: 0 0 18px;
		color: var(--sb-text-faint);
		font-size: 13px;
	}
	.not-in-demo ul {
		display: inline-flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
		text-align: left;
	}
	.not-in-demo a {
		font-size: 12px;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.name {
		font-weight: 500;
	}
	.mono {
		font-family: var(--font-mono);
		font-size: 11.5px;
	}
	.faint {
		color: var(--sb-text-faint);
		font-size: 12px;
	}
	.when {
		margin-left: 8px;
	}
	.run-error {
		color: color-mix(in srgb, var(--sb-error) 82%, var(--foreground));
		font-size: 12px;
	}
	a:hover {
		color: var(--primary);
	}
</style>
