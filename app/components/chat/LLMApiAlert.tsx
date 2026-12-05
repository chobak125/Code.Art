import { AnimatePresence, motion } from 'framer-motion';
import type { LlmErrorAlertType } from '~/types/actions';
import { classNames } from '~/utils/classNames';

interface Props {
  alert: LlmErrorAlertType;
  clearAlert: () => void;
}

export default function LlmErrorAlert({ alert, clearAlert }: Props) {
  const { title, description, provider, errorType } = alert;

  const getErrorIcon = () => {
    switch (errorType) {
      case 'account_auth':
        return 'i-ph:user-circle-duotone';
      case 'insufficient_credits':
        return 'i-ph:coins-duotone';
      case 'authentication':
        return 'i-ph:key-duotone';
      case 'rate_limit':
        return 'i-ph:clock-duotone';
      case 'quota':
        return 'i-ph:warning-circle-duotone';
      default:
        return 'i-ph:warning-duotone';
    }
  };

  const getErrorMessage = () => {
    switch (errorType) {
      case 'account_auth':
        return 'برای استفاده از دستیار ساخت برنامه در این پلتفرم، ابتدا باید وارد حساب کاربری CodeArt خود شوید.';
      case 'insufficient_credits':
        return 'موجودی اعتبار حساب شما کافی نیست. برای ادامه، یک اشتراک یا بسته اعتبار تهیه کنید.';
      case 'authentication':
        return `احراز هویت با ${provider} ناموفق بود. لطفاً کلید API را بررسی کنید.`;
      case 'rate_limit':
        return `سقف تعداد درخواست برای ${provider} پر شده است. کمی بعد دوباره تلاش کنید.`;
      case 'quota':
        return `اعتبار یا سهمیه حساب ${provider} به پایان رسیده است.`;
      default:
        return 'هنگام پردازش درخواست شما خطایی رخ داد.';
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20 }}
        transition={{ duration: 0.3 }}
        className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-4 mb-2"
      >
        <div className="flex items-start">
          <motion.div
            className="flex-shrink-0"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.2 }}
          >
            <div className={`${getErrorIcon()} text-xl text-bolt-elements-button-danger-text`}></div>
          </motion.div>

          <div className="ms-3 flex-1">
            <motion.h3
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.1 }}
              className="text-sm font-medium text-bolt-elements-textPrimary"
            >
              {title}
            </motion.h3>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="mt-2 text-sm text-bolt-elements-textSecondary"
            >
              <p>{getErrorMessage()}</p>

              {description && (
                <div className="text-xs text-bolt-elements-textSecondary p-2 bg-bolt-elements-background-depth-3 rounded mt-4 mb-4">
                  جزئیات: {description}
                </div>
              )}
            </motion.div>

            <motion.div
              className="mt-4"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
            >
              <div className="flex flex-wrap gap-2">
                {errorType === 'account_auth' && (
                  <a
                    href="/login"
                    className="px-3 py-1.5 rounded-md text-sm font-medium bg-accent-500 hover:bg-accent-600 text-white transition-colors"
                  >
                    ورود یا ثبت‌نام
                  </a>
                )}
                {errorType === 'insufficient_credits' && (
                  <a
                    href="/pricing"
                    className="px-3 py-1.5 rounded-md text-sm font-medium bg-accent-500 hover:bg-accent-600 text-white transition-colors"
                  >
                    خرید اشتراک یا شارژ اعتبار
                  </a>
                )}
                <button
                  onClick={clearAlert}
                  className={classNames(
                    'px-2 py-1.5 rounded-md text-sm font-medium',
                    'bg-bolt-elements-button-secondary-background',
                    'hover:bg-bolt-elements-button-secondary-backgroundHover',
                    'focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-bolt-elements-button-secondary-background',
                    'text-bolt-elements-button-secondary-text',
                  )}
                >
                  بستن
                </button>
              </div>
            </motion.div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
