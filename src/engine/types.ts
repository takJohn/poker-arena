export type Rank =
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'T'
  | 'J'
  | 'Q'
  | 'K'
  | 'A';

export type Suit = 's' | 'h' | 'd' | 'c';

/** 2-character card notation compatible with pokersolver (e.g. "As", "Td", "7c"). */
export type Card = `${Rank}${Suit}`;

export type PlayerId = 'player_a' | 'player_b';

export type Position = 'BTN/SB' | 'BB';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export type ActionType = 'fold' | 'check' | 'call' | 'raise';

export interface Blinds {
  small: number;
  big: number;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  /** Additional chips required to call the current bet (0 if canCheck). */
  callAmount: number;
  canRaise: boolean;
  /** Minimum TOTAL street bet for a legal raise (0 if !canRaise). */
  minRaiseTo: number;
  /** Maximum TOTAL street bet for a legal raise (player's currentStreetBet + chips, or 0 if !canRaise). */
  maxRaiseTo: number;
}

export interface PublicActionRecord {
  street: Exclude<Street, 'showdown'>;
  playerId: PlayerId;
  playerName: string;
  action: ActionType;
  /** Additional chips put into the pot by this action. */
  chipsAdded: number;
  /** Total bet for this street after the action. */
  streetBetAfter: number;
  isAllIn: boolean;
  tableTalk: string;
}

export interface ShowdownRecord {
  handNumber: number;
  communityCards: Card[];
  pot: number;
  players: Record<
    PlayerId,
    {
      name: string;
      holeCards: [Card, Card];
      handDescription: string;
    }
  >;
  winnerIds: PlayerId[];
  isSplitPot: boolean;
}

/**
 * Strictly hidden-info-isolated observation passed to Player.decide().
 * NEVER contains opponent hole cards, opponent private_thought, or opponent scratchpad.
 */
export interface PlayerObservation {
  handNumber: number;
  street: Exclude<Street, 'showdown'>;
  blinds: Blinds;
  pot: number;
  communityCards: Card[];
  you: {
    id: PlayerId;
    name: string;
    position: Position;
    chips: number;
    currentStreetBet: number;
    holeCards: [Card, Card];
  };
  opponent: {
    id: PlayerId;
    name: string;
    position: Position;
    chips: number;
    currentStreetBet: number;
    lastTableTalk?: string;
  };
  handActionHistory: PublicActionRecord[];
  legalActions: LegalActions;
  recentShowdowns: ShowdownRecord[];
  myScratchpad: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  reasoningTokens?: number;
  totalTokens: number;
}

export interface PlayerAction {
  action: ActionType;
  /** Required when action === 'raise': total bet for the current street. */
  amount?: number;
  private_thought: string;
  table_talk: string;
  scratchpad_update?: string;
  usage?: TokenUsage;
  usedFallback?: boolean;
}

/**
 * Decoupled Player Interface (AGENTS.md Rule #1).
 * The Dealer Engine ONLY interacts with players through this interface.
 */
export interface Player {
  readonly id: PlayerId;
  readonly name: string;
  decide(obs: PlayerObservation): Promise<PlayerAction>;
}

export interface GodModePlayerState {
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
  isAllIn: boolean;
  folded: boolean;
}

export interface PotBreakdown {
  mainPot: number;
  uncalledRefund?: {
    playerId: PlayerId;
    amount: number;
  };
}

export type ArenaEvent =
  | {
      type: 'match_start';
      timestamp: number;
      startingChips: number;
      players: Record<PlayerId, { id: PlayerId; name: string; chips: number }>;
    }
  | {
      type: 'hand_start';
      timestamp: number;
      handNumber: number;
      blinds: Blinds;
      buttonPlayerId: PlayerId;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'blinds_posted';
      timestamp: number;
      handNumber: number;
      pot: number;
      sbPlayerId: PlayerId;
      sbAmount: number;
      bbPlayerId: PlayerId;
      bbAmount: number;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'cards_dealt';
      timestamp: number;
      handNumber: number;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'player_thinking';
      timestamp: number;
      handNumber: number;
      street: Exclude<Street, 'showdown'>;
      playerId: PlayerId;
      playerName: string;
      legalActions: LegalActions;
    }
  | {
      type: 'player_action';
      timestamp: number;
      handNumber: number;
      street: Exclude<Street, 'showdown'>;
      playerId: PlayerId;
      playerName: string;
      action: ActionType;
      amount?: number;
      chipsAdded: number;
      streetBetAfter: number;
      isAllIn: boolean;
      privateThought: string;
      tableTalk: string;
      scratchpad: string;
      usedFallback: boolean;
      usage?: TokenUsage;
      pot: number;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'street_dealt';
      timestamp: number;
      handNumber: number;
      street: 'flop' | 'turn' | 'river';
      newCards: Card[];
      communityCards: Card[];
      pot: number;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'showdown';
      timestamp: number;
      handNumber: number;
      record: ShowdownRecord;
      potBreakdown: PotBreakdown;
      payouts: Record<PlayerId, number>;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'hand_end';
      timestamp: number;
      handNumber: number;
      reason: 'fold' | 'showdown';
      winnerIds: PlayerId[];
      potAwarded: number;
      potBreakdown: PotBreakdown;
      payouts: Record<PlayerId, number>;
      handTokenUsage: Record<PlayerId, TokenUsage>;
      players: Record<PlayerId, GodModePlayerState>;
    }
  | {
      type: 'match_end';
      timestamp: number;
      totalHands: number;
      winnerId: PlayerId | null;
      winnerName: string | null;
      finalChips: Record<PlayerId, number>;
      totalTokenUsage: Record<PlayerId, TokenUsage>;
    };

export interface DealerOptions {
  startingChips?: number;
  initialSmallBlind?: number;
  initialBigBlind?: number;
  blindDoubleIntervalHands?: number;
  maxHands?: number;
  actionDelayMs?: number;
  handDelayMs?: number;
  rng?: () => number;
  /** Optional hook checked before each action/hand to support pause/resume from UI. */
  waitIfPaused?: () => Promise<void>;
}

export interface MatchResult {
  totalHands: number;
  winnerId: PlayerId | null;
  winnerName: string | null;
  finalChips: Record<PlayerId, number>;
  totalTokenUsage: Record<PlayerId, TokenUsage>;
}
