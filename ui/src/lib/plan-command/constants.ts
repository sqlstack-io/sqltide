import type { RefusedFlag, VerbSpec } from '@sqlstack/dagnet-ui/command';
import type { PlanAction, PlanVerb } from '$lib/plan-command/types';

export const PLAN_BINARY = 'sqt';

const SHARED_REFUSALS: RefusedFlag[] = [
	{ flag: '--help', aliases: ['-h'], reason: '--help works in the terminal only' },
	{ flag: '--json', aliases: [], reason: '--json works in the terminal only' },
	{ flag: '--events', aliases: [], reason: '--events works in the terminal only' },
	{ flag: '--verbose', aliases: ['-v'], reason: '--verbose works in the terminal only' },
	{ flag: '--auto-approve', aliases: [], reason: '--auto-approve works in the terminal only' },
	{ flag: '--no-sql-analysis', aliases: [], reason: '--no-sql-analysis works in the terminal only' },
	{ flag: '--target', aliases: [], reason: '--target is set when sqt dev starts. Restart sqt dev with --target to change it' },
	{ flag: '--vars', aliases: [], reason: '--vars is set when sqt dev starts. Restart sqt dev with --vars to change it' },
	{ flag: '--project-dir', aliases: [], reason: '--project-dir is set when sqt dev starts. Restart sqt dev with --project-dir to change it' },
	{ flag: '--host', aliases: [], reason: '--host is set when sqt dev starts. Restart sqt dev with --host to change it' },
	{ flag: '--port', aliases: [], reason: '--port is set when sqt dev starts. Restart sqt dev with --port to change it' },
	{ flag: '--username', aliases: [], reason: '--username is set when sqt dev starts. Restart sqt dev with --username to change it' },
	{ flag: '--password', aliases: [], reason: '--password is set when sqt dev starts. Restart sqt dev with --password to change it' },
	{ flag: '--database', aliases: [], reason: '--database is set when sqt dev starts. Restart sqt dev with --database to change it' }
];

/** `sqt`'s commands as `sqt dev` runs them from this page, with each option in plain words. */
export const PLAN_VERBS: VerbSpec<PlanVerb, PlanAction>[] = [
	{
		name: 'build',
		description: 'Build models and the models that read them',
		flags: [
			{ flag: '--select', dest: 'select', aliases: ['-s'], type: 'selector', choices: null, repeatable: true, requires: null, description: 'Models to build, by name, pipeline: or kind:. The models that read them are built too' },
			{ flag: '--exclude', dest: 'exclude', aliases: [], type: 'selector', choices: null, repeatable: true, requires: null, description: 'Models to leave out. They keep their published version' },
			{ flag: '--all', dest: 'all', aliases: [], type: 'bool', choices: null, repeatable: false, requires: null, description: 'Every model. In virtual mode the plan stages only the ones that changed' },
			{ flag: '--changed', dest: 'changed', aliases: [], type: 'bool', choices: null, repeatable: false, requires: null, description: 'Direct-mode models changed since their last build, and the models that read them' },
			{ flag: '--mixed', dest: 'mixed', aliases: [], type: 'bool', choices: null, repeatable: false, requires: null, description: 'Allow virtual and direct pipelines in one build: virtual ones are staged, then direct ones are changed in place' },
			{ flag: '--include-missing-upstream', dest: 'include_missing_upstream', aliases: [], type: 'bool', choices: null, repeatable: false, requires: null, description: 'Also build upstream models that are not in the warehouse yet' },
			{ flag: '--start-time', dest: 'start_time', aliases: [], type: 'string', choices: null, repeatable: false, requires: null, description: 'Replay from this time instead of everything retained, as 2027-01-01T00:00:00Z' },
			{ flag: '--deployment-id', dest: 'deployment_id', aliases: [], type: 'string', choices: null, repeatable: false, requires: null, description: 'Stage into a deployment with this ID instead of a new one' }
		],
		refused: [
			{ flag: '--full-refresh', aliases: [], reason: '--full-refresh works in the terminal only: sqt build --full-refresh --select …' },
			{ flag: '--confirm', aliases: [], reason: '--confirm is typed on this page when the plan asks for it' },
			...SHARED_REFUSALS
		]
	},
	{
		name: 'test',
		description: 'Run the tests of models',
		flags: [
			{ flag: '--select', dest: 'select', aliases: ['-s'], type: 'selector', choices: null, repeatable: true, requires: null, description: 'Models whose tests to run, by name, pipeline: or kind:' },
			{ flag: '--exclude', dest: 'exclude', aliases: [], type: 'selector', choices: null, repeatable: true, requires: null, description: 'Models whose tests to leave out' }
		],
		refused: [{ flag: '--target-dir', aliases: [], reason: '--target-dir works in the terminal only' }, ...SHARED_REFUSALS]
	},
	{
		name: 'audit',
		description: 'Run the audits of models against live data',
		flags: [
			{ flag: '--select', dest: 'select', aliases: ['-s'], type: 'selector', choices: null, repeatable: true, requires: null, description: 'Models whose audits to run, by name, pipeline: or kind:' },
			{ flag: '--exclude', dest: 'exclude', aliases: [], type: 'selector', choices: null, repeatable: true, requires: null, description: 'Models whose audits to leave out' }
		],
		refused: [{ flag: '--force', aliases: [], reason: '--force works in the terminal only: sqt audit --force --select …' }, ...SHARED_REFUSALS]
	}
];

/** The heading of the times `--start-time` suggests. */
export const START_TIME_TITLE = 'Start time';

/** What the page says of an option written without its value. */
export const PLAN_VALUE_NEEDED: Readonly<Record<string, string>> = {
	'--select': '--select needs a model name, pipeline: or kind: after it',
	'--exclude': '--exclude needs a model name, pipeline: or kind: after it',
	'--start-time': '--start-time needs a time after it, as 2027-01-01T00:00:00Z',
	'--deployment-id': '--deployment-id needs a deployment ID after it'
};

/** What `sqt build` says of a command that names nothing to build. */
export const NO_BUILD_SCOPE = 'Choose what to build: add --select, or --all for every model';
