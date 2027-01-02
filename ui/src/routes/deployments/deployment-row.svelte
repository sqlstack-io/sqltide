<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import { base } from '$app/paths';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import { deploymentStateTone } from '$lib/status/constants';
	import { deploymentLabel } from '$lib/status/main/deployment-label';
	import type { Deployment } from '$lib/domain/types';

	// One deployment in the deployments list: its ID and sizes, data, when it was built or published, and state.
	let { deployment }: { deployment: Deployment } = $props();
	const missing: number = $derived(deployment.missingRelationNames.length);
	const href: string = $derived(`${base}/deployments/${deployment.deploymentId}`);
</script>

<tr data-testid="deployment-row-{deployment.deploymentId}">
	<td>
		<div class="cell-name">
			<LayersIcon size={15} strokeWidth={1.75} />
			<div class="min-w-0">
				<a class="code" {href}>{deployment.deploymentId}</a>
				<div class="cell-desc" title={deployment.rootNames.join(', ') || undefined}>
					{plural(deployment.rootNames.length, 'root')} · {plural(deployment.modelCount, 'model')} · {plural(deployment.relationCount, 'relation')}
				</div>
			</div>
		</div>
	</td>
	<td>
		{formatCompact(deployment.rows)} rows
		<div class="cell-desc">{formatBytes(deployment.bytes)}</div>
	</td>
	<td class="muted">
		{#if deployment.publishedAt}
			Published {formatTimestamp(deployment.publishedAt)}
		{:else if deployment.createdAt}
			Built {formatTimestamp(deployment.createdAt)}
		{:else}
			—
		{/if}
	</td>
	<td>
		<StatusLabel
			tone={deploymentStateTone[deployment.state]}
			label={deploymentLabel(deployment)}
		/>
		{#if missing > 0}
			<div class="cell-desc">{plural(missing, 'relation')} missing</div>
		{/if}
	</td>
</tr>
