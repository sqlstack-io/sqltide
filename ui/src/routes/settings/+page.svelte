<script lang="ts">
	import { base } from '$app/paths';
	import LockIcon from '@lucide/svelte/icons/lock';
	import PermissionTable from '@sqlstack/dagnet-ui/permission-table.svelte';
	import KeyValues from '@sqlstack/ui-kit/key-values.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import PageBody from '@sqlstack/ui-kit/page-body.svelte';
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { can } from '$lib/auth/main/can';
	import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
	import { PERMISSION_GROUPS } from '$lib/auth/constants';
	import { permissionGroups } from '$lib/auth/main/permission-groups';
	import type { Permission } from '$lib/auth/types';
	import { RUN_MODE_LABEL } from '$lib/domain/constants';
	import type { Project } from '$lib/domain/types';
	import { projectPipelineMode } from '$lib/pipeline-view/main/project-pipeline-mode';

	const project: Project = getProject();
	const app = getApp();
	const effectiveMode = projectPipelineMode(project);

	const macroColumns: TableColumn[] = [
		{ id: 'macro', label: 'Macro', width: '20%', truncate: false },
		{ id: 'signature', label: 'Signature', width: '25%', truncate: false },
		{ id: 'file', label: 'File', width: '20%', truncate: false },
		{ id: 'description', label: 'Description', truncate: false }
	];
	const permissionLabel: Map<Permission, string> = new Map(
		PERMISSION_GROUPS.flatMap((group) => group.permissions.map((item): [Permission, string] => [item.permission, item.label]))
	);

	/** The pipelines a permission held on only some pipelines covers, or null when it holds everywhere or nowhere. */
	function pipelineShare(permission: Permission): number | null {
		if (can(permission) || !canAnyPipeline(permission)) return null;
		const held: number = project.pipelines.filter((pipeline) => can(permission, pipeline.name)).length;
		return held < project.pipelines.length ? held : null;
	}

	function allowed(permission: Permission): boolean {
		return can(permission) || canAnyPipeline(permission);
	}
</script>

<AppTopbar title="Settings" />

{#snippet host()}<span class="wrap">{project.connection.host}</span>{/snippet}
{#snippet sources()}<a href="{base}/sources" class="link">See Sources →</a>{/snippet}

<PageBody padding="20px 24px 0">
	<!-- Durable config lives in version-controlled TOML: show it, say where to change it, don't fake an editor over GitOps. -->
	<div class="read-only">
		<LockIcon size={13} />
		<PanelNote>
			Read-only · <code>sqltide_project.toml</code> and, if present, <code>sqltide_local.toml</code>
		</PanelNote>
	</div>

	<div class="columns">
		<div>
			<Panel title="Project">
				<KeyValues
					rows={[
						{ label: 'Name', value: project.name, mono: true },
						{ label: 'Default target', value: project.target, mono: true },
						{ label: 'Database', value: project.database, mono: true },
						{ label: 'Adapter', value: project.adapter, mono: true },
						...(app.status?.toolVersion ? [{ label: 'SQLTide version', value: app.status.toolVersion, mono: true }] : [])
					]}
				/>
			</Panel>

			<Panel title="Connection">
				<KeyValues
					rows={[
						{ label: 'Host', title: project.connection.host, mono: true, content: host },
						{ label: 'Port', value: String(project.connection.port), mono: true },
						{ label: 'Username', value: project.connection.username, mono: true },
						{ label: 'Secure', value: String(project.connection.secure), mono: true }
					]}
				/>
			</Panel>

			<Panel title="Naming">
				<KeyValues
					rows={[
						{ label: 'table_prefix', value: project.naming.tablePrefix, mono: true },
						{ label: 'view_prefix', value: project.naming.viewPrefix, mono: true }
					]}
				/>
			</Panel>

			<Panel title="Defaults">
				<KeyValues
					rows={[
						{ label: 'managed_source_ttl', value: project.defaults.managedSourceTtl ?? 'none', mono: true },
						{ label: 'Sources', content: sources }
					]}
				/>
			</Panel>

			<Panel title="Variables">
				{#if Object.keys(project.vars).length === 0}
					<PanelNote>None</PanelNote>
				{:else}
					<KeyValues rows={Object.entries(project.vars).map(([key, value]) => ({ label: key, value: String(value), mono: true }))} />
				{/if}
			</Panel>
		</div>

		<div>
			<Panel title="Access" help="What your roles allow.">
				<PermissionTable groups={permissionGroups()} can={allowed}>
					{#snippet name(permission)}
						{@const share = pipelineShare(permission)}
						{permissionLabel.get(permission)}{#if share !== null}<span class="share"> on {share} of {project.pipelines.length} pipelines</span>{/if}
					{/snippet}
				</PermissionTable>
			</Panel>

			<Panel title="Mode">
				<KeyValues
					rows={[
						{ label: 'Effective mode', value: effectiveMode === 'mixed' ? 'Mixed' : (RUN_MODE_LABEL[effectiveMode] ?? effectiveMode) },
						...(effectiveMode === 'mixed'
							? project.pipelines.map((pipeline) => ({ label: pipeline.name, value: RUN_MODE_LABEL[pipeline.mode] ?? pipeline.mode }))
							: [])
					]}
				/>
			</Panel>
		</div>
	</div>

	<Panel title="Macros">
		<DataTable columns={macroColumns} rows={project.macros} key={(macro) => macro.name} empty="No macros." label="Macros" embedded class="static framed">
			{#snippet row(macro)}
				<tr>
					<td class="code">{macro.name}</td>
					<td class="code muted">{macro.signature}</td>
					<td class="code muted">{macro.file}</td>
					<td class="muted">{macro.description ?? ''}</td>
				</tr>
			{/snippet}
		</DataTable>
	</Panel>
</PageBody>

<style>
	.read-only {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 20px;
		color: var(--muted-foreground);
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 0 40px;
		max-width: 1280px;
	}
	/* Below 1024px the sidebar leaves too little room for two columns: Access and Mode follow the project's facts. */
	@media (max-width: 1023px) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	/* A host name can be long: it wraps rather than ending in an ellipsis. */
	.wrap {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.link {
		color: var(--primary);
	}
	.link:hover {
		text-decoration: underline;
	}
	.share {
		color: var(--muted-foreground);
	}
</style>
