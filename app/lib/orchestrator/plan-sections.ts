import type { StructuredPlan } from './plan-protocol';

/**
 * Section-scoped plan revision.
 *
 * Editing a plan used to be all-or-nothing: one comment anywhere sent the whole
 * document back to the model, which happily rewrote sections the user never
 * mentioned. This module makes a comment *surgical*: the target section is the
 * only region the model may touch, the merge is a deterministic slice splice,
 * and every other section is verified byte-for-byte before the new revision is
 * accepted. Anything else fails loudly instead of silently rewriting the plan.
 */

export interface PlanSection {
  /** Stable, deterministic id derived from the heading text and its position. */
  id: string;

  /** Synthetic id for content that appears before the first heading. */
  isPreamble: boolean;
  level: number;
  heading: string;

  /** Character offsets into the plan markdown; `end` is exclusive. */
  start: number;
  end: number;

  /** Heading line plus body, exactly as it appears in the document. */
  text: string;
  body: string;
}

export interface SectionMergeResult {
  ok: boolean;
  markdown: string;

  /** Populated when `ok` is false; the caller must surface it, not retry blindly. */
  error?: string;

  /** Ids whose bytes are provably unchanged after the merge. */
  untouchedSectionIds: string[];
}

const HEADING_LINE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

function slugify(heading: string): string {
  return (
    heading
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'section'
  );
}

/**
 * Split a plan into sections. Fenced code blocks are skipped so a `#` inside a
 * snippet is never mistaken for a heading.
 */
export function splitPlanSections(markdown: string): PlanSection[] {
  const lines = markdown.split('\n');
  const boundaries: Array<{ index: number; level: number; heading: string }> = [];

  let fence: string | null = null;
  let lineStart = 0;

  for (const line of lines) {
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line);

    if (fenceMatch) {
      const marker = fenceMatch[1][0];

      if (!fence) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }

      lineStart += line.length + 1;
      continue;
    }

    if (!fence) {
      const heading = HEADING_LINE.exec(line);

      if (heading) {
        boundaries.push({ index: lineStart, level: heading[1].length, heading: heading[2] });
      }
    }

    lineStart += line.length + 1;
  }

  const sections: PlanSection[] = [];

  if (boundaries.length === 0 || boundaries[0].index > 0) {
    const end = boundaries.length > 0 ? boundaries[0].index : markdown.length;
    const text = markdown.slice(0, end);

    if (text.trim()) {
      sections.push({
        id: 's0-overview',
        isPreamble: true,
        level: 1,
        heading: text.trim().split('\n')[0].slice(0, 60),
        start: 0,
        end,
        text,
        body: text,
      });
    }
  }

  /*
   * Ids are indexed by heading order only, never by position in `sections`, so
   * the presence or absence of a preamble cannot shift every later id.
   */
  for (let i = 0; i < boundaries.length; i++) {
    const boundary = boundaries[i];
    const end = i + 1 < boundaries.length ? boundaries[i + 1].index : markdown.length;
    const text = markdown.slice(boundary.index, end);
    const firstLineEnd = text.indexOf('\n');

    sections.push({
      id: `s${i + 1}-${slugify(boundary.heading)}`,
      isPreamble: false,
      level: boundary.level,
      heading: boundary.heading,
      start: boundary.index,
      end,
      text,
      body: firstLineEnd === -1 ? '' : text.slice(firstLineEnd + 1),
    });
  }

  return sections;
}

export function findPlanSection(sections: PlanSection[], id: string): PlanSection | undefined {
  return sections.find((section) => section.id === id);
}

/**
 * Prompt for one section. It is deliberately narrow: the model sees the whole
 * document for context but is told that only the target block is its output, and
 * is shown exactly which text will replace which.
 */
export function buildSectionRevisionPrompt(input: {
  plan: StructuredPlan;
  section: PlanSection;
  comment: string;
  selectedText?: string;
  workspaceContext?: string;
}): string {
  const focus = input.selectedText?.trim()
    ? `The user highlighted this exact passage inside the section, so answer their comment about it specifically:\n"""\n${input.selectedText.trim().slice(0, 1500)}\n"""`
    : 'The comment applies to the section as a whole.';

  return [
    'You are CodeArt Principal Product & Software Architect revising ONE section of an implementation plan.',
    '',
    'HARD SCOPE RULES:',
    '- Rewrite ONLY the section quoted below. Do not output, mention or reinterpret any other section.',
    '- Keep the same heading level and the same kind of document (Markdown). You may rename the heading text if the change makes the old title wrong.',
    '- Preserve everything the user did not ask to change inside this section: same language, same conventions, same decisions.',
    `- Stay inside the user's language (Persian if the plan is Persian, English if English).`,
    '- Do NOT add meta commentary, greetings, explanations about what you changed, or code fences around the document.',
    '- Output ONLY the revised section, starting with its heading line.',
    '',
    `Section to revise: "${input.section.heading}" (level ${input.section.level})`,
    focus,
    '',
    `<user_comment>\n${input.comment.trim().slice(0, 2000)}\n</user_comment>`,
    '',
    '<current_section>',
    input.section.text.trimEnd(),
    '</current_section>',
    '',
    '<plan_for_context_do_not_copy>',
    input.plan.markdown.slice(0, 12_000),
    '</plan_for_context_do_not_copy>',
    input.workspaceContext ? `\n${input.workspaceContext.slice(0, 6000)}` : '',
  ].join('\n');
}

