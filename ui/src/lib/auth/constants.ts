import type { PermissionGroup } from './types';

// Labels follow the checks in the dev server's authorization; `pipeline.destroy` and `target.reset`
// also need a system administrator, and `account.manage` and `role.assign` only built-in roles hold.
/** Every permission SQLTide authorizes, grouped by what it touches, each with what it allows. */
export const PERMISSION_GROUPS: PermissionGroup[] = [
	{
		label: 'Builds',
		permissions: [
			{ permission: 'build.direct.run', label: 'Start a direct build' },
			{ permission: 'build.cancel', label: 'Cancel a build' },
			{ permission: 'build.kill', label: 'Force-kill a build' }
		]
	},
	{
		label: 'Deployments',
		permissions: [
			{ permission: 'deployment.create', label: 'Create a staged deployment' },
			{ permission: 'deployment.promote', label: 'Promote or roll back a deployment' },
			{ permission: 'deployment.cleanup', label: 'Clean up old deployments' }
		]
	},
	{
		label: 'Quality',
		permissions: [
			{ permission: 'quality.test.run', label: 'Run a test' },
			{ permission: 'quality.audit.run', label: 'Run an audit' }
		]
	},
	{
		label: 'Project',
		permissions: [
			{ permission: 'project.reload', label: 'Reload the project' },
			{ permission: 'source.messages.read', label: 'Read raw source messages' }
		]
	},
	{
		label: 'Destructive',
		permissions: [
			{ permission: 'pipeline.destroy', label: 'Destroy a pipeline' },
			{ permission: 'target.reset', label: 'Reset the target' }
		]
	},
	{
		label: 'Automation',
		permissions: [{ permission: 'automation.manage', label: 'Start and stop sensors' }]
	},
	{
		label: 'Accounts',
		permissions: [
			{ permission: 'account.manage', label: 'Manage user accounts' },
			{ permission: 'role.assign', label: 'Assign roles' }
		]
	}
];
