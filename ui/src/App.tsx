import React, { useEffect, useRef, useState } from 'react';
import { MindFeedPanel } from './components/MindFeedPanel';
import { PokerTable } from './components/PokerTable';
import { ShowdownDrawer } from './components/ShowdownDrawer';
import type { ArenaSnapshot, ServerMessage } from './types';

const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:8080';

const INITIAL_SNAPSHOT: ArenaSnapshot = {
  status: 'waiting',
  mode: 'demo',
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
    player_a: { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    player_b: { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0 },
  },
};

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<ArenaSnapshot>(INITIAL_SNAPSHOT);
  const [connected, setConnected] = useState(false);
  const [showShowdowns, setShowShowdowns] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (!active) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        if (active) setConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as ServerMessage;
          if (msg.kind === 'snapshot' || msg.kind === 'event') {
            setSnapshot(msg.snapshot);
          } else if (msg.kind === 'status') {
            setSnapshot((prev) => ({ ...prev, status: msg.status }));
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const togglePause = () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const nextType = snapshot.status === 'paused' ? 'resume' : 'pause';
    ws.send(JSON.stringify({ type: nextType }));
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d16]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-lg font-black tracking-tight bg-gradient-to-r from-emerald-400 via-teal-200 to-violet-400 bg-clip-text text-transparent">
              POKER ARENA
            </span>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-800 border border-slate-700 text-slate-300">
              {snapshot.mode} · God Mode
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-4 text-xs font-mono">
            <div className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-slate-400 mr-1.5">HAND</span>
              <span className="text-slate-100 font-bold">#{snapshot.handNumber}</span>
            </div>
            <div className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-slate-400 mr-1.5">BLINDS</span>
              <span className="text-amber-300 font-bold">
                {snapshot.blinds.small}/{snapshot.blinds.big}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={togglePause}
              disabled={!connected || snapshot.status === 'finished'}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-slate-200 transition"
            >
              {snapshot.status === 'paused' ? 'Resume' : 'Pause'}
            </button>

            <button
              onClick={() => setShowShowdowns(true)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition"
            >
              Showdowns ({snapshot.recentShowdowns.length})
            </button>

            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px]">
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-400' : 'bg-rose-500 animate-pulse'
                }`}
              />
              <span className="text-slate-300">{connected ? 'Live' : 'Reconnecting'}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        <PokerTable snapshot={snapshot} />
        <MindFeedPanel snapshot={snapshot} />
      </main>

      {showShowdowns && (
        <ShowdownDrawer
          showdowns={snapshot.recentShowdowns}
          onClose={() => setShowShowdowns(false)}
        />
      )}
    </div>
  );
};

export default App;
