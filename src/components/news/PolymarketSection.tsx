'use client';

/**
 * PolymarketSection — displays active Polymarket prediction market odds
 * matching the currently selected chart symbol.
 */

import { useState } from 'react';
import { usePolymarket } from '@/hooks/useNewsFeed';

interface Props {
  symbol: string;
}

export function PolymarketSection({ symbol }: Props) {
  const [expanded, setExpanded] = useState(true);
  const { data, isLoading } = usePolymarket(symbol);
  const markets = data?.markets ?? [];

  if (!isLoading && markets.length === 0) {
    return null;
  }

  return (
    <div className="border border-surface-border rounded mx-3 mb-2">
      {/* Header row */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between px-3 py-2 border-b border-surface-border text-left hover:bg-surface-2/50 transition-colors"
      >
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono uppercase tracking-widest text-accent">
            Polymarket Odds
          </span>
          {markets.length > 0 && (
            <span className="text-[10px] font-mono text-text-muted px-1.5 py-0.2 rounded border border-surface-border bg-surface-2">
              {markets.length}
            </span>
          )}
        </div>
        <span className="text-[10px] font-mono text-text-muted">
          {expanded ? '▾' : '▸'}
        </span>
      </button>

      {/* Body */}
      {expanded && (
        <div className="px-3 py-2 space-y-2.5 max-h-52 overflow-y-auto">
          {isLoading && (
            <div className="text-[11px] font-mono text-text-muted py-1 animate-pulse">
              Loading prediction markets…
            </div>
          )}

          {markets.map((m) => {
            const yesPct = Math.round((Number(m.yesProb) || 0) * 100);
            const noPct  = Math.max(0, 100 - yesPct);
            const isHighYes = yesPct >= 50;

            return (
              <div key={m.marketId} className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] text-text-secondary leading-snug line-clamp-2">
                    {m.question}
                  </p>
                  <span
                    className={`text-[11px] font-mono font-semibold flex-shrink-0 ${
                      isHighYes ? 'text-up' : 'text-down'
                    }`}
                  >
                    {yesPct}% YES
                  </span>
                </div>

                {/* Probability bar */}
                <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden flex">
                  <div
                    className="h-full bg-up transition-all"
                    style={{ width: `${yesPct}%` }}
                    title={`Yes: ${yesPct}%`}
                  />
                  <div
                    className="h-full bg-down/60 transition-all"
                    style={{ width: `${noPct}%` }}
                    title={`No: ${noPct}%`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
