<script lang="ts">
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import UsersIcon from '@lucide/svelte/icons/users';
	import Sidebar, { type NavigationItem } from '@sqlstack/dagnet-ui/sidebar.svelte';
	import ProductMark from '@sqlstack/dagnet-ui/shell/product-mark.svelte';
	import AccountLine from '@sqlstack/dagnet-ui/shell/account-line.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getAuth } from '$lib/auth/main/get-auth';
	import { logout } from '$lib/auth/main/logout';
	import { SIDEBAR_NAV_GROUPS } from '$lib/presentation/constants';

	type Counts = { staged: number };

	const app = getApp();
	const auth = getAuth();

	// Users lives at /admin/users but belongs with Settings, as People does in SQLBuild. The
	// sidebar shows Settings' own nav on /settings paths, so Users is listed and matched there.
	const USERS_PATH = '/admin/users';
	const USERS_NAV_PATH = '/settings/users';

	const groups = $derived([
		...SIDEBAR_NAV_GROUPS.map((group) => ({
			section: group.section,
			items: group.items.map(
				(item): NavigationItem<Counts> =>
					item.href === '/deployments'
						? { ...item, badge: { value: (counts) => counts.staged, tone: 'warning' } }
						: item
			)
		})),
		...(auth.roles.includes('admin')
			? [{ section: null, settings: true, items: [{ label: 'Users', href: USERS_NAV_PATH, icon: UsersIcon }] }]
			: [])
	]);

	const path = $derived.by(() => {
		const current: string = page.url.pathname.slice(base.length) || '/';
		return current.startsWith(USERS_PATH) ? USERS_NAV_PATH + current.slice(USERS_PATH.length) : current;
	});

	const counts: Counts = $derived({
		staged: app.deployments.filter((deployment) => deployment.state === 'staged').length
	});

	function to(href: string): string {
		return base + (href === USERS_NAV_PATH ? USERS_PATH : href);
	}

	const signOut = $derived(
		auth.config?.mode === 'password'
			? {
					end: () =>
						void logout().then(() => window.location.assign(`${base}/login`))
				}
			: auth.config?.proxyLogoutUrl
				? { href: auth.config.proxyLogoutUrl }
				: null
	);
</script>

<Sidebar
	{groups}
	{path}
	{to}
	{counts}
	blocked={false}
	problemsTone=""
	showGeneral={true}
	showStatus={true}
>
	{#snippet header()}
		<ProductMark
			product="SQLTide"
			logo={{ light: `${base}/logo-on-light.png`, dark: `${base}/logo-on-dark.png` }}
			version={app.status?.toolVersion
				? { text: `v${app.status.toolVersion}`, title: `SQLTide ${app.status.toolVersion}` }
				: null}
		/>
	{/snippet}
	{#snippet account()}
		{#if auth.user}
			<!-- No role: Dagnet's account line drops the space before it ("Kevin· admin"). -->
			<AccountLine name={auth.user.displayName || auth.user.username} {signOut} />
		{/if}
	{/snippet}
</Sidebar>
