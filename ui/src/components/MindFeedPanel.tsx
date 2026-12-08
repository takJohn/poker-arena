import React, { useEffect, useRef, useState } from 'react';
import type { ArenaSnapshot, MindFeedEntry, PlayerId } from '../types';

interface MindFeedPanelProps {
  snapshot: ArenaSnapshot;
}

interface PlayerStreamColumnProps {
  playerId: PlayerId;
  playerName: string;
  entries: MindFeedEntry[];
  scratchpad: string;
  totalTokens: number;
  accent: 'emerald' | 'violet';
  isThinking: boolean;
}

const PlayerStreamColumn: React.FC<PlayerStreamColumnProps> = ({
  playerName,
  entries,
  scratchpad,
  totalTokens,
  accent,
  isThinking,
}) => {
  const [tab, setTab] = useState<'stream' | 'scratchpad'>('stream');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (tab === 'stream') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [entries.length, tab]);

  const headerAccent =
    accent === 'emerald'
      ? 'border-emerald-500/30 bg-emerald-950/20'
      : 'border-violet-500/30 bg-violet-950/20';

  const dotColor = accent === 'emerald' ? 'bg-emerald-400' : 'bg-violet-400';

  return (
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/75 overflow-hidden h-[360px]">
      {/* Column Header */}
      <div className={`flex items-center justify-between px-4 py-2.5 border-b ${headerAccent}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full ${dotColor} ${isThinking ? 'animate-ping' : ''}`} />
          <h3 className="font-semibold text-sm text-slate-100 truncate">{playerName}</h3>
          <span className="text-[11px] font-mono text-slate-400">
            {totalTokens.toLocaleString()} tok
          </span>
        </div>

        <div className="flex items-center gap-1 bg-slate-950/70 p-0.5 rounded-lg border border-slate-800 text-[11px]">
          <button
            onClick={() => setTab('stream')}
            className={`px-2.5 py-0.5 rounded-md font-medium transition ${
              tab === 'stream' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Thoughts & Talk
          </button>
          <button
            onClick={() => setTab('scratchpad')}
            className={`px-2.5 py-0.5 rounded-md font-medium transition ${
              tab === 'scratchpad'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Scratchpad
          </button>
        </div>
      </div>

      {/* Body */}
      {tab === 'stream' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {entries.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              Waiting for first decision…
            </div>
          ) : (
            entries.map((e) => (
              <div
                key={e.id}
                className="rounded-xl border border-slate-800/90 bg-slate-950/65 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-slate-400">
                    H#{e.handNumber} · {e.street.toUpperCase()}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {e.usedFallback && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold">
                        FALLBACK
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-bold uppercase">
                      {e.action}
                      {e.action === 'raise' && e.amount ? ` → ${e.amount}` : ''}
                      {e.isAllIn ? ' (ALL-IN)' : ''}
                    </span>
                  </div>
                </div>

                {/* Private Thought */}
                <p className="text-xs leading-relaxed text-slate-300">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 mr-1.5">
                    Private:
                  </span>
                  {e.privateThought || <span className="italic text-slate-500">(none)</span>}
                </p>

                {/* Public Table Talk */}
                {e.tableTalk && (
                  <div className="text-xs text-amber-200/95 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5 italic">
                    <span className="not-italic text-[10px] uppercase tracking-wider font-semibold text-amber-400/80 mr-1.5">
                      Talk:
                    </span>
                    “{e.tableTalk}”
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">
            Persistent Opponent-Modeling Notes
          </div>
          <pre className="whitespace-pre-wrap font-mono text-xs text-slate-300 bg-slate-950/70 border border-slate-800 rounded-xl p-3 min-h-[240px]">
            {scratchpad || '(Scratchpad is empty — model has not recorded notes yet.)'}
          </pre>
        </div>
      )}
    </div>
  );
};

export const MindFeedPanel: React.FC<MindFeedPanelProps> = ({ snapshot }) => {
  const playerAEntries = snapshot.mindFeed.filter((m) => m.playerId === 'player_a');
  const playerBEntries = snapshot.mindFeed.filter((m) => m.playerId === 'player_b');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <PlayerStreamColumn
        playerId="player_a"
        playerName={snapshot.players?.player_a?.name ?? 'GPT-6.2 Astra'}
        entries={playerAEntries}
        scratchpad={snapshot.players?.player_a?.scratchpad ?? ''}
        totalTokens={snapshot.totalTokenUsage.player_a.totalTokens}
        accent="emerald"
        isThinking={snapshot.thinkingPlayerId === 'player_a'}
      />
      <PlayerStreamColumn
        playerId="player_b"
        playerName={snapshot.players?.player_b?.name ?? 'Gemini 4 Neon'}
        entries={playerBEntries}
        scratchpad={snapshot.players?.player_b?.scratchpad ?? ''}
        totalTokens={snapshot.totalTokenUsage.player_b.totalTokens}
        accent="violet"
        isThinking={snapshot.thinkingPlayerId === 'player_b'}
      />
    </div>
  );
};
