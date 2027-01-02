import type { AttentionTone } from '@sqlstack/dagnet-ui/overview';

type IngestState = 'healthy' | 'behind' | 'error' | 'partial' | 'no_kafka';

/** Ingest's state in a word, as the Overview shows it. */
export const INGEST_STATE_LABEL: Record<IngestState, string> = { healthy: 'Healthy', behind: 'Behind', error: 'Error', partial: 'Partial', no_kafka: 'No Kafka' };

export const INGEST_STATE_TONE: Record<IngestState, string> = {
	healthy: 'var(--sb-success)',
	no_kafka: 'var(--sb-success)',
	behind: 'var(--sb-warning)',
	partial: 'var(--sb-warning)',
	error: 'var(--sb-error)'
};

/** The attention panel's edge takes the colour of its worst row; this is the order from worst to mildest. */
export const ATTENTION_TONES: readonly AttentionTone[] = ['error', 'warning', 'stale', 'info'];

export const ATTENTION_TONE_COLOR: Record<AttentionTone, string> = { error: 'var(--sb-error)', warning: 'var(--sb-warning)', stale: 'var(--sb-stale)', info: 'var(--sb-info)' };

/** How many changed models the attention row names before it counts the rest. */
export const DRIFT_NAMES_SHOWN: number = 24;

/** How many pipelines the status panel lists before it links to all of them. */
export const PIPELINES_SHOWN: number = 8;
