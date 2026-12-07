import { describe, expect, it } from 'vitest';
import { buildSilentAutoHealPrompt, createAutoHealState, evaluateAutoHealAttempt } from './auto-heal-controller';

describe('auto-heal-controller', () => {
  it('allows up to 3 bounded attempts and escalates on attempt 2+', () => {
    let state = createAutoHealState(3);

    const r1 = evaluateAutoHealAttempt(state, 'Error A in App.tsx:10');
    expect(r1.decision.shouldHeal).toBe(true);
    expect(r1.decision.attemptNumber).toBe(1);
    expect(r1.decision.escalateToStrongModel).toBe(false);
    state = r1.nextState;

    const r2 = evaluateAutoHealAttempt(state, 'Error B in Header.tsx:22');
    expect(r2.decision.shouldHeal).toBe(true);
    expect(r2.decision.attemptNumber).toBe(2);
    expect(r2.decision.escalateToStrongModel).toBe(true);
    state = r2.nextState;

    const r3 = evaluateAutoHealAttempt(state, 'Error C in Chart.tsx:5');
    expect(r3.decision.shouldHeal).toBe(true);
    expect(r3.decision.attemptNumber).toBe(3);
    state = r3.nextState;

    const r4 = evaluateAutoHealAttempt(state, 'Error D');
    expect(r4.decision.shouldHeal).toBe(false);
    expect(r4.decision.reason).toBe('max-attempts-reached');
  });

  it('stops early on repeated identical error loops', () => {
    let state = createAutoHealState(3);
    state = evaluateAutoHealAttempt(state, 'Same crash on line 10').nextState;
    state = evaluateAutoHealAttempt(state, 'Same crash on line 12').nextState;

    const repeated = evaluateAutoHealAttempt(state, 'Same crash on line 15');
    expect(repeated.decision.shouldHeal).toBe(false);
    expect(repeated.decision.reason).toBe('duplicate-error-loop');
  });

  it('formats a structured silent auto-heal prompt', () => {
    const prompt = buildSilentAutoHealPrompt('Unwired <Switch> in App.tsx', 1, 3);
    expect(prompt).toContain('ATTEMPT 1/3');
    expect(prompt).toContain('Unwired <Switch>');
    expect(prompt).toContain('@ts-nocheck');
  });
});
