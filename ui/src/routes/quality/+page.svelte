<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import BreakableName from '@sqlstack/ui-kit/breakable-name.svelte';
	import ChoiceFilter from '@sqlstack/ui-kit/list/choice-filter.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import PageTabs from '@sqlstack/ui-kit/list/page-tabs.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import SelectionBar from '@sqlstack/dagnet-ui/selection/selection-bar.svelte';
	import { checkResultLabel, checkResultTone } from '$lib/status/constants';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import { base } from '$app/paths';
	import PlayIcon from '@lucide/svelte/icons/play';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import CheckList from '@sqlstack/dagnet-ui/check-list.svelte';
	import type { Resource } from '@sqlstack/ui-kit/list/resource';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import AuditPanel from '$lib/quality-monitoring/components/audit-panel.svelte';
	import { auditCheckRows, type AuditCheckRow } from '$lib/quality-monitoring/main/audit-check-rows';
	import { auditOutcomeLabel } from '$lib/quality-monitoring/main/audit-outcome-label';
	import SqlBlock from '$lib/presentation/components/sql-block.svelte';
	import AuditPolicySummary from '$lib/quality-monitoring/components/audit-policy-summary.svelte';
	import AuditScheduleCell from '$lib/quality-monitoring/components/audit-schedule-cell.svelte';
	import QualityAutomation from '$lib/quality-monitoring/components/quality-automation.svelte';
	import SchedulerStatus from '$lib/quality-monitoring/components/scheduler-status.svelte';
	import { createAuditSchedulerState } from '$lib/quality-monitoring/main/create-audit-scheduler-state.svelte';
	import { longestCheckResult } from '$lib/quality-monitoring/main/longest-check-result';
	import { createCheckFilter } from '$lib/quality-monitoring/main/create-check-filter.svelte';
	import { getProject } from '$lib/api/main/project/get-project';
	import { runCheck } from '$lib/api/main/quality/run-check';
	import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
	import { auditCounts } from '$lib/domain/main/quality/audit-counts';
	import { testCounts } from '$lib/domain/main/quality/test-counts';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import type { CheckRunResult } from '$lib/api/types';
	import type { CellValue, Project, QualityDriftReason, SqlTest } from '$lib/domain/types';

	const project: Project = getProject();

	// Audits and tests are RUNNABLE here even though the UI is read-only: in
	// SQLTide both go through client.query() and never the mutation gateway.
	// Only `build` writes.
	const audits = $derived(auditCounts(project.audits));
	const tests = $derived(testCounts(project.tests));
	const scheduler = createAuditSchedulerState();
	const auditScheduleByName = $derived(
		new Map((scheduler.payload?.audits ?? []).map((item) => [item.name, item]))
	);

	$effect(() => scheduler.start());

	type QualityView = 'audits' | 'tests' | 'history';
	// A link can open a tab: `/quality?tab=tests` is where the Plan page sends you after `sqt test`.
	const linkedTab: string | null = new URL(window.location.href).searchParams.get('tab');
	let qualityView = $state<QualityView>(linkedTab === 'tests' || linkedTab === 'history' ? linkedTab : 'audits');
	const checks = createCheckFilter(project, () => qualityView === 'tests');
	const longestTestResult = $derived<string>(longestCheckResult(checks.tests.map((test) => test.result)));

	const AUDIT_DETAIL_COLUMNS: TableColumn[] = [
		{ id: 'node', label: 'Attached to', width: '17%', truncate: false },
		{ id: 'severity', label: 'Severity', width: '92px' },
		{ id: 'schedule', label: 'Schedule', width: '150px', truncate: false }
	];
	const auditRows = $derived<AuditCheckRow[]>(auditCheckRows(checks.audits));
	const allAuditRows = $derived<AuditCheckRow[]>(auditCheckRows(project.audits));
	// The list waits for the recorded results, so no audit reads as never run before they arrive.
	const auditResource: Resource<AuditCheckRow[]> = {
		get data(): AuditCheckRow[] | undefined {
			return checks.resultsArrived ? allAuditRows : undefined;
		},
		error: null,
		loading: false,
		refresh: (): void => {}
	};
	let expandedTest = $state<string | null>(null);
	let revealedAudit = $state<string | null>(null);

	// A link to one audit opens it: the shared list scrolls to the audit and shows its panel.
	$effect(() => {
		const auditName: string | null = new URL(window.location.href).searchParams.get('audit');
		if (auditName === null || revealedAudit === auditName) return;
		if (!project.audits.some((audit) => audit.name === auditName)) return;
		revealedAudit = auditName;
		qualityView = 'audits';
		checks.result = 'all';
	});

	function cell(value: CellValue): string {
		if (value === null) return 'NULL';
		if (value === '') return '‹empty›';
		return String(value);
	}

	const DRIFT_LABEL: Record<QualityDriftReason, string> = {
		binding_changed: 'binding changed',
		definition_changed: 'definition changed',
		execution_changed: 'execution changed',
		schedule_changed: 'schedule changed'
	};

	function driftSummary(reasons: QualityDriftReason[]): string {
		return reasons.map((reason) => DRIFT_LABEL[reason]).join(', ');
	}

	let runningCheck = $state<string | null>(null);
	let runError = $state<string | null>(null);
	const auditsAllowed = $derived(canAnyPipeline('quality.audit.run'));
	const testsAllowed = $derived(canAnyPipeline('quality.test.run'));
	let runningAll = $state<'audits' | 'tests' | null>(null);
	let runAllProgress = $state<number>(0);

	function applyAuditOutcome(name: string, outcome: CheckRunResult): void {
		const audit: Project['audits'][number] | undefined = project.audits.find(
			(item) => item.name === name
		);
		if (!audit) return;
		audit.result = {
			passed: outcome.passed,
			failingRowCount: outcome.failingRowCount ?? 0,
			sampleColumns: outcome.sampleColumns ?? [],
			sampleRows: outcome.sampleRows ?? [],
			checkedAt: new Date().toISOString(),
			driftReasons: [],
			deferredUntil: outcome.deferredUntil ?? null
		};
	}

	async function executeAudit(name: string): Promise<void> {
		runningCheck = name;
		runError = null;
		try {
			const outcome: CheckRunResult = (await runCheck({ kind: 'audit', name })) as CheckRunResult;
			if (outcome.deferredUntil) {
				runError = `Audit is warming up until ${outcome.deferredUntil} UTC`;
				return;
			}
			applyAuditOutcome(name, outcome);
		} catch (error) {
			runError = String(error);
		} finally {
			runningCheck = null;
		}
	}

	async function executeTest(name: string): Promise<void> {
		runningCheck = name;
		runError = null;
		try {
			const outcome: CheckRunResult = (await runCheck({ kind: 'test', name })) as CheckRunResult;
			const test: SqlTest | undefined = project.tests.find((item) => item.name === name);
			if (test) {
					test.result = {
					passed: outcome.passed,
					targets: (outcome.targets ?? []).map((target) => ({
						targetModelName: target.targetModelName,
						passed: target.passed,
						columns: target.columns ?? [],
						missingRows: target.missingRows ?? [],
						unexpectedRows: target.unexpectedRows ?? []
					})),
					checkedAt: new Date().toISOString(),
					errorMessage: outcome.errorMessage ?? null,
					driftReasons: []
				};
			}
		} catch (error) {
			runError = String(error);
		} finally {
			runningCheck = null;
		}
	}

	async function executeAllAudits(): Promise<void> {
		runningAll = 'audits';
		runAllProgress = 0;
		runError = null;
		try {
			const outcomes: (CheckRunResult & { name: string })[] = (await runCheck({
				kind: 'audits',
				names: project.audits.map((audit) => audit.name)
			})) as (CheckRunResult & { name: string })[];
			for (const outcome of outcomes) {
				applyAuditOutcome(outcome.name, outcome);
			}
		} catch (error) {
			runError = String(error);
		} finally {
			runningAll = null;
		}
	}

	async function executeAllTests(): Promise<void> {
		runningAll = 'tests';
		runAllProgress = 0;
		for (const test of project.tests) {
			await executeTest(test.name);
			runAllProgress += 1;
		}
		runningAll = null;
	}
