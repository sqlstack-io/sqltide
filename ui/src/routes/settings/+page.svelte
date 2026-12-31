<script lang="ts">
	import { base } from '$app/paths';
	import LockIcon from '@lucide/svelte/icons/lock';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import FactRow from '$lib/presentation/components/fact-row.svelte';
	import { CAN_EXECUTE_BUILD } from '$lib/api/constants';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { RUN_MODE_LABEL } from '$lib/domain/constants';
	import type { Project } from '$lib/domain/types';
	import { projectPipelineMode } from '$lib/pipeline-view/main/project-pipeline-mode';

	const project: Project = getProject();
	const app = getApp();
	const effectiveMode = projectPipelineMode(project);
</script>

<AppTopbar title="Settings" />

<div class="min-h-0 flex-1 overflow-y-auto">
	<!-- Durable config lives in version-controlled TOML. Same read-only stance as
	     `main` took on Providers: show it, explain where to change it, don't fake
	     an editor over GitOps. -->
	<div class="flex items-start gap-2.5 border-b border-border px-[18px] py-2.5">
		<LockIcon size={13} class="text-muted-foreground mt-[2px] shrink-0" />
		<p class="text-muted-foreground text-[12.5px]">
			Read-only · <code class="font-mono text-[11.5px]">sqltide_project.toml</code> and, if present,
			<code class="font-mono text-[11.5px]">sqltide_local.toml</code>
		</p>
	</div>

	<div class="grid grid-cols-1 gap-6 p-[18px] md:grid-cols-2">
		<div>
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Project
			</div>
			<FactRow label="Name" value={project.name} mono />
			<FactRow label="Default target" value={project.target} mono />
			<FactRow label="Database" value={project.database} mono />
			<FactRow label="Adapter" value={project.adapter} mono />
			{#if app.status?.toolVersion}
				<FactRow label="SQLTide version" value={app.status.toolVersion} mono />
			{/if}
		</div>

		<div>
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Mode
			</div>
			<FactRow label="Effective mode" value={effectiveMode === 'mixed' ? 'Mixed' : (RUN_MODE_LABEL[effectiveMode] ?? effectiveMode)} />
			{#if effectiveMode === 'mixed'}
				{#each project.pipelines as pipeline (pipeline.name)}
					<FactRow label={pipeline.name} value={RUN_MODE_LABEL[pipeline.mode] ?? pipeline.mode} />
				{/each}
			{/if}
		</div>

		<div>
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Connection
			</div>
			<FactRow label="Host" value={project.connection.host} mono />
			<FactRow label="Port" value={String(project.connection.port)} mono />
			<FactRow label="Username" value={project.connection.username} mono />
			<FactRow label="Secure" value={String(project.connection.secure)} mono />
			<FactRow
				label="Access"
				value={CAN_EXECUTE_BUILD ? 'read + write' : 'read-only'}
				tone={CAN_EXECUTE_BUILD ? 'warning' : 'success'}
			/>
		</div>

		<div>
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Naming
			</div>
			<FactRow label="table_prefix" value={project.naming.tablePrefix} mono />
			<FactRow label="view_prefix" value={project.naming.viewPrefix} mono />
		</div>

		<div>
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Defaults
			</div>
			<FactRow
				label="managed_source_ttl"
				value={project.defaults.managedSourceTtl ?? 'none'}
				mono
			/>
			<a href="{base}/sources" class="text-primary mt-2 inline-block font-mono text-[11px] hover:underline"
				>See Sources →</a
			>
		</div>

		<div>
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Variables
			</div>
			{#each Object.entries(project.vars) as [key, value] (key)}
				<FactRow label={key} value={String(value)} mono />
			{:else}
				<p class="text-[var(--sb-text-faint)] py-1 text-[12.5px]">None</p>
			{/each}
		</div>

		<div style:grid-column="1 / -1">
			<div
				class="text-muted-foreground pb-1.5 text-[12px] font-medium"
			>
				Macros
			</div>
			<table class="sb-list static w-full text-left">
				<thead>
					<tr class="text-muted-foreground text-[12px] font-medium">
						<th class="px-3 py-2 font-medium">Macro</th>
						<th class="px-3 py-2 font-medium">Signature</th>
						<th class="px-3 py-2 font-medium">File</th>
						<th class="px-3 py-2 font-medium">Description</th>
					</tr>
				</thead>
				<tbody>
					{#each project.macros as macro (macro.name)}
						<tr>
							<td class="code px-3 text-[12px]">{macro.name}</td>
							<td class="text-muted-foreground code px-3 text-[11px]">{macro.signature}</td>
							<td class="text-muted-foreground code px-3 text-[11px]">{macro.file}</td>
							<td class="text-muted-foreground px-3 text-[11.5px]">{macro.description ?? ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
</div>
