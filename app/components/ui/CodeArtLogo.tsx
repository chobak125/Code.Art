import { classNames } from '~/utils/classNames';

interface CodeArtLogoProps {
  className?: string;
  showWordmark?: boolean;
}

export function CodeArtLogo({ className, showWordmark = true }: CodeArtLogoProps) {
  return (
    <span className={classNames('inline-flex items-center gap-2 select-none', className)} dir="ltr">
      <svg
        width="26"
        height="26"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="codeart-grad" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="28" height="28" rx="8" fill="url(#codeart-grad)" />
        <path
          d="M12.5 11L7.5 16L12.5 21M19.5 11L24.5 16L19.5 21M17.2 9.5L14.8 22.5"
          stroke="white"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark && (
        <span className="text-xl font-bold tracking-tight text-bolt-elements-textPrimary">
          Code<span className="text-purple-500 dark:text-purple-400">Art</span>
        </span>
      )}
    </span>
  );
}
