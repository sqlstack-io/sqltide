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
	import SqlBlock from '$lib/presentation/components/sql-block.svelte';
	import AuditPolicySummary from '$lib/quality-monitoring/components/audit-policy-summary.svelte';
	import AuditScheduleCell from '$lib/quality-monitoring/components/audit-schedule-cell.svelte';
	import QualityAutomation from '$lib/quality-monitoring/components/quality-automation.svelte';
	import SchedulerStatus from '$lib/quality-monitoring/components/scheduler-status.svelte';
	import { createAuditSchedulerState } from '$lib/quality-monitoring/main/create-audit-scheduler-state.svelte';
	import { checkResultShapes } from '$lib/quality-monitoring/main/check-result-shapes';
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
	const auditResultShapes = $derived<string>(checkResultShapes(checks.audits.map((audit) => audit.result)));
	const testResultShapes = $derived<string>(checkResultShapes(checks.tests.map((test) => test.result)));
	// The Model column is set in one fixed-width face, so its longest text is also its widest.
	const widestAuditModels = $derived<string>(
		checks.audits.map((audit) => audit.referencedModels.join(', ')).reduce((widest, models) => (models.length > widest.length ? models : widest), '')
	);

	// Collapsed by default — the list is far easier to scan, and the row already
	// carries the outcome. Expand is opt-in.
	let expandedAudit = $state<string | null>(null);
	let expandedTest = $state<string | null>(null);
	let revealedAudit = $state<string | null>(null);

	function revealAudit(name: string): void {
		requestAnimationFrame(() => {
			const row: HTMLElement | null = document.querySelector<HTMLElement>(`[data-quality-name="${CSS.escape(name)}"]`);
			row?.scrollIntoView({ block: 'center' });
			row?.focus({ preventScroll: true });
		});
	}

	$effect(() => {
		const auditName: string | null = new URL(window.location.href).searchParams.get('audit');
		if (auditName === null || revealedAudit === auditName) return;
		if (!project.audits.some((audit) => audit.name === auditName)) return;
		revealedAudit = auditName;
		qualityView = 'audits';
		checks.result = 'all';
		expandedAudit = auditName;
		revealAudit(auditName);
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

		{#if qualityView === 'audits'}
			<!-- ── audits ──────────────────────────────────────────────────────── -->
			<div>
			<div class="@container overflow-hidden rounded-[var(--radius)] border border-border">
				<div class="text-muted-foreground flex h-9 items-center gap-3 border-b border-border px-3 text-[12px] font-medium" aria-hidden="true">
					<span class="w-[12px] shrink-0"></span>
					<span class="w-1.5 shrink-0"></span>
					<span class="min-w-0 flex-1">Audit</span>
					<span class="hidden w-[70px] shrink-0 lg:block @max-4xl:hidden">Kind</span>
					<span class="w-[64px] shrink-0 @max-4xl:hidden">Severity</span>
					<span class="hidden max-w-[170px] min-w-[40px] shrink-0 grid-cols-[minmax(0,1fr)] before:invisible before:h-0 before:overflow-hidden before:font-mono before:text-[11px] before:font-normal before:whitespace-pre before:content-[attr(data-widest)] xl:grid @max-4xl:hidden" data-widest={widestAuditModels}><span class="w-0 whitespace-nowrap">Model</span></span>
					<span class="w-[108px] shrink-0 text-right sm:w-[138px] @max-4xl:hidden">Schedule</span>
					<span class="grid justify-items-end before:invisible before:h-0 before:overflow-hidden before:font-normal before:whitespace-pre before:tabular-nums before:content-[attr(data-results)] min-w-[100px] shrink-0 whitespace-nowrap text-right @max-4xl:hidden" data-results={auditResultShapes}><span>Result</span></span>
					<span class="w-[96px] shrink-0 text-right @max-4xl:hidden">Last run</span>
				</div>
				{#each checks.audits as audit, auditIndex (audit.name)}
					{@const failing = audit.result && !audit.result.passed && !audit.result.deferredUntil}
					{@const schedule = auditScheduleByName.get(audit.name)}
					<div
						id="quality-audit-{auditIndex}"
						data-quality-name={audit.name}
						tabindex="-1"
						class="border-b border-[var(--border-subtle)] last:border-b-0"
					>
						<div
							class="hover:bg-[var(--sb-hover)] flex w-full items-center gap-x-3 gap-y-1 px-3 py-2 text-left @max-4xl:flex-wrap"
						>
							<button
								aria-label="Expand audit {audit.name}"
								aria-expanded={expandedAudit === audit.name}
								aria-controls="audit-panel-{auditIndex}"
								class="shrink-0 transition-transform"
								style:transform={expandedAudit === audit.name ? 'rotate(90deg)' : 'none'}
								onclick={() => (expandedAudit = expandedAudit === audit.name ? null : audit.name)}
								><ChevronRightIcon size={12} class="text-muted-foreground" /></button
							>
							<span
								class="h-1.5 w-1.5 shrink-0 rounded-[2px]"
								style:background={!audit.result
									? 'var(--border)'
									: audit.result.deferredUntil
										? checkResultTone.warming_up
										: audit.result.passed
											? 'var(--sb-success)'
											: audit.severity === 'warning'
												? 'var(--sb-warning)'
												: 'var(--sb-error)'}
							></span>
							<span class="code min-w-0 flex-1 text-[12px] @max-4xl:basis-[calc(100%-48px)]"><BreakableName text={audit.name} /></span>
							<span class="text-[var(--sb-text-faint)] hidden w-[70px] shrink-0 text-[12px] lg:block @max-4xl:hidden">
								{audit.generic ? 'Generic' : 'Singular'}
							</span>
							<span class="w-[64px] shrink-0 text-[12px] @max-4xl:hidden">
								{#if failing}
									<span style:color={audit.severity === 'warning' ? 'var(--sb-warning)' : 'var(--sb-error)'}>
										{audit.severity === 'warning' ? 'Warning' : 'Error'}
									</span>
								{/if}
							</span>
							<!-- Every Model cell, and the header, holds the longest text the column prints, unseen, so the column is only as wide as that text and the name takes the rest. The floor is room for the header's word, which takes no width of its own: header and cells then always agree. -->
							<span class="hidden max-w-[170px] min-w-[40px] shrink-0 grid-cols-[minmax(0,1fr)] font-mono text-[11px] [overflow-wrap:anywhere] before:invisible before:h-0 before:overflow-hidden before:font-mono before:text-[11px] before:font-normal before:whitespace-pre before:content-[attr(data-widest)] xl:grid @max-4xl:hidden" data-widest={widestAuditModels}>
								<span>
								{#each audit.referencedModels as model, index (model)}
									<a href="{base}/catalog/{model}" class="text-primary hover:underline"
										>{model}</a
									>{#if index < audit.referencedModels.length - 1},{' '}{/if}
								{/each}
								</span>
							</span>
							<AuditScheduleCell
								scheduled={audit.policy.scheduled}
								{schedule}
								payload={scheduler.payload}
								error={scheduler.error}
							/>
							<!-- Stacked, the severity word, the result and the last run stay together: if they cannot share the schedule's line they move down as one, still at the right edge. -->
							<span class="contents @max-4xl:ml-auto @max-4xl:flex @max-4xl:max-w-full @max-4xl:shrink-0 @max-4xl:flex-wrap @max-4xl:items-center @max-4xl:justify-end @max-4xl:gap-x-3">
							{#if failing}
								<!-- The Severity column is not drawn stacked, and colour alone does not tell an error from a warning. -->
								<span class="hidden text-[12px] @max-4xl:block" style:color={audit.severity === 'warning' ? 'var(--sb-warning)' : 'var(--sb-error)'}>
									{audit.severity === 'warning' ? 'Warning' : 'Error'}
								</span>
							{/if}
							<!-- Unstacked, every Result cell also holds each shape of result in the list, unseen, so the column is as wide as its widest result. -->
							<span class="grid justify-items-end before:invisible before:h-0 before:overflow-hidden before:font-normal before:whitespace-pre before:tabular-nums before:content-[attr(data-results)] min-w-[100px] shrink-0 whitespace-nowrap text-right text-[12px] @max-4xl:block @max-4xl:min-w-0 @max-4xl:before:hidden" data-results={auditResultShapes}>
								<span>
								{#if !audit.result}
									<span class="text-[var(--sb-text-faint)]">{checks.resultsArrived ? checkResultLabel.not_run : ''}</span>
								{:else if audit.result.deferredUntil}
									<span style:color={checkResultTone.warming_up}>{checkResultLabel.warming_up}</span>
								{:else if failing}
									<span style:color={audit.severity === 'warning' ? 'var(--sb-warning)' : 'var(--sb-error)'}
										>{plural(audit.result.failingRowCount, 'row')}</span
									>
								{:else}
									<span style:color={checkResultTone.passed}>{checkResultLabel.passed}</span>
								{/if}
								{#if audit.result?.driftReasons.length}
									<span class="text-[var(--sb-text-faint)]" title={driftSummary(audit.result.driftReasons)}
										>· changed</span
									>
								{/if}
								</span>
							</span>
							<span class="text-[var(--sb-text-faint)] w-[96px] shrink-0 whitespace-nowrap text-right text-[12px] @max-4xl:w-auto @max-4xl:font-mono @max-4xl:text-[10.5px]"
								>{formatAgo(audit.result?.checkedAt ?? null, project.capturedAt)}</span
							>
							</span>
						</div>

						{#if expandedAudit === audit.name}
							<div
								id="audit-panel-{auditIndex}"
								class="flex flex-col gap-3 border-t border-[var(--border-subtle)] px-3 py-3"
							>
								<AuditPolicySummary
									severity={audit.severity}
									scheduled={audit.policy.scheduled}
									cadenceSeconds={audit.policy.cadenceSeconds}
									warmupSeconds={audit.policy.warmupSeconds}
								/>
								<div class="flex items-center gap-2">
									<span class="inline-flex" title={auditsAllowed ? undefined : 'Requires the quality.audit.run permission'}>
										<Button
											size="sm"
											disabled={runningCheck !== null || !auditsAllowed}
											onclick={() => void executeAudit(audit.name)}
										>
											{runningCheck === audit.name ? 'Running…' : 'Run audit'}
										</Button>
									</span>
									{#if runError && runningCheck === null}
										<span class="font-mono text-[11px]" style:color="var(--sb-error)">{runError}</span>
									{/if}
								</div>
								{#if audit.description}
									<p class="text-muted-foreground text-[12px] leading-relaxed">
										{audit.description}
									</p>
								{/if}

								<!-- Sample violating rows: the payoff the CLI can only print once. -->
								{#if audit.result && !audit.result.passed && audit.result.sampleRows.length}
									<div>
										<div
											class="text-muted-foreground pb-1.5 text-[12px] font-medium"
										>
											Violating rows — sample of {audit.result.failingRowCount.toLocaleString()}
										</div>
										<div class="overflow-x-auto rounded-[3px] border border-border">
											<table class="w-full text-left">
												<thead>
													<tr class="bg-[var(--sb-surface-low)]">
														{#each audit.result.sampleColumns as column (column)}
															<th
																class="text-[var(--sb-text-faint)] border-b border-border px-2.5 py-1.5 font-mono text-[10px] font-medium"
																>{column}</th
															>
														{/each}
													</tr>
												</thead>
												<tbody>
													{#each audit.result.sampleRows as row, rowIndex (rowIndex)}
														<tr>
															{#each row as value, colIndex (colIndex)}
																<td
																	class="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono text-[11px]"
																	style:color={value === null || value === ''
																		? 'var(--sb-mono-err)'
																		: 'var(--foreground)'}>{cell(value)}</td
																>
															{/each}
														</tr>
													{/each}
												</tbody>
											</table>
										</div>
									</div>
								{/if}

								<SqlBlock
									artifacts={[{ label: 'Audit SQL', code: audit.sql }]}
									maxHeight="200px"
									caption={audit.file}
								/>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>

		{:else if qualityView === 'tests'}
			<!-- ── tests ───────────────────────────────────────────────────────── -->
			<div>
			<div class="@container overflow-hidden rounded-[var(--radius)] border border-border">
				<div class="text-muted-foreground flex h-9 items-center gap-3 border-b border-border px-3 text-[12px] font-medium" aria-hidden="true">
					<span class="w-[12px] shrink-0"></span>
					<span class="w-1.5 shrink-0"></span>
					<span class="min-w-0 flex-1">Test</span>
					<span class="w-[200px] shrink-0 @max-4xl:hidden">Models</span>
					<span class="grid justify-items-end before:invisible before:h-0 before:overflow-hidden before:font-normal before:whitespace-pre before:tabular-nums before:content-[attr(data-results)] min-w-[90px] shrink-0 whitespace-nowrap text-right @max-4xl:hidden" data-results={testResultShapes}><span>Result</span></span>
					<span class="w-[74px] shrink-0 text-right @max-4xl:hidden">Last run</span>
				</div>
				{#each checks.tests as test, testIndex (test.name)}
					<div
						data-quality-name={test.name}
						class="border-b border-[var(--border-subtle)] last:border-b-0"
					>
						<div
							class="hover:bg-[var(--sb-hover)] flex w-full items-center gap-x-3 gap-y-1 px-3 py-2 text-left @max-4xl:flex-wrap"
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
							<span class="min-w-0 flex-1 text-[12px] @max-4xl:basis-[calc(100%-48px)]"><BreakableName text={test.name} /></span>
							<span class="w-[200px] shrink-0 font-mono text-[11px] [overflow-wrap:anywhere] @max-4xl:w-auto @max-4xl:min-w-0 @max-4xl:flex-1 @max-4xl:shrink @max-4xl:pl-[42px]">
								{#each test.targets as target, index (target)}
									<a href="{base}/catalog/{target}" class="text-primary hover:underline"
										>{target}</a
									>{#if index < test.targets.length - 1}, {/if}
								{/each}
							</span>
							<span class="grid justify-items-end before:invisible before:h-0 before:overflow-hidden before:font-normal before:whitespace-pre before:tabular-nums before:content-[attr(data-results)] min-w-[90px] shrink-0 whitespace-nowrap text-right text-[12px] @max-4xl:block @max-4xl:min-w-0 @max-4xl:before:hidden" data-results={testResultShapes}>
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
							<span class="text-[var(--sb-text-faint)] w-[74px] shrink-0 text-right font-mono text-[10.5px] @max-4xl:w-auto"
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
</div>
