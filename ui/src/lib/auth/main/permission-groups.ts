import { PERMISSION_GROUPS } from '../constants';
import type { Permission } from '../types';

/** The permission groups as the shared permission table takes them: each group's label and its permissions. */
export function permissionGroups(): { label: string; actions: Permission[] }[] {
	return PERMISSION_GROUPS.map((group) => ({
		label: group.label,
		actions: group.permissions.map((item) => item.permission)
	}));
}
