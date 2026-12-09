import { describe, expect, it } from 'vitest';
import { getChatRequestFiles } from './chatRequestFiles';
import {
  buildPlanWorkspaceContext,
  buildProjectContextMetadata,
  formatProjectContextMetadata,
  resolveProjectFileCount,
} from './project-context';
import { chatRequestSchema } from '~/lib/.server/api/schemas';
import type { FileMap } from '~/lib/stores/files';

describe('chat request file context', () => {
  const files: FileMap = {
    '/home/project/public.ts': { type: 'file', content: 'public content', isBinary: false },
    '/home/project/protected': { type: 'folder', isLocked: true },
    '/home/project/protected/private.ts': {
      type: 'file',
      content: 'locked content',
      isBinary: false,
      isLocked: true,
      lockedByFolder: '/home/project/protected',
    },
  };

  it('preserves full file context for the classic path', () => {
    expect(getChatRequestFiles(files, false)).toBe(files);
  });

  it('keeps the native agent request compatible with the API and retains lock metadata', () => {
    const requestFiles = getChatRequestFiles(files, true);

    const request = chatRequestSchema.parse({
      chatMode: 'build',
      agentMode: true,
      messages: [{ id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Summarize the project' }] }],
      files: requestFiles,
    });

    expect(request.files).toEqual({
      '/home/project/protected': files['/home/project/protected'],
      '/home/project/protected/private.ts': { ...files['/home/project/protected/private.ts'], content: '' },
    });
    expect(files['/home/project/protected/private.ts']).toMatchObject({ content: 'locked content' });
  });

  it('separates authoritative project metadata from the native-agent lock-only payload', () => {
    const requestFiles = getChatRequestFiles(files, true);
    const projectContext = buildProjectContextMetadata(files);

    const request = chatRequestSchema.parse({
      chatMode: 'build',
      agentMode: true,
      messages: [{ id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Edit the existing app' }] }],
      files: requestFiles,
      projectContext,
    });

    expect(Object.keys(request.files ?? {})).toEqual(['/home/project/protected', '/home/project/protected/private.ts']);
    expect(request.projectContext).toMatchObject({ exists: true, fileCount: 2 });
    expect(request.projectContext?.paths).toEqual(expect.arrayContaining(['public.ts', 'protected/private.ts']));
    expect(resolveProjectFileCount(request.projectContext, request.files)).toBe(2);
    expect(resolveProjectFileCount(undefined, request.files)).toBe(2);
    expect(formatProjectContextMetadata(request.projectContext)).toContain(
      'known_paths=protected/private.ts, public.ts',
    );
    expect(formatProjectContextMetadata(request.projectContext)).not.toContain('locked content');
  });

  it('builds a bounded read-only plan snapshot without locked files or secrets', () => {
    const context = buildPlanWorkspaceContext(
      {
        ...files,
        '/home/project/package.json': {
          type: 'file',
          content: '{"dependencies":{"react":"latest","vite":"latest"}}',
          isBinary: false,
        },
        '/home/project/.env': { type: 'file', content: 'SECRET=value', isBinary: false },
      },
      'Change the public component',
    );

    expect(context.files.map((file) => file.path)).toContain('public.ts');
    expect(context.files.map((file) => file.path)).toContain('package.json');
    expect(context.files.map((file) => file.path)).not.toContain('protected/private.ts');
    expect(context.files.map((file) => file.path)).not.toContain('.env');
  });
});
