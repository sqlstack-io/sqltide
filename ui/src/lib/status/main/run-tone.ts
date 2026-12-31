import { runStatusTone, WARNING } from '../constants';
import type { StatusTone } from '../types';

/** The colour of a run's status mark. */
export function runTone(status: string): StatusTone {
	return runStatusTone[status] ?? WARNING;
}
