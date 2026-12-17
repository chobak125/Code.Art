/*
 * This boundary wrapper intentionally re-exports the runtime-neutral shared
 * context envelope and Unicode-safe text utilities so app code never imports
 * from `shared/` directly (enforced by the no-restricted-imports rule).
 */
/* eslint-disable no-restricted-imports */
export * from '../../../shared/canonical-context';
export * from '../../../shared/unicode-text';
