import { describe, expect, it } from 'vitest';
import { BaseLLMPlayer, type ChatMessage, type ModelResponse } from '../base.js';
import type { PlayerObservation } from '../../engine/types.js';

class StubLLMPlayer extends BaseLLMPlayer {
  private readonly responses: ModelResponse[];
  public readonly seenMessages: ChatMessage[][] = [];
  private idx = 0;

  constructor(responses: ModelResponse[]) {
    super('player_a', 'StubLLM');
    this.responses = responses;
  }

  protected async invokeModel(messages: ChatMessage[]): Promise<ModelResponse> {
    this.seenMessages.push(messages.map((m) => ({ ...m })));
    const next = this.responses[this.idx++];
    if (!next) throw new Error('No more stubbed responses');
    return next;
  }
}

const BASE_OBS: PlayerObservation = {
  handNumber: 1,
  street: 'preflop',
  blinds: { small: 10, big: 20 },
  pot: 30,
  communityCards: [],
  you: {
    id: 'player_a',
    name: 'StubLLM',
    position: 'BTN/SB',
    chips: 990,
    currentStreetBet: 10,
    holeCards: ['As', 'Kd'],
  },
  opponent: {
    id: 'player_b',
    name: 'Opponent',
    position: 'BB',
    chips: 980,
    currentStreetBet: 20,
  },
  handActionHistory: [],
  legalActions: {
    canFold: true,
    canCheck: false,
    canCall: true,
    callAmount: 10,
    canRaise: true,
    minRaiseTo: 40,
    maxRaiseTo: 1000,
  },
  recentShowdowns: [],
  myScratchpad: '',
};

describe('BaseLLMPlayer — 1-Retry & Fallback Wrapper', () => {
  it('retries once with exact error message on invalid JSON and succeeds on 2nd attempt', async () => {
    const player = new StubLLMPlayer([
      {
        rawText: '{not valid json',
        usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
      },
      {
        rawText: JSON.stringify({
          action: 'raise',
          amount: 60,
          private_thought: 'Fixed JSON, raising with AK.',
          table_talk: 'Raise!',
          scratchpad_update: '',
        }),
        usage: { promptTokens: 140, completionTokens: 35, totalTokens: 175 },
      },
    ]);

    const res = await player.decide(BASE_OBS);
    expect(res.action).toBe('raise');
    expect(res.amount).toBe(60);
    expect(res.usedFallback).toBe(false);
    expect(player.seenMessages).toHaveLength(2);
    expect(player.seenMessages[1].at(-1)?.content).toMatch(/Invalid JSON/i);
    expect(res.usage?.totalTokens).toBe(295);
  });

  it('retries once with exact error message on illegal raise amount and falls back to fold on 2nd failure', async () => {
    const player = new StubLLMPlayer([
      {
        rawText: JSON.stringify({
          action: 'raise',
          amount: 25, // Below minRaiseTo (40)
          private_thought: 'Min raise?',
          table_talk: '',
          scratchpad_update: '',
        }),
      },
      {
        rawText: JSON.stringify({
          action: 'check', // Illegal when facing a bet
          amount: 0,
          private_thought: 'Checking?',
          table_talk: '',
          scratchpad_update: '',
        }),
      },
    ]);

    const res = await player.decide(BASE_OBS);
    expect(player.seenMessages).toHaveLength(2);
    expect(player.seenMessages[1].at(-1)?.content).toMatch(/between 40 and 1000/i);
    expect(res.action).toBe('fold');
    expect(res.usedFallback).toBe(true);
  });

  it('falls back to check (not fold) when check is legal after 2 failures', async () => {
    const checkObs: PlayerObservation = {
      ...BASE_OBS,
      legalActions: {
        canFold: false,
        canCheck: true,
        canCall: false,
        callAmount: 0,
        canRaise: true,
        minRaiseTo: 20,
        maxRaiseTo: 1000,
      },
    };

    const player = new StubLLMPlayer([
      { rawText: 'oops 1' },
      { rawText: 'oops 2' },
    ]);

    const res = await player.decide(checkObs);
    expect(res.action).toBe('check');
    expect(res.usedFallback).toBe(true);
  });
});
