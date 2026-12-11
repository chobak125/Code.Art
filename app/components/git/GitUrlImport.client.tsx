import { generateId, type UIMessage } from 'ai';
import ignore from 'ignore';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'react-toastify';
import { ClientOnly } from 'remix-utils/client-only';
import { BaseChat } from '~/components/chat/BaseChat';
import { Chat } from '~/components/chat/Chat.client';
import { LoadingOverlay } from '~/components/ui/LoadingOverlay';
import { useGit } from '~/lib/hooks/useGit';
import { useChatHistory } from '~/lib/persistence';
import { createMessage } from '~/lib/persistence/messageMigration';
import { createCommandsMessage, detectProjectCommands, escapeBoltTags } from '~/utils/projectCommands';
import { importRepositoryFiles } from '~/utils/repositoryImportClient';

const IGNORE_PATTERNS = [
  'node_modules/**',
  '.git/**',
  '.github/**',
  '.vscode/**',
  '**/*.jpg',
  '**/*.jpeg',
  '**/*.png',
  'dist/**',
  'build/**',
  '.next/**',
  'coverage/**',
  '.cache/**',
  '.vscode/**',
  '.idea/**',
  '**/*.log',
  '**/.DS_Store',
  '**/npm-debug.log*',
  '**/yarn-debug.log*',
  '**/yarn-error.log*',

  // Include this so npm install runs much faster '**/*lock.json',
  '**/*lock.yaml',
];

export function GitUrlImport() {
  const [searchParams] = useSearchParams();
  const { ready: historyReady, importChat } = useChatHistory();
  const { ready: gitReady, gitClone } = useGit();
  const [imported, setImported] = useState(false);
  const [loading, setLoading] = useState(true);

  const importRepo = async (repoUrl?: string) => {
    if (!gitReady && !historyReady) {
      return;
    }

    if (repoUrl) {
      const ig = ignore().add(IGNORE_PATTERNS);

      try {
        const { workdir, data } = await gitClone(repoUrl);

        if (importChat) {
          const filePaths = Object.keys(data).filter((filePath) => !ig.ignores(filePath));
          const textDecoder = new TextDecoder('utf-8');

          const imported = await importRepositoryFiles({
            source: 'git',
            sourceName:
              repoUrl
                .split('/')
                .pop()
                ?.replace(/\.git(?:#.*)?$/i, '') || 'git-repository',
            files: filePaths.map((filePath) => {
              const { data: content, encoding } = data[filePath];

              const bytes =
                content instanceof Uint8Array
                  ? content
                  : encoding === 'utf8'
                    ? new TextEncoder().encode(String(content))
                    : new TextEncoder().encode(String(content));

              return { relativePath: filePath, bytes };
            }),
          });

          const fileContents = filePaths
            .map((filePath) => {
              const { data: content, encoding } = data[filePath];
              return {
                path: filePath,
                content:
                  encoding === 'utf8' ? content : content instanceof Uint8Array ? textDecoder.decode(content) : '',
              };
            })
            .filter((f) => f.content);

          const commands = await detectProjectCommands(fileContents);
          const commandsMessage = createCommandsMessage(commands);

          const filesMessage = createMessage({
            role: 'assistant',
            id: generateId(),
            text: `Cloning the repo ${repoUrl} into ${workdir}
<boltArtifact id="imported-files" title="Git Cloned Files"  type="bundled">
${fileContents
  .map(
    (file) =>
      `<boltAction type="file" filePath="${file.path}">
${escapeBoltTags(file.content)}
</boltAction>`,
  )
  .join('\n')}
</boltArtifact>`,
          }) as UIMessage;

          const messages: UIMessage[] = [filesMessage];

          if (commandsMessage) {
            messages.push(
              createMessage({
                role: 'user',
                id: generateId(),
                text: 'Setup the codebase and Start the application',
              }) as UIMessage,
            );
            messages.push(commandsMessage);
          }

          await importChat(`Git Project:${repoUrl.split('/').slice(-1)[0]}`, messages, {
            gitUrl: repoUrl,
            repositoryWorkspaceId: imported.manifest.workspaceId,
            repositorySource: 'git',
            repositoryManifestRevision: imported.manifest.files
              .map((file) => `${file.relativePath}:${file.revision}`)
              .join('|'),
          });
        }
      } catch (error) {
        console.error('Error during import:', error);
        toast.error('وارد کردن مخزن ناموفق بود');
        setLoading(false);
        window.location.href = '/';

        return;
      }
    }
  };

  useEffect(() => {
    if (!historyReady || !gitReady || imported) {
      return;
    }

    const url = searchParams.get('url');

    if (!url) {
      window.location.href = '/';
      return;
    }

    importRepo(url).catch((error) => {
      console.error('Error importing repo:', error);
      toast.error('وارد کردن مخزن ناموفق بود');
      setLoading(false);
      window.location.href = '/';
    });
    setImported(true);
  }, [searchParams, historyReady, gitReady, imported]);

  return (
    <ClientOnly fallback={<BaseChat />}>
      {() => (
        <>
          <Chat />
          {loading && <LoadingOverlay message="لطفاً صبر کنید، مخزن در حال دریافت است..." />}
        </>
      )}
    </ClientOnly>
  );
}
