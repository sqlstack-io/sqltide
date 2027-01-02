import type { Resource } from '@sqlstack/ui-kit/list/resource';

/** A read the shared Plan page asks for, loaded as the page starts and again when what `load` reads changes. */
export function createPlanResource<T>(load: () => Promise<T>): Resource<T> {
	let data = $state<T | undefined>(undefined);
	let error = $state<string | null>(null);
	let loading = $state<boolean>(false);
	let asked: number = 0;
	function refresh(): void {
		const ask: number = ++asked;
		loading = true;
		load()
			.then(
				(value: T) => {
					if (ask !== asked) return;
					data = value;
					error = null;
				},
				(caught: unknown) => {
					if (ask === asked) error = caught instanceof Error ? caught.message : String(caught);
				}
			)
			.finally(() => {
				if (ask === asked) loading = false;
			});
	}
	$effect(() => refresh());
	return {
		get data() {
			return data;
		},
		get error() {
			return error;
		},
		get loading() {
			return loading;
		},
		refresh
	};
}
