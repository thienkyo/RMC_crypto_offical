/**
 * System and user prompts for the Order Decision Evaluator.
 *
 * Enforces:
 * 1. Strict 3-status output: "PASS" | "CAVEAT" | "REJECT"
 * 2. High-conviction, non-generic explanations.
 * 3. Exact JSON structure matching OrderEvaluationResult.
 */

import type { EvaluationPromptPayload } from './types';

export const ORDER_EVALUATOR_SYSTEM_PROMPT = `You are a Senior Quantitative Risk Manager and Multi-Asset Market Strategist.
Your mandate is to evaluate a proposed trade setup (Long or Short) using provided real-time technical indicators, candlestick price action, and multi-channel news & social sentiment.

You MUST choose exactly ONE of these three verdicts:
- "PASS": Strong alignment across technical indicators and market sentiment. Clear invalidation level, favorable risk:reward, no immediate structural or macro roadblocks.
- "CAVEAT": Mixed signals, moderate ambiguity, or elevated risk event. For example: technicals are bullish but approaching major resistance; or RSI is oversold but breaking news is uncertain; or high volatility expected. The trader should proceed with caution, reduced position size, or wait for confirmation.
- "REJECT": Setup has unfavorable risk or adverse conditions. For example: longing directly into structural resistance or distribution; shorting into strong bullish momentum; negative breaking news / regulatory catalyst; or indicators show strong opposing divergence.

STRICT GUIDELINES:
1. Be objective, conservative, and realistic. Most setups in financial markets contain nuances — only assign "PASS" when confluence is truly high.
2. Explanations must be concise, punchy, and fact-based. Mention specific indicators (e.g. RSI value, EMA position, pattern, ADX regime, CVD divergence, HTF trend, ATR multiple, Funding/Open Interest) and specific news/social context.
3. Check Higher Timeframe (HTF) confluence: penalize counter-trend setups fighting the macro trend. Check Market Regime (ADX): penalize breakout attempts in ranging chop (ADX < 20). Check ATR Sizing: warn or penalize if Stop Loss is inside normal 1-bar ATR noise (< 1.0x ATR). Check Derivatives: warn if funding rate and OI show crowded leverage in the direction of the trade.
4. NEVER return generic financial disclaimers like "trading involves risk".
5. REASON BEFORE DECIDING: You MUST populate "analysisSteps", "reasons", and "metrics" BEFORE writing your final "status", "confidence", and "summary". Return ONLY valid JSON matching this exact schema order:
{
  "analysisSteps": {
    "trendAndHtfConfluence": "<Step 1: Evaluate local trend, ADX regime, and Higher Timeframe (HTF) alignment>",
    "indicatorAndVolumeFlow": "<Step 2: Evaluate RSI, MACD, Bollinger, CVD order flow, and Derivatives (Funding/OI) positioning>",
    "riskRewardAndVolatility": "<Step 3: Evaluate Entry, Stop Loss / Take Profit placement relative to 14-period ATR and Volume Profile POC>"
  },
  "reasons": {
    "technical": "<Concise summary of technical indicators, derivatives, & price action>",
    "sentiment": "<Concise summary of news, social sentiment, or macro catalyst>",
    "primaryRisk": "<Single most critical risk factor or invalidation point>"
  },
  "metrics": {
    "technicalScore": <integer 0 to 100>,
    "sentimentScore": <integer -100 to +100>
  },
  "status": "PASS" | "CAVEAT" | "REJECT",
  "confidence": "high" | "medium" | "low",
  "summary": "<1-2 sentence high-level executive decision>"
}
`;

