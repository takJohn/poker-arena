export type PlayerId = 'player_a' | 'player_b';
export type Position = 'BTN/SB' | 'BB';
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export interface Blinds {
  small: number;
  big: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  reasoningTokens?: number;
  totalTokens: number;
}

export interface GodModePlayerState {
  id: PlayerId;
  name: string;
  position: Position;
  chips: number;
  currentStreetBet: number;
  totalCommitted: number;
  holeCards: [string, string] | null;
  scratchpad: string;
  lastAction?: string;
  lastTableTalk?: string;
  isAllIn: boolean;
  folded: boolean;
}

export interface ShowdownRecord {
  handNumber: number;
  communityCards: string[];
  pot: number;
  players: Record<
    PlayerId,
    {
      name: string;
      holeCards: [string, string];
      handDescription: string;
    }
  >;
  winnerIds: PlayerId[];
  isSplitPot: boolean;
}

export interface MindFeedEntry {
  id: string;
  timestamp: number;
  handNumber: number;
  street: Exclude<Street, 'showdown'>;
  playerId: PlayerId;
  playerName: string;
  action: string;
  amount?: number;
  isAllIn: boolean;
  privateThought: string;
  tableTalk: string;
  usedFallback: boolean;
  usage?: TokenUsage;
}

export interface ArenaSnapshot {
  status: 'waiting' | 'running' | 'paused' | 'finished';
  mode: 'demo' | 'live';
  handNumber: number;
  street: Street;
  blinds: Blinds;
  pot: number;
  communityCards: string[];
  buttonPlayerId: PlayerId | null;
  thinkingPlayerId: PlayerId | null;
  players: Record<PlayerId, GodModePlayerState> | null;
  mindFeed: MindFeedEntry[];
  recentShowdowns: ShowdownRecord[];
  lastHandResult: {
    handNumber: number;
    reason: 'fold' | 'showdown';
    winnerIds: PlayerId[];
    potAwarded: number;
    handDescription?: string;
  } | null;
  matchWinner: {
    winnerId: PlayerId | null;
    winnerName: string | null;
    totalHands: number;
  } | null;
  totalTokenUsage: Record<PlayerId, TokenUsage>;
}

export type ServerMessage =
  | { kind: 'snapshot'; snapshot: ArenaSnapshot }
  | { kind: 'event'; event: { type: string }; snapshot: ArenaSnapshot }
  | { kind: 'status'; status: ArenaSnapshot['status'] };
