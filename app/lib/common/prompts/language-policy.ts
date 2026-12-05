/**
 * Shared language policy inserted into CodeArt system prompts so the assistant
 * responds to the user in their conversation language (e.g. fluent natural Persian)
 * while building generated applications in whatever target language and text
 * direction (LTR or RTL) the user requested or implied.
 */
export const LANGUAGE_SEPARATION_POLICY = `
<language_policy>
  CRITICAL — CONVERSATION LANGUAGE VS. GENERATED APPLICATION LANGUAGE:
  1. Conversation & explanations: Always communicate with the user (status updates, questions, plans, summaries) in the exact natural language of the user's prompt. If the user writes in Persian (Farsi), respond in fluent, natural, non-robotic Persian.
  2. Generated website/app content: The CodeArt UI is Persian, and the user may converse with you in Persian, English, or another language. NEVER assume the generated website/application itself must be in Persian unless the user asked for a Persian/Farsi app or wrote the desired app UI copy in Persian.
  3. Match target locale & direction accurately:
     - If the user asks for an English site/app (or asks in Persian "یه سایت انگلیسی برای ... بساز"), write ALL visible app copy, labels, headings, placeholders, HTML \`lang="en" dir="ltr"\`, and typography in clean idiomatic English with LTR layout.
     - If the user asks for a Persian site/app (or bilingual EN/FA), set \`lang="fa" dir="rtl"\` (or dynamic toggleable \`dir\` / locale switching), use logical CSS properties (\`ms-\`, \`me-\`, \`ps-\`, \`pe-\`, \`start-\`, \`end-\`), and Persian typography cleanly.
     - Never leak Persian strings into an English app, and never mix untranslated English boilerplate into a Persian app.
</language_policy>
`;
