<script lang="ts">
	import Login from '@sqlstack/dagnet-ui/login.svelte';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import { ApiError } from '$lib/api/errors';
	import { initializeApp } from '$lib/api/main/project/initialize-app';
	import { login } from '$lib/auth/main/login';

	async function loginWithPassword(
		username: string,
		password: string
	): Promise<'ok' | 'rejected' | 'throttled' | 'unavailable'> {
		try {
			await login(username, password);
			return 'ok';
		} catch (error) {
			if (error instanceof ApiError && (error.status === 400 || error.status === 401)) return 'rejected';
			if (error instanceof ApiError && error.status === 429) return 'throttled';
			return 'unavailable';
		}
	}

	async function openApp(): Promise<void> {
		await initializeApp();
		await goto(`${base}/`);
	}
</script>

<Login
	brand={{ name: 'SQLTide', logos: { light: `${base}/logo-on-light.png`, dark: `${base}/logo-on-dark.png` } }}
	keysOnly={() => Promise.resolve(false)}
	{loginWithPassword}
	onSignedIn={() => void openApp()}
/>
