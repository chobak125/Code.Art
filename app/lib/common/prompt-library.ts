import { getFineTunedPrompt } from './prompts/new-prompt';
import optimized from './prompts/optimized';
import { getProjectToolPrompt } from './prompts/project-tools';
import { getTinyTimPrompt } from './prompts/tiny-tim';
import type { DesignScheme } from '~/types/design-scheme';

export interface PromptOptions {
  cwd: string;
  allowedHtmlElements: string[];
  modificationTagName: string;
  designScheme?: DesignScheme;
  projectTools?: boolean;
  supabase?: {
    isConnected: boolean;
    hasSelectedProject: boolean;
    credentials?: {
      anonKey?: string;
      supabaseUrl?: string;
    };
  };
}

export class PromptLibrary {
  static library: Record<
    string,
    {
      label: string;
      description: string;
      get: (options: PromptOptions) => string;
    }
  > = {
    default: {
      label: 'پرامپت پیش‌فرض',
      description: 'الگوی بهینه با کارایی بالاتر در استفاده از ابزارها و بازیابی خطا',
      get: (options) =>
        options.projectTools
          ? getProjectToolPrompt(options)
          : getFineTunedPrompt(options.cwd, options.supabase, options.designScheme),
    },
    'tiny-tim': {
      label: 'فشرده و سریع (Tiny Tim)',
      description: 'بهینه‌شده برای مدل‌های کوچک‌تر با ساختار خلاصه و استانداردهای روز',
      get: (options) => getTinyTimPrompt(options.cwd, options.supabase, options.designScheme),
    },
    'experimental-prompt': {
      label: 'پرامپت آزمایشی (کم‌مصرف)',
      description: 'نسخه آزمایشی برای کاهش مصرف توکن',
      get: (options) => optimized(options),
    },
  };
  static getList() {
    return Object.entries(this.library).map(([key, value]) => {
      const { label, description } = value;
      return {
        id: key,
        label,
        description,
      };
    });
  }
  static getPropmtFromLibrary(promptId: string, options: PromptOptions) {
    const prompt = this.library[promptId];

    if (!prompt) {
      throw 'Prompt Now Found';
    }

    return this.library[promptId]?.get(options);
  }
}
