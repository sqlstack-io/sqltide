import { runStatusLabel } from '../constants';
import { sentenceCase } from '../_helpers/sentence-case';

/** A run's status, as the runs list, a run page and its timeline show it. */
export function runLabel(status: string): string {
	return runStatusLabel[status] ?? sentenceCase(status);
}
