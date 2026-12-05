import { memo } from 'react';
import { classNames } from '~/utils/classNames';

interface PanelHeaderProps {
  className?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  children: React.ReactNode;
}

export const PanelHeader = memo(({ className, dir, children }: PanelHeaderProps) => {
  return (
    <div
      dir={dir}
      className={classNames(
        'flex items-center gap-2 bg-bolt-elements-background-depth-2 text-bolt-elements-textSecondary border-b border-bolt-elements-borderColor px-4 py-1 min-h-[34px] text-sm',
        className,
      )}
    >
      {children}
    </div>
  );
});
