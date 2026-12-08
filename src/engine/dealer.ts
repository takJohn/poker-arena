import { EventEmitter } from 'node:events';
import pokersolver from 'pokersolver';
import { Deck } from './deck.js';
import { getFallbackAction, validateAction } from './validator.js';
import type {
  ArenaEvent,
  Blinds,
  Card,
  DealerOptions,
  GodModePlayerState,
  LegalActions,
  MatchResult,
  Player,
  PlayerAction,
  PlayerId,
  PlayerObservation,
  Position,
  PotBreakdown,
  PublicActionRecord,
  ShowdownRecord,
  Street,
  TokenUsage,
} from './types.js';

const { Hand } = pokersolver;

const MAX_SCRATCHPAD_CHARS = 2000;
const MAX_RECENT_SHOWDOWNS = 10;

interface InternalPlayerState {
  player: Player;
  id: PlayerId;
  name: string;
  position: Position;
  chips: number;
  currentStreetBet: number;
  totalCommitted: number;
  holeCards: [Card, Card] | null;
  scratchpad: string;
  lastAction?: string;
  lastTableTalk?: string;
  folded: boolean;
}

function emptyUsage(): TokenUsage {
  return { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0 };
}

function addUsage(target: TokenUsage, delta?: TokenUsage): void {
  if (!delta) return;
  target.promptTokens += delta.promptTokens;
  target.completionTokens += delta.completionTokens;
  target.reasoningTokens = (target.reasoningTokens ?? 0) + (delta.reasoningTokens ?? 0);
  target.totalTokens += delta.totalTokens;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DealerEngine extends EventEmitter {
  private readonly players: [InternalPlayerState, InternalPlayerState];
  private readonly startingChips: number;
  private readonly initialSmallBlind: number;
  private readonly initialBigBlind: number;
  private readonly blindDoubleIntervalHands: number;
  private readonly maxHands: number;
  private readonly actionDelayMs: number;
  private readonly handDelayMs: number;
  private readonly rng: () => number;
  private readonly waitIfPaused?: () => Promise<void>;

  private handNumber = 0;
  private buttonIndex: 0 | 1 = 0;
  private recentShowdowns: ShowdownRecord[] = [];
  private totalTokenUsage: Record<PlayerId, TokenUsage> = {
    player_a: emptyUsage(),
    player_b: emptyUsage(),
  };

  constructor(playerA: Player, playerB: Player, options: DealerOptions = {}) {
    super();
    this.startingChips = options.startingChips ?? 1000;
    this.initialSmallBlind = options.initialSmallBlind ?? 10;
    this.initialBigBlind = options.initialBigBlind ?? 20;
    this.blindDoubleIntervalHands = options.blindDoubleIntervalHands ?? 10;
    this.maxHands = options.maxHands ?? 500;
    this.actionDelayMs = options.actionDelayMs ?? 0;
    this.handDelayMs = options.handDelayMs ?? 0;
    this.rng = options.rng ?? Math.random;
    this.waitIfPaused = options.waitIfPaused;

    this.players = [
      {
        player: playerA,
        id: playerA.id,
        name: playerA.name,
        position: 'BTN/SB',
        chips: this.startingChips,
        currentStreetBet: 0,
        totalCommitted: 0,
        holeCards: null,
        scratchpad: '',
        folded: false,
      },
      {
        player: playerB,
        id: playerB.id,
        name: playerB.name,
        position: 'BB',
        chips: this.startingChips,
        currentStreetBet: 0,
        totalCommitted: 0,
        holeCards: null,
        scratchpad: '',
        folded: false,
      },
    ];
  }

  public onArenaEvent(listener: (event: ArenaEvent) => void): this {
    return this.on('arena_event', listener);
  }

  private emitArenaEvent(event: ArenaEvent): void {
    this.emit('arena_event', event);
  }

  /** Calculates escalating blinds: doubles every `blindDoubleIntervalHands` hands. */
  public getBlindsForHand(handNum: number): Blinds {
    const level = Math.floor(Math.max(0, handNum - 1) / this.blindDoubleIntervalHands);
    const multiplier = Math.pow(2, level);
    return {
      small: this.initialSmallBlind * multiplier,
      big: this.initialBigBlind * multiplier,
    };
  }

  private snapshotPlayers(): Record<PlayerId, GodModePlayerState> {
    const map = {} as Record<PlayerId, GodModePlayerState>;
    for (const p of this.players) {
      map[p.id] = {
        id: p.id,
        name: p.name,
        position: p.position,
        chips: p.chips,
        currentStreetBet: p.currentStreetBet,
        totalCommitted: p.totalCommitted,
        holeCards: p.holeCards ? [p.holeCards[0], p.holeCards[1]] : null,
        scratchpad: p.scratchpad,
        lastAction: p.lastAction,
        lastTableTalk: p.lastTableTalk,
        isAllIn: p.chips === 0 && !p.folded && p.totalCommitted > 0,
        folded: p.folded,
      };
    }
    return map;
  }

  /** Runs a full heads-up match until one player busts or maxHands is reached. */
  public async runMatch(): Promise<MatchResult> {
    this.emitArenaEvent({
      type: 'match_start',
      timestamp: Date.now(),
      startingChips: this.startingChips,
      players: {
        [this.players[0].id]: {
          id: this.players[0].id,
          name: this.players[0].name,
          chips: this.players[0].chips,
        },
        [this.players[1].id]: {
          id: this.players[1].id,
          name: this.players[1].name,
          chips: this.players[1].chips,
        },
      } as Record<PlayerId, { id: PlayerId; name: string; chips: number }>,
    });

    while (
      this.players[0].chips > 0 &&
      this.players[1].chips > 0 &&
      this.handNumber < this.maxHands
    ) {
      if (this.waitIfPaused) await this.waitIfPaused();
      await this.playHand();
      if (this.handDelayMs > 0 && this.players[0].chips > 0 && this.players[1].chips > 0) {
        await sleep(this.handDelayMs);
      }
    }

    let winnerId: PlayerId | null = null;
    let winnerName: string | null = null;
    if (this.players[0].chips > this.players[1].chips) {
      winnerId = this.players[0].id;
      winnerName = this.players[0].name;
    } else if (this.players[1].chips > this.players[0].chips) {
      winnerId = this.players[1].id;
      winnerName = this.players[1].name;
    }

    const finalChips = {
      [this.players[0].id]: this.players[0].chips,
      [this.players[1].id]: this.players[1].chips,
    } as Record<PlayerId, number>;

    const result: MatchResult = {
      totalHands: this.handNumber,
      winnerId,
      winnerName,
      finalChips,
      totalTokenUsage: {
        player_a: { ...this.totalTokenUsage.player_a },
        player_b: { ...this.totalTokenUsage.player_b },
      },
    };

    this.emitArenaEvent({
      type: 'match_end',
      timestamp: Date.now(),
      ...result,
    });

    return result;
  }

  /** Plays a single Heads-Up No-Limit Texas Hold'em hand. */
  public async playHand(): Promise<void> {
    this.handNumber += 1;
    const blinds = this.getBlindsForHand(this.handNumber);

    const btnPlayer = this.players[this.buttonIndex];
    const bbPlayer = this.players[1 - this.buttonIndex];
    btnPlayer.position = 'BTN/SB';
    bbPlayer.position = 'BB';

    // Reset per-hand state (preserving chips and persistent scratchpad)
    for (const p of this.players) {
      p.currentStreetBet = 0;
      p.totalCommitted = 0;
      p.holeCards = null;
      p.lastAction = undefined;
      p.lastTableTalk = undefined;
      p.folded = false;
    }

    const handTokenUsage: Record<PlayerId, TokenUsage> = {
      player_a: emptyUsage(),
      player_b: emptyUsage(),
    };

    this.emitArenaEvent({
      type: 'hand_start',
      timestamp: Date.now(),
      handNumber: this.handNumber,
      blinds,
      buttonPlayerId: btnPlayer.id,
      players: this.snapshotPlayers(),
    });

    // 1. Post blinds (Heads-Up: BTN posts SB, opponent posts BB)
    const sbPosted = Math.min(btnPlayer.chips, blinds.small);
    btnPlayer.chips -= sbPosted;
    btnPlayer.currentStreetBet = sbPosted;
    btnPlayer.totalCommitted = sbPosted;

    const bbPosted = Math.min(bbPlayer.chips, blinds.big);
    bbPlayer.chips -= bbPosted;
    bbPlayer.currentStreetBet = bbPosted;
    bbPlayer.totalCommitted = bbPosted;

    let pot = sbPosted + bbPosted;

    this.emitArenaEvent({
      type: 'blinds_posted',
      timestamp: Date.now(),
      handNumber: this.handNumber,
      pot,
      sbPlayerId: btnPlayer.id,
      sbAmount: sbPosted,
      bbPlayerId: bbPlayer.id,
      bbAmount: bbPosted,
      players: this.snapshotPlayers(),
    });

    // 2. Shuffle & deal hole cards
    const deck = new Deck(this.rng);
    btnPlayer.holeCards = [deck.drawOne(), deck.drawOne()];
    bbPlayer.holeCards = [deck.drawOne(), deck.drawOne()];

    this.emitArenaEvent({
      type: 'cards_dealt',
      timestamp: Date.now(),
      handNumber: this.handNumber,
      players: this.snapshotPlayers(),
    });

    const communityCards: Card[] = [];
    const handActionHistory: PublicActionRecord[] = [];
    const streets: Array<Exclude<Street, 'showdown'>> = ['preflop', 'flop', 'turn', 'river'];

    let foldedPlayerId: PlayerId | null = null;

    for (const street of streets) {
      if (street !== 'preflop') {
        // Reset street bets
        btnPlayer.currentStreetBet = 0;
        bbPlayer.currentStreetBet = 0;

        // Deal community cards
        const count = street === 'flop' ? 3 : 1;
        const newCards = deck.draw(count);
        communityCards.push(...newCards);

        this.emitArenaEvent({
          type: 'street_dealt',
          timestamp: Date.now(),
          handNumber: this.handNumber,
          street,
          newCards,
          communityCards: [...communityCards],
          pot,
          players: this.snapshotPlayers(),
        });
      }

      // Run betting round if betting is still possible
      if (this.canBettingOccur()) {
        const roundResult = await this.runBettingRound(
          street,
          blinds,
          pot,
          communityCards,
          handActionHistory,
          handTokenUsage
        );
        pot = roundResult.pot;
        if (roundResult.foldedPlayerId) {
          foldedPlayerId = roundResult.foldedPlayerId;
          break;
        }
      }
    }

    // 3. Resolve hand (fold or showdown)
    if (foldedPlayerId) {
      const winner = this.players.find((p) => p.id !== foldedPlayerId)!;
      winner.chips += pot;

      const payouts: Record<PlayerId, number> = {
        player_a: 0,
        player_b: 0,
      };
      payouts[winner.id] = pot;

      this.emitArenaEvent({
        type: 'hand_end',
        timestamp: Date.now(),
        handNumber: this.handNumber,
        reason: 'fold',
        winnerIds: [winner.id],
        potAwarded: pot,
        potBreakdown: { mainPot: pot },
        payouts,
        handTokenUsage,
        players: this.snapshotPlayers(),
      });
    } else {
      // Return any uncalled excess chips (effective stack / side-pot resolution)
      const potBreakdown = this.resolveUncalledExcess(pot);
      const contestedPot = potBreakdown.mainPot;

      const pA = this.players[0];
      const pB = this.players[1];

      const solvedA = Hand.solve([...pA.holeCards!, ...communityCards]);
      const solvedB = Hand.solve([...pB.holeCards!, ...communityCards]);
      const winningHands = Hand.winners([solvedA, solvedB]);

      const aWon = winningHands.includes(solvedA);
      const bWon = winningHands.includes(solvedB);

      const payouts: Record<PlayerId, number> = {
        player_a: 0,
        player_b: 0,
      };
      const winnerIds: PlayerId[] = [];

      if (aWon && bWon) {
        winnerIds.push(pA.id, pB.id);
        const half = Math.floor(contestedPot / 2);
        const oddChip = contestedPot % 2;
        payouts[pA.id] = half;
        payouts[pB.id] = half;
        // Standard TDA rule: odd chip goes to out-of-position player (BB)
        if (oddChip > 0) {
          payouts[bbPlayer.id] += oddChip;
        }
      } else if (aWon) {
        winnerIds.push(pA.id);
        payouts[pA.id] = contestedPot;
      } else {
        winnerIds.push(pB.id);
        payouts[pB.id] = contestedPot;
      }

      pA.chips += payouts[pA.id];
      pB.chips += payouts[pB.id];

      const record: ShowdownRecord = {
        handNumber: this.handNumber,
        communityCards: [...communityCards],
        pot: contestedPot,
        players: {
          [pA.id]: {
            name: pA.name,
            holeCards: [pA.holeCards![0], pA.holeCards![1]],
            handDescription: solvedA.descr,
          },
          [pB.id]: {
            name: pB.name,
            holeCards: [pB.holeCards![0], pB.holeCards![1]],
            handDescription: solvedB.descr,
          },
        } as ShowdownRecord['players'],
        winnerIds,
        isSplitPot: winnerIds.length > 1,
      };

      this.recentShowdowns.push(record);
      if (this.recentShowdowns.length > MAX_RECENT_SHOWDOWNS) {
        this.recentShowdowns.shift();
      }

      this.emitArenaEvent({
        type: 'showdown',
        timestamp: Date.now(),
        handNumber: this.handNumber,
        record,
        potBreakdown,
        payouts,
        players: this.snapshotPlayers(),
      });

      this.emitArenaEvent({
        type: 'hand_end',
        timestamp: Date.now(),
        handNumber: this.handNumber,
        reason: 'showdown',
        winnerIds,
        potAwarded: contestedPot,
        potBreakdown,
        payouts,
        handTokenUsage,
        players: this.snapshotPlayers(),
      });
    }

    // Rotate button for next hand
    this.buttonIndex = this.buttonIndex === 0 ? 1 : 0;
  }

  /**
   * Determines whether any betting actions are still needed on the current street.
   * If either player is all-in and bets are already matched (or the player with chips
   * already has >= the all-in player's bet), no further betting can occur.
   */
  private canBettingOccur(): boolean {
    const [p0, p1] = this.players;
    if (p0.chips > 0 && p1.chips > 0) return true;
    if (p0.chips === 0 && p1.chips === 0) return false;
    // Exactly one player is all-in; betting only occurs if the non-all-in player still faces a bet
    const livePlayer = p0.chips > 0 ? p0 : p1;
    const allInPlayer = p0.chips === 0 ? p0 : p1;
    return livePlayer.currentStreetBet < allInPlayer.currentStreetBet;
  }

  /**
   * Refunds uncalled excess chips when one player is all-in for less than the other.
   * Guarantees exact chip conservation across main pot and uncalled side excess.
   */
  private resolveUncalledExcess(currentPot: number): PotBreakdown {
    const [p0, p1] = this.players;
    if (p0.totalCommitted === p1.totalCommitted) {
      return { mainPot: currentPot };
    }

    const deeper = p0.totalCommitted > p1.totalCommitted ? p0 : p1;
    const shorter = deeper === p0 ? p1 : p0;
    const excess = deeper.totalCommitted - shorter.totalCommitted;

    deeper.chips += excess;
    deeper.totalCommitted -= excess;

    return {
      mainPot: currentPot - excess,
      uncalledRefund: {
        playerId: deeper.id,
        amount: excess,
      },
    };
  }

  private computeLegalActions(
    actor: InternalPlayerState,
    opponent: InternalPlayerState,
    currentHighestBet: number,
    lastRaiseIncrement: number,
    bigBlind: number
  ): LegalActions {
    const toCall = Math.max(0, currentHighestBet - actor.currentStreetBet);
    const callAmount = Math.min(toCall, actor.chips);
    const canCheck = toCall === 0;
    const canCall = toCall > 0 && actor.chips > 0;
    const canFold = toCall > 0;

    // Cannot raise if actor has no chips left after calling, or opponent is already all-in
    const canRaise = actor.chips > toCall && opponent.chips > 0;

    let minRaiseTo = 0;
    let maxRaiseTo = 0;

    if (canRaise) {
      maxRaiseTo = actor.currentStreetBet + actor.chips;
      const rawMinRaiseTo =
        currentHighestBet === 0
          ? bigBlind
          : currentHighestBet + Math.max(lastRaiseIncrement, bigBlind);
      // Short-stack all-in: clamp minRaiseTo to maxRaiseTo
      minRaiseTo = Math.min(rawMinRaiseTo, maxRaiseTo);
    }

    return {
      canFold,
      canCheck,
      canCall,
      callAmount,
      canRaise,
      minRaiseTo,
      maxRaiseTo,
    };
  }

  private buildObservation(
    actor: InternalPlayerState,
    opponent: InternalPlayerState,
    street: Exclude<Street, 'showdown'>,
    blinds: Blinds,
    pot: number,
    communityCards: Card[],
    handActionHistory: PublicActionRecord[],
    legalActions: LegalActions
  ): PlayerObservation {
    return {
      handNumber: this.handNumber,
      street,
      blinds: { ...blinds },
      pot,
      communityCards: [...communityCards],
      you: {
        id: actor.id,
        name: actor.name,
        position: actor.position,
        chips: actor.chips,
        currentStreetBet: actor.currentStreetBet,
        holeCards: [actor.holeCards![0], actor.holeCards![1]],
      },
      opponent: {
        id: opponent.id,
        name: opponent.name,
        position: opponent.position,
        chips: opponent.chips,
        currentStreetBet: opponent.currentStreetBet,
        lastTableTalk: opponent.lastTableTalk,
      },
      handActionHistory: handActionHistory.map((h) => ({ ...h })),
      legalActions: { ...legalActions },
      recentShowdowns: this.recentShowdowns.map((s) => ({
        ...s,
        communityCards: [...s.communityCards],
      })),
      myScratchpad: actor.scratchpad,
    };
  }

  private async runBettingRound(
    street: Exclude<Street, 'showdown'>,
    blinds: Blinds,
    initialPot: number,
    communityCards: Card[],
    handActionHistory: PublicActionRecord[],
    handTokenUsage: Record<PlayerId, TokenUsage>
  ): Promise<{ pot: number; foldedPlayerId: PlayerId | null }> {
    let pot = initialPot;

    // Heads-Up action order: BTN/SB acts first preflop; BB acts first postflop
    let actorIdx: 0 | 1 =
      street === 'preflop' ? this.buttonIndex : this.buttonIndex === 0 ? 1 : 0;

    // If the designated first actor is already all-in, switch to the other player
    if (this.players[actorIdx].chips === 0) {
      actorIdx = actorIdx === 0 ? 1 : 0;
    }

    let currentHighestBet = Math.max(
      this.players[0].currentStreetBet,
      this.players[1].currentStreetBet
    );
    let lastRaiseIncrement = blinds.big;

    const hasActed: Record<PlayerId, boolean> = {
      [this.players[0].id]: this.players[0].chips === 0,
      [this.players[1].id]: this.players[1].chips === 0,
    } as Record<PlayerId, boolean>;

    while (true) {
      if (this.waitIfPaused) await this.waitIfPaused();

      const actor = this.players[actorIdx];
      const opponent = this.players[1 - actorIdx];

      const legalActions = this.computeLegalActions(
        actor,
        opponent,
        currentHighestBet,
        lastRaiseIncrement,
        blinds.big
      );

      const obs = this.buildObservation(
        actor,
        opponent,
        street,
        blinds,
        pot,
        communityCards,
        handActionHistory,
        legalActions
      );

      this.emitArenaEvent({
        type: 'player_thinking',
        timestamp: Date.now(),
        handNumber: this.handNumber,
        street,
        playerId: actor.id,
        playerName: actor.name,
        legalActions,
      });

      let decided: PlayerAction;
      try {
        const raw = await actor.player.decide(obs);
        const validation = validateAction(raw, legalActions);
        if (validation.valid) {
          decided = validation.action;
        } else {
          decided = getFallbackAction(legalActions, validation.error);
          decided.usage = raw?.usage;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        decided = getFallbackAction(legalActions, `Player threw error: ${msg}`);
      }

      // Track token usage
      addUsage(handTokenUsage[actor.id], decided.usage);
      addUsage(this.totalTokenUsage[actor.id], decided.usage);

      // Persist player's private scratchpad if updated
      if (decided.scratchpad_update && decided.scratchpad_update.length > 0) {
        actor.scratchpad = decided.scratchpad_update.slice(0, MAX_SCRATCHPAD_CHARS);
      }

      if (decided.table_talk) {
        actor.lastTableTalk = decided.table_talk;
      }

      let chipsAdded = 0;

      if (decided.action === 'fold') {
        actor.folded = true;
        actor.lastAction = 'FOLD';
      } else if (decided.action === 'check') {
        actor.lastAction = 'CHECK';
        hasActed[actor.id] = true;
      } else if (decided.action === 'call') {
        chipsAdded = legalActions.callAmount;
        actor.chips -= chipsAdded;
        actor.currentStreetBet += chipsAdded;
        actor.totalCommitted += chipsAdded;
        pot += chipsAdded;
        actor.lastAction = actor.chips === 0 ? `ALL-IN (${actor.currentStreetBet})` : `CALL ${chipsAdded}`;
        hasActed[actor.id] = true;
      } else if (decided.action === 'raise') {
        const targetBet = decided.amount!;
        chipsAdded = targetBet - actor.currentStreetBet;
        actor.chips -= chipsAdded;
        actor.currentStreetBet = targetBet;
        actor.totalCommitted += chipsAdded;
        pot += chipsAdded;

        const raiseIncrement = targetBet - currentHighestBet;
        if (raiseIncrement >= lastRaiseIncrement) {
          lastRaiseIncrement = raiseIncrement;
        }
        currentHighestBet = targetBet;

        actor.lastAction = actor.chips === 0 ? `ALL-IN (${targetBet})` : `RAISE TO ${targetBet}`;
        hasActed[actor.id] = true;
        // Opponent must respond if they still have chips
        if (opponent.chips > 0) {
          hasActed[opponent.id] = false;
        }
      }

      const isAllIn = actor.chips === 0 && !actor.folded;

      handActionHistory.push({
        street,
        playerId: actor.id,
        playerName: actor.name,
        action: decided.action,
        chipsAdded,
        streetBetAfter: actor.currentStreetBet,
        isAllIn,
        tableTalk: decided.table_talk,
      });

      this.emitArenaEvent({
        type: 'player_action',
        timestamp: Date.now(),
        handNumber: this.handNumber,
        street,
        playerId: actor.id,
        playerName: actor.name,
        action: decided.action,
        amount: decided.amount,
        chipsAdded,
        streetBetAfter: actor.currentStreetBet,
        isAllIn,
        privateThought: decided.private_thought,
        tableTalk: decided.table_talk,
        scratchpad: actor.scratchpad,
        usedFallback: Boolean(decided.usedFallback),
        usage: decided.usage,
        pot,
        players: this.snapshotPlayers(),
      });

      if (this.actionDelayMs > 0) {
        await sleep(this.actionDelayMs);
      }

      if (decided.action === 'fold') {
        return { pot, foldedPlayerId: actor.id };
      }

      // Check if betting round is complete
      const betsEqual = actor.currentStreetBet === opponent.currentStreetBet;
      const bothActed = hasActed[actor.id] && hasActed[opponent.id];
      const someoneAllInAndClosed =
        (actor.chips === 0 && decided.action === 'call') ||
        (opponent.chips === 0 && actor.currentStreetBet >= opponent.currentStreetBet);

      if ((bothActed && betsEqual) || someoneAllInAndClosed) {
        return { pot, foldedPlayerId: null };
      }

      actorIdx = actorIdx === 0 ? 1 : 0;
    }
  }
}
