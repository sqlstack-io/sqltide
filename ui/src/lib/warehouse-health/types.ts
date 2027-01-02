export type WarehouseHealthStatus = 'healthy' | 'warning' | 'critical' | 'unknown';

export type WarehouseDiskHealth = {
	name: string;
	path: string | null;
	type: string | null;
	totalBytes: number | null;
	freeBytes: number | null;
	unreservedBytes: number | null;
	keepFreeBytes: number | null;
	status: WarehouseHealthStatus;
};

export type WarehouseMemoryHealth = {
	residentBytes: number | null;
	hostTotalBytes: number | null;
	cgroupUsedBytes: number | null;
	cgroupLimitBytes: number | null;
	basis: 'cgroup' | 'server_rss_host';
	pressureFraction: number | null;
};

export type WarehouseHealth = {
	availability: 'available' | 'partial' | 'unavailable';
	status: WarehouseHealthStatus;
	adapter: string;
	database: string;
	version: string | null;
	uptimeSeconds: number | null;
	measuredAt: string;
	collectionDurationMs: number;
	stale: boolean;
	warnings: string[];
	capacityWarningFraction: number | null;
	capacityCriticalFraction: number | null;
	disks: WarehouseDiskHealth[];
	inodes: {
		total: number | null;
		free: number | null;
		status: WarehouseHealthStatus;
	};
	memory: WarehouseMemoryHealth | null;
	activity: {
		activeQueries: number | null;
		activeMerges: number | null;
		incompleteMutations: number | null;
	} | null;
	kafkaConsumers: {
		configuredTables: number;
		materializedTables: number;
		materializedTableNames: string[];
		pollingTables: number;
		exceptionTables: number;
		stuckConsumers: {
			table: string;
			stuckSeconds: number | null;
			recentErrors: number;
			latestError: string;
		}[];
	} | null;
	deadLetters: {
		modelName: string;
		rowCount: number;
		latestFailedColumns: string[];
		latestPayload: string;
		latestQuarantinedAt: string;
	}[] | null;
	tables: {
		name: string;
		rows: number | null;
		bytesOnDisk: number | null;
		activeParts: number | null;
	}[] | null;
};

/** One thing that can fill up, as a row of the Warehouse page's capacity table: a disk's space or its file entries. */
export type WarehouseCapacityRow = {
	key: string;
	name: string;
	/** What the row measures, for a reader who does not know the term; null when the name says it. */
	help: string | null;
	/** Where a disk is: its type and path. */
	where: string | null;
	status: WarehouseHealthStatus;
	/** The share in use, from 0 to 1; null when it is not known. */
	usedShare: number | null;
	used: string;
	free: string;
	total: string;
	/** In use, total and free in one line, as the row says it beside its bar. */
	reading: string;
	/** Free space the warehouse holds back for writes under way; null when there is none. */
	reserved: string | null;
};

/** One of the warehouse's largest tables, named for a reader: its model or source first, the table itself under it. */
export type WarehouseTableRow = {
	key: string;
	name: string;
	/** The page that shows the model or source; null for a table SQLTide does not know. */
	href: string | null;
	/** The table's own name, or the deployment it belongs to, when the name above is a model's or a source's. */
	detail: string | null;
	rows: string;
	size: string;
	/** The active data parts that hold the size, as `7 parts`; null when the warehouse did not say. */
	parts: string | null;
};

/** A label and its value, as the page's fact lists take them. */
export type WarehouseFact = { label: string; value: string; mono?: boolean; help?: string };

/** The largest tables split into the project's own and the ones SQLTide keeps its records in. */
export type WarehouseTableGroups = { project: WarehouseTableRow[]; internal: WarehouseTableRow[] };
