<script lang="ts">
	import { auditScheduleColor, auditScheduleLabel } from '$lib/quality-monitoring/_helpers/audit-schedule';
	import type {
		AuditScheduleItem,
		AuditSchedulerPayload
	} from '$lib/quality-monitoring/types';

	let {
		scheduled,
		schedule,
		payload,
		error
	}: {
		scheduled: boolean;
		schedule: AuditScheduleItem | undefined;
		payload: AuditSchedulerPayload | null;
		error: string | null;
	} = $props();

	function missingScheduleLabel(): string {
		if (!payload) return error ? 'Schedule unavailable' : 'Loading schedule…';
		if (!payload.enabled) return 'Scheduler disabled';
		if (payload.health.state === 'running') return 'Scheduler running';
		if (payload.health.state === 'backing_off') return 'Retry pending';
		return 'Schedule unavailable';
	}
</script>

<span
	class="w-[108px] shrink-0 truncate text-right text-[12px] sm:w-[138px] @max-2xl:w-auto @max-2xl:grow @max-2xl:pl-[42px] @max-2xl:text-left @max-2xl:whitespace-normal"
	style:color={schedule ? auditScheduleColor(schedule.state) : 'var(--sb-text-faint)'}
	title={schedule?.missingRelations.length
		? `Missing relations: ${schedule.missingRelations.join(', ')}`
		: (schedule?.scheduledFor ?? undefined)}
>
	{#if !scheduled}
		Manual
	{:else if schedule && payload?.warehouseNow}
		{auditScheduleLabel(schedule, payload.warehouseNow)}
	{:else}
		{missingScheduleLabel()}
	{/if}
</span>
