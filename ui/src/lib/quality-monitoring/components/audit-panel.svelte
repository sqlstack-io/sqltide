<script lang="ts">
	// What opening an audit shows: its policy, a button to run it, its description, the rows that violate it and its SQL.
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import type { Audit, CellValue } from '$lib/domain/types';
	import SqlBlock from '$lib/presentation/components/sql-block.svelte';
	import AuditPolicySummary from '$lib/quality-monitoring/components/audit-policy-summary.svelte';

	let { audit, allowed, busy, running, error, onrun }: { audit: Audit; allowed: boolean; busy: boolean; running: boolean; error: string | null; onrun: () => void } = $props();

	function cell(value: CellValue): string {
		if (value === null) return 'NULL';
		if (value === '') return '‹empty›';
		return String(value);
	}
</script>

<div class="flex flex-col gap-3 px-3 py-3">
	<AuditPolicySummary severity={audit.severity} scheduled={audit.policy.scheduled} cadenceSeconds={audit.policy.cadenceSeconds} warmupSeconds={audit.policy.warmupSeconds} />
	<div class="flex items-center gap-2">
		<span class="inline-flex" title={allowed ? undefined : 'Requires the quality.audit.run permission'}>
			<Button size="sm" disabled={busy || !allowed} onclick={onrun}>{running ? 'Running…' : 'Run audit'}</Button>
		</span>
		{#if error && !busy}<span class="font-mono text-[11px]" style:color="var(--sb-error)">{error}</span>{/if}
	</div>
	{#if audit.result?.driftReasons.length}
		<p class="text-muted-foreground text-[12px]">Changed since this result: {audit.result.driftReasons.map((reason) => reason.replace('_changed', '')).join(', ')}.</p>
	{/if}
	{#if audit.description}<p class="text-muted-foreground text-[12px] leading-relaxed">{audit.description}</p>{/if}
	{#if audit.result && !audit.result.passed && audit.result.sampleRows.length}
		<div>
			<div class="text-muted-foreground pb-1.5 text-[12px] font-medium">Violating rows — sample of {audit.result.failingRowCount.toLocaleString()}</div>
			<div class="overflow-x-auto rounded-[3px] border border-border">
				<table class="w-full text-left">
					<thead>
						<tr class="bg-[var(--sb-surface-low)]">
							{#each audit.result.sampleColumns as column (column)}
								<th class="text-[var(--sb-text-faint)] border-b border-border px-2.5 py-1.5 font-mono text-[10px] font-medium">{column}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each audit.result.sampleRows as row, rowIndex (rowIndex)}
							<tr>
								{#each row as value, colIndex (colIndex)}
									<td class="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-mono text-[11px]" style:color={value === null || value === '' ? 'var(--sb-mono-err)' : 'var(--foreground)'}>{cell(value)}</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	{/if}
	<SqlBlock artifacts={[{ label: 'Audit SQL', code: audit.sql }]} maxHeight="200px" caption={audit.file} />
</div>
