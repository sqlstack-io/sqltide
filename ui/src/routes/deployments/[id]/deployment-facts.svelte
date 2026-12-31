<script lang="ts">
	import FactRow from '$lib/presentation/components/fact-row.svelte';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatInteger } from '$lib/formatting/main/format-integer';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import type { DeploymentDetail } from '$lib/domain/types';

	// The facts beside the deployment's graph: its size and dates, then what promoting it adds or changes.
	type Props = {
		detail: DeploymentDetail;
		newModelCount: number;
		isInitialPublish: boolean;
		totalStagedRows: number;
		totalLiveRows: number;
		rowDelta: number;
		additionCount: number;
	};

	let { detail, newModelCount, isInitialPublish, totalStagedRows, totalLiveRows, rowDelta, additionCount }: Props =
		$props();
</script>

	<div class="rounded-[4px] border border-border">
		<div
			class="text-muted-foreground border-b border-border px-3 py-2 text-[12px] font-medium"
		>
			Deployment
		</div>
		<div class="px-3 py-1.5">
			<FactRow label="Models" value={formatInteger(detail.modelCount)} mono />
			<FactRow label="Relations" value={formatInteger(detail.relationCount)} mono />
			<FactRow label="New models" value={formatInteger(newModelCount)} mono />
			<FactRow label="Storage" value={formatBytes(detail.bytes)} mono />
			<FactRow label="Created" value={formatTimestamp(detail.createdAt)} mono />
			<FactRow
				label="Published"
				value={detail.publishedAt
					? formatTimestamp(detail.publishedAt)
					: isInitialPublish
						? 'Not published'
						: 'Not promoted'}
				mono
			/>
		</div>
	</div>

	{#if isInitialPublish}
		<div class="rounded-[4px] border border-border">
			<div
				class="text-muted-foreground border-b border-border px-3 py-2 text-[12px] font-medium"
			>
				Initial publish
			</div>
			<div class="px-3 py-1.5">
				<FactRow label="Models to publish" value={formatInteger(detail.modelCount)} mono />
				<FactRow label="Staged rows" value={formatCompact(totalStagedRows)} mono />
				<FactRow label="Bindings added" value={formatInteger(additionCount)} mono />
			</div>
		</div>
	{:else}
		<div class="rounded-[4px] border border-border">
			<div
				class="text-muted-foreground border-b border-border px-3 py-2 text-[12px] font-medium"
			>
				Rows versus live
			</div>
			<div class="px-3 py-1.5">
				<FactRow label="Staged rows" value={formatCompact(totalStagedRows)} mono />
				<FactRow label="Matching live rows" value={formatCompact(totalLiveRows)} mono />
				<FactRow
					label="Delta"
					value={`${rowDelta >= 0 ? '+' : ''}${formatInteger(rowDelta)}`}
					mono
				/>
			</div>
		</div>
	{/if}
