<script lang="ts">
	// Every model of the project, drawn by DagNet's shared catalog list: selection bar, kind tabs, states and search.
	import { goto } from '$app/navigation';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import PlayIcon from '@lucide/svelte/icons/play';
	import CatalogList from '@sqlstack/dagnet-ui/catalog/catalog-list.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import ChoiceFilter from '@sqlstack/ui-kit/list/choice-filter.svelte';
	import type { Resource } from '@sqlstack/ui-kit/list/resource';
	import { getProject } from '$lib/api/main/project/get-project';
	import { canAnyPipeline } from '$lib/auth/main/can-any-pipeline';
	import { CATALOG_REPLAY_LABEL, CATALOG_STATUS_CHOICES } from '$lib/catalog-view/constants';
	import { catalogListHost } from '$lib/catalog-view/main/catalog-list-host';
	import { catalogListNodes, type CatalogListNode } from '$lib/catalog-view/main/catalog-list-nodes';
	import { catalogPlanLink } from '$lib/catalog-view/main/catalog-plan-link';
	import type { AnchorState, Project } from '$lib/domain/types';
	import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';

	const project: Project = getProject();
	const nodes = $derived<CatalogListNode[]>(catalogListNodes(project));
	// The shared list reads its nodes through a resource; the project is already in the page, so it never loads.
	const catalog: Resource<CatalogListNode[]> = {
		get data(): CatalogListNode[] {
			return nodes;
		},
		error: null,
		loading: false,
		refresh: (): void => {}
	};
	const statusByModel = $derived<Map<string, string>>(new Map(project.models.map((model) => [model.name, model.status])));
	const canBuild = $derived<boolean>(canAnyPipeline('build.direct.run') || canAnyPipeline('deployment.create'));

	// SQLTide's own filter beside Status: whether a replay can start at a model.
	let replay = $state<AnchorState[]>([]);
	const replayOptions = $derived<{ value: AnchorState; label: string; count: number }[]>(
		(Object.keys(CATALOG_REPLAY_LABEL) as AnchorState[])
			.map((anchor: AnchorState) => ({ value: anchor, label: CATALOG_REPLAY_LABEL[anchor], count: nodes.filter((node) => node.anchor === anchor).length }))
			.filter((option) => option.count > 0)
	);

	const host = catalogListHost({
		url: page.url,
		replaceUrl: (url: URL) => goto(url, { replaceState: true, noScroll: true, keepFocus: true }),
		to: (path: string) => `${base}${path}`,
		openRow: (event: MouseEvent, path: string): void => {
			if ((event.target as HTMLElement).closest('a, button')) return;
			void goto(`${base}${path}`);
		},
		capturedAt: () => project.capturedAt,
		catalog,
		statusOf: (name: string) => {
			const status: string | undefined = statusByModel.get(name);
			return status !== undefined && CATALOG_STATUS_CHOICES.some((choice) => choice.value === status) ? status : null;
		},
		readOnly: import.meta.env.VITE_SQLTIDE_DEMO === '1',
		filter: { keep: (node: CatalogListNode) => replay.length === 0 || replay.includes(node.anchor), control: replayFilter }
	});
</script>

{#snippet replayFilter()}
	<ChoiceFilter multiple label="Replay" bind:values={replay} options={replayOptions} />
{/snippet}

<CatalogList {host}>
	{#snippet topbar({ selection, shown, narrowed })}
		<AppTopbar title="Catalog">
			{#if canBuild}
				<!-- The plan for the models listed, as SQLBuild's Execute; with nothing narrowed, for the selection or the whole project. -->
				{@const link = catalogPlanLink(selection, shown, narrowed)}
				<Button variant="default" disabled={link === null} href={link ? planCommandHref(link) : '#'}>
					<PlayIcon class="size-3.5 fill-current stroke-none" />Execute{narrowed ? ` ${shown.length}` : ''}
				</Button>
			{/if}
		</AppTopbar>
	{/snippet}
</CatalogList>
