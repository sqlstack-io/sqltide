/**
 * Every `/api` request goes through here. API responses describe live server state, so the
 * browser must never answer one from its HTTP cache: a stored response outlives a server
 * restart and shows data older than the server holds.
 */
export function requestApi(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
	return fetch(input, { ...init, cache: 'no-store' });
}
