import { useEffect, useState } from 'react';
import type { ElementInfo } from './Inspector';

const editableStyles = [
  { property: 'color', label: 'رنگ متن', type: 'color' },
  { property: 'background-color', label: 'رنگ پس‌زمینه', type: 'color' },
  { property: 'font-size', label: 'اندازه فونت', type: 'text' },
  { property: 'font-weight', label: 'ضخامت فونت', type: 'text' },
  { property: 'text-align', label: 'چینش متن', type: 'select' },
  { property: 'padding', label: 'فاصله داخلی', type: 'text' },
  { property: 'margin', label: 'فاصله خارجی', type: 'text' },
  { property: 'border-radius', label: 'گردی گوشه‌ها', type: 'text' },
  { property: 'width', label: 'عرض', type: 'text' },
  { property: 'height', label: 'ارتفاع', type: 'text' },
] as const;

const toColorInputValue = (value: string) => {
  if (/^#[\da-f]{6}$/i.test(value)) {
    return value;
  }

  const shortHex = /^#([\da-f]{3})$/i.exec(value);

  if (shortHex) {
    return `#${shortHex[1]
      .split('')
      .map((digit) => digit + digit)
      .join('')}`;
  }

  const rgbMatch = /^rgba?\(([^)]+)\)/i.exec(value);

  if (!rgbMatch) {
    return '#000000';
  }

  const channels = rgbMatch[1]
    .split(/[,/\s]+/)
    .filter(Boolean)
    .slice(0, 3);

  if (channels.length !== 3) {
    return '#000000';
  }

  return `#${channels
    .map((channel) => {
      const parsed = channel.endsWith('%') ? (Number.parseFloat(channel) * 255) / 100 : Number.parseFloat(channel);
      return Math.max(0, Math.min(255, Math.round(parsed)))
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
};

interface InspectorPanelProps {
  selectedElement: ElementInfo | null;
  onStyleChange: (property: string, value: string) => void;
  onTextChange: (value: string) => void;
  onApplyDirectly?: () => Promise<void>;
  isApplyingDirect?: boolean;
  onUndo: () => void;
  onReset: () => void;
  canUndo: boolean;
  onClose: () => void;
}

export const InspectorPanel = ({
  selectedElement,
  onStyleChange,
  onTextChange,
  onApplyDirectly,
  isApplyingDirect = false,
  onUndo,
  onReset,
  canUndo,
  onClose,
}: InspectorPanelProps) => {
  const [textValue, setTextValue] = useState('');

  useEffect(() => {
    setTextValue(selectedElement?.textContent ?? '');
  }, [selectedElement?.displayText, selectedElement?.textContent]);

  if (!selectedElement) {
    return null;
  }

  const currentValue = (property: string) =>
    selectedElement.visualEdits?.find((edit) => edit.property === property)?.value ??
    selectedElement.styles[property] ??
    '';

  return (
    <aside className="absolute end-3 top-14 z-30 flex max-h-[calc(100%-4.25rem)] w-72 flex-col overflow-hidden rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 shadow-2xl">
      <header className="flex items-center justify-between border-b border-bolt-elements-borderColor px-3 py-2.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-bolt-elements-textPrimary">ویرایش بصری</h3>
          <p className="truncate font-mono text-xs text-bolt-elements-textTertiary" dir="ltr">
            {selectedElement.tagName.toLowerCase()}
            {selectedElement.id
              ? `#${selectedElement.id}`
              : selectedElement.className
                ? `.${selectedElement.className.split(' ')[0]}`
                : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن ویرایش بصری"
          className="rounded bg-bolt-elements-background-depth-1 p-1 text-bolt-elements-textSecondary transition-colors hover:bg-bolt-elements-background-depth-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          ×
        </button>
      </header>

      <div className="overflow-y-auto p-3">
        <label className="mb-3 block text-xs font-medium text-bolt-elements-textSecondary">
          متن المان
          <input
            value={textValue}
            disabled={selectedElement.hasChildElements}
            onChange={(event) => {
              setTextValue(event.target.value);
              onTextChange(event.target.value);
            }}
            className="mt-1 w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-sm text-bolt-elements-textPrimary outline-none focus:border-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="متن المان"
          />
          {selectedElement.hasChildElements && (
            <span className="mt-1 block text-[10px] text-bolt-elements-textTertiary">
              ویرایش متن برای المان‌های دارای تگ‌های تودرتو غیرفعال است.
            </span>
          )}
        </label>

        <div className="space-y-2.5">
          {editableStyles.map(({ property, label, type }) => {
            const value = currentValue(property);

            return (
              <label
                key={property}
                className="flex items-center justify-between gap-3 text-xs text-bolt-elements-textSecondary"
              >
                <span>{label}</span>
                {type === 'select' ? (
                  <select
                    value={value}
                    onChange={(event) => onStyleChange(property, event.target.value)}
                    className="w-32 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-xs text-bolt-elements-textPrimary"
                    aria-label={label}
                  >
                    <option value="">پیش‌فرض</option>
                    <option value="left">چپ</option>
                    <option value="center">وسط</option>
                    <option value="right">راست</option>
                    <option value="justify">تراز کامل</option>
                  </select>
                ) : type === 'color' ? (
                  <div className="flex w-32 items-center gap-1.5">
                    <input
                      type="color"
                      value={toColorInputValue(value)}
                      onChange={(event) => onStyleChange(property, event.target.value)}
                      aria-label={label}
                      className="h-7 w-8 cursor-pointer rounded border border-bolt-elements-borderColor bg-transparent p-0.5"
                    />
                    <span className="truncate font-mono text-[10px]" dir="ltr" title={value}>
                      {value || '—'}
                    </span>
                  </div>
                ) : (
                  <input
                    dir="ltr"
                    value={value}
                    onChange={(event) => onStyleChange(property, event.target.value)}
                    aria-label={label}
                    className="w-32 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 font-mono text-xs text-bolt-elements-textPrimary outline-none focus:border-blue-500"
                  />
                )}
              </label>
            );
          })}
        </div>

        {selectedElement.visualEdits?.length ? (
          <div className="mt-3 space-y-2">
            {onApplyDirectly && (
              <button
                type="button"
                disabled={isApplyingDirect}
                onClick={() => void onApplyDirectly()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                <span className="i-ph:lightning-duotone text-sm" />
                <span>
                  {isApplyingDirect
                    ? 'در حال ثبت روی کد...'
                    : `اعمال مستقیم روی کد (${selectedElement.visualEdits.length} تغییر · ۰ کردیت)`}
                </span>
              </button>
            )}
            <p className="text-[11px] text-bolt-elements-textSecondary">
              تغییرات با دکمه بالا بدون مصرف کردیت و آنی در کد ثبت می‌شوند، یا می‌توانید در چت توضیح بیشتری بدهید.
            </p>
          </div>
        ) : (
          <p className="mt-3 text-[11px] text-bolt-elements-textTertiary">
            متن یا استایل را تغییر دهید و بدون مصرف کردیت مستقیماً در کد پروژه ذخیره کنید.
          </p>
        )}
      </div>

      <footer className="flex gap-2 border-t border-bolt-elements-borderColor p-2.5">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className="flex-1 appearance-none rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-xs font-medium text-bolt-elements-textPrimary transition-colors hover:bg-bolt-elements-background-depth-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:cursor-not-allowed disabled:text-bolt-elements-textSecondary disabled:opacity-100"
        >
          واگردانی
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={!selectedElement.visualEdits?.length}
          className="flex-1 appearance-none rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-1.5 text-xs font-medium text-bolt-elements-textPrimary transition-colors hover:bg-bolt-elements-background-depth-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:cursor-not-allowed disabled:text-bolt-elements-textSecondary disabled:opacity-100"
        >
          بازنشانی پیش‌نمایش
        </button>
      </footer>
    </aside>
  );
};
