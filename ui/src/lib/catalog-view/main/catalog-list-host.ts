// What DagNet's shared catalog list reads of SQLTide's Catalog page.

import type { CatalogListHost } from '@sqlstack/dagnet-ui/catalog/list-host';
import type { Resource } from '@sqlstack/ui-kit/list/resource';
import { CATALOG_ICONS, CATALOG_KIND_LABEL, CATALOG_KIND_TABS, CATALOG_STATUS_CHOICES } from '$lib/catalog-view/constants';
import type { CatalogListNode } from '$lib/catalog-view/main/catalog-list-nodes';
import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
import { parseUtc } from '$lib/formatting/main/parse-utc';

type CatalogPage = {
	url: URL;
	replaceUrl(url: URL): Promise<void>;
	to(path: string): string;
	openRow(event: MouseEvent, path: string): void;
	/** The moment the page's snapshot was taken, as the warehouse writes it; "ago" is counted from it. */
	capturedAt(): string;
	catalog: Resource<CatalogListNode[]>;
	/** A model's state, as `fresh` or `drift`; null when it has none. */
	statusOf(name: string): string | null;
	readOnly: boolean;
	filter: NonNullable<CatalogListHost<CatalogListNode>['filter']>;
};

export function catalogListHost(page: CatalogPage): CatalogListHost<CatalogListNode> {
	return {
		url: page.url,
		replaceUrl: page.replaceUrl,
		to: page.to,
		openRow: page.openRow,
		get now(): number {
			return parseUtc(page.capturedAt()).getTime();
		},
		catalog: page.catalog,
		// SQLTide's words for its models: a folder is a pipeline, which no `path:` selector names.
		vocabulary: {
			statuses: { choices: CATALOG_STATUS_CHOICES, of: page.statusOf },
			icons: CATALOG_ICONS,
			kindOrder: CATALOG_KIND_TABS,
			kindPlural: (kind: string) => CATALOG_KIND_LABEL[kind] ?? kind,
			pathSelects: () => false,
			dirOfFolder: (folder: string) => folder,
			selectorOf: (key: string) => `model:${key}`
		},
		readOnly: page.readOnly,
		kindTabs: {
			ids: CATALOG_KIND_TABS,
			of: (kind: string) => kind,
			label: (id: string) => CATALOG_KIND_LABEL[id] ?? id,
			parse: (value: string | null) => (value !== null && CATALOG_KIND_TABS.includes(value) ? value : null)
		},
		nodeHref: (key: string) => `/catalog/${encodeURIComponent(key)}`,
		builtLabel: 'Newest row',
		// The exact time on hover, in the project's zone as every other SQLTide time.
		builtTitle: (node: CatalogListNode) => formatTimestamp(node.statusAt),
		filter: page.filter
	};
}
