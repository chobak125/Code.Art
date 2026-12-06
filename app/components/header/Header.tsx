import { useStore } from '@nanostores/react';
import { lazy, Suspense } from 'react';
import { ClientOnly } from 'remix-utils/client-only';
import { AccountStatusBar } from './AccountStatusBar.client';
import { transcriptModule } from '~/components/chat/load-transcript';
import { CodeArtLogo } from '~/components/ui/CodeArtLogo';
import { ChatDescription } from '~/lib/persistence/ChatDescription.client';
import { chatStore } from '~/lib/stores/chat';
import { classNames } from '~/utils/classNames';

const HeaderActionButtons = lazy(() =>
  import('./HeaderActionButtons.client').then((module) => ({ default: module.HeaderActionButtons })),
);

export function Header() {
  const chat = useStore(chatStore);
  const { component: Transcript, failed: transcriptFailed } = useStore(transcriptModule);

  return (
    <header
      className={classNames('flex items-center justify-between gap-2 px-4 border-b h-[var(--header-height)]', {
        'border-transparent': !chat.started,
        'border-bolt-elements-borderColor': chat.started,
      })}
    >
      <div className="flex items-center gap-2 z-logo text-bolt-elements-textPrimary cursor-pointer shrink-0">
        <div className="i-ph:sidebar-simple-duotone text-xl" />
        <a href="/" className="text-2xl font-semibold text-accent flex items-center" aria-label="CodeArt Home">
          <CodeArtLogo />
        </a>
      </div>
      {chat.started && (
        <span className="flex-1 px-4 truncate text-center text-bolt-elements-textPrimary">
          <ClientOnly>{() => <ChatDescription />}</ClientOnly>
        </span>
      )}
      <div className="flex items-center gap-2 shrink-0 ms-auto">
        {chat.started && (Transcript || transcriptFailed) && (
          <ClientOnly>
            {() => (
              <Suspense fallback={null}>
                <HeaderActionButtons chatStarted={chat.started} />
              </Suspense>
            )}
          </ClientOnly>
        )}
        <ClientOnly>{() => <AccountStatusBar />}</ClientOnly>
      </div>
    </header>
  );
}
