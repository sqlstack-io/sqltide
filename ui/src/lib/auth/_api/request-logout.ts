import { authOkStatusSchema } from '../schemas';
import { readAuthResponse } from './read-auth-response';
import { requestApi } from './api-fetch';

export async function requestLogout(csrfToken: string | null): Promise<void> {
	const response: Response = await requestApi('/api/auth/logout', {
		method: 'POST',
		headers: csrfToken === null ? {} : { 'X-SQLTide-CSRF': csrfToken }
	});
	await readAuthResponse(response, authOkStatusSchema, 'Sign out');
}
