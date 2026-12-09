import { requestApi } from '../_api/api-fetch';

export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
	return requestApi(input, init);
}
