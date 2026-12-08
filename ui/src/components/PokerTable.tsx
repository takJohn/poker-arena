import React from 'react';
import type { ArenaSnapshot, GodModePlayerState, PlayerId } from '../types';
import { PlayingCard } from './PlayingCard';

interface PokerTableProps {
  snapshot: ArenaSnapshot;
}

interface SeatCardProps {
  player: GodModePlayerState;
  isButton: boolean;
  isThinking: boolean;
  isWinner: boolean;
  accent: 'emerald' | 'violet';
}

const SeatCard: React.FC<SeatCardProps> = ({
  player,
  isButton,
  isThinking,
  isWinner,
  accent,
}) => {
  const accentRing =
    accent === 'emerald'
      ? isThinking
        ? 'border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.35)]'
        : 'border-emerald-500/30'
      : isThinking
        ? 'border-violet-400 shadow-[0_0_24px_rgba(139,92,246,0.35)]'
        : 'border-violet-500/30';

  const winnerRing = isWinner
    ? 'ring-2 ring-amber-400 shadow-[0_0_28px_rgba(251,191,36,0.35)]'
    : '';

  const badgeBg =
    accent === 'emerald'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : 'bg-violet-500/15 text-violet-300 border-violet-500/30';

  return (
    <div className="flex flex-col items-center gap-2 w-full max-w-xs">
      {/* Live Table Talk Bubble */}
      <div className="min-h-[28px] flex items-center justify-center w-full">
        {player.lastTableTalk && (
          <div className="px-3 py-1 rounded-full bg-slate-900/90 border border-slate-700/80 text-xs text-slate-200 italic truncate max-w-full shadow-lg">
            “{player.lastTableTalk}”
          </div>
        )}
      </div>

      {/* Player Seat Box */}
      <div
        className={`w-full rounded-2xl bg-slate-900/90 backdrop-blur-md border p-3.5 transition-all duration-300 ${accentRing} ${winnerRing} ${
          player.folded ? 'opacity-60' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isThinking
                  ? accent === 'emerald'
                    ? 'bg-emerald-400 animate-ping'
                    : 'bg-violet-400 animate-ping'
                  : accent === 'emerald'
                    ? 'bg-emerald-500/70'
                    : 'bg-violet-500/70'
              }`}
            />
            <span className="font-semibold text-sm text-slate-100 truncate">{player.name}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isButton && (
              <span
                title="Dealer Button / Small Blind"
                className="w-6 h-6 rounded-full bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center shadow"
              >
                D
              </span>
            )}
            <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${badgeBg}`}>
              {player.position}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          {/* God Mode Hole Cards */}
          <div className="flex items-center gap-1.5">
            <PlayingCard card={player.holeCards?.[0]} size="md" dimmed={player.folded} />
            <PlayingCard card={player.holeCards?.[1]} size="md" dimmed={player.folded} />
          </div>

          {/* Stack & Action */}
          <div className="flex flex-col items-end gap-1.5">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Stack</div>
              <div className="text-xl font-mono font-bold text-amber-300">
                {player.chips.toLocaleString()}
              </div>
            </div>

            {player.currentStreetBet > 0 && (
              <div className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200">
                Bet: {player.currentStreetBet}
              </div>
            )}

            {isThinking ? (
              <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 text-[11px] font-semibold animate-pulse">
                THINKING…
              </span>
            ) : player.lastAction ? (
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${
                  player.lastAction.startsWith('FOLD')
                    ? 'bg-rose-500/20 text-rose-300'
                    : player.lastAction.startsWith('ALL-IN')
                      ? 'bg-amber-500/25 text-amber-300'
                      : player.lastAction.startsWith('RAISE')
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-700/80 text-slate-200'
                }`}
              >
                {player.lastAction}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export const PokerTable: React.FC<PokerTableProps> = ({ snapshot }) => {
  const playerA = snapshot.players?.player_a;
  const playerB = snapshot.players?.player_b;
  const winnerIds = new Set<PlayerId>(snapshot.lastHandResult?.winnerIds ?? []);

  const boardSlots = [0, 1, 2, 3, 4].map((idx) => snapshot.communityCards[idx] ?? null);

  return (
    <div className="relative w-full rounded-[32px] border border-slate-800 bg-gradient-to-b from-slate-900/70 to-slate-950/90 p-5 lg:p-6">
      {/* Felt Table Oval */}
      <div className="relative rounded-[44px] border-[6px] border-slate-800/90 bg-[radial-gradient(ellipse_at_center,_#114b36_0%,_#0a3124_62%,_#061f17_100%)] shadow-felt px-4 py-6 lg:px-10 lg:py-8">
        {/* Inner rail accent */}
        <div className="pointer-events-none absolute inset-3 rounded-[36px] border border-emerald-400/15" />

        <div className="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-6">
          {/* Left Seat: GPT-6.2 Astra */}
          <div className="w-full lg:w-[290px] flex justify-center">
            {playerA ? (
              <SeatCard
                player={playerA}
                isButton={snapshot.buttonPlayerId === 'player_a'}
                isThinking={snapshot.thinkingPlayerId === 'player_a'}
                isWinner={winnerIds.has('player_a')}
                accent="emerald"
              />
            ) : (
              <div className="text-slate-400 text-sm">Waiting for Player A…</div>
            )}
          </div>

          {/* Center Board & Pot */}
          <div className="flex flex-col items-center gap-4">
            {/* Street + Pot Pill */}
            <div className="flex items-center gap-3 px-4 py-1.5 rounded-full bg-slate-950/75 border border-emerald-500/25 shadow-lg">
              <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">
                {snapshot.street}
              </span>
              <span className="h-3.5 w-px bg-slate-700" />
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-400">POT</span>
                <span className="font-mono font-bold text-lg text-amber-300">
                  {snapshot.pot.toLocaleString()}
                </span>
              </div>
            </div>

            {/* 5 Community Cards */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {boardSlots.map((card, i) => (
                <PlayingCard key={i} card={card} size="lg" />
              ))}
            </div>

            {/* Hand / Match Result Banner */}
            <div className="min-h-[30px] flex items-center justify-center">
              {snapshot.matchWinner ? (
                <div className="px-4 py-1 rounded-full bg-amber-400/20 border border-amber-400/60 text-amber-200 text-xs font-bold tracking-wide">
                  🏆 MATCH WINNER: {snapshot.matchWinner.winnerName ?? 'DRAW'} ({snapshot.matchWinner.totalHands} hands)
                </div>
              ) : snapshot.lastHandResult ? (
                <div className="px-4 py-1 rounded-full bg-slate-950/85 border border-amber-400/40 text-amber-200 text-xs font-semibold">
                  Hand #{snapshot.lastHandResult.handNumber}:{' '}
                  {snapshot.lastHandResult.winnerIds
                    .map((id) => snapshot.players?.[id]?.name ?? id)
                    .join(' & ')}{' '}
                  won {snapshot.lastHandResult.potAwarded}
                  {snapshot.lastHandResult.handDescription
                    ? ` — ${snapshot.lastHandResult.handDescription}`
                    : ' (opponent folded)'}
                </div>
              ) : (
                <span className="text-[11px] uppercase tracking-widest text-emerald-200/45">
                  God Mode — Both Hole Cards Revealed
                </span>
              )}
            </div>
          </div>

          {/* Right Seat: Gemini 4 Neon */}
          <div className="w-full lg:w-[290px] flex justify-center">
            {playerB ? (
              <SeatCard
                player={playerB}
                isButton={snapshot.buttonPlayerId === 'player_b'}
                isThinking={snapshot.thinkingPlayerId === 'player_b'}
                isWinner={winnerIds.has('player_b')}
                accent="violet"
              />
            ) : (
              <div className="text-slate-400 text-sm">Waiting for Player B…</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
