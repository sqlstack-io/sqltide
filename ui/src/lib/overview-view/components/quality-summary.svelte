<script lang="ts">
	// Audits and tests as counts, with the audit that fails on the most rows.
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import { base } from '$app/paths';
	import { auditCounts } from '$lib/domain/main/quality/audit-counts';
	import { testCounts } from '$lib/domain/main/quality/test-counts';
	import type { Project } from '$lib/domain/types';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { formatInteger } from '$lib/formatting/main/format-integer';

	let { project }: { project: Project } = $props();
	const audits = $derived(auditCounts(project.audits));
	const tests = $derived(testCounts(project.tests));
	const checkedAt = $derived<string | null>(project.audits[0]?.result?.checkedAt ?? null);
	const worstAudit = $derived(
		project.audits.filter((audit) => audit.result && !audit.result.passed).sort((a, b) => (b.result?.failingRowCount ?? 0) - (a.result?.failingRowCount ?? 0))[0]
	);
</script>

<Panel title="Quality" note={checkedAt ? `Audits checked ${formatAgo(checkedAt, project.capturedAt)}` : undefined}>
	{#snippet actions()}<a href="{base}/quality" class="text-primary text-[12.5px] font-medium whitespace-nowrap hover:underline">Open Quality →</a>{/snippet}
	<div class="rounded-[4px] border border-border p-3.5">
		<div class="grid grid-cols-2 gap-4">
			<div>
				<div class="text-muted-foreground pb-1 text-[12px] font-medium">Audits</div>
				{#if !project.checkResultsArrived}
					<div class="text-muted-foreground pt-1 font-mono text-[10.5px]">{audits.total} configured</div>
				{:else}
				<div class="flex items-baseline gap-1.5">
					<span class="font-display text-[22px] font-semibold leading-none"
						>{audits.passing}</span
					>
					<span class="text-muted-foreground text-[12.5px]">passing of {audits.total}</span>
				</div>
				<div class="flex gap-3 pt-1.5 font-mono text-[10.5px]">
					{#if audits.warning}
						<span style:color="var(--sb-warning)">{audits.warning} warn</span>
					{/if}
					{#if audits.failing}
						<span style:color="var(--sb-error)">{audits.failing} fail</span>
					{/if}
				</div>
				{/if}
			</div>
			<div data-testid="quality-tests-summary">
				<div class="text-muted-foreground pb-1 text-[12px] font-medium">Tests</div>
				{#if !project.checkResultsArrived}
					<div class="text-muted-foreground pt-1 font-mono text-[10.5px]">{tests.total} configured</div>
				{:else if tests.executed === 0 && tests.total > 0}
					<div class="text-[13px] font-medium">Not run on {project.target}</div>
					<div class="text-muted-foreground pt-1 font-mono text-[10.5px]">{tests.total} configured</div>
				{:else}
				<div class="flex items-baseline gap-1.5">
					<span class="font-display text-[22px] font-semibold leading-none"
						>{tests.passing}</span
					>
					<span class="text-muted-foreground text-[12.5px]">passing of {tests.total}</span>
				</div>
				{/if}
				<div class="flex gap-3 pt-1.5 font-mono text-[10.5px]">
					{#if tests.failing}
						<span style:color="var(--sb-error)">{tests.failing} fail</span>
					{/if}
				</div>
			</div>
		</div>

		{#if import.meta.env.VITE_SQLTIDE_DEMO === '1' && project.audits.length === 0 && project.tests.length === 0}
			<p class="text-muted-foreground mt-3 border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px]" data-testid="demo-no-audits">
				This playground defines no audits or tests.
			</p>
		{/if}

		{#if worstAudit && worstAudit.result}
			<div class="mt-3 border-t border-[var(--border-subtle)] pt-2.5">
				<div class="flex items-baseline gap-2">
					<span
						class="h-1.5 w-1.5 shrink-0 rounded-[2px]"
						style:background={worstAudit.severity === 'warning'
							? 'var(--sb-warning)'
							: 'var(--sb-error)'}
					></span>
					<code class="min-w-0 font-mono text-[11.5px] [overflow-wrap:anywhere]">{worstAudit.name}</code>
					<span class="ml-auto shrink-0 text-[12px]" style:color="var(--sb-error)"
						>{formatInteger(worstAudit.result.failingRowCount)} rows</span
					>
				</div>
			</div>
		{/if}
	</div>
</Panel>
