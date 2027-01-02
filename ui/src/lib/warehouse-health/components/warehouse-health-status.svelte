<script lang="ts">
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import { warehouseHealthLabel } from '$lib/status/constants';
	import type { WarehouseHealthStatus } from '$lib/warehouse-health/types';
	import { warehouseHealthTone } from '$lib/warehouse-health/main/_warehouse-health-tone';

	let { status }: { status: WarehouseHealthStatus } = $props();
</script>

<StatusLabel tone={warehouseHealthTone(status)} label={warehouseHealthLabel[status]} />
