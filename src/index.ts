import 'dotenv/config';
import { DealerEngine } from './engine/dealer.js';
import type { ArenaEvent, Player, TokenUsage } from './engine/types.js';
import { GeminiPlayer } from './players/geminiPlayer.js';
import { MockPlayer } from './players/mockPlayer.js';
import { OpenAIPlayer } from './players/openaiPlayer.js';
import { ArenaWsServer } from './server/wsServer.js';

interface CliArgs {
  mode: 'demo' | 'live';
  port: number;
  actionDelayMs: number;
  handDelayMs: number;
  maxHands: number;
  exitOnEnd: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const getFlag = (name: string): string | undefined => {
    const prefix = `--${name}=`;
    const match = argv.find((a) => a.startsWith(prefix));
    return match ? match.slice(prefix.length) : undefined;
  };

  const modeRaw = getFlag('mode') ?? 'demo';
  const mode: 'demo' | 'live' = modeRaw === 'live' ? 'live' : 'demo';
  const port = Number(getFlag('port') ?? process.env.WS_PORT ?? 8080);
  const actionDelayMs = Number(getFlag('delay') ?? (mode === 'demo' ? 650 : 250));
  const handDelayMs = Number(getFlag('hand-delay') ?? (mode === 'demo' ? 2000 : 1200));
  const maxHands = Number(getFlag('max-hands') ?? 500);
  const exitOnEnd = argv.includes('--exit-on-end');

  return { mode, port, actionDelayMs, handDelayMs, maxHands, exitOnEnd };
}

function formatTokens(u: TokenUsage): string {
  const reasoning = u.reasoningTokens ? ` (reasoning: ${u.reasoningTokens})` : '';
  return `${u.totalTokens} tok [in: ${u.promptTokens}, out: ${u.completionTokens}${reasoning}]`;
}

