import { describe, expect, it } from 'vitest';
import { isAllowedGitHost, sanitizeGitProxyHeaders } from './api.git-proxy.$';

describe('scoped Git proxy boundary', () => {
  it('allows only known public Git hosts', () => {
    expect(isAllowedGitHost('github.com')).toBe(true);
    expect(isAllowedGitHost('gitlab.com')).toBe(true);

    expect(isAllowedGitHost('evil.example')).toBe(false);
    expect(isAllowedGitHost('127.0.0.1')).toBe(false);
  });

  it('never forwards browser authorization credentials', () => {
    const requestHeaders = new Headers({
      authorization: 'Basic secret',
      cookie: 'session=secret',
      accept: 'application/x-git-upload-pack-result',
    });

    const headers = sanitizeGitProxyHeaders(requestHeaders, 'github.com');

    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('accept')).toContain('git-upload-pack');
    expect(headers.get('host')).toBe('github.com');
  });
});
