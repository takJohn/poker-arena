import { getFallbackAction, validateAction } from '../engine/validator.js';
import type {
  Player,
  PlayerAction,
  PlayerId,
  PlayerObservation,
  TokenUsage,
} from '../engine/types.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelResponse {
  rawText: string;
  usage?: TokenUsage;
}

export const SHARED_SYSTEM_PROMPT = `You are a world-class Heads-Up No-Limit Texas Hold'em poker player competing in an elite AI Poker Arena.

RULES & CONVENTIONS:
- Heads-Up NLHE: Button (BTN/SB) posts Small Blind and acts FIRST preflop; Big Blind (BB) acts FIRST postflop (flop, turn, river).
- Starting stacks: 1,000 chips each. Blinds start at 10/20 and double every 10 hands.
- You ONLY see public table state, your own hole cards, opponent's public table_talk, recent showdowns, and your own private scratchpad.
- When choosing "raise", "amount" MUST be an integer equal to your TOTAL bet for the current street, within [minRaiseTo, maxRaiseTo].
- For "fold", "check", or "call", set "amount" to 0.
- Never fold when "canCheck" is true.

OUTPUT FORMAT (STRICT JSON ONLY):
Return a single JSON object with these exact fields:
- "action": one of "fold", "check", "call", "raise"
- "amount": integer (total street bet for "raise", 0 otherwise)
- "private_thought": concise private strategic reasoning (hidden from opponent, shown to spectators)
- "table_talk": optional short witty/psychological remark shown publicly to your opponent (or "" to stay silent)
- "scratchpad_update": optional updated private notes on your opponent's tendencies/patterns (replaces your scratchpad; pass "" to keep your existing scratchpad unchanged)`;

export const ACTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['fold', 'check', 'call', 'raise'],
      description: 'The poker action to take.',
    },
    amount: {
      type: 'integer',
      description: 'Total street bet when action is "raise" (within [minRaiseTo, maxRaiseTo]). Use 0 for fold/check/call.',
    },
    private_thought: {
      type: 'string',
      description: 'Your private internal strategic reasoning.',
    },
    table_talk: {
      type: 'string',
      description: 'Public remark spoken to your opponent at the table (empty string for silence).',
    },
    scratchpad_update: {
      type: 'string',
      description: 'Updated persistent opponent-modeling notes (empty string to keep existing notes).',
    },
  },
  required: ['action', 'amount', 'private_thought', 'table_talk', 'scratchpad_update'],
  additionalProperties: false,
} as const;

export function formatObservationPrompt(obs: PlayerObservation): string {
  const legalList: string[] = [];
  if (obs.legalActions.canFold) legalList.push('fold');
  if (obs.legalActions.canCheck) legalList.push('check');
  if (obs.legalActions.canCall) legalList.push(`call (adds ${obs.legalActions.callAmount} chips)`);
  if (obs.legalActions.canRaise) {
    legalList.push(
      `raise (total street bet between ${obs.legalActions.minRaiseTo} and ${obs.legalActions.maxRaiseTo})`
    );
  }

  const lines: string[] = [
    `=== HAND #${obs.handNumber} | STREET: ${obs.street.toUpperCase()} | BLINDS: ${obs.blinds.small}/${obs.blinds.big} ===`,
    `POT: ${obs.pot} chips`,
    `BOARD: ${obs.communityCards.length > 0 ? obs.communityCards.join(' ') : '(none yet — preflop)'}`,
    ``,
    `YOU (${obs.you.name}, ${obs.you.position}):`,
    `  Hole Cards: ${obs.you.holeCards.join(' ')}`,
    `  Stack: ${obs.you.chips} | Street Bet: ${obs.you.currentStreetBet}`,
    ``,
    `OPPONENT (${obs.opponent.name}, ${obs.opponent.position}):`,
    `  Stack: ${obs.opponent.chips} | Street Bet: ${obs.opponent.currentStreetBet}`,
    ...(obs.opponent.lastTableTalk ? [`  Last Table Talk: "${obs.opponent.lastTableTalk}"`] : []),
    ``,
    `CURRENT HAND ACTION HISTORY:`,
    ...(obs.handActionHistory.length > 0
      ? obs.handActionHistory.map(
          (a) =>
            `  [${a.street}] ${a.playerName}: ${a.action.toUpperCase()}${
              a.action === 'raise' ? ` to ${a.streetBetAfter}` : a.chipsAdded > 0 ? ` (${a.chipsAdded})` : ''
            }${a.isAllIn ? ' [ALL-IN]' : ''}${a.tableTalk ? ` — "${a.tableTalk}"` : ''}`
        )
      : ['  (no actions yet)']),
    ``,
    `YOUR PRIVATE SCRATCHPAD:`,
    obs.myScratchpad ? obs.myScratchpad : '(empty)',
    ``,
    `RECENT SHOWDOWNS (last ${obs.recentShowdowns.length}):`,
    ...(obs.recentShowdowns.length > 0
      ? obs.recentShowdowns.map((s) => {
          const pA = s.players.player_a;
          const pB = s.players.player_b;
          const winnerNames = s.winnerIds.map((id) => s.players[id].name).join(' & ');
          return `  Hand #${s.handNumber} (Pot ${s.pot}) Board [${s.communityCards.join(' ')}] | ${pA.name}: ${pA.holeCards.join(' ')} (${pA.handDescription}) vs ${pB.name}: ${pB.holeCards.join(' ')} (${pB.handDescription}) -> Winner: ${winnerNames}`;
        })
      : ['  (none yet)']),
    ``,
    `LEGAL ACTIONS: ${legalList.join(' | ')}`,
    `Respond ONLY with valid JSON matching the required schema.`,
  ];

  return lines.join('\n');
}