function stripOuterFence(raw: string): string {
  const text = raw.trim();
  const fence = /^(```+|~~~+)([a-z]*)\s*\n([\s\S]*?)\n\s*\1\s*$/i.exec(text);

  return fence ? fence[3].trim() : text;
}

/**
 * Validate and normalize the model's answer into a replacement block.
 */
export function normalizeRevisedSection(raw: string, section: PlanSection): { text?: string; error?: string } {
  const cleaned = stripOuterFence(String(raw ?? ''));

  if (!cleaned) {
    return { error: 'مدل محتوای جایگزینی برای این بخش برنگرداند.' };
  }

  const lines = cleaned.split('\n');
  const headingIndex = lines.findIndex((line) => HEADING_LINE.test(line));

  if (headingIndex === -1) {
    return { error: 'خروجی مدل با سرفصل بخش شروع نشد، بنابراین قابل جایگزینی ایمن نیست.' };
  }

  const heading = HEADING_LINE.exec(lines[headingIndex])!;

  if (heading[1].length !== section.level) {
    return {
      error: `سطح سرفصل عوض شد (انتظار ${'#'.repeat(section.level)}، دریافت ${heading[1]}). ساختار پلن باید ثابت بماند.`,
    };
  }

  for (let i = headingIndex + 1; i < lines.length; i++) {
    const other = HEADING_LINE.exec(lines[i]);

    if (other && other[1].length <= section.level) {
      return {
        error: 'مدل بیش از یک بخش تولید کرد؛ فقط همان بخشی که نظر روی آن نوشته شده قابل بازنویسی است.',
      };
    }
  }

  const body = lines.slice(headingIndex).join('\n').trimEnd();
  const ceiling = Math.max(section.text.trimEnd().length * 3 + 400, 1400);

  if (body.length > ceiling) {
    return { error: 'بازنویسی بخش خیلی بلندتر از متن اصلی شد؛ برای جلوگیری از تورم پلن رد شد.' };
  }

  return { text: body };
}

/**
 * Splice the revised section into the document and prove that every other
 * section survived byte-for-byte. A failed proof returns the original text.
 */
export function mergeSectionRevision(input: {
  markdown: string;
  sections: PlanSection[];
  sectionId: string;
  revisedSection: string;
}): SectionMergeResult {
  const target = findPlanSection(input.sections, input.sectionId);

  if (!target) {
    return {
      ok: false,
      markdown: input.markdown,
      untouchedSectionIds: [],
      error: 'بخش مورد نظر در پلن فعلی پیدا نشد.',
    };
  }

  const normalized = normalizeRevisedSection(input.revisedSection, target);

  if (!normalized.text) {
    return { ok: false, markdown: input.markdown, untouchedSectionIds: [], error: normalized.error };
  }

  /*
   * The whitespace that used to close the section is restored verbatim, so the
   * merge never rewrites bytes outside the target block. A last section that ran
   * to end-of-document without a trailing newline must not grow one.
   */
  const originalTrailing = target.text.slice(target.text.trimEnd().length);
  const hasSuffix = input.markdown.slice(target.end).length > 0;
  const separator = originalTrailing || (hasSuffix ? '\n\n' : '');
  const merged = input.markdown.slice(0, target.start) + normalized.text + separator + input.markdown.slice(target.end);
  const mergedSections = splitPlanSections(merged);
  const mergedById = new Map(mergedSections.map((section) => [section.id, section]));
  const untouched: string[] = [];

  for (const section of input.sections) {
    if (section.id === target.id) {
      continue;
    }

    if (mergedById.get(section.id)?.text !== section.text) {
      return {
        ok: false,
        markdown: input.markdown,
        untouchedSectionIds: [],
        error: `بخش «${section.heading}» بدون درخواست تغییر کرد؛ ادغام رد شد.`,
      };
    }

    untouched.push(section.id);
  }

  return { ok: true, markdown: merged, untouchedSectionIds: untouched };
}

/** One bounded retry, then the failure is reported to the user instead of looping. */
export const SECTION_REVISION_MAX_ATTEMPTS = 2;