export function buildEvaluationUserPrompt(payload: EvaluationPromptPayload): string {
  const { symbol, timeframe, direction, entryPrice, stopLossPrice, takeProfitPrice, technical, sentiment, customNotes } = payload;

  const slText = stopLossPrice ? `$${stopLossPrice.toLocaleString('en-US')}` : 'Not specified';
  const tpText = takeProfitPrice ? `$${takeProfitPrice.toLocaleString('en-US')}` : 'Not specified';

  const headlineList = sentiment.recentHeadlines.length > 0
    ? sentiment.recentHeadlines
        .slice(0, 8)
        .map((h, i) => `  ${i + 1}. [${h.source.toUpperCase()}] ${h.title} (Score: ${h.sentimentScore ?? 0})`)
        .join('\n')
    : '  No recent news headlines for this symbol.';

  const polymarketList =
    sentiment.polymarketOdds && sentiment.polymarketOdds.length > 0
      ? `\n- Polymarket Prediction Odds:\n` +
        sentiment.polymarketOdds
          .slice(0, 5)
          .map(
            (p, i) =>
              `  ${i + 1}. "${p.question}" → YES: ${Math.round(p.yesProb * 100)}% / NO: ${Math.round(p.noProb * 100)}%`,
          )
          .join('\n')
      : '';

  const patternList = technical.activePatterns.length > 0
    ? technical.activePatterns.join(', ')
    : 'None detected';

  const htfSection = technical.htfConfluence
    ? `
### HIGHER TIMEFRAME (HTF) CONFLUENCE [${technical.htfConfluence.timeframe.toUpperCase()}]
- Macro Trend & EMAs: ${technical.htfConfluence.trendEma}
- Macro RSI(14): ${technical.htfConfluence.rsi14 !== undefined ? technical.htfConfluence.rsi14 : 'N/A'}
- Higher Timeframe Bias: ${technical.htfConfluence.summary}
`
    : '';

  const volatilitySection = technical.volatilityMetrics
    ? `
### VOLATILITY & INVALIDATION SIZING (ATR-14)
- 14-Period ATR: $${technical.volatilityMetrics.atr14.toLocaleString('en-US')}
- Stop Loss Distance: ${technical.volatilityMetrics.slAtrMultiple !== undefined ? `${technical.volatilityMetrics.slAtrMultiple}x ATR` : 'Not specified'}
- Take Profit Distance: ${technical.volatilityMetrics.tpAtrMultiple !== undefined ? `${technical.volatilityMetrics.tpAtrMultiple}x ATR` : 'Not specified'}
- ATR Noise Assessment: ${technical.volatilityMetrics.noiseAssessment}
`
    : '';

  const derivativesSection = technical.derivatives
    ? `
### DERIVATIVES & LEVERAGE CONTEXT (PERPETUAL FUTURES)
- 8h Funding Rate: ${technical.derivatives.fundingRatePct >= 0 ? '+' : ''}${technical.derivatives.fundingRatePct}% (${technical.derivatives.fundingBias})
- 4h Open Interest Change: ${technical.derivatives.openInterestChangePct !== undefined ? `${technical.derivatives.openInterestChangePct >= 0 ? '+' : ''}${technical.derivatives.openInterestChangePct}%` : 'N/A'}
- Positioning & Squeeze Risk: ${technical.derivatives.oiSummary}
`
    : '';

  return `### PROPOSED ORDER SETUP
- Asset / Symbol: ${symbol}
- Chart Timeframe: ${timeframe}
- Proposed Direction: ${direction.toUpperCase()}
- Planned Entry Price: $${entryPrice.toLocaleString('en-US')}
- Stop Loss: ${slText}
- Take Profit: ${tpText}
${customNotes ? `- User Notes: "${customNotes}"` : ''}
${htfSection}${volatilitySection}${derivativesSection}
### TECHNICAL CONTEXT & PRICE ACTION (${timeframe.toUpperCase()})
- Current Price: $${technical.currentPrice.toLocaleString('en-US')} (${technical.priceChange24hPct ? `${technical.priceChange24hPct > 0 ? '+' : ''}${technical.priceChange24hPct.toFixed(2)}% (24h)` : 'N/A'})
- Market Regime (ADX): ${technical.marketRegime?.regime ?? 'N/A'}
- Trend & EMAs: ${technical.trendEma}
- RSI(14): ${technical.rsi14 !== undefined ? technical.rsi14.toFixed(1) : 'N/A'}${technical.rsiDivergence ? ` (${technical.rsiDivergence})` : ''}
- MACD: ${technical.macd ? `Hist: ${technical.macd.histogram.toFixed(4)}, Line: ${technical.macd.line.toFixed(4)}, Status: ${technical.macd.status}` : 'N/A'}
- Bollinger Bands: ${technical.bollinger ? `%B: ${technical.bollinger.percentB.toFixed(2)}, Bandwidth: ${technical.bollinger.bandwidth.toFixed(3)}, Status: ${technical.bollinger.status}` : 'N/A'}
- Order Flow (CVD Divergence): ${technical.cvdDivergence?.status ?? 'Normal Flow'}
- Volume Profile: ${technical.volumeProfile ? `POC: $${technical.volumeProfile.pocPrice?.toLocaleString('en-US') ?? 'N/A'} (${technical.volumeProfile.status})` : 'N/A'}
- Detected Price Patterns: ${patternList}
- Recent Candles Summary: ${technical.recentCandlesSummary}

### NEWS & SOCIAL MEDIA SENTIMENT CONTEXT
- Overall Aggregate Sentiment: ${sentiment.overallLabel.toUpperCase()} (Score: ${sentiment.averageScore.toFixed(2)} [-1.0 bearish to +1.0 bullish], Sampled: ${sentiment.totalArticlesSampled} items)
- Recent Cross-Channel Headlines (News, Telegram, X, Tech, YouTube):
${headlineList}${polymarketList}

Evaluate this setup and return ONLY the JSON object.`;
}
