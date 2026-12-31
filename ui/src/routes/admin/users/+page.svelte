<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import UserIcon from '@lucide/svelte/icons/user';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import XIcon from '@lucide/svelte/icons/x';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import { getAuth } from '$lib/auth/main/get-auth';
	import { sourceLabel } from './_helpers/source-label';
	import { createUsersAdminState } from './_state/users-admin.state.svelte';
	import type { AdminUser } from './types';

	const MIN_PASSWORD = 12;

	const users = createUsersAdminState();
	const auth = getAuth();
	const isAdmin = $derived(auth.roles.includes('admin'));
	const projectName = $derived(auth.capabilities?.project ?? '');
	const policyRoleNames = $derived((users.state.policy?.roles ?? []).map((role) => role.name));
	const selectedUser = $derived(
		users.state.users.find((user) => user.id === users.state.selectedUserId) ?? null
	);

	let query = $state('');
	const shown = $derived.by(() => {
		const q: string = query.trim().toLowerCase();
		if (!q) return users.state.users;
		return users.state.users.filter((user) =>
			[user.username, user.displayName ?? '', user.email ?? '', ...user.roles].some((text) =>
				text.toLowerCase().includes(q)
			)
		);
	});

	let adding = $state(false);
	let grantRole = $state('');
	let grantTarget = $state('');
	let resetUser = $state<AdminUser | null>(null);
	let resetPassword = $state('');
	let resetConfirmation = $state('');
	let resetError = $state<string | null>(null);
	let resetting = $state(false);

	// Only admins read accounts; anyone else sees why the page is empty instead of a refused request.
	let loaded = false;
	$effect(() => {
		if (isAdmin && !loaded) {
			loaded = true;
			if (auth.config?.mode === 'password') users.state.form.authenticationSource = 'password';
			void users.load();
		}
	});

	function displayName(user: AdminUser): string {
		return user.displayName ?? user.username;
	}

	function pick(user: AdminUser): void {
		adding = false;
		grantRole = '';
		grantTarget = '';
		void users.selectUser(user.id, projectName);
	}

	/** A click on the open person's row closes their panel. */
	function toggle(user: AdminUser): void {
		if (users.state.selectedUserId === user.id && !adding) closePanel();
		else pick(user);
	}

	function closePanel(): void {
		adding = false;
		users.state.selectedUserId = null;
		users.state.error = null;
	}

	function startAdding(): void {
		users.state.selectedUserId = null;
		users.state.error = null;
		adding = true;
	}

	async function submitGrant(): Promise<void> {
		if (!grantRole) return;
		await users.grantProjectRole(projectName, grantRole, grantTarget.trim() || null);
		grantRole = '';
		grantTarget = '';
	}

	async function submitCreate(): Promise<void> {
		// The server lowercases names, so pick the account that is new rather than matching the typed name.
		const before: Set<string> = new Set(users.state.users.map((user) => user.id));
		await users.create();
		if (users.state.error !== null) return;
		const created: AdminUser | undefined = users.state.users.find((user) => !before.has(user.id));
		if (created) pick(created);
		else adding = false;
	}

	function openPasswordReset(user: AdminUser): void {
		resetUser = user;
		resetPassword = '';
		resetConfirmation = '';
		resetError = null;
	}

	function closePasswordReset(): void {
		if (!resetting) resetUser = null;
	}

	async function submitPasswordReset(): Promise<void> {
		if (!resetUser) return;
		if (resetPassword.length < MIN_PASSWORD) {
			resetError = `Password must be at least ${MIN_PASSWORD} characters.`;
			return;
		}
		if (resetPassword !== resetConfirmation) {
			resetError = 'Passwords do not match.';
			return;
		}

		resetting = true;
		resetError = null;
		const succeeded: boolean = await users.resetPassword(resetUser, resetPassword);
		resetting = false;
		if (succeeded) resetUser = null;
		else resetError = users.state.error;
	}

	/** Escape closes the panel, but not while the password dialog is open. */
	function escape(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || event.defaultPrevented || resetUser) return;
		if (adding || selectedUser) closePanel();
	}

	const columns: TableColumn[] = [
		{ id: 'person', label: 'Person', minWidth: 220 },
		{ id: 'role', label: 'System role', width: '26%' },
		{ id: 'status', label: 'Status', width: '110px' }
	];
</script>

<svelte:window onkeydown={escape} />

