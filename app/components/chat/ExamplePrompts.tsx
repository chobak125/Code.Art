import React from 'react';

const EXAMPLE_PROMPTS = [
  { text: 'یک سایت معرفی شخصی مدرن بساز' },
  { text: 'یک اپلیکیشن جستجوی دستور پخت بساز' },
  { text: 'یک وبلاگ با پشتیبانی از Markdown بساز' },
  { text: 'یک تابلوی کانبان (Kanban) با React طراحی کن' },
  { text: 'یک تایمر پومودورو مینیمال بساز' },
  { text: 'یک صفحه فرود (Landing Page) حرفه‌ای به زبان انگلیسی بساز' },
];

/**
 * Renders a collection of example prompt buttons that users can click to quickly start a conversation.
 */
export function ExamplePrompts(sendMessage?: { (event: React.UIEvent, messageInput?: string): void | undefined }) {
  return (
    <div id="examples" className="relative flex flex-col gap-9 w-full max-w-3xl mx-auto flex justify-center mt-6">
      <div
        className="flex flex-wrap justify-center gap-2"
        style={{
          animation: '.25s ease-out 0s 1 _fade-and-move-in_g2ptj_1 forwards',
        }}
      >
        {EXAMPLE_PROMPTS.map((examplePrompt, index: number) => {
          return (
            <button
              key={index}
              onClick={(event) => {
                sendMessage?.(event, examplePrompt.text);
              }}
              className="border border-bolt-elements-borderColor rounded-full bg-gray-50 hover:bg-gray-100 dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-purple-500/15 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary px-3 py-1 text-xs transition-theme"
            >
              {examplePrompt.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
