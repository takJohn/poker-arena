import { describe, expect, it } from 'vitest';
import { DealerEngine } from '../dealer.js';
import type {
  ArenaEvent,
  Player,
  PlayerAction,
  PlayerId,
  PlayerObservation,
} from '../types.js';

class ScriptedPlayer implements Player {
  public readonly id: PlayerId;
  public readonly name: string;
  public readonly observations: PlayerObservation[] = [];
  private readonly handler: (obs: PlayerObservation, callIdx: number) => PlayerAction;
  private calls = 0;

  constructor(
    id: PlayerId,
    name: string,
    handler: (obs: PlayerObservation, callIdx: number) => PlayerAction
  ) {
    this.id = id;
    this.name = name;
    this.handler = handler;
  }

  public async decide(obs: PlayerObservation): Promise<PlayerAction> {
    this.observations.push(obs);
    const idx = this.calls++;
    return this.handler(obs, idx);
  }
}

function makeSeededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('DealerEngine — Heads-Up NLHE Rules', () => {
  it('enforces Heads-Up action order (BTN/SB first preflop, BB first postflop) and rotates button', async () => {
    const orderByStreet: Record<string, PlayerId[]> = {};

    const checkOrCall = (obs: PlayerObservation): PlayerAction => {
      const key = `h${obs.handNumber}:${obs.street}`;
      orderByStreet[key] = orderByStreet[key] ?? [];
      orderByStreet[key].push(obs.you.id);
      return {
        action: obs.legalActions.canCheck ? 'check' : 'call',
        private_thought: 'secret-thought-' + obs.you.id,
        table_talk: 'public-talk-' + obs.you.id,
      };
    };

    const pA = new ScriptedPlayer('player_a', 'Astra', checkOrCall);
    const pB = new ScriptedPlayer('player_b', 'Neon', checkOrCall);
    const dealer = new DealerEngine(pA, pB, { rng: makeSeededRng(7) });

    await dealer.playHand(); // Hand 1: player_a is BTN/SB, player_b is BB
    await dealer.playHand(); // Hand 2: player_b is BTN/SB, player_a is BB

    // Hand 1
    expect(orderByStreet['h1:preflop']).toEqual(['player_a', 'player_b']);
    expect(orderByStreet['h1:flop']).toEqual(['player_b', 'player_a']);
    expect(orderByStreet['h1:turn']).toEqual(['player_b', 'player_a']);
    expect(orderByStreet['h1:river']).toEqual(['player_b', 'player_a']);

    // Hand 2 (button rotated)
    expect(orderByStreet['h2:preflop']).toEqual(['player_b', 'player_a']);
    expect(orderByStreet['h2:flop']).toEqual(['player_a', 'player_b']);
  });

  it('doubles blinds every 10 hands (10/20 -> 20/40 -> 40/80)', () => {
    const noop: Player = {
      id: 'player_a',
      name: 'A',
      decide: async () => ({ action: 'check', private_thought: '', table_talk: '' }),
    };
    const dealer = new DealerEngine(noop, { ...noop, id: 'player_b', name: 'B' });

    expect(dealer.getBlindsForHand(1)).toEqual({ small: 10, big: 20 });
    expect(dealer.getBlindsForHand(10)).toEqual({ small: 10, big: 20 });
    expect(dealer.getBlindsForHand(11)).toEqual({ small: 20, big: 40 });
    expect(dealer.getBlindsForHand(20)).toEqual({ small: 20, big: 40 });
    expect(dealer.getBlindsForHand(21)).toEqual({ small: 40, big: 80 });
  });

  it('handles preflop raise/re-raise/fold and awards pot accurately', async () => {
    const events: ArenaEvent[] = [];

    const pA = new ScriptedPlayer('player_a', 'Astra', (obs) => {
      if (obs.street === 'preflop' && obs.you.currentStreetBet === 10) {
        return { action: 'raise', amount: 60, private_thought: 'Open raise', table_talk: '' };
      }
      return { action: 'fold', private_thought: 'Too much heat', table_talk: 'Nice 3-bet' };
    });

    const pB = new ScriptedPlayer('player_b', 'Neon', () => ({
      action: 'raise',
      amount: 180,
      private_thought: '3-betting',
      table_talk: 'Back at you',
    }));

    const dealer = new DealerEngine(pA, pB, { rng: makeSeededRng(12) });
    dealer.onArenaEvent((e) => events.push(e));

    await dealer.playHand();

    const handEnd = events.find((e) => e.type === 'hand_end');
    expect(handEnd).toBeDefined();
    if (handEnd && handEnd.type === 'hand_end') {
      expect(handEnd.reason).toBe('fold');
      expect(handEnd.winnerIds).toEqual(['player_b']);
      expect(handEnd.potAwarded).toBe(240);
      expect(handEnd.players.player_a.chips).toBe(940);
      expect(handEnd.players.player_b.chips).toBe(1060);
      expect(handEnd.players.player_a.chips + handEnd.players.player_b.chips).toBe(2000);
    }
  });

  it('handles all-in runouts, uncalled excess (side-pot) refund, and conserves total chips', async () => {
    const events: ArenaEvent[] = [];

    // Hand 1: player_a raises to 300, player_b folds -> stacks become A=1020, B=980.
    // Hand 2: player_b (BTN/SB, 980 chips) shoves all-in for 980; player_a (1020) calls 980 -> both run out to showdown.
    const pA = new ScriptedPlayer('player_a', 'Astra', (obs) => {
      if (obs.handNumber === 1) {
        return { action: 'raise', amount: 300, private_thought: 'Steal', table_talk: '' };
      }
      if (obs.legalActions.canRaise && obs.handNumber === 2) {
        return {
          action: 'raise',
          amount: obs.legalActions.maxRaiseTo,
          private_thought: 'All-in',
          table_talk: '',
        };
      }
      return {
        action: obs.legalActions.canCall ? 'call' : 'check',
        private_thought: 'Call all-in',
        table_talk: '',
      };
    });

    const pB = new ScriptedPlayer('player_b', 'Neon', (obs) => {
      if (obs.handNumber === 1) {
        return { action: 'fold', private_thought: 'Fold hand 1', table_talk: '' };
      }
      if (obs.legalActions.canRaise) {
        return {
          action: 'raise',
          amount: obs.legalActions.maxRaiseTo,
          private_thought: 'Shove all-in',
          table_talk: 'All in!',
        };
      }
      return {
        action: obs.legalActions.canCall ? 'call' : 'check',
        private_thought: 'Call',
        table_talk: '',
      };
    });

    const dealer = new DealerEngine(pA, pB, { rng: makeSeededRng(99) });
    dealer.onArenaEvent((e) => events.push(e));

    await dealer.playHand();
    await dealer.playHand();

    const showdowns = events.filter((e) => e.type === 'showdown');
    expect(showdowns).toHaveLength(1);
    const sd = showdowns[0];
    if (sd.type === 'showdown') {
      expect(sd.record.communityCards).toHaveLength(5);
      expect(sd.potBreakdown.mainPot).toBe(1960);
      expect(sd.players.player_a.chips + sd.players.player_b.chips).toBe(2000);
    }
  });

  it('strictly isolates hidden info (never leaks opponent hole cards, private_thought, or scratchpad)', async () => {
    const pA = new ScriptedPlayer('player_a', 'Astra', (obs) => ({
      action: obs.legalActions.canCheck ? 'check' : 'call',
      private_thought: 'SUPER_SECRET_THOUGHT_ASTRA',
      table_talk: 'Hello from Astra',
      scratchpad_update: 'SECRET_SCRATCHPAD_ASTRA',
    }));

    const pB = new ScriptedPlayer('player_b', 'Neon', (obs) => ({
      action: obs.legalActions.canCheck ? 'check' : 'call',
      private_thought: 'SUPER_SECRET_THOUGHT_NEON',
      table_talk: 'Hello from Neon',
      scratchpad_update: 'SECRET_SCRATCHPAD_NEON',
    }));

    const dealer = new DealerEngine(pA, pB, { rng: makeSeededRng(55) });
    await dealer.playHand();
    await dealer.playHand();

    for (const obs of pA.observations) {
      const serialized = JSON.stringify(obs);
      expect(serialized).not.toContain('SUPER_SECRET_THOUGHT_NEON');
      expect(serialized).not.toContain('SECRET_SCRATCHPAD_NEON');
      expect((obs.opponent as Record<string, unknown>).holeCards).toBeUndefined();
    }

    for (const obs of pB.observations) {
      const serialized = JSON.stringify(obs);
      expect(serialized).not.toContain('SUPER_SECRET_THOUGHT_ASTRA');
      expect(serialized).not.toContain('SECRET_SCRATCHPAD_ASTRA');
      expect((obs.opponent as Record<string, unknown>).holeCards).toBeUndefined();
    }

    // Verify each player receives their OWN persistent scratchpad in hand 2
    const pAHand2Obs = pA.observations.find((o) => o.handNumber === 2);
    expect(pAHand2Obs?.myScratchpad).toBe('SECRET_SCRATCHPAD_ASTRA');
  });
});
