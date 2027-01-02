import { plural } from '@sqlstack/ui-kit/counts';
import type { Model, Project, Source } from '$lib/domain/types';
import { formatInteger } from '$lib/formatting/main/format-integer';
import { formatWarehouseBytes } from '$lib/warehouse-health/main/_format-warehouse-bytes';
import type { WarehouseHealth, WarehouseTableGroups, WarehouseTableRow } from '$lib/warehouse-health/types';

/** The prefix of the tables SQLTide keeps its own records in: run history, check results and sensor state. */
const OWN_TABLE_PREFIX = '_sqltide_';
/** The last part of a staged table's name: the deployment it was built for, as `20270101T185121Z_85021b`. */
const DEPLOYMENT_PART = /^\d{8}T\d{6}Z_[0-9a-f]+$/;

type Table = NonNullable<WarehouseHealth['tables']>[number];

/** `tbl__orders__20270101T185121Z_85021b` is the table `tbl__orders` of that deployment; any other name is its own. */
function split(table: string): { relation: string; deployment: string | null } {
	const parts: string[] = table.split('__');
	const last: string = parts.at(-1) ?? '';
	return parts.length > 2 && DEPLOYMENT_PART.test(last) ? { relation: parts.slice(0, -1).join('__'), deployment: last } : { relation: table, deployment: null };
}

/**
 * The warehouse's largest tables, named for a reader. A model's table shows the model, with the deployment it was
 * built for or the table's own name under it, and a source's table shows the source. The tables SQLTide keeps its
 * own records in are a group of their own, so the project's tables are not mixed with them.
 */
export function warehouseTableGroups(tables: Table[], project: Pick<Project, 'models' | 'sources'>): WarehouseTableGroups {
	const models: Map<string, Model> = new Map(project.models.flatMap((model) => [[model.relationName, model] as [string, Model], ...(model.mvRelationName ? [[model.mvRelationName, model] as [string, Model]] : [])]));
	const sources: Map<string, Source> = new Map(project.sources.map((source) => [source.relationName, source]));
	const groups: WarehouseTableGroups = { project: [], internal: [] };
	for (const table of tables) {
		const measured: Pick<WarehouseTableRow, 'rows' | 'size' | 'parts'> = { rows: table.rows === null ? '—' : formatInteger(table.rows), size: formatWarehouseBytes(table.bytesOnDisk), parts: table.activeParts === null ? null : plural(table.activeParts, 'part') };
		if (table.name.startsWith(OWN_TABLE_PREFIX)) {
			groups.internal.push({ key: table.name, name: table.name, href: null, detail: null, ...measured });
			continue;
		}
		const { relation, deployment }: { relation: string; deployment: string | null } = split(table.name);
		const model: Model | undefined = models.get(relation);
		const source: Source | undefined = sources.get(table.name);
		if (model) groups.project.push({ key: table.name, name: model.name, href: `/catalog/${encodeURIComponent(model.name)}`, detail: deployment === null ? table.name : `deployment ${deployment}`, ...measured });
		else if (source) groups.project.push({ key: table.name, name: source.name, href: `/sources/${encodeURIComponent(source.name)}`, detail: `source table ${table.name}`, ...measured });
		else groups.project.push({ key: table.name, name: table.name, href: null, detail: null, ...measured });
	}
	return groups;
}
