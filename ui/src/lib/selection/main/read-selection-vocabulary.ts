import { requestSelectionVocabulary } from '$lib/selection/_api/selection';

/** The pipelines and model kinds `--select` takes, with how many models each names. */
export function readSelectionVocabulary(): ReturnType<typeof requestSelectionVocabulary> {
	return requestSelectionVocabulary();
}
