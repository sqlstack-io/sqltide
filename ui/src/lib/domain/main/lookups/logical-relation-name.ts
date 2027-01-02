import { domainDerivations } from '$lib/domain/_helpers/derive';

/** A physical relation's name without its deployment's suffix: the name readers use. */
export function logicalRelationName(relationName: string): string {
	return domainDerivations.logicalRelationName(relationName);
}