{#snippet status(user: AdminUser)}
	<StatusLabel
		tone={user.active ? 'var(--sb-success)' : 'var(--sb-text-faint)'}
		label={user.active ? 'Active' : 'Disabled'}
		muted={!user.active}
	/>
{/snippet}

<AppTopbar title="People" onrefresh={isAdmin ? () => users.load() : undefined} />

{#if !isAdmin}
	<div class="grid min-h-0 flex-1 place-items-center p-8" data-testid="people-no-access">
		<div class="max-w-md text-center">
			<div
				class="text-muted-foreground mx-auto mb-3 grid h-9 w-9 place-items-center rounded-md border border-border"
			>
				<LockIcon size={16} />
			</div>
			<h2 class="text-[14px] font-semibold">You don't have access to people</h2>
			<p class="text-muted-foreground mt-1.5 text-[13px]">
				Ask an administrator for the <code class="font-mono text-[12px]">admin</code> role.
			</p>
		</div>
	</div>
{:else}
	<ListToolbar
		loading={users.state.loading}
		bind:query
		placeholder="Search people and roles"
		total="{shown.length} of {users.state.users.length} people"
	>
		{#snippet actions()}
			<Button variant="outline" size="bar" onclick={startAdding} data-testid="add-person">
				<UserPlusIcon size={14} /> Add person
			</Button>
		{/snippet}
	</ListToolbar>
	{#if users.state.error && !adding && !selectedUser}
		<p class="error-line" role="alert">{users.state.error}</p>
	{/if}
	<div class="body">
		<div class="list sb-scroll">
			<DataTable
				{columns}
				rows={shown}
				key={(user) => user.id}
				loading={users.state.loading}
				empty={users.state.users.length ? 'No one matches this search.' : 'No accounts yet.'}
				label="People"
			>
				{#snippet row(user)}
					<tr
						class:sb-row-off={!user.active}
						class:picked={user.id === users.state.selectedUserId}
						onclick={(event) => {
							if ((event.target as Element).closest('button, a, input, select')) return;
							toggle(user);
						}}
					>
						<td data-testid={`user-row-source-${user.username}`}>
							<div class="cell-name">
								<UserIcon size={15} strokeWidth={1.75} />
								<div class="min-w-0">
									<Button
										variant="link"
										size="inline"
										aria-pressed={user.id === users.state.selectedUserId}
										onclick={() => toggle(user)}>{displayName(user)}</Button
									>
									<div class="cell-desc"><code>{user.username}</code> · {sourceLabel(user)}</div>
								</div>
							</div>
						</td>
						<td>
							{#if user.roles.length}<code>{user.roles.join(', ')}</code>{:else}<span
									class="text-[var(--sb-text-faint)]">—</span
								>{/if}
						</td>
						<td>
							{@render status(user)}
							{#if user.username === auth.user?.username}<div class="cell-desc">you</div>{/if}
						</td>
					</tr>
				{/snippet}
			</DataTable>

			<section class="roles" aria-label="Compiled roles">
				<div class="flex items-baseline gap-2 pb-2">
					<h3>Compiled roles</h3>
					<span class="text-muted-foreground text-[12px]">from access.yml, read-only</span>
				</div>
				{#if users.state.policy === null || !users.state.policy.present}
					<p class="text-muted-foreground text-[12.5px]" title="No access.yml policy is compiled">
						Only admins can operate
					</p>
				{:else}
					<div
						class="grid gap-x-8 gap-y-3"
						style:grid-template-columns="repeat(auto-fill, minmax(min(320px, 100%), 1fr))"
					>
						{#each users.state.policy.roles as role (role.name)}
							<div>
								<code class="text-[12px]">{role.name}</code>
								{#if role.description}
									<span class="text-muted-foreground pl-2 text-[12px]">{role.description}</span>
								{/if}
								{#each role.grants as grant, grantIndex (grantIndex)}
									<div class="flex items-baseline gap-3 py-[3px] text-[12px]">
										<code class="text-muted-foreground w-40 shrink-0 truncate">
											{grant.scope ?? grant.pipelines.join(', ')}
										</code>
										<code class="min-w-0 flex-1">{grant.permissions.join(', ')}</code>
									</div>
								{/each}
							</div>
						{/each}
					</div>
				{/if}
			</section>
		</div>

		{#if adding}
			<aside class="panel sb-scroll" aria-label="Add person" data-testid="add-person-panel">
				<header>
					<div class="title">Add person</div>
					<Button variant="ghost" size="icon-sm" aria-label="Close" onclick={closePanel}><XIcon size={15} /></Button>
				</header>
				<form
					onsubmit={(event) => {
						event.preventDefault();
						void submitCreate();
					}}
				>
					<label>
						Sign-in name
						<input name="username" autocomplete="off" required bind:value={users.state.form.username} />
					</label>
					<label>
						Display name
						<input name="displayName" autocomplete="off" bind:value={users.state.form.displayName} />
					</label>
					<label>
						Email
						<input name="email" type="email" autocomplete="off" bind:value={users.state.form.email} />
					</label>
					<label>
						Signs in with
						<select bind:value={users.state.form.authenticationSource}>
							<option value="password">Password</option>
							<option value="trusted_proxy">Trusted proxy</option>
						</select>
					</label>
					{#if users.state.form.authenticationSource === 'password'}
						<label>
							First password
							<input
								name="password"
								type="password"
								autocomplete="new-password"
								minlength={MIN_PASSWORD}
								required
								bind:value={users.state.form.password}
							/>
							<span class="hint">At least {MIN_PASSWORD} characters.</span>
						</label>
					{/if}
					<p class="hint">New accounts start as viewers.</p>
					{#if users.state.error}<p class="err" role="alert">{users.state.error}</p>{/if}
					<div class="flex gap-2">
						<Button type="submit" size="sm" disabled={users.state.saving}
							>{users.state.saving ? 'Adding…' : 'Add person'}</Button
						>
						<Button type="button" size="sm" variant="ghost" onclick={closePanel}>Cancel</Button>
					</div>
				</form>
			</aside>
		{:else if selectedUser}
			<aside class="panel sb-scroll" aria-label={displayName(selectedUser)} data-testid="person-panel">
				<header>
					<div class="min-w-0 flex-1">
						<div class="title">{displayName(selectedUser)}</div>
						<div class="muted"><code>{selectedUser.username}</code> · {sourceLabel(selectedUser)}</div>
					</div>
					<Button variant="ghost" size="icon-sm" aria-label="Close" onclick={closePanel}><XIcon size={15} /></Button>
				</header>
				<div class="flex items-center gap-3">
					{@render status(selectedUser)}
					{#if selectedUser.email}<span class="muted truncate">{selectedUser.email}</span>{/if}
					{#if selectedUser.username === auth.user?.username}<span class="muted ml-auto">You</span>{/if}
				</div>
				<div class="flex flex-wrap gap-1.5">
					<Button size="sm" onclick={() => void users.toggleActive(selectedUser)}>
						{selectedUser.active ? 'Disable' : 'Enable'}
					</Button>
					{#if selectedUser.authenticationSources.includes('password')}
						<Button size="sm" onclick={() => openPasswordReset(selectedUser)}>Reset password</Button>
					{/if}
				</div>
				{#if users.state.error}<p class="err" role="alert">{users.state.error}</p>{/if}

				<section>
					<h3>System role</h3>
					<div class="flex items-center gap-3">
						<code class="flex-1">{selectedUser.roles.join(', ') || '—'}</code>
						<Button size="sm" onclick={() => void users.toggleAdmin(selectedUser)}>
							{selectedUser.roles.includes('admin') ? 'Remove admin' : 'Make admin'}
						</Button>
					</div>
				</section>

				<section>
					<h3>Project roles <span class="project">{projectName}</span></h3>
					{#if users.state.assignments.length === 0}
						<p class="muted">No project roles assigned to {selectedUser.username}.</p>
					{:else}
						<table class="assignments">
							<tbody>
								{#each users.state.assignments as assignment (assignment.assignmentId)}
									<tr>
										<td><code>{assignment.role}</code></td>
										<td class="muted">{assignment.targetName ?? 'All targets'}</td>
										<td>
											{#if policyRoleNames.includes(assignment.role)}
												<StatusLabel tone="var(--sb-success)" label="Active" />
											{:else}
												<span title="This role no longer exists in access.yml and does not authorize anything">
													<StatusLabel tone="var(--sb-warning)" label="Stale" />
												</span>
											{/if}
										</td>
										<td class="text-right">
											<Button
												size="sm"
												variant="ghost"
												onclick={() => void users.revokeAssignment(assignment.assignmentId, projectName)}
												>Revoke</Button
											>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					{/if}
					<form
						class="grant"
						onsubmit={(event) => {
							event.preventDefault();
							void submitGrant();
						}}
					>
						<select aria-label="Project role name" bind:value={grantRole} required>
							<option value="">Role…</option>
							{#each policyRoleNames as roleName (roleName)}
								<option value={roleName}>{roleName}</option>
							{/each}
						</select>
						<div class="flex gap-1.5">
							<input
								class="min-w-0 flex-1"
								aria-label="Assignment target"
								bind:value={grantTarget}
								placeholder="All targets"
								title="Leave empty to authorize every target"
							/>
							<Button type="submit" size="sm" disabled={!grantRole}>Assign role</Button>
						</div>
					</form>
				</section>
			</aside>
		{/if}
	</div>
{/if}

{#if resetUser}
	<dialog
		open
		class="fixed inset-0 z-50 h-full w-full max-w-none place-items-center bg-black/55 p-4 open:grid"
		aria-labelledby="reset-password-title"
	>
		<section class="bg-background text-foreground w-full max-w-md rounded-[4px] border border-border shadow-[var(--sb-elev)]">
			<div class="border-b border-border px-4 py-3">
				<h2 id="reset-password-title" class="text-[13px] font-medium">
					Reset {resetUser.username}'s password
				</h2>
			</div>
			<form
				class="dialog-form"
				onsubmit={(event) => {
					event.preventDefault();
					void submitPasswordReset();
				}}
			>
				<label>
					New password
					<input
						type="password"
						minlength={MIN_PASSWORD}
						autocomplete="new-password"
						bind:value={resetPassword}
						required
					/>
				</label>
				<label>
					Confirm password
					<input
						type="password"
						minlength={MIN_PASSWORD}
						autocomplete="new-password"
						bind:value={resetConfirmation}
						required
					/>
				</label>
				{#if resetError}<p class="err" role="alert">{resetError}</p>{/if}
				<div class="flex justify-end gap-2 pt-1">
					<Button type="button" size="sm" variant="ghost" onclick={closePasswordReset} disabled={resetting}
						>Cancel</Button
					>
					<Button type="submit" size="sm" disabled={resetting}
						>{resetting ? 'Resetting…' : 'Reset password'}</Button
					>
				</div>
			</form>
		</section>
	</dialog>
{/if}

<style>
	code {
		font-family: var(--font-mono);
		font-size: 12px;
	}
	.body {
		display: flex;
		min-height: 0;
		flex: 1;
	}
	.list {
		min-width: 0;
		flex: 1;
		overflow-y: auto;
	}
	.cell-name {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--muted-foreground);
	}
	.cell-name :global(.min-w-0) {
		color: var(--foreground);
	}
	.cell-desc {
		color: var(--muted-foreground);
		font-size: 12px;
	}
	tr.picked {
		background: var(--sb-row-selected, color-mix(in srgb, var(--primary) 8%, transparent));
	}
	.roles {
		padding: 16px 20px 24px;
		border-top: 1px solid var(--border);
	}
	h3 {
		margin: 0 0 8px;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		color: var(--muted-foreground);
	}
	.roles h3 {
		margin: 0;
	}
	.project {
		padding-left: 6px;
		font-family: var(--font-mono);
		font-weight: 400;
		text-transform: none;
		letter-spacing: 0;
	}
	.panel {
		display: flex;
		width: 400px;
		min-height: 0;
		flex-shrink: 0;
		flex-direction: column;
		gap: 16px;
		overflow-y: auto;
		padding: 14px 18px 24px;
		border-left: 1px solid var(--border);
		background: var(--card);
	}
	.panel header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 8px;
	}
	.title {
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 600;
	}
	.muted {
		color: var(--muted-foreground);
		font-size: 12.5px;
	}
	.assignments {
		width: 100%;
		margin-bottom: 8px;
		font-size: 12.5px;
	}
	.assignments td {
		padding: 6px 8px 6px 0;
		border-bottom: 1px solid var(--border);
	}
	form,
	.dialog-form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.dialog-form {
		padding: 16px;
	}
	.grant {
		gap: 8px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 12.5px;
	}
	input,
	select {
		height: 30px;
		padding: 0 10px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: transparent;
		color: var(--foreground);
		font-size: 13px;
	}
	select option {
		background: var(--background);
	}
	.hint {
		margin: 0;
		color: var(--muted-foreground);
		font-size: 12px;
	}
	.err {
		margin: 0;
		color: var(--sb-error);
		font-size: 12.5px;
	}
	.error-line {
		margin: 0;
		padding: 8px 20px;
		border-bottom: 1px solid var(--border);
		color: var(--sb-error);
		font-size: 12.5px;
	}
	/* On a phone the panel takes the list's place, so it is not squeezed beside it. */
	@media (max-width: 767px) {
		.body:has(.panel) .list {
			display: none;
		}
		.panel {
			width: 100%;
			border-left: 0;
		}
	}
</style>
