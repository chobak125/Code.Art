import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportZipButton } from './ImportZipButton';

const { createZip, toastSuccess } = vi.hoisted(() => ({
  createZip: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('~/utils/zipImport', () => ({ createChatFromZip: createZip }));
vi.mock('~/utils/repositoryImportClient', () => ({
  importRepositoryFiles: vi.fn(async () => ({
    manifest: {
      workspaceId: 'repo-test',
      source: 'zip',
      sourceName: 'project',
      fileCount: 1,
      totalBytes: 3,
      files: [{ relativePath: 'README.md', size: 3, revision: 'revision', encoding: 'utf8' }],
    },
    replacedWorkspace: false,
  })),
  detectRepositoryRootPrefix: (paths: string[]) => (paths.length > 0 ? '' : ''),
  normalizeImportedPath: (relativePath: string) => relativePath,
}));
vi.mock('jszip', () => ({
  default: {
    loadAsync: vi.fn(async () => ({
      files: {
        'README.md': {
          dir: false,
          async: async () => new Uint8Array([97, 98, 99]),
        },
      },
    })),
  },
}));
vi.mock('react-toastify', () => ({
  toast: {
    loading: vi.fn(),
    dismiss: vi.fn(),
    success: toastSuccess,
    error: vi.fn(),
    info: vi.fn(),
  },
}));

describe('ImportZipButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    createZip.mockResolvedValue({
      messages: [],
      skippedBinary: 0,
      skippedIgnored: 0,
      totalFiles: 1,
      hasPackageJson: true,
      hasExpoConfig: false,
    });
  });

  it('does not leave an autorun prompt when no chat import handler is available', async () => {
    const { container } = render(<ImportZipButton />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');

    expect(input).not.toBeNull();
    fireEvent.change(input!, { target: { files: [new File(['zip'], 'project.zip')] } });

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('فایل ZIP با موفقیت وارد شد.'));

    expect(localStorage.getItem('bolt_zip_autorun')).toBeNull();
  });
});
