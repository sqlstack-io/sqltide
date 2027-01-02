import type { AttentionRow, AttentionTone } from '@sqlstack/dagnet-ui/overview';
import { describe, expect, it } from 'vitest';
import { attentionTone } from '$lib/overview-view/main/attention-tone';

const rowsOf = (tones: AttentionTone[]): AttentionRow<unknown>[] => tones.map((tone: AttentionTone) => ({ item: {}, view: { tone } }) as unknown as AttentionRow<unknown>);

describe('attentionTone', () => {
	it('given rows of several kinds, when the panel is coloured, then it takes the worst row whatever the order', () => {
		expect(attentionTone(rowsOf(['stale', 'warning']))).toBe('var(--sb-warning)');
		expect(attentionTone(rowsOf(['warning', 'stale', 'error']))).toBe('var(--sb-error)');
		expect(attentionTone(rowsOf(['stale']))).toBe('var(--sb-stale)');
	});
});
