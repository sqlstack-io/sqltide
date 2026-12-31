import { tickStatusLabel } from '../constants';
import { sentenceCase } from '../_helpers/sentence-case';

/** A sensor tick's result. */
export function tickLabel(status: string): string {
	return tickStatusLabel[status] ?? sentenceCase(status);
}
