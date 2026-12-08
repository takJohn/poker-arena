import type { Card, Player, PlayerAction, PlayerId, PlayerObservation } from '../engine/types.js';

export interface MockPlayerConfig {
  id: PlayerId;
  name: string;
  /** Aggression factor between 0 (tight/passive) and 1 (loose/aggressive). */
  aggression?: number;
  /** Simulated thinking latency in ms for watchable Spectator UI demos. */
  thinkDelayMs?: number;
  rng?: () => number;
}

const RANK_VALUE: Record<string, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

function evaluateHeuristicStrength(hole: [Card, Card], board: Card[]): {
  score: number;
  reason: string;
} {
  const r1 = RANK_VALUE[hole[0][0]];
  const r2 = RANK_VALUE[hole[1][0]];
  const s1 = hole[0][1];
  const s2 = hole[1][1];
  const high = Math.max(r1, r2);
  const low = Math.min(r1, r2);
  const suited = s1 === s2;
  const paired = r1 === r2;

  if (board.length === 0) {
    if (paired && high >= 10) return { score: 0.92, reason: `premium pocket pair (${hole.join(' ')})` };
    if (paired) return { score: 0.72, reason: `pocket pair (${hole.join(' ')})` };
    if (high === 14 && low >= 11) return { score: 0.85, reason: `strong broadway Ace (${hole.join(' ')})` };
    if (high >= 12 && low >= 10) return { score: 0.7, reason: `broadway cards (${hole.join(' ')})` };
    if (suited && high - low <= 2) return { score: 0.6, reason: `suited connectors (${hole.join(' ')})` };
    if (high === 14) return { score: 0.58, reason: `Ace-high (${hole.join(' ')})` };
    return { score: 0.25 + (high + low) / 60, reason: `speculative holding (${hole.join(' ')})` };
  }

  const boardRanks = board.map((c) => RANK_VALUE[c[0]]);
  const boardSuits = board.map((c) => c[1]);
  const hit1 = boardRanks.filter((r) => r === r1).length;
  const hit2 = boardRanks.filter((r) => r === r2).length;
  const suitMatches =
    s1 === s2 ? boardSuits.filter((s) => s === s1).length + 2 : 0;

  if (paired && hit1 >= 1) return { score: 0.96, reason: 'flopped/turned a set' };
  if (hit1 >= 2 || hit2 >= 2) return { score: 0.94, reason: 'trips on board' };
  if (hit1 >= 1 && hit2 >= 1) return { score: 0.88, reason: 'two pair' };
  if (suitMatches >= 5) return { score: 0.93, reason: 'made flush' };
  if (hit1 >= 1 || hit2 >= 1) {
    const pairedRank = hit1 >= 1 ? r1 : r2;
    const maxBoard = Math.max(...boardRanks);
    if (pairedRank >= maxBoard) return { score: 0.78, reason: 'top pair' };
    return { score: 0.62, reason: 'middle/bottom pair' };
  }
  if (paired && high > Math.max(...boardRanks)) {
    return { score: 0.82, reason: 'overpair to the board' };
  }
  if (suitMatches === 4) return { score: 0.55, reason: 'flush draw' };

  return { score: 0.22 + high / 50, reason: 'unimproved high card' };
}

const TABLE_TALK_RAISE = [
  'Let us see how much you really like that hand.',
  'Turning up the pressure.',
  'Pot looks better with a few more chips in it.',
  'Your move. Choose wisely.',
  '',
];

const TABLE_TALK_CALL = [
  'I will keep you honest.',
  'Price is right. Let us see the next card.',
  'Not going anywhere just yet.',
  '',
];

