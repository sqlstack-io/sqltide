<script lang="ts">
	// The Overview on DagNet's shared view: what needs attention, four figures and each pipeline's state. SQLTide's own
	// sections follow the pipelines: ingest by source, the warehouse, expected freshness and quality.
	import type { Snippet } from 'svelte';
	import Overview from '@sqlstack/dagnet-ui/overview.svelte';
	import type { AttentionRow, FolderRows } from '@sqlstack/dagnet-ui/overview';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import { base } from '$app/paths';
	import { getProject } from '$lib/api/main/project/get-project';
	import { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import OverviewMetrics from '$lib/overview-view/components/overview-metrics.svelte';
	import OverviewSections from '$lib/overview-view/components/overview-sections.svelte';
	import { attentionTone } from '$lib/overview-view/main/attention-tone';
	import { overviewAttention, type OverviewAlert } from '$lib/overview-view/main/overview-attention';
	import { pipelineStatusRows } from '$lib/overview-view/main/pipeline-status-rows';
	import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';

	const project: Project = getProject();
	const summary = $derived(projectHealthSummary(project));
	const issues = $derived<AttentionRow<OverviewAlert>[]>(overviewAttention(project, summary, planCommandHref({ flags: ['--changed', '--include-missing-upstream'] })));
	const folders = $derived<FolderRows>(pipelineStatusRows(project));
</script>

<AppTopbar title="Overview" />

<Overview
	error={null}
	partial={null}
	pending={false}
	to={(path: string) => `${base}${path}`}
	now={Date.parse(project.capturedAt)}
	name={project.name}
	loaded
	{issues}
	handled={[]}
	healthTone={attentionTone(issues)}
	latestText={`Snapshot ${formatTimestamp(project.capturedAt)}`}
	latestHref={null}
	canAck={() => false}
	ackHelp={() => ''}
	lapsedOf={() => null}
	acknowledgedLine={() => ''}
	acknowledging={null}
	acknowledgeError={null}
	onacknowledge={() => {}}
	metricColumns={4}
	{folders}
	timeline={null}
>
	{#snippet actions(item: OverviewAlert)}
		{#if item.planHref}<Button variant="outline" size="sm" href={item.planHref}>Plan changed + prerequisites</Button>{/if}
	{/snippet}
	{#snippet metrics()}
		<OverviewMetrics {project} {summary} />
	{/snippet}
	{#snippet afterFolders(panel: Snippet<[string, Snippet]>)}
		<OverviewSections {project} {summary} {panel} />
	{/snippet}
</Overview>
