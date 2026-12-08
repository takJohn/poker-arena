import React from 'react';
import type { ShowdownRecord } from '../types';
import { PlayingCard } from './PlayingCard';

interface ShowdownDrawerProps {
  showdowns: ShowdownRecord[];
  onClose: () => void;
}

export const ShowdownDrawer: React.FC<ShowdownDrawerProps> = ({ showdowns, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md bg-slate-950 border-l border-slate-800 h-full flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="font-bold text-slate-100">Recent Showdowns ({showdowns.length})</h2>
          <button
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {showdowns.length === 0 ? (
            <div className="text-sm text-slate-500 text-center py-10">
              No hands have reached showdown yet.
            </div>
          ) : (
            showdowns.map((s) => (
              <div
                key={s.handNumber}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-slate-300">
                    Hand #{s.handNumber}
                  </span>
                  <span className="font-mono text-amber-300 font-semibold">Pot: {s.pot}</span>
                </div>

                <div className="flex items-center gap-1">
                  {s.communityCards.map((c, idx) => (
                    <PlayingCard key={idx} card={c} size="sm" />
                  ))}
                </div>

                <div className="space-y-1.5 text-xs">
                  {(['player_a', 'player_b'] as const).map((pid) => {
                    const p = s.players[pid];
                    const won = s.winnerIds.includes(pid);
                    return (
                      <div
                        key={pid}
                        className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                          won
                            ? 'bg-amber-500/15 border border-amber-500/30 text-amber-100'
                            : 'bg-slate-950/60 text-slate-400'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {won ? '🏆 ' : ''}
                            {p.name}
                          </div>
                          <div className="text-[11px] opacity-80">{p.handDescription}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 ml-2">
                          <PlayingCard card={p.holeCards[0]} size="sm" />
                          <PlayingCard card={p.holeCards[1]} size="sm" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
