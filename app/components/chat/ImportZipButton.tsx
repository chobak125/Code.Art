import type { UIMessage } from 'ai';
import JSZip from 'jszip';
import React, { useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '~/components/ui/Button';
import type { IChatMetadata } from '~/lib/persistence/db';
import { logStore } from '~/lib/stores/logs';
import { classNames } from '~/utils/classNames';
import {
  detectRepositoryRootPrefix,
  importRepositoryFiles,
  normalizeImportedPath,
} from '~/utils/repositoryImportClient';
import { createChatFromZip } from '~/utils/zipImport';

interface ImportZipButtonProps {
  className?: string;
  importChat?: (description: string, messages: UIMessage[], metadata?: IChatMetadata) => Promise<void>;
}

export const ImportZipButton: React.FC<ImportZipButtonProps> = ({ className, importChat }) => {
  const [isLoading, setIsLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];

    if (!file) {
      return;
    }

    setIsLoading(true);

    const loadingToast = toast.loading(`در حال استخراج ${file.name}…`);

    try {
      const result = await createChatFromZip(file);

      if (result.skippedBinary > 0) {
        logStore.logWarning('Skipping binary files during ZIP import', {
          zipName: file.name,
          binaryCount: result.skippedBinary,
        });
        toast.info(`${result.skippedBinary} فایل باینری نادیده گرفته شد.`);
      }

      if (importChat) {
        const archive = await JSZip.loadAsync(file);
        const archiveEntries = Object.entries(archive.files).filter(([, entry]) => !entry.dir);
        const rootPrefix = detectRepositoryRootPrefix(archiveEntries.map(([relativePath]) => relativePath));

        const imported = await importRepositoryFiles({
          source: 'zip',
          sourceName: file.name.replace(/\.zip$/i, ''),
          files: await Promise.all(
            archiveEntries.map(async ([relativePath, entry]) => ({
              relativePath: normalizeImportedPath(relativePath, rootPrefix),
              bytes: await entry.async('uint8array'),
            })),
          ),
        });
        const metadata: IChatMetadata = {
          repositoryWorkspaceId: imported.manifest.workspaceId,
          repositorySource: 'zip',
          repositoryManifestRevision: imported.manifest.files
            .map((entry) => `${entry.relativePath}:${entry.revision}`)
            .join('|'),
        };

        /*
         * Set the follow-up prompt before navigation so the new chat can pick it
         * up on mount. Do not leave a stale prompt when this button is rendered
         * without an import handler, such as in a ClientOnly fallback.
         */
        if (result.hasExpoConfig) {
          /*
           * Expo/React Native - WebContainer can't run native code.
           * Ask bolt to review the code instead of trying to boot the project.
           */
          localStorage.setItem(
            'bolt_zip_autorun',
            'This is an Expo/React Native project. Review the code structure and give me a summary of what the app does and how it is organized. Do not run any install or dev server commands - I will run this locally with Expo CLI.',
          );
        } else if (result.hasPackageJson) {
          localStorage.setItem('bolt_zip_autorun', 'Install the dependencies and start the development server.');
        }

        await importChat(file.name.replace(/\.zip$/i, ''), result.messages, metadata);
      }

      logStore.logSystem('ZIP imported successfully', {
        zipName: file.name,
        textFileCount: result.totalFiles - result.skippedBinary - result.skippedIgnored,
        binaryFileCount: result.skippedBinary,
        ignoredFileCount: result.skippedIgnored,
      });

      toast.success('فایل ZIP با موفقیت وارد شد.');
    } catch (error) {
      logStore.logError('Failed to import ZIP', error, { zipName: file.name });
      console.error('Failed to import ZIP:', error);
      toast.error(error instanceof Error ? error.message : 'وارد کردن فایل ZIP ناموفق بود.');
    } finally {
      setIsLoading(false);
      toast.dismiss(loadingToast);

      // Reset so the same file can be re-selected
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  return (
    <>
      <input ref={inputRef} type="file" className="hidden" accept=".zip" onChange={handleFileChange} />
      <Button
        onClick={() => inputRef.current?.click()}
        title="ورود فایل ZIP"
        variant="default"
        size="lg"
        className={classNames(
          'gap-2 bg-bolt-elements-background-depth-1',
          'text-bolt-elements-textPrimary',
          'hover:bg-bolt-elements-background-depth-2',
          'border border-bolt-elements-borderColor',
          'h-10 px-4 py-2 min-w-[120px] justify-center',
          'transition-all duration-200 ease-in-out',
          className,
        )}
        disabled={isLoading}
      >
        <span className="i-ph:file-zip w-4 h-4" />
        {isLoading ? 'در حال ورود…' : 'ورود فایل ZIP'}
      </Button>
    </>
  );
};
