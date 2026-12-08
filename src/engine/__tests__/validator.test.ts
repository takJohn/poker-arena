import { describe, expect, it } from 'vitest';
import { getFallbackAction, validateAction } from '../validator.js';
import type { LegalActions } from '../types.js';

const FACING_BET: LegalActions = {
  canFold: true,
  canCheck: false,
  canCall: true,
  callAmount: 40,
  canRaise: true,
  minRaiseTo: 80,
  maxRaiseTo: 500,
};

const CAN_CHECK: LegalActions = {
  canFold: false,
  canCheck: true,
  canCall: false,
  callAmount: 0,
  canRaise: true,
  minRaiseTo: 20,
  maxRaiseTo: 500,
};

describe('Action Validator & Fallback', () => {
  it('accepts valid call and raise actions within bounds', () => {
    const callRes = validateAction(
      { action: 'call', amount: 0, private_thought: 'Calling', table_talk: '' },
      FACING_BET
    );
    expect(callRes.valid).toBe(true);

    const raiseRes = validateAction(
      { action: 'raise', amount: 120, private_thought: 'Raising', table_talk: 'Pressure!' },
      FACING_BET
    );
    expect(raiseRes.valid).toBe(true);
    if (raiseRes.valid) {
      expect(raiseRes.action.amount).toBe(120);
    }
  });

  it('rejects illegal check when facing a bet', () => {
    const res = validateAction({ action: 'check', private_thought: '', table_talk: '' }, FACING_BET);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.error).toMatch(/face a bet/i);
    }
  });

  it('rejects illegal fold when check is free', () => {
    const res = validateAction({ action: 'fold', private_thought: '', table_talk: '' }, CAN_CHECK);
    expect(res.valid).toBe(false);
  });

  it('rejects raise below minRaiseTo, above maxRaiseTo, or non-integer', () => {
    expect(validateAction({ action: 'raise', amount: 60 }, FACING_BET).valid).toBe(false);
    expect(validateAction({ action: 'raise', amount: 600 }, FACING_BET).valid).toBe(false);
    expect(validateAction({ action: 'raise', amount: 85.5 }, FACING_BET).valid).toBe(false);
  });

  it('rejects raise when canRaise is false (e.g. opponent all-in)', () => {
    const res = validateAction(
      { action: 'raise', amount: 100 },
      { ...FACING_BET, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0 }
    );
    expect(res.valid).toBe(false);
  });

  it('fallback checks if legal, otherwise folds', () => {
    expect(getFallbackAction(CAN_CHECK, 'bad json').action).toBe('check');
    expect(getFallbackAction(FACING_BET, 'bad json').action).toBe('fold');
  });
});
