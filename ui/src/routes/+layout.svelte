<script lang="ts">
	import './layout.css';
	import { afterNavigate, goto } from '$app/navigation';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { getAuth } from '$lib/auth/main/get-auth';
	import AppNav from '@sqlstack/dagnet-ui/shell/app-nav.svelte';
	import { navDrawer } from '@sqlstack/dagnet-ui/shell/nav-drawer.svelte';
	import AppSidebar from '$lib/presentation/components/app-sidebar.svelte';
	import AppVersionNotice from '$lib/presentation/components/app-version-notice.svelte';
	import CompileErrorScreen from '$lib/presentation/components/compile-error-screen.svelte';
	import DemoBanner from '$lib/demo/components/demo-banner.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { initializeBootstrap } from '$lib/api/main/project/initialize-bootstrap';
	import { startSelection } from '$lib/selection/main/start-selection';

	let { children } = $props();
	const app = getApp();
	const auth = getAuth();
	startSelection();

	$effect(() => {
		if (auth.phase === 'unauthenticated' && page.route.id !== '/login') {
			void goto(`${base}/login`);
		} else if (auth.phase === 'authenticated' && page.route.id === '/login') {
			void goto(`${base}/`);
		}
	});

	afterNavigate(() => (navDrawer.open = false));

	onMount(async () => {
		await initializeBootstrap();
	});
</script>

<svelte:head>
	{#if app.phase !== 'ready'}
		<title>SQLTide</title>
	{/if}
</svelte:head>

{#if auth.phase === 'unauthenticated' && page.route.id !== '/login'}
	<div class="text-muted-foreground grid h-screen place-items-center font-mono text-[13px]">
		redirecting to sign in…
	</div>
{:else if page.route.id === '/login'}
	{@render children()}
{:else if auth.phase === 'error'}
	<div class="grid h-screen place-items-center p-6 text-center">
		<div>
			<div class="font-display text-[17px] font-semibold">Authentication unavailable</div>
			<div class="text-muted-foreground mt-2 max-w-lg font-mono text-[11px]">{auth.error}</div>
		</div>
	</div>
{:else if auth.phase === 'loading'}
	<div class="text-muted-foreground grid h-screen place-items-center font-mono text-[13px]">authenticating…</div>
{:else if app.phase === 'ready'}
	<div class="flex h-screen flex-col overflow-hidden">
		{#if import.meta.env.VITE_SQLTIDE_DEMO === '1'}
			<DemoBanner />
		{/if}
		<div class="flex min-h-0 flex-1 overflow-hidden">
			<AppNav>
				{#snippet sidebar()}<AppSidebar />{/snippet}
			</AppNav>
			<div class="flex min-w-0 flex-1 flex-col">
				{@render children()}
			</div>
		</div>
	</div>
{:else if app.phase === 'loading'}
	<div class="text-muted-foreground grid h-screen place-items-center font-mono text-[13px]">
		loading project…
	</div>
{:else if app.phase === 'compile_failing'}
	<CompileErrorScreen />
{:else if app.phase === 'unreachable'}
	<div class="text-muted-foreground grid h-screen place-items-center font-mono text-[13px]">
		<div class="flex flex-col items-center gap-2">
			<div>sqt dev is not reachable</div>
			<div class="text-[var(--sb-text-faint)] text-[11px]">{app.fetchError}</div>
		</div>
	</div>
{/if}

<AppVersionNotice />
