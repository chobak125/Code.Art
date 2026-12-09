import { describe, expect, it } from 'vitest';
import { buildClarifyLlmPrompt, parseDynamicDiscoveryJson } from './api.clarify';

describe('api.clarify material-ambiguity contract', () => {
  it('asks at most one focused question even when a model returns a questionnaire', () => {
    const result = parseDynamicDiscoveryJson(
      JSON.stringify({
        needsClarification: true,
        understanding: 'A booking product with one unresolved business rule.',
        questions: [
          { id: 'q1', category: 'product', question: 'Can bookings overlap?', options: ['Yes', 'No'] },
          { id: 'q2', category: 'design', question: 'Which palette?', options: ['Blue', 'Green'] },
        ],
      }),
    );

    expect(result?.needsClarification).toBe(true);
    expect(result?.questions).toHaveLength(1);
    expect(result?.questions[0]?.question).toBe('Can bookings overlap?');
  });

  it('does not force generic design questions for otherwise clear requests', () => {
    const prompt = buildClarifyLlmPrompt('Build a calculator with history and keyboard input.');

    expect(prompt).toContain('exactly ONE short, focused question');
    expect(prompt).toContain('never force a design/palette question');
    expect(prompt).not.toContain('generate 2 to 4');
  });
});
