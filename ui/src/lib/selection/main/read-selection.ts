import { requestSelection } from '$lib/selection/_api/selection';

/** The models a `--select` text names, less the ones `exclude` names, as `sqt dev` reads them. */
export function readSelection(request: Parameters<typeof requestSelection>[0]): ReturnType<typeof requestSelection> {
	return requestSelection(request);
}
