/*
 * Maximum tokens for response generation (updated for modern model capabilities)
 * This serves as a fallback when model-specific limits are unavailable
 * Modern models like Claude 3.5, GPT-4o, and Gemini Pro support 128k+ tokens
 */
export const MAX_TOKENS = 128000;

/*
 * Provider-specific default completion token limits
 * Used as fallbacks when model doesn't specify maxCompletionTokens
 */
export const PROVIDER_COMPLETION_LIMITS: Record<string, number> = {
  OpenAI: 16384, // Modern GPT-4o / GPT-5 / o-series output ceiling
  Github: 8192, // GitHub Models
  Anthropic: 64000, // Claude 4 models (Opus: 32k, Sonnet: 64k)
  Google: 16384, // Gemini 2.5 Pro/Flash
  Cohere: 4096,
  DeepSeek: 16384,
  Groq: 8192,
  HuggingFace: 8192,
  Mistral: 8192,
  Ollama: 8192,
  OpenRouter: 4096, // Pinned deliberately to stay within affordable limited-balance OpenRouter budgets
  Perplexity: 8192,
  Together: 8192,
  xAI: 16384,
  LMStudio: 8192,
  OpenAILike: 16384,
  AmazonBedrock: 16384,
  Hyperbolic: 8192,
};

/*
 * Reasoning models that require maxCompletionTokens instead of maxTokens
 * These models use internal reasoning tokens and have different API parameter requirements
 */
export function isReasoningModel(modelName: string): boolean {
  return /^(o1|o3|o4|gpt-5|gpt-6)/i.test(modelName) || /(deepseek-r1|thinking|gemini-2\.5)/i.test(modelName);
}

// limits the number of model responses that can be returned in a single request
export const MAX_RESPONSE_SEGMENTS = 2;

export interface File {
  type: 'file';
  content: string;
  isBinary: boolean;
  isLocked?: boolean;
  lockedByFolder?: string;
}

export interface Folder {
  type: 'folder';
  isLocked?: boolean;
  lockedByFolder?: string;
}

type Dirent = File | Folder;

export type FileMap = Record<string, Dirent | undefined>;

export const IGNORE_PATTERNS = [
  'node_modules/**',
  '.git/**',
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
  '**/*lock.json',
  '**/*lock.yml',
];
