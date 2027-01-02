import EyeIcon from '@lucide/svelte/icons/eye';
import SigmaIcon from '@lucide/svelte/icons/sigma';
import TableIcon from '@lucide/svelte/icons/table-2';
import type { CatalogVocabulary, StatusChoice } from '@sqlstack/dagnet-ui/catalog/vocabulary';
import type { AnchorState, ModelStatus } from '$lib/domain/types';
import { modelStatusLabel, modelStatusTone } from '$lib/status/constants';

/** The tabs over the catalog list, in the order they are drawn. */
export const CATALOG_KIND_TABS: readonly string[] = ['table', 'aggregate', 'view'];

export const CATALOG_KIND_LABEL: Record<string, string> = { table: 'Streaming tables', aggregate: 'Aggregates', view: 'Terminal views' };

/** The model states a reader can filter by. A model without a freshness policy has no state and shows a dash. */
const LISTED_STATUSES: readonly ModelStatus[] = ['fresh', 'lagging', 'stalled', 'drift'];

export const CATALOG_STATUS_CHOICES: readonly StatusChoice[] = LISTED_STATUSES.map((status: ModelStatus) => ({ value: status, label: modelStatusLabel[status], tone: modelStatusTone[status] }));

/** Whether a replay can start at a model, as the Replay filter names each answer. */
export const CATALOG_REPLAY_LABEL: Record<AnchorState, string> = {
	eligible: 'Replay anchor',
	aggregate: 'Aggregate',
	mutable_ref: 'Mutable reference',
	never: 'Anchor never',
	lineage_loss: 'No lineage',
	view: 'View'
};

/** SQLTide's words for its models, apart from their states, which a page reads from the project it shows. */
export const CATALOG_WORDS: Omit<CatalogVocabulary, 'statuses'> = {
	icons: { table: TableIcon, aggregate: SigmaIcon, view: EyeIcon, default: TableIcon },
	kindOrder: CATALOG_KIND_TABS,
	kindPlural: (kind: string) => CATALOG_KIND_LABEL[kind] ?? kind,
	pathSelects: () => false,
	dirOfFolder: (folder: string) => folder,
	selectorOf: (key: string) => `model:${key}`
};
