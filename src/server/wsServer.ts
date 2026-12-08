import { WebSocketServer, WebSocket } from 'ws';
import type {
  ArenaEvent,
  Blinds,
  Card,
  GodModePlayerState,
  PlayerId,
  ShowdownRecord,
  Street,
  TokenUsage,
} from '../engine/types.js';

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
  communityCards: Card[];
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

const MAX_FEED_ITEMS = 80;
const MAX_SHOWDOWNS = 15;

export class ArenaWsServer {
  private readonly wss: WebSocketServer;
  private readonly port: number;
  private paused = false;
  private pauseResolvers: Array<() => void> = [];
  private feedCounter = 0;

  private snapshot: ArenaSnapshot;

  constructor(port: number, mode: 'demo' | 'live') {
    this.port = port;
    this.snapshot = {
      status: 'waiting',
      mode,
      handNumber: 0,
      street: 'preflop',
      blinds: { small: 10, big: 20 },
      pot: 0,
      communityCards: [],
      buttonPlayerId: null,
      thinkingPlayerId: null,
      players: null,
      mindFeed: [],
      recentShowdowns: [],
      lastHandResult: null,
      matchWinner: null,
      totalTokenUsage: {
        player_a: emptyUsage(),
        player_b: emptyUsage(),
      },
    };

    this.wss = new WebSocketServer({ port });
    this.wss.on('connection', (ws) => {
      // Hydrate newly connected Spectator UI immediately
      this.sendTo(ws, { kind: 'snapshot', snapshot: this.snapshot });

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString()) as { type?: string };
          if (msg.type === 'pause') {
            this.setPaused(true);
          } else if (msg.type === 'resume') {
            this.setPaused(false);
          }
        } catch {
          // Ignore malformed client control messages
        }
      });
    });
  }

  public getPort(): number {
    return this.port;
  }

  public getClientCount(): number {
    return this.wss.clients.size;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public setPaused(next: boolean): void {
    if (this.paused === next) return;
    this.paused = next;
    if (this.snapshot.status !== 'finished') {
      this.snapshot.status = next ? 'paused' : 'running';
    }
    this.broadcast({ kind: 'status', status: this.snapshot.status });
    if (!next) {
      const resolvers = this.pauseResolvers.splice(0);
      for (const resolve of resolvers) resolve();
    }
  }

  public async waitIfPaused(): Promise<void> {
    if (!this.paused) return;
    await new Promise<void>((resolve) => {
      this.pauseResolvers.push(resolve);
    });
  }

  public handleArenaEvent(event: ArenaEvent): void {
    this.applyEventToSnapshot(event);
    this.broadcast({ kind: 'event', event, snapshot: this.snapshot });
  }

  private applyEventToSnapshot(event: ArenaEvent): void {
    switch (event.type) {
      case 'match_start':
        this.snapshot.status = this.paused ? 'paused' : 'running';
        this.snapshot.matchWinner = null;
        break;

      case 'hand_start':
        this.snapshot.handNumber = event.handNumber;
        this.snapshot.street = 'preflop';
        this.snapshot.blinds = event.blinds;
        this.snapshot.pot = 0;
        this.snapshot.communityCards = [];
        this.snapshot.buttonPlayerId = event.buttonPlayerId;
        this.snapshot.thinkingPlayerId = null;
        this.snapshot.players = event.players;
        this.snapshot.lastHandResult = null;
        break;

      case 'blinds_posted':
        this.snapshot.pot = event.pot;
        this.snapshot.players = event.players;
        break;

      case 'cards_dealt':
        this.snapshot.players = event.players;
        break;

      case 'player_thinking':
        this.snapshot.street = event.street;
        this.snapshot.thinkingPlayerId = event.playerId;
        break;

      case 'player_action': {
        this.snapshot.thinkingPlayerId = null;
        this.snapshot.pot = event.pot;
        this.snapshot.players = event.players;
        addUsage(this.snapshot.totalTokenUsage[event.playerId], event.usage);

        this.feedCounter += 1;
        const entry: MindFeedEntry = {
          id: `feed-${this.feedCounter}`,
          timestamp: event.timestamp,
          handNumber: event.handNumber,
          street: event.street,
          playerId: event.playerId,
          playerName: event.playerName,
          action: event.action,
          amount: event.amount,
          isAllIn: event.isAllIn,
          privateThought: event.privateThought,
          tableTalk: event.tableTalk,
          usedFallback: event.usedFallback,
          usage: event.usage,
        };
        this.snapshot.mindFeed.push(entry);
        if (this.snapshot.mindFeed.length > MAX_FEED_ITEMS) {
          this.snapshot.mindFeed.shift();
        }
        break;
      }

      case 'street_dealt':
        this.snapshot.street = event.street;
        this.snapshot.communityCards = event.communityCards;
        this.snapshot.pot = event.pot;
        this.snapshot.players = event.players;
        break;

      case 'showdown':
        this.snapshot.street = 'showdown';
        this.snapshot.players = event.players;
        this.snapshot.recentShowdowns.unshift(event.record);
        if (this.snapshot.recentShowdowns.length > MAX_SHOWDOWNS) {
          this.snapshot.recentShowdowns.pop();
        }
        break;

      case 'hand_end': {
        this.snapshot.thinkingPlayerId = null;
        this.snapshot.players = event.players;
        const latestShowdown =
          event.reason === 'showdown' ? this.snapshot.recentShowdowns[0] : undefined;
        const winningDesc =
          latestShowdown && event.winnerIds.length === 1
            ? latestShowdown.players[event.winnerIds[0]]?.handDescription
            : latestShowdown?.isSplitPot
              ? 'Split Pot'
              : undefined;
        this.snapshot.lastHandResult = {
          handNumber: event.handNumber,
          reason: event.reason,
          winnerIds: event.winnerIds,
          potAwarded: event.potAwarded,
          handDescription: winningDesc,
        };
        break;
      }

      case 'match_end':
        this.snapshot.status = 'finished';
        this.snapshot.thinkingPlayerId = null;
        this.snapshot.totalTokenUsage = event.totalTokenUsage;
        this.snapshot.matchWinner = {
          winnerId: event.winnerId,
          winnerName: event.winnerName,
          totalHands: event.totalHands,
        };
        break;
    }
  }

  private sendTo(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcast(payload: unknown): void {
    const serialized = JSON.stringify(payload);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  public async close(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
