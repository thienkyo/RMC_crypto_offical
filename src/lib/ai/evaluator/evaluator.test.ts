import { describe, it, expect } from 'vitest';
import { parseAndValidateEvaluationResponse } from './claude';
import { buildEvaluationUserPrompt, ORDER_EVALUATOR_SYSTEM_PROMPT } from './prompt';
import type { EvaluationPromptPayload } from './types';

describe('AI Order Decision Evaluator', () => {
  it('parses valid JSON response with PASS status', () => {
    const raw = JSON.stringify({
      status: 'PASS',
      confidence: 'high',
      summary: 'High probability long setup with strong trend alignment and positive sentiment.',
      reasons: {
        technical: 'RSI bounced out of oversold, price above 20 EMA, MACD bullish crossover.',
        sentiment: 'Strong spot ETF accumulation reports on Telegram and financial news.',
        primaryRisk: 'Support invalidation below $68,500.',
      },
      metrics: {
        technicalScore: 88,
        sentimentScore: 65,
      },
    });

    const parsed = parseAndValidateEvaluationResponse(raw, 'claude', 'claude-3-5-sonnet');
    expect(parsed.status).toBe('PASS');
    expect(parsed.confidence).toBe('high');
    expect(parsed.metrics.technicalScore).toBe(88);
    expect(parsed.reasons.technical).toContain('RSI bounced');
    expect(parsed.model.provider).toBe('claude');
  });

  it('parses markdown-fenced JSON responses correctly', () => {
    const raw = `\`\`\`json
{
  "status": "CAVEAT",
  "confidence": "medium",
  "summary": "Technicals bullish but heading directly into overhead resistance.",
  "reasons": {
    "technical": "Approaching 200 EMA resistance band.",
    "sentiment": "Neutral news flow across X and Telegram.",
    "primaryRisk": "Failure to break resistance."
  },
  "metrics": {
    "technicalScore": 55,
    "sentimentScore": 5
  }
}
\`\`\``;

    const parsed = parseAndValidateEvaluationResponse(raw, 'chatgpt', 'gpt-4o');
    expect(parsed.status).toBe('CAVEAT');
    expect(parsed.metrics.technicalScore).toBe(55);
  });

  it('normalizes invalid status values to CAVEAT', () => {
    const raw = JSON.stringify({
      status: 'MAYBE',
      confidence: 'low',
      summary: 'Uncertain conditions.',
      reasons: { technical: '', sentiment: '', primaryRisk: '' },
      metrics: { technicalScore: 40, sentimentScore: 0 },
    });

    const parsed = parseAndValidateEvaluationResponse(raw, 'gemini', 'gemini-2.0-flash');
    expect(parsed.status).toBe('CAVEAT');
  });

  it('builds comprehensive evaluation user prompt', () => {
    const payload: EvaluationPromptPayload = {
      symbol: 'BTCUSDT',
      timeframe: '1h',
      direction: 'long',
      entryPrice: 65000,
      stopLossPrice: 63000,
      takeProfitPrice: 69000,
      technical: {
        currentPrice: 65000,
        trendEma: 'Price > EMA20 > EMA50 > EMA200',
        rsi14: 42.5,
        rsiDivergence: 'Neutral Momentum',
        activePatterns: ['Bullish Engulfing'],
        recentCandlesSummary: 'Bar -0: GREEN, Bar -1: GREEN',
      },
      sentiment: {
        averageScore: 0.45,
        overallLabel: 'bullish',
        totalArticlesSampled: 8,
        recentHeadlines: [
          { source: 'telegram', title: 'Whale alert moves 5000 BTC off exchange', publishedAt: '2026-05-28' },
          { source: 'coindesk', title: 'Institutional inflows surge this week', publishedAt: '2026-05-28' },
        ],
      },
    };

    const prompt = buildEvaluationUserPrompt(payload);
    expect(prompt).toContain('BTCUSDT');
    expect(prompt).toContain('LONG');
    expect(prompt).toContain('EMA20');
    expect(prompt).toContain('Whale alert');
    expect(ORDER_EVALUATOR_SYSTEM_PROMPT).toContain('"PASS" | "CAVEAT" | "REJECT"');
  });

  it('exposes the latest 2025/2026 models for all 3 AI providers', async () => {
    const { LATEST_MODELS } = await import('./types');
    expect(LATEST_MODELS.claude.default).toBe('claude-opus-5-1');
    expect(LATEST_MODELS.chatgpt.default).toBe('gpt-5.1');
    expect(LATEST_MODELS.gemini.default).toBe('gemini-4-neon');

    expect(LATEST_MODELS.claude.options.some((o) => o.id === 'claude-opus-5-1')).toBe(true);
    expect(LATEST_MODELS.claude.options.some((o) => o.id.includes('claude-3-7-sonnet'))).toBe(true);
    expect(LATEST_MODELS.chatgpt.options.some((o) => o.id === 'gpt-5.1')).toBe(true);
    expect(LATEST_MODELS.chatgpt.options.some((o) => o.id === 'gpt-6-astra')).toBe(true);
    expect(LATEST_MODELS.gemini.options.some((o) => o.id === 'gemini-4-neon')).toBe(true);
    expect(LATEST_MODELS.gemini.options.some((o) => o.id === 'gemini-4-argon')).toBe(true);
    expect(LATEST_MODELS.gemini.options.some((o) => o.id === 'gemini-4-carbon')).toBe(true);
    expect(LATEST_MODELS.gemini.options.some((o) => o.id === 'gemini-4-hydrogen')).toBe(true);
    expect(LATEST_MODELS.gemini.options.some((o) => o.id === 'gemini-3.5-flash-lite')).toBe(true);
  });

  it('converts dollar amounts to max output tokens intuitively', async () => {
    const { costToMaxTokens, maxTokensToCost } = await import('./types');

    // $0.010 -> 1,000 tokens
    expect(costToMaxTokens(0.01)).toBe(1000);
    // $0.005 -> 500 tokens
    expect(costToMaxTokens(0.005)).toBe(500);
    // $0.020 -> 2,000 tokens
    expect(costToMaxTokens(0.02)).toBe(2000);

    // Clamps to min/max safety limits (256 - 8192)
    expect(costToMaxTokens(0.001)).toBe(256);
    expect(costToMaxTokens(0.25)).toBe(8192);

    // Converts back
    expect(maxTokensToCost(1000)).toBe(0.01);
    expect(maxTokensToCost(2000)).toBe(0.02);
  });

  it('correctly maps higher timeframes for top-down analysis', async () => {
    const { getParentTimeframe } = await import('./types');
    expect(getParentTimeframe('1m')).toBe('15m');
    expect(getParentTimeframe('5m')).toBe('1h');
    expect(getParentTimeframe('15m')).toBe('4h');
    expect(getParentTimeframe('1h')).toBe('4h');
    expect(getParentTimeframe('4h')).toBe('1d');
    expect(getParentTimeframe('1d')).toBeNull();
  });

  it('injects ADX regime, CVD divergence, and HTF confluence into the prompt', () => {
    const payload: EvaluationPromptPayload = {
      symbol: 'ETHUSDT',
      timeframe: '15m',
      direction: 'long',
      entryPrice: 3200,
      stopLossPrice: 3100,
      takeProfitPrice: 3400,
      technical: {
        currentPrice: 3200,
        trendEma: 'Price > EMA20 > EMA50',
        rsi14: 55,
        marketRegime: {
          adx: 29.4,
          plusDI: 32.1,
          minusDI: 15.6,
          regime: 'Strong Bullish Trend (ADX: 29.4, +DI > -DI)',
        },
        cvdDivergence: {
          status: 'Bullish Absorption (Price lower low while CVD higher low — buyers absorbing)',
        },
        htfConfluence: {
          timeframe: '4h',
          trendEma: 'Price > EMA20 > EMA50 > EMA200',
          rsi14: 62.4,
          summary: 'Macro Bullish Trend (favorable for continuation longs)',
        },
        activePatterns: ['Bullish FVG'],
        recentCandlesSummary: 'Bar -0: GREEN',
      },
      sentiment: {
        averageScore: 0.2,
        overallLabel: 'bullish',
        totalArticlesSampled: 4,
        recentHeadlines: [],
      },
    };

    const prompt = buildEvaluationUserPrompt(payload);
    expect(prompt).toContain('HIGHER TIMEFRAME (HTF) CONFLUENCE [4H]');
    expect(prompt).toContain('Macro Bullish Trend');
    expect(prompt).toContain('Market Regime (ADX): Strong Bullish Trend (ADX: 29.4, +DI > -DI)');
    expect(prompt).toContain('Order Flow (CVD Divergence): Bullish Absorption');
  });

  it('parses Chain-of-Thought analysisSteps before verdict status', () => {
    const raw = JSON.stringify({
      analysisSteps: {
        trendAndHtfConfluence: '1h trend aligns with 4h macro bullish structure (ADX 28.5).',
        indicatorAndVolumeFlow: 'CVD shows buyer absorption; funding rate is neutral (+0.01%).',
        riskRewardAndVolatility: 'Stop loss is placed at 1.8x ATR below POC support.',
      },
      reasons: {
        technical: 'Strong trend and order flow confluence.',
        sentiment: 'Positive institutional flows.',
        primaryRisk: 'Break below 4h EMA50.',
      },
      metrics: {
        technicalScore: 86,
        sentimentScore: 50,
      },
      status: 'PASS',
      confidence: 'high',
      summary: 'High-conviction continuation setup.',
    });

    const parsed = parseAndValidateEvaluationResponse(raw, 'gemini', 'gemini-3.8-flash');
    expect(parsed.status).toBe('PASS');
    expect(parsed.analysisSteps).toBeDefined();
    expect(parsed.analysisSteps?.trendAndHtfConfluence).toContain('4h macro bullish');
    expect(parsed.analysisSteps?.indicatorAndVolumeFlow).toContain('funding rate');
    expect(parsed.analysisSteps?.riskRewardAndVolatility).toContain('1.8x ATR');
  });

  it('computes 14-period ATR and flags tight Stop Loss (< 1.0x ATR) in buildTechnicalSnapshot', async () => {
    const { buildTechnicalSnapshot } = await import('./contextBuilder');
    const candles = Array.from({ length: 40 }, (_, i) => ({
      openTime: 1700000000000 + i * 3600000,
      closeTime: 1700000000000 + (i + 1) * 3600000 - 1,
      open: 1000 + i * 2,
      high: 1025 + i * 2, // ~$50 high-low bar range
      low: 975 + i * 2,
      close: 1010 + i * 2,
      volume: 500,
    }));

    const latestClose = candles[candles.length - 1]!.close;
    // Stop loss only $15 away while ATR is ~$50 -> ~0.3x ATR (tight stop inside noise)
    const tightSnap = buildTechnicalSnapshot(
      candles,
      undefined,
      undefined,
      latestClose,
      latestClose - 15,
      latestClose + 120,
    );

    expect(tightSnap.volatilityMetrics).toBeDefined();
    expect(tightSnap.volatilityMetrics!.atr14).toBeGreaterThan(40);
    expect(tightSnap.volatilityMetrics!.slAtrMultiple).toBeLessThan(1.0);
    expect(tightSnap.volatilityMetrics!.noiseAssessment).toContain('HIGH NOISE RISK');
    expect(tightSnap.volatilityMetrics!.noiseAssessment).toContain('wick stop-out');
  });

  it('injects ATR volatility sizing and Futures Derivatives metrics into the prompt', () => {
    const payload: EvaluationPromptPayload = {
      symbol: 'BTCUSDT',
      timeframe: '1h',
      direction: 'long',
      entryPrice: 90000,
      stopLossPrice: 88200,
      takeProfitPrice: 94500,
      technical: {
        currentPrice: 90000,
        trendEma: 'Price > EMA20 > EMA50',
        rsi14: 58,
        volatilityMetrics: {
          atr14: 900,
          slAtrMultiple: 2.0,
          tpAtrMultiple: 5.0,
          noiseAssessment: 'Healthy Structural Buffer (SL = 2x ATR — outside normal 1-bar noise)',
        },
        derivatives: {
          fundingRatePct: 0.045,
          fundingBias: 'Elevated Long Funding (Crowded Longs)',
          openInterestChangePct: 6.2,
          oiSummary: 'Elevated Long Squeeze Risk (Rising OI + High Positive Funding — late longs vulnerable to flush)',
        },
        activePatterns: [],
        recentCandlesSummary: 'Bar -0: GREEN',
      },
      sentiment: {
        averageScore: 0.1,
        overallLabel: 'neutral',
        totalArticlesSampled: 2,
        recentHeadlines: [],
      },
    };

    const prompt = buildEvaluationUserPrompt(payload);
    expect(prompt).toContain('VOLATILITY & INVALIDATION SIZING (ATR-14)');
    expect(prompt).toContain('2x ATR');
    expect(prompt).toContain('DERIVATIVES & LEVERAGE CONTEXT (PERPETUAL FUTURES)');
    expect(prompt).toContain('+0.045% (Elevated Long Funding (Crowded Longs))');
    expect(prompt).toContain('+6.2%');
    expect(prompt).toContain('Elevated Long Squeeze Risk');
  });
});