function logArenaEvent(event: ArenaEvent): void {
  switch (event.type) {
    case 'match_start':
      console.log('\n============================================================');
      console.log(
        `POKER ARENA MATCH START: ${event.players.player_a.name} vs ${event.players.player_b.name}`
      );
      console.log(`Starting Stacks: ${event.startingChips} chips each`);
      console.log('============================================================\n');
      break;

    case 'hand_start':
      console.log(
        `\n--- Hand #${event.handNumber} | Blinds ${event.blinds.small}/${event.blinds.big} | BTN: ${event.players[event.buttonPlayerId].name} ---`
      );
      break;

    case 'cards_dealt': {
      const a = event.players.player_a;
      const b = event.players.player_b;
      console.log(
        `  [God Mode] ${a.name}: ${a.holeCards?.join(' ')} (${a.chips}) | ${b.name}: ${b.holeCards?.join(' ')} (${b.chips})`
      );
      break;
    }

    case 'street_dealt':
      console.log(
        `  [${event.street.toUpperCase()}] Board: ${event.communityCards.join(' ')} | Pot: ${event.pot}`
      );
      break;

    case 'player_action': {
      const amt = event.action === 'raise' ? ` to ${event.amount}` : event.chipsAdded > 0 ? ` (${event.chipsAdded})` : '';
      const allInTag = event.isAllIn ? ' [ALL-IN]' : '';
      const fallbackTag = event.usedFallback ? ' [FALLBACK]' : '';
      console.log(
        `  ${event.playerName}: ${event.action.toUpperCase()}${amt}${allInTag}${fallbackTag}`
      );
      if (event.tableTalk) {
        console.log(`    Table Talk: "${event.tableTalk}"`);
      }
      break;
    }

    case 'showdown': {
      const r = event.record;
      console.log(
        `  [SHOWDOWN] Board: ${r.communityCards.join(' ')} | Main Pot: ${r.pot}`
      );
      console.log(
        `    ${r.players.player_a.name}: ${r.players.player_a.holeCards.join(' ')} (${r.players.player_a.handDescription})`
      );
      console.log(
        `    ${r.players.player_b.name}: ${r.players.player_b.holeCards.join(' ')} (${r.players.player_b.handDescription})`
      );
      break;
    }

    case 'hand_end': {
      const winners = event.winnerIds.map((id) => event.players[id].name).join(' & ');
      const a = event.players.player_a;
      const b = event.players.player_b;
      console.log(
        `  -> Hand #${event.handNumber} Winner (${event.reason}): ${winners} (+${event.potAwarded}) | Stacks: ${a.name}=${a.chips}, ${b.name}=${b.chips}`
      );
      console.log(
        `  -> Hand #${event.handNumber} Tokens | ${a.name}: ${formatTokens(event.handTokenUsage.player_a)} | ${b.name}: ${formatTokens(event.handTokenUsage.player_b)}`
      );
      break;
    }

    case 'match_end':
      console.log('\n============================================================');
      console.log(
        `MATCH OVER after ${event.totalHands} hands! Winner: ${event.winnerName ?? 'DRAW'}`
      );
      console.log(
        `Final Stacks: player_a=${event.finalChips.player_a}, player_b=${event.finalChips.player_b}`
      );
      console.log(
        `Total Tokens (player_a): ${formatTokens(event.totalTokenUsage.player_a)}`
      );
      console.log(
        `Total Tokens (player_b): ${formatTokens(event.totalTokenUsage.player_b)}`
      );
      console.log('============================================================\n');
      break;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  let playerA: Player;
  let playerB: Player;

  if (args.mode === 'demo') {
    playerA = new MockPlayer({
      id: 'player_a',
      name: 'GPT-6.2 Astra (Mock)',
      aggression: 0.62,
      thinkDelayMs: args.actionDelayMs,
    });
    playerB = new MockPlayer({
      id: 'player_b',
      name: 'Gemini 4 Neon (Mock)',
      aggression: 0.55,
      thinkDelayMs: args.actionDelayMs,
    });
  } else {
    const missing: string[] = [];
    if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.startsWith('sk-your-')) {
      missing.push('OPENAI_API_KEY');
    }
    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY.startsWith('your-gemini-')) {
      missing.push('GEMINI_API_KEY');
    }
    if (missing.length > 0) {
      console.error(
        `\n[Poker Arena] Missing required environment variable(s) for live mode: ${missing.join(', ')}`
      );
      console.error('  1. Copy the template:   cp .env.example .env');
      console.error('  2. Add your API keys:   OPENAI_API_KEY and GEMINI_API_KEY in .env');
      console.error('  Or run without keys:    npm run demo\n');
      process.exit(1);
    }

    playerA = new OpenAIPlayer({
      id: 'player_a',
      name: 'GPT-6.2 Astra',
    });
    playerB = new GeminiPlayer({
      id: 'player_b',
      name: 'Gemini 4 Neon',
    });
  }

  const wsServer = new ArenaWsServer(args.port, args.mode);
  console.log(
    `[Poker Arena] Mode: ${args.mode.toUpperCase()} | WebSocket server listening on ws://localhost:${args.port}`
  );
  console.log('[Poker Arena] Open Spectator UI via: npm run ui');

  const dealer = new DealerEngine(playerA, playerB, {
    startingChips: 1000,
    initialSmallBlind: 10,
    initialBigBlind: 20,
    blindDoubleIntervalHands: 10,
    maxHands: args.maxHands,
    actionDelayMs: args.mode === 'demo' ? 150 : args.actionDelayMs,
    handDelayMs: args.handDelayMs,
    waitIfPaused: () => wsServer.waitIfPaused(),
  });

  dealer.onArenaEvent((event) => {
    wsServer.handleArenaEvent(event);
    logArenaEvent(event);
  });

  const handleShutdown = async () => {
    console.log('\n[Poker Arena] Shutting down WebSocket server...');
    await wsServer.close();
    process.exit(0);
  };
  process.on('SIGINT', handleShutdown);
  process.on('SIGTERM', handleShutdown);

  await dealer.runMatch();

  if (args.exitOnEnd) {
    await wsServer.close();
    return;
  }

  // Keep WS server alive so Spectator UI can view final match state
  console.log('[Poker Arena] Match finished. Press Ctrl+C to exit.');
}

main().catch((err) => {
  console.error('[Poker Arena] Fatal error:', err);
  process.exit(1);
});
