<script lang="ts">
	import { base } from '$app/paths';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { runLabel } from '$lib/status/main/run-label';

	// The start of the run header: the way back, the run's status, ID and command, and how long it took.
	type Props = {
		invocationId: string;
		outcome: string;
		tone: string;
		displayCommand: string;
		durationSeconds: number | null;
		statementSummary: string | null;
		unit: 'audits' | 'statements';
	};

	let { invocationId, outcome, tone, displayCommand, durationSeconds, statementSummary, unit }: Props =
		$props();
</script>

<a href="{base}/runs" class="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-[12.5px]">
	<ArrowLeftIcon size={12} /> Runs
</a>
<StatusLabel {tone} label={runLabel(outcome)} />
<code class="code max-w-full break-all text-[11px]" aria-label="Run ID" title={invocationId}>{invocationId}</code>
<code
	class="bg-[var(--sb-inset)] min-w-0 flex-1 truncate rounded-[4px] border border-border px-2.5 py-1 font-mono text-[11px]"
	>$ {displayCommand}</code
>
<span class="text-muted-foreground shrink-0 font-mono text-[11px]">
	{#if durationSeconds !== null}{formatDuration(durationSeconds)}{/if}
	{#if statementSummary !== null}
		· {statementSummary} {unit}
	{/if}
</span>