const TABLE_TALK_FOLD = [
  'Nice bet. You can have this one.',
  'Live to fight the next hand.',
  '',
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockPlayer implements Player {
  public readonly id: PlayerId;
  public readonly name: string;
  private readonly aggression: number;
  private readonly thinkDelayMs: number;
  private readonly rng: () => number;

  constructor(config: MockPlayerConfig) {
    this.id = config.id;
    this.name = config.name;
    this.aggression = config.aggression ?? 0.5;
    this.thinkDelayMs = config.thinkDelayMs ?? 600;
    this.rng = config.rng ?? Math.random;
  }

  public async decide(obs: PlayerObservation): Promise<PlayerAction> {
    if (this.thinkDelayMs > 0) {
      await sleep(this.thinkDelayMs);
    }

    const { score, reason } = evaluateHeuristicStrength(obs.you.holeCards, obs.communityCards);
    const roll = this.rng();
    const isBluff = roll < 0.14 * (0.5 + this.aggression);
    const effectiveStrength = isBluff ? Math.max(score, 0.82) : score;
    const legal = obs.legalActions;

    const potOdds =
      legal.callAmount > 0 ? legal.callAmount / Math.max(1, obs.pot + legal.callAmount) : 0;

    let action: PlayerAction['action'] = 'check';
    let amount: number | undefined;
    let tableTalk = '';
    let thought = '';

    if (legal.canRaise && effectiveStrength >= 0.76 - this.aggression * 0.12 && roll > 0.25) {
      action = 'raise';
      const sizingFactor = effectiveStrength > 0.9 && roll > 0.65 ? 1.0 : 0.45 + roll * 0.35;
      const desired = Math.round(
        legal.minRaiseTo + (legal.maxRaiseTo - legal.minRaiseTo) * Math.min(1, sizingFactor * 0.35)
      );
      amount = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, desired));
      tableTalk = TABLE_TALK_RAISE[Math.floor(this.rng() * TABLE_TALK_RAISE.length)];
      thought = isBluff
        ? `Holding ${obs.you.holeCards.join(' ')} (${reason}), representing strength with a semi-bluff raise to ${amount} to apply pressure on ${obs.opponent.name}.`
        : `Strong spot with ${reason} on ${obs.street}. Raising to ${amount} for value and protection.`;
    } else if (legal.canCall) {
      if (effectiveStrength >= potOdds + 0.18 || legal.callAmount <= obs.blinds.big) {
        action = 'call';
        tableTalk = TABLE_TALK_CALL[Math.floor(this.rng() * TABLE_TALK_CALL.length)];
        thought = `Facing ${legal.callAmount} chips (pot odds ${(potOdds * 100).toFixed(0)}%). With ${reason}, calling is profitable.`;
      } else {
        action = 'fold';
        tableTalk = TABLE_TALK_FOLD[Math.floor(this.rng() * TABLE_TALK_FOLD.length)];
        thought = `Facing ${legal.callAmount} chips with only ${reason}. Not enough equity vs pot odds (${(potOdds * 100).toFixed(0)}%), folding.`;
      }
    } else if (legal.canCheck) {
      action = 'check';
      thought = `Checking back on ${obs.street} with ${reason} to control pot size and realize equity.`;
    } else {
      action = 'fold';
      thought = `No profitable continue available; folding.`;
    }

    const scratchpadUpdate =
      obs.handNumber % 3 === 0
        ? `Hand #${obs.handNumber}: ${obs.opponent.name} has ${obs.opponent.chips} chips; ${
            obs.recentShowdowns.length > 0
              ? `saw ${obs.recentShowdowns.length} showdowns so far.`
              : 'still gathering showdown reads.'
          }`
        : '';

    const promptTokens = 420 + obs.handActionHistory.length * 18 + obs.recentShowdowns.length * 35;
    const completionTokens = 75 + Math.floor(this.rng() * 45);
    const reasoningTokens = 40 + Math.floor(this.rng() * 60);

    return {
      action,
      amount,
      private_thought: thought,
      table_talk: tableTalk,
      scratchpad_update: scratchpadUpdate || undefined,
      usage: {
        promptTokens,
        completionTokens,
        reasoningTokens,
        totalTokens: promptTokens + completionTokens + reasoningTokens,
      },
    };
  }
}
