import type { ActionType, LegalActions, PlayerAction } from './types.js';

const VALID_ACTIONS = new Set<ActionType>(['fold', 'check', 'call', 'raise']);

export type ValidationResult =
  | { valid: true; action: PlayerAction }
  | { valid: false; error: string };

/**
 * Strictly validates a candidate PlayerAction against the current LegalActions.
 * Returns exact, actionable error messages suitable for LLM retry feedback.
 */
export function validateAction(raw: unknown, legal: LegalActions): ValidationResult {
  if (raw === null || typeof raw !== 'object') {
    return { valid: false, error: 'Response must be a JSON object.' };
  }

  const candidate = raw as Record<string, unknown>;
  const action = candidate.action;

  if (typeof action !== 'string' || !VALID_ACTIONS.has(action as ActionType)) {
    return {
      valid: false,
      error: `Invalid action "${String(action)}". Must be one of: fold, check, call, raise.`,
    };
  }

  const typedAction = action as ActionType;

  if (typedAction === 'fold' && !legal.canFold) {
    return {
      valid: false,
      error: 'Illegal action "fold": you are not facing a bet and can check for free.',
    };
  }

  if (typedAction === 'check' && !legal.canCheck) {
    return {
      valid: false,
      error: `Illegal action "check": you face a bet of ${legal.callAmount} chips. You must call, raise, or fold.`,
    };
  }

  if (typedAction === 'call' && !legal.canCall) {
    return {
      valid: false,
      error: 'Illegal action "call": there is no bet to call. You may check or raise.',
    };
  }

  let validatedAmount: number | undefined;

  if (typedAction === 'raise') {
    if (!legal.canRaise) {
      return {
        valid: false,
        error: 'Illegal action "raise": raising is not available in this situation (opponent is all-in or you lack chips to raise).',
      };
    }

    const amount = candidate.amount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount)) {
      return {
        valid: false,
        error: `Illegal raise amount "${String(amount)}": amount must be an integer between ${legal.minRaiseTo} and ${legal.maxRaiseTo} (total street bet).`,
      };
    }

    if (amount < legal.minRaiseTo || amount > legal.maxRaiseTo) {
      return {
        valid: false,
        error: `Illegal raise amount ${amount}: total street bet must be between ${legal.minRaiseTo} and ${legal.maxRaiseTo}.`,
      };
    }

    validatedAmount = amount;
  }

  const privateThought =
    typeof candidate.private_thought === 'string' ? candidate.private_thought.trim() : '';
  const tableTalk =
    typeof candidate.table_talk === 'string' ? candidate.table_talk.trim() : '';
  const scratchpadUpdate =
    typeof candidate.scratchpad_update === 'string' ? candidate.scratchpad_update.trim() : undefined;

  return {
    valid: true,
    action: {
      action: typedAction,
      amount: validatedAmount,
      private_thought: privateThought,
      table_talk: tableTalk,
      scratchpad_update: scratchpadUpdate,
      usage: candidate.usage as PlayerAction['usage'],
      usedFallback: Boolean(candidate.usedFallback),
    },
  };
}

/**
 * Deterministic fallback policy (AGENTS.md Rule #4):
 * Auto-check if legal, otherwise auto-fold.
 */
export function getFallbackAction(legal: LegalActions, reason: string): PlayerAction {
  const fallbackMove: ActionType = legal.canCheck ? 'check' : 'fold';
  return {
    action: fallbackMove,
    private_thought: `[FALLBACK: ${fallbackMove.toUpperCase()}] ${reason}`,
    table_talk: '',
    usedFallback: true,
  };
}