function mergeUsage(a?: TokenUsage, b?: TokenUsage): TokenUsage | undefined {
  if (!a && !b) return undefined;
  return {
    promptTokens: (a?.promptTokens ?? 0) + (b?.promptTokens ?? 0),
    completionTokens: (a?.completionTokens ?? 0) + (b?.completionTokens ?? 0),
    reasoningTokens: (a?.reasoningTokens ?? 0) + (b?.reasoningTokens ?? 0),
    totalTokens: (a?.totalTokens ?? 0) + (b?.totalTokens ?? 0),
  };
}

/**
 * Abstract base class for LLM-backed poker players.
 * Implements strict JSON parsing, validation, 1-retry with exact error feedback,
 * and automatic check/fold fallback (AGENTS.md Rule #4).
 */
export abstract class BaseLLMPlayer implements Player {
  public readonly id: PlayerId;
  public readonly name: string;

  constructor(id: PlayerId, name: string) {
    this.id = id;
    this.name = name;
  }

  protected abstract invokeModel(messages: ChatMessage[]): Promise<ModelResponse>;

  public async decide(obs: PlayerObservation): Promise<PlayerAction> {
    const messages: ChatMessage[] = [
      { role: 'system', content: SHARED_SYSTEM_PROMPT },
      { role: 'user', content: formatObservationPrompt(obs) },
    ];

    let totalUsage: TokenUsage | undefined;
    let lastError = 'Unknown error';

    for (let attempt = 1; attempt <= 2; attempt++) {
      let response: ModelResponse;
      try {
        response = await this.invokeModel(messages);
        totalUsage = mergeUsage(totalUsage, response.usage);
      } catch (err) {
        lastError = `API call failed on attempt ${attempt}: ${err instanceof Error ? err.message : String(err)}`;
        if (attempt === 1) {
          messages.push({
            role: 'user',
            content: `Your previous attempt failed (${lastError}). Please respond with valid JSON.`,
          });
          continue;
        }
        break;
      }

      let parsed: unknown;
      try {
        // Strip markdown fences if a model accidentally wraps JSON
        const cleaned = response.rawText
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        parsed = JSON.parse(cleaned);
      } catch (err) {
        lastError = `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`;
        if (attempt === 1) {
          messages.push({ role: 'assistant', content: response.rawText });
          messages.push({
            role: 'user',
            content: `ERROR: ${lastError}. Please fix your response and return ONLY valid JSON.`,
          });
          continue;
        }
        break;
      }

      const validation = validateAction(parsed, obs.legalActions);
      if (validation.valid) {
        return {
          ...validation.action,
          usage: totalUsage,
        };
      }

      lastError = validation.error;
      if (attempt === 1) {
        messages.push({ role: 'assistant', content: response.rawText });
        messages.push({
          role: 'user',
          content: `ILLEGAL MOVE ERROR: ${lastError}. Choose a legal action and return ONLY valid JSON.`,
        });
      }
    }

    const fallback = getFallbackAction(obs.legalActions, `Failed after retry: ${lastError}`);
    fallback.usage = totalUsage;
    return fallback;
  }
}
