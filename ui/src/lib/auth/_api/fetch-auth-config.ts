import { authConfigSchema } from '../schemas';
import type { AuthConfig } from '../types';
import { readAuthResponse } from './read-auth-response';
import { requestApi } from './api-fetch';

export async function fetchAuthConfig(): Promise<AuthConfig> {
	return readAuthResponse(await requestApi('/api/auth/config'), authConfigSchema, 'Read auth config');
}