</script>

<!-- Both buttons run every audit or every test, whatever the list is filtered to. The one for the list on screen is the
	primary action; the other stays beside it. A narrow top bar has room for one, so it shows the open tab's. -->
<AppTopbar title="Quality">
	<span
		class={qualityView === 'tests' ? 'inline-flex max-md:hidden' : 'inline-flex'}
		title={auditsAllowed ? undefined : 'Requires the quality.audit.run permission'}
	>
		<Button
			variant={qualityView === 'tests' ? 'outline' : 'default'}
			disabled={runningAll !== null || runningCheck !== null || !auditsAllowed}
			onclick={() => void executeAllAudits()}
		>
			<PlayIcon class="size-3.5 fill-current stroke-none" />
			{runningAll === 'audits' ? `Running ${project.audits.length} audits…` : 'Run all audits'}
		</Button>
	</span>
	<span
		class={qualityView === 'tests' ? 'inline-flex' : 'inline-flex max-md:hidden'}
		title={testsAllowed ? undefined : 'Requires the quality.test.run permission'}
	>
		<Button
			variant={qualityView === 'tests' ? 'default' : 'outline'}
			disabled={runningAll !== null || runningCheck !== null || !testsAllowed}
			onclick={() => void executeAllTests()}
		>
			<PlayIcon class="size-3.5 fill-current stroke-none" />
			{runningAll === 'tests' ? `Running ${runAllProgress + 1} of ${project.tests.length}…` : 'Run all tests'}
		</Button>
	</span>
