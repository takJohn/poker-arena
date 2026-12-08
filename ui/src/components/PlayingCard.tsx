import React from 'react';

interface PlayingCardProps {
  card?: string | null;
  size?: 'sm' | 'md' | 'lg';
  dimmed?: boolean;
}

const SUIT_META: Record<string, { symbol: string; colorClass: string }> = {
  s: { symbol: '♠', colorClass: 'text-slate-900' },
  c: { symbol: '♣', colorClass: 'text-slate-900' },
  h: { symbol: '♥', colorClass: 'text-rose-600' },
  d: { symbol: '♦', colorClass: 'text-rose-600' },
};

const SIZE_CLASSES = {
  sm: 'w-9 h-12 text-xs rounded-md',
  md: 'w-14 h-20 text-base rounded-lg',
  lg: 'w-16 h-24 text-lg rounded-xl',
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  size = 'md',
  dimmed = false,
}) => {
  if (!card) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} border border-emerald-500/20 bg-emerald-950/35 flex items-center justify-center`}
      >
        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/15" />
      </div>
    );
  }

  const rank = card[0] === 'T' ? '10' : card[0];
  const suitKey = card[1]?.toLowerCase() ?? 's';
  const suit = SUIT_META[suitKey] ?? SUIT_META.s;

  return (
    <div
      className={`${SIZE_CLASSES[size]} relative bg-gradient-to-br from-white via-slate-50 to-slate-200 border border-slate-300/90 shadow-card select-none flex flex-col justify-between p-1.5 transition-all duration-300 ${
        dimmed ? 'opacity-45 saturate-50' : 'opacity-100'
      }`}
    >
      <div className={`font-bold leading-none ${suit.colorClass}`}>
        <span>{rank}</span>
      </div>
      <div
        className={`self-center leading-none ${
          size === 'sm' ? 'text-base' : size === 'md' ? 'text-2xl' : 'text-3xl'
        } ${suit.colorClass}`}
      >
        {suit.symbol}
      </div>
      <div className={`font-bold leading-none self-end rotate-180 ${suit.colorClass}`}>
        <span>{rank}</span>
      </div>
    </div>
  );
};
