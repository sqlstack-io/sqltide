/** Audits as SQLBuild counts them: how many pass, of how many there are. */
export function auditsPassing(counts: { passing: number; total: number }): string {
	return `${counts.passing} passing of ${counts.total}`;
}
