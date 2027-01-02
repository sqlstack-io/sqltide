import { describe, expect, it } from 'vitest';

import { permissionGroups } from '../../../../src/lib/auth/main/permission-groups';
import { permissionSchema } from '../../../../src/lib/auth/schemas';
import type { Permission } from '../../../../src/lib/auth/types';

describe('permission groups', () => {
	it('given every known permission when grouping then each appears in exactly one group', () => {
		const listed: Permission[] = permissionGroups().flatMap((group) => group.actions);

		expect([...listed].sort()).toEqual([...permissionSchema.options].sort());
	});
});
