<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import ClockIcon from '@lucide/svelte/icons/clock-3';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { auditScheduleColor } from '$lib/quality-monitoring/_helpers/audit-schedule';
	import type { AuditSchedulerPayload } from '$lib/quality-monitoring/types';

	let {
		payload,
		loading,
		error
	}: { payload: AuditSchedulerPayload | null; loading: boolean; error: string | null } = $props();

	const display = $derived.by(() => {
		if (!payload) return null;
		if (!payload.enabled) return { label: 'Disabled', state: 'disabled' as const, detail: null };
		if (payload.state === 'blocked') {
			return {
				label: 'Paused · build failed',
				state: 'blocked' as const,
				detail: 'Resumes after a successful direct build.'
			};
		}
		if (payload.health.state === 'backing_off') {
			return {
				label: 'Retrying',
				state: 'backing_off' as const,
				detail: payload.health.latestError
			};
		}
		if (payload.health.state === 'blocked' && payload.health.latestError) {
			return {
				label: 'Standing by',
				state: 'scheduled' as const,
				detail: payload.health.latestError
			};
		}
		if (payload.health.state === 'blocked') {
			return {
				label: 'Paused · build running',
				state: 'blocked' as const,
				detail: 'Resumes when the build finishes.'
			};
		}
		if (payload.health.runningAuditCount > 0) {
			return {
				label: `${plural(payload.health.runningAuditCount, 'audit')} running`,
				state: 'running' as const,
				detail: null
			};
		}
		if (payload.dueCount > 0) {
			return {
				label: `${plural(payload.dueCount, 'audit')} due`,
				state: 'due' as const,
				detail: null
			};
		}
		return { label: 'Active', state: 'idle' as const, detail: null };
	});
</script>

<section class="rounded-[4px] border border-border bg-[var(--sidebar-accent)]/20 px-3 py-2.5">
	<div class="flex min-h-8 items-center gap-3">
		<ClockIcon size={13} class="text-muted-foreground" />
		<div class="min-w-0">
			<div class="flex items-baseline gap-2">
				<span class="text-[12px] text-muted-foreground font-medium">
					Audit scheduler
				</span>
				{#if display}
					<span class="text-xs" style:color={auditScheduleColor(display.state)}>{display.label}</span>
				{:else if loading}
					<span class="text-muted-foreground text-xs">Reading target state…</span>
				{:else}
					<span class="text-xs text-[var(--sb-error)]">Unavailable</span>
				{/if}
			</div>
			{#if display?.detail}
				<div class="text-muted-foreground mt-0.5 truncate font-mono text-[10px]" title={display.detail}>
					{display.detail}
				</div>
			{:else if error && payload}
				<div class="text-muted-foreground mt-0.5 font-mono text-[10px]">Refresh failed; showing last state</div>
			{/if}
		</div>
		{#if payload}
			<div class="text-muted-foreground ml-auto text-right font-mono text-[10px]">
				{#if payload.audits.length > 0}
					<div>{payload.audits.length} scheduled · {payload.dueCount} due</div>
				{/if}
				<div>checks again in {formatDuration(Math.ceil(payload.health.nextTickSeconds))}</div>
			</div>
		{/if}
	</div>
</section>