</AppTopbar>

<div class="flex min-h-0 flex-1 flex-col">
	<PageTabs
		bind:value={qualityView}
		tabs={[
			{ value: 'audits', label: 'Audits', count: audits.total },
			{ value: 'tests', label: 'Tests', count: tests.total },
			{ value: 'history', label: 'Cycle history' }
		]}
	/>
	{#if qualityView !== 'history'}
		<SelectionBar selection={checks.selection} names={checks.models.map((model) => ({ ...model, hint: '' }))} total={checks.models.length} build={false} copy={false} />
		<ListToolbar
			bind:query={checks.query}
			placeholder={qualityView === 'audits' ? 'Search audits' : 'Search tests'}
			loading={!checks.resultsArrived}
			total={qualityView === 'audits' ? `${audits.passing} of ${audits.total} passing` : `${tests.passing} of ${tests.total} passing`}
			counts={qualityView === 'audits'
				? [
						{ tone: 'var(--border)', count: audits.notRun, label: 'not run' },
						{ tone: 'var(--sb-warning)', count: audits.warning, label: 'warning' },
						{ tone: 'var(--sb-error)', count: audits.failing, label: 'failing' }
					]
				: [
						{ tone: 'var(--border)', count: tests.total - tests.passing - tests.failing, label: 'not run' },
						{ tone: 'var(--sb-error)', count: tests.failing, label: 'failing' }
					]}
		>
			{#snippet filters()}
				<SegmentedFilter bind:value={checks.result} options={checks.results} label="Result" />
				<ChoiceFilter multiple label="Attached to" bind:values={checks.attached} options={checks.models.map((model) => ({ ...model, label: model.value }))} />
			{/snippet}
		</ListToolbar>
	{/if}
{#if qualityView === 'audits'}
	<!-- Trial: the audits drawn by the shared check list, which scrolls itself; the scheduler line sits above it. -->
	<div class="flex shrink-0 flex-col gap-3 px-[18px] py-3">
		<SchedulerStatus payload={scheduler.payload} loading={scheduler.loading} error={scheduler.error} />
		<QualityAutomation view="current" capturedAt={project.capturedAt} />
	</div>
	<CheckList
		checks={auditResource}
		filtered={auditRows}
		now={Date.now()}
		opensCheck={() => true}
		openRow={() => {}}
		to={(path: string) => `${base}${path}`}
		detailColumns={AUDIT_DETAIL_COLUMNS}
		openCheck={revealedAudit}
		outcomeLabel={(row: AuditCheckRow) => auditOutcomeLabel(row.audit)}
	>
		{#snippet details(row: AuditCheckRow)}
			<td>
				{#each row.audit.referencedModels as model, index (model)}
					<a href="{base}/catalog/{model}" class="text-primary hover:underline"><BreakableName text={model} /></a>{#if index < row.audit.referencedModels.length - 1}, {/if}
				{/each}
			</td>
			<td class="muted">{row.audit.severity === 'warning' ? 'Warning' : 'Error'}</td>
			<td><AuditScheduleCell scheduled={row.audit.policy.scheduled} schedule={auditScheduleByName.get(row.audit.name)} payload={scheduler.payload} error={scheduler.error} /></td>
		{/snippet}
		{#snippet panel(row: AuditCheckRow)}
			<AuditPanel audit={row.audit} allowed={auditsAllowed} busy={runningCheck !== null} running={runningCheck === row.audit.name} error={runError} onrun={() => void executeAudit(row.audit.name)} />
		{/snippet}
	</CheckList>
{:else}
<div class="min-h-0 flex-1 overflow-y-auto">
	{#if import.meta.env.VITE_SQLTIDE_DEMO === '1' && project.audits.length === 0 && project.tests.length === 0}
		<p class="text-muted-foreground mx-[18px] mt-[18px] rounded-[4px] border border-border p-3.5 text-[12px]" data-testid="demo-no-audits">
			This playground defines no audits or tests, so there is nothing to run here. Run
			<code class="font-mono">sqt playground --template streaming</code> to try audits and tests with ClickHouse on your machine.
		</p>
	{/if}
	<div class="px-[18px] pt-[18px]">
		<SchedulerStatus payload={scheduler.payload} loading={scheduler.loading} error={scheduler.error} />
	</div>

	<div class="flex flex-col gap-6 p-[18px]">
		<QualityAutomation view={qualityView === 'history' ? 'history' : 'current'} capturedAt={project.capturedAt} />

		{#if qualityView === 'tests'}
			<!-- ── tests ───────────────────────────────────────────────────────── -->
			<div>
			<div class="@container overflow-hidden rounded-[var(--radius)] border border-border">
				<div class="text-muted-foreground flex h-9 items-center gap-3 border-b border-border px-3 text-[12px] font-medium" aria-hidden="true">
					<span class="w-[12px] shrink-0"></span>
					<span class="w-1.5 shrink-0"></span>
					<span class="min-w-0 flex-1">Test</span>
					<span class="w-[200px] shrink-0 @max-2xl:hidden">Models</span>
					<span class="grid justify-items-end before:invisible before:h-0 before:font-normal before:content-[attr(data-longest)] min-w-[90px] shrink-0 whitespace-nowrap text-right @max-2xl:hidden" data-longest={longestTestResult}><span>Result</span></span>
					<span class="w-[74px] shrink-0 text-right @max-2xl:hidden">Last run</span>
				</div>
				{#each checks.tests as test, testIndex (test.name)}
					<div
						data-quality-name={test.name}
						class="border-b border-[var(--border-subtle)] last:border-b-0"
					>
						<div
							class="hover:bg-[var(--sb-hover)] flex w-full items-center gap-x-3 gap-y-1 px-3 py-2 text-left @max-2xl:flex-wrap"
						>
							<button
								aria-label="Expand test {test.name}"
								aria-expanded={expandedTest === test.name}
								aria-controls="test-panel-{testIndex}"
								class="shrink-0 transition-transform"
								style:transform={expandedTest === test.name ? 'rotate(90deg)' : 'none'}
								onclick={() => (expandedTest = expandedTest === test.name ? null : test.name)}
								><ChevronRightIcon size={12} class="text-muted-foreground" /></button
							>
							<span
								class="h-1.5 w-1.5 shrink-0 rounded-[2px]"
								style:background={!test.result
									? 'var(--border)'
									: test.result.passed
										? 'var(--sb-success)'
										: 'var(--sb-error)'}
							></span>
							<span class="min-w-0 flex-1 text-[12px] @max-2xl:basis-[calc(100%-48px)]"><BreakableName text={test.name} /></span>
							<span class="w-[200px] shrink-0 font-mono text-[11px] [overflow-wrap:anywhere] @max-2xl:w-auto @max-2xl:min-w-0 @max-2xl:flex-1 @max-2xl:shrink @max-2xl:pl-[42px]">
								{#each test.targets as target, index (target)}
									<a href="{base}/catalog/{target}" class="text-primary hover:underline"
										>{target}</a
									>{#if index < test.targets.length - 1}, {/if}
								{/each}
							</span>
							<span class="grid justify-items-end before:invisible before:h-0 before:font-normal before:content-[attr(data-longest)] min-w-[90px] shrink-0 whitespace-nowrap text-right text-[12px] @max-2xl:block @max-2xl:min-w-0 @max-2xl:before:hidden" data-longest={longestTestResult}>
								<span>
								{#if !test.result}
									<span class="text-[var(--sb-text-faint)]">{checks.resultsArrived ? checkResultLabel.not_run : ''}</span>
								{:else if test.result.passed}
									<span style:color={checkResultTone.passed}>{checkResultLabel.passed}</span>
								{:else}
									<span style:color={checkResultTone.failed}>{checkResultLabel.failed}</span>
								{/if}
								{#if test.result?.driftReasons.length}
									<span class="text-[var(--sb-text-faint)]" title={driftSummary(test.result.driftReasons)}
										>· changed</span
									>
								{/if}
								</span>
							</span>
							<span class="text-[var(--sb-text-faint)] w-[74px] shrink-0 text-right font-mono text-[10.5px] @max-2xl:w-auto"
								>{formatAgo(test.result?.checkedAt ?? null, project.capturedAt)}</span
							>
						</div>

						{#if expandedTest === test.name}
							<div
								id="test-panel-{testIndex}"
								class="flex flex-col gap-3 border-t border-[var(--border-subtle)] px-3 py-3"
							>
								<div class="flex items-center gap-2">
									<span class="inline-flex" title={testsAllowed ? undefined : 'Requires the quality.test.run permission'}>
										<Button
											size="sm"
											disabled={runningCheck !== null || !testsAllowed}
											onclick={() => void executeTest(test.name)}
										>
											{runningCheck === test.name ? 'Running…' : 'Run test'}
										</Button>
									</span>
								</div>
								{#if test.result && !test.result.passed}
									{#if test.result.errorMessage}
										<p class="font-mono text-[11px]" style:color="var(--sb-error)">
											{test.result.errorMessage}
										</p>
									{/if}
									<!-- Expected vs actual per compared target, side by side — the
									     shape the result model already has. -->
									{#each test.result.targets.filter((target) => !target.passed) as target (target.targetModelName)}
										<div>
											{#if test.result.targets.length > 1}
												<div class="code pb-1.5 text-[11px]">{target.targetModelName}</div>
											{/if}
											<div class="grid grid-cols-2 gap-3">
												<div>
													<div class="pb-1.5 text-[12px] font-medium" style:color="var(--sb-warning)">
														Missing — expected, not produced
													</div>
													{#if target.missingRows.length === 0}
														<p class="text-muted-foreground text-[11.5px]">none</p>
													{:else}
														<div class="overflow-x-auto rounded-[3px] border border-border">
															<table class="w-full text-left">
																<thead>
																	<tr class="bg-[var(--sb-surface-low)]">
																		{#each target.columns as column (column)}
																			<th
																				class="text-[var(--sb-text-faint)] border-b border-border px-2.5 py-1.5 font-mono text-[10px] font-medium"
																				>{column}</th
																			>
																		{/each}
																	</tr>
																</thead>
																<tbody>
																	{#each target.missingRows as row, rowIndex (rowIndex)}
																		<tr>
																			{#each row as value, colIndex (colIndex)}
																				<td
																					class="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono text-[11px]"
																					>{cell(value)}</td
																				>
																			{/each}
																		</tr>
																	{/each}
																</tbody>
															</table>
														</div>
													{/if}
												</div>
												<div>
													<div class="pb-1.5 text-[12px] font-medium" style:color="var(--sb-error)">
														Unexpected — produced, not expected
													</div>
													{#if target.unexpectedRows.length === 0}
														<p class="text-muted-foreground text-[11.5px]">none</p>
													{:else}
														<div class="overflow-x-auto rounded-[3px] border border-border">
															<table class="w-full text-left">
																<thead>
																	<tr class="bg-[var(--sb-surface-low)]">
																		{#each target.columns as column (column)}
																			<th
																				class="text-[var(--sb-text-faint)] border-b border-border px-2.5 py-1.5 font-mono text-[10px] font-medium"
																				>{column}</th
																			>
																		{/each}
																	</tr>
																</thead>
																<tbody>
																	{#each target.unexpectedRows as row, rowIndex (rowIndex)}
																		<tr>
																			{#each row as value, colIndex (colIndex)}
																				<td
																					class="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono text-[11px]"
																					style:color="var(--sb-mono-err)">{cell(value)}</td
																				>
																			{/each}
																		</tr>
																	{/each}
																</tbody>
															</table>
														</div>
													{/if}
												</div>
											</div>
										</div>
									{/each}
								{/if}

								<SqlBlock
									artifacts={[{ label: 'Test SQL', code: test.sql }]}
									maxHeight="240px"
									caption={test.file}
								/>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>
		{/if}
	</div>
</div>
{/if}
</div>
