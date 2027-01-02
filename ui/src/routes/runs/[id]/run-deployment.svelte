<script lang="ts">
	import { base } from '$app/paths';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { runDeployment, type RunDeployment } from '$lib/run-presentation/main/run-deployment';

	// Under the run header: the deployment a virtual build staged, linked, with its state now.
	let { deploymentId }: { deploymentId: string | null } = $props();
	const app: ReturnType<typeof getApp> = getApp();
	const staged = $derived<RunDeployment | null>(runDeployment(deploymentId, app.deployments));
</script>

{#if staged}
	<div class="run-deployment" data-testid="run-deployment">
		<span class="lead">Deployment</span>
		<a class="code" href="{base}/deployments/{encodeURIComponent(staged.deploymentId)}">{staged.deploymentId}</a>
		{#if staged.state}<StatusLabel tone={staged.state.tone} label={staged.state.label} />{/if}
		{#if staged.note}<span class="note">{staged.note}</span>{/if}
	</div>
{/if}

<style>
	.run-deployment {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		padding: 8px 18px;
		border-bottom: 1px solid var(--border);
		font-size: 12.5px;
	}
	.lead,
	.note {
		color: var(--muted-foreground);
	}
	a {
		overflow-wrap: anywhere;
		font-size: 11.5px;
	}
	a:hover {
		color: var(--primary);
	}
</style>
