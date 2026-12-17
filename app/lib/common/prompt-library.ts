import { getFineTunedPrompt } from './prompts/new-prompt';
import optimized from './prompts/optimized';
import type { ProjectDatabaseStatus } from './prompts/project-database';
import { getProjectToolPrompt } from './prompts/project-tools';
import { getTinyTimPrompt } from './prompts/tiny-tim';
import type { DesignScheme } from '~/types/design-scheme';

export interface PromptOptions {
  cwd: string;
  allowedHtmlElements: string[];
  modificationTagName: string;
  designScheme?: DesignScheme;
  projectTools?: boolean;
  projectDatabase?: ProjectDatabaseStatus;

  /** Conversation language for the canonical prompt policy; defaults to Persian/RTL. */
  isPersian?: boolean;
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
        getFineTunedPrompt(options.cwd, options.projectDatabase, options.designScheme, options.isPersian),
    },
    'tiny-tim': {
      label: 'فشرده و سریع (Tiny Tim)',
      description: 'بهینه‌شده برای مدل‌های کوچک‌تر با ساختار خلاصه و استانداردهای روز',
      get: (options) => getTinyTimPrompt(options.cwd, options.projectDatabase, options.designScheme, options.isPersian),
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
  static getPromptFromLibrary(promptId: string, options: PromptOptions): string {
    if (options.projectTools) {
      return getProjectToolPrompt(options);
    }

    const prompt = Object.hasOwn(this.library, promptId) ? this.library[promptId] : this.library.default;

    if (!prompt) {
      throw new Error(`No prompt template is registered for "${promptId}" and no default exists.`);
    }

    return prompt.get(options);
  }

  static getPropmtFromLibrary(promptId: string, options: PromptOptions): string {
    return this.getPromptFromLibrary(promptId, options);
  }
}
