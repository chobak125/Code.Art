/**
 * Unicode-safe text utilities shared by every transport (API, Web Codex,
 * Desktop Codex).
 *
 * Plain `String.prototype.slice` counts UTF-16 code units, so it happily cuts
 * through a surrogate pair (emoji such as `😀`), a ZWJ emoji sequence
 * (`👨‍👩‍👧`), or a combining mark, producing mojibake or an invalid string.
 * Persian and Arabic text is especially fragile because a single visual glyph
 * can span several code points (base letter + diacritics).
 *
 * Every truncation in the canonical prompt pipeline must therefore go through a
 * code-point (grapheme-aware) budget. This module is the single source for that
 * behavior so no caller is allowed to fall back to raw `.slice`.
 */

/** True when the runtime exposes `Intl.Segmenter` for grapheme clustering. */
function hasSegmenter(): boolean {
  return typeof Intl !== 'undefined' && typeof (Intl as { Segmenter?: unknown }).Segmenter === 'function';
}

/**
 * Counts Unicode code points (not UTF-16 code units). A surrogate pair counts
 * as one code point, matching the budget semantics required by the plan.
 */
export function countCodePoints(text: string): number {
  let count = 0;

  // Iterating a string yields code points, so surrogate pairs count once.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const _codePoint of text) {
    count++;
  }

  return count;
}

interface GraphemeIteratorResult {
  segment: string;
  codePoints: number;
}

/**
 * Yields grapheme clusters (falling back to single code points when
 * `Intl.Segmenter` is unavailable) so truncation never splits a visual glyph.
 */
function* iterateClusters(text: string): Generator<GraphemeIteratorResult> {
  if (hasSegmenter()) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

    for (const part of segmenter.segment(text)) {
      yield { segment: part.segment, codePoints: countCodePoints(part.segment) };
    }

    return;
  }

  for (const codePoint of text) {
    yield { segment: codePoint, codePoints: 1 };
  }
}

export interface TruncateOptions {
  /**
   * Ellipsis / marker appended when truncation happens. Its own code-point cost
   * is subtracted from the budget so the result never exceeds `maxCodePoints`.
   * Defaults to a single-character Unicode ellipsis.
   */
  suffix?: string;
}

/**
 * Truncates `text` to at most `maxCodePoints` code points without ever splitting
 * a grapheme cluster (emoji, ZWJ sequences, combining marks). Returns the input
 * unchanged when it already fits.
 *
 * @throws never; a non-positive budget returns the suffix (or empty string).
 */
export function truncateToCodePointBudget(text: string, maxCodePoints: number, options: TruncateOptions = {}): string {
  if (typeof text !== 'string' || text.length === 0) {
    return text;
  }

  const suffix = options.suffix ?? '…';
  const total = countCodePoints(text);

  if (total <= maxCodePoints) {
    return text;
  }

  const suffixCost = countCodePoints(suffix);
  const target = Math.max(0, maxCodePoints - suffixCost);

  let used = 0;
  let result = '';

  for (const cluster of iterateClusters(text)) {
    if (used + cluster.codePoints > target) {
      break;
    }

    result += cluster.segment;
    used += cluster.codePoints;
  }

  return `${result}${suffix}`;
}

/**
 * Head/tail preserving truncation for long conversation blocks: keeps the first
 * `headCodePoints` and last `tailCodePoints` code points and replaces the
 * omitted middle with a marker that reports how many code points were dropped.
 * Never splits a grapheme cluster.
 */
export function truncateMiddleCodePoints(
  text: string,
  headCodePoints: number,
  tailCodePoints: number,
  marker?: string,
): string {
  const total = countCodePoints(text);

  if (total <= headCodePoints + tailCodePoints) {
    return text;
  }

  const head = takeClusters(text, headCodePoints);
  const tail = takeClustersFromEnd(text, tailCodePoints);
  const omitted = total - headCodePoints - tailCodePoints;
  const middle = marker ?? `[… ${omitted} code points omitted …]`;

  return `${head}${middle}${tail}`;
}

function takeClusters(text: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) {
    return '';
  }

  let used = 0;
  let result = '';

  for (const cluster of iterateClusters(text)) {
    if (used + cluster.codePoints > maxCodePoints) {
      break;
    }

    result += cluster.segment;
    used += cluster.codePoints;
  }

  return result;
}

function takeClustersFromEnd(text: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) {
    return '';
  }

  const clusters: GraphemeIteratorResult[] = [];

  let total = 0;

  for (const cluster of iterateClusters(text)) {
    clusters.push(cluster);
    total += cluster.codePoints;
  }

  let used = 0;
  let result = '';

  for (let index = clusters.length - 1; index >= 0; index--) {
    const cluster = clusters[index];

    if (used + cluster.codePoints > maxCodePoints) {
      break;
    }

    result = cluster.segment + result;
    used += cluster.codePoints;
  }

  void total;

  return result;
}

/**
 * Returns true when the string contains no lone (unpaired) surrogate code
 * units, i.e. it is a valid Unicode string. Used by tests to prove truncation
 * never corrupts emoji or RTL text.
 */
export function hasNoLoneSurrogates(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);

      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return false;
      }

      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }

  return true;
}
