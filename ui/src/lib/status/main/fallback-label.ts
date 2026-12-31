import { sentenceCase } from '../_helpers/sentence-case';

/** A status no map names, in sentence case. */
export function fallbackLabel(status: string): string {
	return sentenceCase(status);
}
