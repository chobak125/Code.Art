import type { UIMessage } from 'ai';
import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '~/components/ui/Button';
import type { IChatMetadata } from '~/lib/persistence/db';
import { logStore } from '~/lib/stores/logs'; // Assuming logStore is imported from this location
import { classNames } from '~/utils/classNames';
import { MAX_FILES, isBinaryFile, shouldIncludeFile } from '~/utils/fileUtils';
import { createChatFromFolder } from '~/utils/folderImport';
import { importRepositoryFiles } from '~/utils/repositoryImportClient';

interface ImportFolderButtonProps {
  className?: string;
  importChat?: (description: string, messages: UIMessage[], metadata?: IChatMetadata) => Promise<void>;
}

export const ImportFolderButton: React.FC<ImportFolderButtonProps> = ({ className, importChat }) => {
  const [isLoading, setIsLoading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const allFiles = Array.from(e.target.files || []);

    const filteredFiles = allFiles.filter((file) => {
      const path = file.webkitRelativePath.split('/').slice(1).join('/');
      const include = shouldIncludeFile(path);

      return include;
    });

    if (filteredFiles.length === 0) {
      const error = new Error('No valid files found');
      logStore.logError('File import failed - no valid files', error, { folderName: 'Unknown Folder' });
      toast.error('فایل معتبری در پوشه انتخاب‌شده پیدا نشد.');

      return;
    }

    if (filteredFiles.length > MAX_FILES) {
      const error = new Error(`Too many files: ${filteredFiles.length}`);
      logStore.logError('File import failed - too many files', error, {
        fileCount: filteredFiles.length,
        maxFiles: MAX_FILES,
      });
      toast.error(
        `این پوشه شامل ${filteredFiles.length.toLocaleString('fa-IR')} فایل است. لطفاً پوشه‌ای با کمتر از ${MAX_FILES.toLocaleString('fa-IR')} فایل انتخاب کنید.`,
      );

      return;
    }

    const folderName = filteredFiles[0]?.webkitRelativePath.split('/')[0] || 'پوشه ناشناس';
    setIsLoading(true);

    const loadingToast = toast.loading(`در حال وارد کردن ${folderName}...`);

    try {
      const fileChecks = await Promise.all(
        filteredFiles.map(async (file) => ({
          file,
          isBinary: await isBinaryFile(file),
        })),
      );

      const textFiles = fileChecks.filter((f) => !f.isBinary).map((f) => f.file);

      const binaryFilePaths = fileChecks
        .filter((f) => f.isBinary)
        .map((f) => f.file.webkitRelativePath.split('/').slice(1).join('/'));

      if (textFiles.length === 0) {
        const error = new Error('No text files found');
        logStore.logError('File import failed - no text files', error, { folderName });
        toast.error('فایل متنی یا کد در پوشه انتخاب‌شده پیدا نشد.');

        return;
      }

      if (binaryFilePaths.length > 0) {
        logStore.logWarning(`Skipping binary files during import`, {
          folderName,
          binaryCount: binaryFilePaths.length,
        });
        toast.info(`${binaryFilePaths.length} فایل باینری نادیده گرفته شد.`);
      }

      const messages = await createChatFromFolder(textFiles, binaryFilePaths, folderName);

      if (importChat) {
        const imported = await importRepositoryFiles({
          source: 'folder',
          sourceName: folderName,
          files: await Promise.all(
            allFiles
              .filter((file) => shouldIncludeFile(file.webkitRelativePath.split('/').slice(1).join('/')))
              .map(async (file) => ({
                relativePath: file.webkitRelativePath.split('/').slice(1).join('/'),
                bytes: new Uint8Array(await file.arrayBuffer()),
              })),
          ),
        });
        const metadata: IChatMetadata = {
          repositoryWorkspaceId: imported.manifest.workspaceId,
          repositorySource: 'folder',
          repositoryManifestRevision: imported.manifest.files
            .map((file) => `${file.relativePath}:${file.revision}`)
            .join('|'),
        };
        await importChat(folderName, [...messages], metadata);
      }

      logStore.logSystem('Folder imported successfully', {
        folderName,
        textFileCount: textFiles.length,
        binaryFileCount: binaryFilePaths.length,
      });
      toast.success('پوشه پروژه با موفقیت وارد شد.');
    } catch (error) {
      logStore.logError('Failed to import folder', error, { folderName });
      console.error('Failed to import folder:', error);
      toast.error('وارد کردن پوشه با خطا مواجه شد.');
    } finally {
      setIsLoading(false);
      toast.dismiss(loadingToast);
      e.target.value = ''; // Reset file input
    }
  };

  return (
    <>
      <input
        type="file"
        id="folder-import"
        className="hidden"
        webkitdirectory=""
        directory=""
        onChange={handleFileChange}
        {...({} as any)}
      />
      <Button
        onClick={() => {
          const input = document.getElementById('folder-import');
          input?.click();
        }}
        title="ورود پوشه پروژه"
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
        <span className="i-ph:upload-simple w-4 h-4" />
        {isLoading ? 'در حال ورود...' : 'ورود پوشه'}
      </Button>
    </>
  );
};
