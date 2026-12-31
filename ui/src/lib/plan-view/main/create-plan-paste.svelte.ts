import { parsePlanCommand } from '$lib/plan-view/_helpers/plan-command';

type ParsedCommand = ReturnType<typeof parsePlanCommand>;

/** The "paste a command" popover (the page clears `note` after a while): reads a pasted `sqt plan` or `sqt build` line into the page's selection. */
class PlanPaste {
	text: string = $state('');
	open: boolean = $state(false);
	note: string = $state('');
	failed: boolean = $state(false);

	constructor(
		private readonly selectorCount: () => number,
		private readonly apply: (parsed: ParsedCommand) => void
	) {}

	preview(): void {
		const previousCount: number = this.selectorCount();
		let parsed: ParsedCommand;
		try {
			parsed = parsePlanCommand(this.text);
		} catch (error) {
			this.note = error instanceof Error ? error.message : String(error);
			this.failed = true;
			return;
		}
		this.failed = false;
		this.apply(parsed);
		const count: string = `${parsed.selectors.length} ${parsed.selectors.length === 1 ? 'selector' : 'selectors'}`;
		this.note = parsed.changed
			? 'Loaded changed-model selection from the pasted command.'
			: previousCount > 0
				? `Replaced ${previousCount} ${previousCount === 1 ? 'selector' : 'selectors'} with ${parsed.selectors.length} from the pasted command.`
				: `Loaded ${count} from the pasted command.`;
		this.text = '';
		this.open = false;
	}
}

export function createPlanPaste(selectorCount: () => number, apply: (parsed: ParsedCommand) => void): PlanPaste {
	return new PlanPaste(selectorCount, apply);
}
