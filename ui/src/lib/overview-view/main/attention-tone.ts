import type { AttentionRow, AttentionTone } from '@sqlstack/dagnet-ui/overview';
import { ATTENTION_TONE_COLOR, ATTENTION_TONES } from '$lib/overview-view/constants';

/** The colour of the worst attention row, for the panel's edge. */
export function attentionTone(rows: AttentionRow<unknown>[]): string {
	return ATTENTION_TONE_COLOR[ATTENTION_TONES.find((tone: AttentionTone) => rows.some((item: AttentionRow<unknown>) => item.view.tone === tone)) ?? 'info'];
}
