import { recordedPlanPages } from '../_api/demo-fetch';

/** The commands whose plans the UI demo recorded, as typed; only the UI demo build calls this. */
export function demoPlanCommands(): string[] {
	return recordedPlanPages().map((path: string) => new URL(path, 'https://demo.invalid').searchParams.get('cmd') ?? '');
}
