// The shapes the status words and colours are keyed by.

/** A CSS colour for a status mark. */
export type StatusTone = string;

/** An audit's or test's latest result. */
export type CheckResult = 'passed' | 'failed' | 'warning' | 'warming_up' | 'not_run';
