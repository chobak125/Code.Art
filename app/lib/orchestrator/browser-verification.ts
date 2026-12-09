export type BrowserVerificationState = 'passed' | 'failed' | 'unavailable' | 'not-required';

export interface BrowserVerificationResult {
  state: BrowserVerificationState;
  summary: string;
}

export function browserVerificationAllowsCompletion(
  state: BrowserVerificationState,
  previewRequired: boolean,
): boolean {
  return previewRequired ? state === 'passed' : state === 'passed' || state === 'not-required';
}

export function readLegacyBrowserVerification(
  value: BrowserVerificationState | boolean | undefined,
  previewRequired: boolean,
): BrowserVerificationState {
  if (value === true) {
    return 'passed';
  }

  if (value === false) {
    return 'failed';
  }

  if (value === 'passed' || value === 'failed' || value === 'unavailable' || value === 'not-required') {
    return value;
  }

  return previewRequired ? 'unavailable' : 'not-required';
}
