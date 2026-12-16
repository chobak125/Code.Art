import { useStore } from '@nanostores/react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Markdown } from './Markdown';
import {
  getFileMediaType,
  getFileUrl,
  getMessageText,
  isFilePart,
  type AnyMessage,
  type AnyPart,
} from '~/lib/persistence/messageMigration';
import { profileStore } from '~/lib/stores/profile';
import { MODEL_REGEX, PROVIDER_REGEX } from '~/utils/constants';

interface UserMessageProps {
  content?: unknown;
  parts: AnyPart[] | undefined;
  messageId?: string;

  /** Edits the user message. The edit creates a new run; the history is kept. */
  onEdit?: (messageId: string, text: string) => void;

  /** The real status of the run that produced this message. */
  runStatus?: 'queued' | 'running' | 'blocked' | 'failed' | 'cancelled' | 'completed';

  /** The revision of this message inside its branch. */
  revision?: number;

  /** The branch this message belongs to. */
  rootRunId?: string;

  /** True when the message was already edited once. */
  edited?: boolean;
}

const RUN_STATUS_LABELS: Record<string, string> = {
  queued: 'در صف',
  running: 'در حال اجرا',
  blocked: 'متوقف‌شده',
  failed: 'ناموفق',
  cancelled: 'لغو شده',
  completed: 'کامل شده',
};

export const UserMessage = memo(
  ({ content, parts, messageId, onEdit, runStatus, revision, rootRunId, edited }: UserMessageProps) => {
    const profile = useStore(profileStore);
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);

    const images = (parts ?? []).filter(
      (part) => isFilePart(part) && (getFileMediaType(part) ?? '').startsWith('image/'),
    );

    /*
     * One text source for both shapes. v4 messages carry `content`, v5+ carry
     * `parts`, and previously this called stripMetadata(content) directly, which
     * threw a TypeError on undefined once content went away.
     */
    const textContent = stripMetadata(getMessageText({ content, parts } as AnyMessage));

    useEffect(() => {
      if (isEditing) {
        textareaRef.current?.focus();
      }
    }, [isEditing]);

    const startEditing = useCallback(() => {
      setDraft(textContent);
      setIsEditing(true);
    }, [textContent]);

    const cancelEditing = useCallback(() => {
      setIsEditing(false);
      setDraft('');
    }, []);

    const submitEdit = useCallback(() => {
      const next = draft.trim();

      if (!next || !messageId || !onEdit) {
        return;
      }

      onEdit(messageId, next);
      setIsEditing(false);
      setDraft('');
    }, [draft, messageId, onEdit]);

    const actions =
      messageId && onEdit && !isEditing ? (
        <button
          type="button"
          aria-label="ویرایش پیام"
          title="ویرایش پیام"
          onClick={startEditing}
          className="i-ph:pencil-simple text-base text-bolt-elements-textSecondary hover:text-accent-400 transition-colors"
        />
      ) : null;

    const statusLabel = runStatus ? RUN_STATUS_LABELS[runStatus] : undefined;

    const meta = (revision || rootRunId || statusLabel) && (
      <div className="flex items-center gap-2 text-xs text-bolt-elements-textSecondary mt-1">
        {statusLabel && (
          <span
            data-run-status={runStatus}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-bolt-elements-bg-secondary"
          >
            {statusLabel}
          </span>
        )}
        {revision && revision > 1 && (
          <span data-run-revision={revision} title="نسخهٔ این پیام در شاخهٔ گفتگو">
            نسخه {revision}
          </span>
        )}
        {rootRunId && (
          <span data-run-root={rootRunId} title="شاخهٔ گفتگو" className="truncate max-w-[12rem]">
            شاخه {rootRunId.slice(0, 8)}
          </span>
        )}
        {edited && <span data-message-edited="true">ویرایش‌شده</span>}
      </div>
    );

    if (isEditing) {
      return (
        <div className="flex flex-col bg-accent-500/10 backdrop-blur-sm px-5 p-3.5 w-auto rounded-lg ml-auto">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="متن پیام ویرایش‌شده"
            className="w-full min-h-[80px] rounded-md bg-bolt-elements-bg-primary p-2 text-bolt-elements-textPrimary text-sm"
          />
          <div className="flex items-center gap-2 mt-2">
            <button
              type="button"
              onClick={submitEdit}
              disabled={!draft.trim()}
              className="i-ph:check text-base text-emerald-400 hover:text-emerald-300 transition-colors disabled:opacity-40"
              aria-label="ثبت ویرایش"
            />
            <button
              type="button"
              onClick={cancelEditing}
              className="i-ph:x text-base text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors"
              aria-label="انصراف از ویرایش"
            />
          </div>
        </div>
      );
    }

    if (Array.isArray(content)) {
      return (
        <div className="overflow-hidden flex flex-col gap-3 items-center ">
          <div className="flex flex-row items-start justify-center overflow-hidden shrink-0 self-start">
            {profile?.avatar || profile?.username ? (
              <div className="flex items-end gap-2">
                <img
                  src={profile.avatar}
                  alt={`${profile?.username || 'User'}`}
                  className="w-[25px] h-[25px] object-cover rounded-full"
                  loading="eager"
                  decoding="sync"
                />
                <span className="text-bolt-elements-textPrimary text-sm">
                  {profile?.username ? profile.username : ''}
                </span>
              </div>
            ) : (
              <div className="i-ph:user-fill text-accent-500 text-2xl" />
            )}
          </div>
          <div className="flex flex-col gap-4 bg-accent-500/10 backdrop-blur-sm p-3 py-3 w-auto rounded-lg mr-auto">
            {textContent && <Markdown html>{textContent}</Markdown>}
            {images.map((item, index) => (
              <img
                key={index}
                src={getFileUrl(item)}
                alt={`Image ${index + 1}`}
                className="max-w-full h-auto rounded-lg"
                style={{ maxHeight: '512px', objectFit: 'contain' }}
              />
            ))}
            {meta}
            {actions && <div className="flex justify-end">{actions}</div>}
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col bg-accent-500/10 backdrop-blur-sm px-5 p-3.5 w-auto rounded-lg ml-auto">
        <div className="flex gap-3.5 mb-4">
          {images.map((item, index) => (
            <div
              key={index}
              className="relative flex rounded-lg border border-bolt-elements-borderColor overflow-hidden"
            >
              <div className="h-16 w-16 bg-transparent outline-none">
                <img
                  src={getFileUrl(item)}
                  alt={`Image ${index + 1}`}
                  className="h-full w-full rounded-lg"
                  style={{ objectFit: 'fill' }}
                />
              </div>
            </div>
          ))}
        </div>
        <Markdown html>{textContent}</Markdown>
        {meta}
        {actions && <div className="flex justify-end mt-1">{actions}</div>}
      </div>
    );
  },
);

function stripMetadata(content: string) {
  const artifactRegex = /<boltArtifact\s+[^>]*>[\s\S]*?<\/boltArtifact>/gm;
  return content.replace(MODEL_REGEX, '').replace(PROVIDER_REGEX, '').replace(artifactRegex, '');
}
