// What DagNet's shared catalog list reads of SQLTide's Catalog page.

import type { CatalogListHost } from '@sqlstack/dagnet-ui/catalog/list-host';
import type { Resource } from '@sqlstack/ui-kit/list/resource';
import { CATALOG_KIND_LABEL, CATALOG_KIND_TABS, CATALOG_STATUS_CHOICES, CATALOG_WORDS } from '$lib/catalog-view/constants';
import type { CatalogListNode } from '$lib/catalog-view/main/catalog-list-nodes';

type CatalogPage = {
	url: URL;
	replaceUrl(url: URL): Promise<void>;
	to(path: string): string;
	openRow(event: MouseEvent, path: string): void;
	/** The moment the page's snapshot was taken, which "ago" is counted from. */
	now(): number;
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
			return page.now();
		},
		catalog: page.catalog,
		vocabulary: { ...CATALOG_WORDS, statuses: { choices: CATALOG_STATUS_CHOICES, of: page.statusOf } },
		readOnly: page.readOnly,
		kindTabs: {
			ids: CATALOG_KIND_TABS,
			of: (kind: string) => kind,
			label: (id: string) => CATALOG_KIND_LABEL[id] ?? id,
			parse: (value: string | null) => (value !== null && CATALOG_KIND_TABS.includes(value) ? value : null)
		},
		nodeHref: (key: string) => `/catalog/${encodeURIComponent(key)}`,
		builtLabel: 'Newest row',
		filter: page.filter
	};
}
