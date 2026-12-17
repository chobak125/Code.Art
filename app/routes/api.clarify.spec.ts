import { describe, expect, it } from 'vitest';
import { buildClarifyLlmPrompt, parseDynamicDiscoveryJson } from './api.clarify';

describe('api.clarify material-ambiguity contract', () => {
  it('allows up to 4 focused questions when a model returns a multi-question plan', () => {
    const result = parseDynamicDiscoveryJson(
      JSON.stringify({
        needsClarification: true,
        understanding: 'A booking product with several unresolved business rules.',
        questions: [
          { id: 'q1', category: 'product', question: 'Can bookings overlap?', options: ['Yes', 'No'] },
          { id: 'q2', category: 'design', question: 'Which palette?', options: ['Blue', 'Green'] },
          { id: 'q3', category: 'architecture', question: 'Which auth provider?', options: ['Email', 'Phone'] },
          { id: 'q4', category: 'product', question: 'Multi-language?', options: ['Yes', 'No'] },
        ],
      }),
    );

    expect(result?.needsClarification).toBe(true);
    expect(result?.questions).toHaveLength(4);
    expect(result?.questions[0]?.question).toBe('Can bookings overlap?');
  });

  it('caps questions at 4 even when the model returns more', () => {
    const result = parseDynamicDiscoveryJson(
      JSON.stringify({
        needsClarification: true,
        understanding: 'Too many questions.',
        questions: Array.from({ length: 8 }, (_, i) => ({
          id: `q${i}`,
          question: `Question ${i}?`,
          options: ['A', 'B'],
        })),
      }),
    );

    expect(result?.questions).toHaveLength(4);
  });

  it('returns understanding summary up to 1000 characters', () => {
    const longSummary = 'A'.repeat(1500);

    const result = parseDynamicDiscoveryJson(
      JSON.stringify({
        needsClarification: true,
        understanding: longSummary,
        questions: [{ id: 'q1', question: 'Test?', options: ['A', 'B'] }],
      }),
    );

    expect(result?.understanding).toHaveLength(1000);
  });

  it('prompt instructs intent classification and multi-question generation', () => {
    const prompt = buildClarifyLlmPrompt('Build a calculator with history and keyboard input.');

    expect(prompt).toContain('INTENT CLASSIFICATION');
    expect(prompt).toContain('1 to 4 focused questions');
    expect(prompt).toContain('UNDERSTANDING SUMMARY');
    expect(prompt).not.toContain('Lovable');
    expect(prompt).not.toContain('exactly ONE short, focused question');
  });
});
