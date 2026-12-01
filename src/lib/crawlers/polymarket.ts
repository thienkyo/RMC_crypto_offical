/**
 * Polymarket crawler — fetches active prediction events & markets and stores odds
 * as polymarket_snapshots. No API key required.
 *
 * API: https://gamma-api.polymarket.com/events?active=true&closed=false&tag_slug=<tag>
 *
 * Note: Gamma API's `/markets` endpoint ignores `tag_slug`, whereas `/events`
 * properly filters by tag_slug and returns nested `markets[]` for each event.
 */

import { db } from '@/lib/db/client';
import { extractSymbols } from '@/lib/sentiment/entity';

const GAMMA_API = 'https://gamma-api.polymarket.com';
const POLYMARKET_TAGS = ['crypto', 'bitcoin', 'ethereum', 'solana', 'stocks', 'ai'] as const;

interface PolymarketMarket {
  id:             string;
  question:       string;
  active:         boolean;
  closed:         boolean;
  outcomePrices?: string; // JSON array of prices e.g. '["0.75","0.25"]'
  outcomes?:      string; // JSON array e.g. '["Yes","No"]'
}

interface PolymarketEvent {
  id:       string;
  title?:   string;
  active?:  boolean;
  closed?:  boolean;
  markets?: PolymarketMarket[];
}

function parsePrice(priceJson: string | undefined, index: number): number | null {
  if (!priceJson) return null;
  try {
    const arr = JSON.parse(priceJson) as string[];
    const val = parseFloat(arr[index] ?? '');
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

async function fetchEventsForTag(tag: string): Promise<PolymarketEvent[]> {
  try {
    const res = await fetch(
      `${GAMMA_API}/events?active=true&closed=false&tag_slug=${encodeURIComponent(tag)}&limit=50`,
      {
        headers: { 'User-Agent': 'RMC-Crypto-Bot/1.0 (personal monitoring tool)' },
        signal:  AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? (data as PolymarketEvent[]) : [];
  } catch (err) {
    console.warn(`[polymarket] fetch failed for tag "${tag}":`, (err as Error).message);
    return [];
  }
}

export async function crawlPolymarket(): Promise<{ inserted: number }> {
  const tagResults = await Promise.all(POLYMARKET_TAGS.map((tag) => fetchEventsForTag(tag)));

  const seenMarketIds = new Set<string>();
  let inserted = 0;

  for (const events of tagResults) {
    for (const event of events) {
      if (event.closed || event.active === false) continue;
      const eventTitle = (event.title ?? '').trim();

      for (const market of event.markets ?? []) {
        if (!market.id || seenMarketIds.has(market.id)) continue;
        if (!market.active || market.closed) continue;

        const rawQuestion = (market.question ?? '').trim();
        if (!rawQuestion && !eventTitle) continue;

        const yesProb = parsePrice(market.outcomePrices, 0);
        const noProb  = parsePrice(market.outcomePrices, 1);
        if (yesProb === null || noProb === null) continue;
        // Skip already-resolved or dead sub-markets (0% or 100%)
        if (yesProb <= 0.001 || yesProb >= 0.999) continue;

        const combinedText = `${eventTitle} ${rawQuestion}`.trim();
        const symbols = extractSymbols(combinedText);
        if (symbols.length === 0) continue;

        const question =
          rawQuestion.length >= 20 || !eventTitle || rawQuestion.toLowerCase().includes(eventTitle.toLowerCase())
            ? rawQuestion
            : `${eventTitle} — ${rawQuestion}`;

        seenMarketIds.add(market.id);

        try {
          await db.query(
            `INSERT INTO polymarket_snapshots (market_id, question, symbols, yes_prob, no_prob)
             VALUES ($1, $2, $3, $4, $5)`,
            [market.id, question, symbols, yesProb, noProb],
          );
          inserted++;
        } catch (err) {
          console.error('[polymarket] insert error:', (err as Error).message);
        }
      }
    }
  }

  return { inserted };
}
