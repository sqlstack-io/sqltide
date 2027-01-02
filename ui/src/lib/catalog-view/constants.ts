import EyeIcon from '@lucide/svelte/icons/eye';
import SigmaIcon from '@lucide/svelte/icons/sigma';
import TableIcon from '@lucide/svelte/icons/table-2';
import type { CatalogVocabulary, StatusChoice } from '@sqlstack/dagnet-ui/catalog/vocabulary';
import type { AnchorState } from '$lib/domain/types';
import { modelStatusLabel, modelStatusTone } from '$lib/status/constants';

/** The tabs over the catalog list, in the order they are drawn. */
export const CATALOG_KIND_TABS: readonly string[] = ['table', 'aggregate', 'view'];

export const CATALOG_KIND_LABEL: Record<string, string> = { table: 'Streaming tables', aggregate: 'Aggregates', view: 'Terminal views' };

/** The model states a reader can filter by. A model without a freshness policy has no state and shows a dash. */
export const CATALOG_STATUS_CHOICES: readonly StatusChoice[] = [
	{ value: 'fresh', label: modelStatusLabel.fresh, tone: modelStatusTone.fresh },
	{ value: 'lagging', label: modelStatusLabel.lagging, tone: modelStatusTone.lagging },
	{ value: 'stalled', label: modelStatusLabel.stalled, tone: modelStatusTone.stalled },
	{ value: 'drift', label: modelStatusLabel.drift, tone: modelStatusTone.drift }
];

/** Whether a replay can start at a model, as the Replay filter names each answer. */
export const CATALOG_REPLAY_LABEL: Record<AnchorState, string> = {
	eligible: 'Replay anchor',
	aggregate: 'Aggregate',
	mutable_ref: 'Mutable reference',
	never: 'Anchor never',
	lineage_loss: 'No lineage',
	view: 'View'
};

/** The icon of each kind of model in the list. */
export const CATALOG_ICONS: CatalogVocabulary['icons'] = { table: TableIcon, aggregate: SigmaIcon, view: EyeIcon, default: TableIcon };
