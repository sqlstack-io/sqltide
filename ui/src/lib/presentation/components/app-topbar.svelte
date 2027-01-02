<script lang="ts">
	import EyeIcon from '@lucide/svelte/icons/eye';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import Topbar from '@sqlstack/dagnet-ui/shell/topbar.svelte';
	import { base } from '$app/paths';
	import WarehouseUnavailableBanner from '$lib/presentation/components/warehouse-unavailable-banner.svelte';
	import { CAN_EXECUTE_BUILD } from '$lib/api/constants';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { refreshLiveState } from '$lib/api/main/project/refresh-live-state';
	import { reloadProject } from '$lib/api/main/project/reload-project';
	import { formatClock } from '$lib/formatting/main/format-clock';
	import type { Project } from '$lib/domain/types';
	import { can } from '$lib/auth/main/can';

	type Props = {
		title: string;
		/** Overrides the default `<project> · <target>` context. */
		breadcrumb?: string;
		children?: import('svelte').Snippet;
		/** Reloads what the page fetches itself when the top bar's Refresh is pressed. */
		onrefresh?: () => unknown;
	};
	let { title, breadcrumb, children, onrefresh }: Props = $props();

	const project: Project = getProject();
	const app = getApp();
	const where = $derived(breadcrumb ?? `${project.name} · ${project.target}`);
	// The warehouse read is a snapshot, so the bar says when it was taken.
	// $derived so the 30s poll moves the clock instead of freezing it at mount.
	const snapshotClock = $derived(formatClock(project.capturedAt));
	const connected = $derived(app.status?.warehouseConnected ?? false);
	const reloadAllowed = $derived(can('project.reload'));
	const indicator = $derived(
		connected
			? {
					tone: 'var(--sb-success)',
					label: 'Connected',
					title: `Warehouse connected · snapshot ${snapshotClock} ${project.timeZone}`,
					href: `${base}/status`
				}
			: {
					tone: 'var(--sb-error)',
					label: 'No warehouse',
					title: 'The warehouse is unreachable',
					href: `${base}/status`
				}
	);
	const deployed = $derived(
		connected ? { text: `snapshot ${snapshotClock}`, title: `Warehouse snapshot taken at ${snapshotClock} ${project.timeZone}` } : null
	);

	// Polling runs every 30s; refresh rereads the project files (when allowed) and forces a
	// new warehouse snapshot now, so everything on screen updates together.
	let refreshing = $state<boolean>(false);
	const busy = $derived(refreshing || app.reloading);

	async function forceRefresh(): Promise<void> {
		refreshing = true;
		try {
			await refreshLiveState({ force: true });
		} finally {
			refreshing = false;
		}
	}

	async function refresh(): Promise<void> {
		if (reloadAllowed) await reloadProject();
		await Promise.all([forceRefresh(), onrefresh?.()]);
	}
</script>

<Topbar product="SQLTide" {title} {where} {indicator} {deployed}>
	{#if !CAN_EXECUTE_BUILD}
		<span
			class="text-muted-foreground flex items-center gap-1.5 text-[12px]"
			title="This UI holds a read-only warehouse connection. Rebuilds are previewed and handed off as a command."
		>
			<EyeIcon size={13} /> Read-only
		</span>
	{/if}
	<!-- Refresh sits beside the snapshot it renews; the page's own actions come last, its primary at the end. -->
	<Button
		size="icon-bar"
		variant="ghost"
		aria-label="Refresh"
		title={reloadAllowed
			? 'Reread the project files and take a new warehouse snapshot'
			: 'Take a new warehouse snapshot'}
		disabled={busy}
		onclick={() => void refresh()}
	>
		<span class:animate-spin={busy}><RefreshCwIcon /></span>
	</Button>
	{#if children}{@render children()}{/if}
</Topbar>

{#if app.status?.error && app.project}
	<div
		class="shrink-0 border-b px-[18px] py-2 font-mono text-[11px]"
		style:border-color="color-mix(in srgb, var(--sb-error) 35%, var(--border))"
		style:background="color-mix(in srgb, var(--sb-error) 7%, var(--background))"
	>
		<span class="font-semibold" style:color="var(--sb-error)">Definitions reload failed.</span>
		 Showing the last successful compilation. {app.status.error.message}
	</div>
{/if}

{#if app.status && !connected}
	<WarehouseUnavailableBanner
		status={app.status}
		{refreshing}
		onretry={() => void forceRefresh()}
	/>
{/if}
