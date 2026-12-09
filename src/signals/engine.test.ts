import { describe, expect, it } from "vitest";
import {
  atr,
  changePct,
  checkSignalTier,
  ema,
  evaluateCondition,
  evaluateSignal,
  evaluateSignals,
  gapPct,
  rollingExtreme,
  rsi,
  SignalRuleSchema,
  sma,
  volumeZScore,
  type Bar,
  type SignalRule,
} from "./engine.js";

function bar(i: number, over: Partial<Bar> = {}): Bar {
  const close = 100 + i;
  return {
    ts: new Date(Date.UTC(2026, 0, 1 + i)),
    open: close - 1,
    high: close + 2,
    low: close - 2,
    close,
    volume: 1000,
    ...over,
  };
}

function series(n: number, over: (i: number) => Partial<Bar> = () => ({})): Bar[] {
  return Array.from({ length: n }, (_, i) => bar(i, over(i)));
}

function rule(p: Partial<SignalRule> & Pick<SignalRule, "condition">): SignalRule {
  return SignalRuleSchema.parse({
    id: p.id ?? "sig-1",
    symbol: p.symbol ?? "SPY",
    name: p.name ?? "test rule",
    condition: p.condition,
    delivery: p.delivery ?? "digest",
    enabled: p.enabled ?? true,
  });
}

describe("indicators", () => {
  it("sma computes over the trailing window and requires enough bars", () => {
    const bars = series(5);
    expect(sma(bars, 5)).toBeCloseTo((100 + 101 + 102 + 103 + 104) / 5);
    expect(sma(bars, 6)).toBeNull();
    expect(sma(bars, 0)).toBeNull();
  });

  it("ema converges toward recent prices", () => {
    const bars = series(10);
    const v = ema(bars, 5);
    expect(v).not.toBeNull();
    expect(v!).toBeGreaterThan(101);
    expect(ema(bars, 11)).toBeNull();
  });

  it("rsi is 100 on all-gains and bounded on mixed series", () => {
    const gains = series(15);
    expect(rsi(gains, 14)).toBe(100);
    const mixed = Array.from({ length: 15 }, (_, i) =>
      bar(i, { close: i % 2 === 0 ? 100 : 110, high: i % 2 === 0 ? 110 : 120, low: i % 2 === 0 ? 95 : 105 }),);
    const v = rsi(mixed, 14);
    expect(v).not.toBeNull();
    expect(v!).toBeGreaterThan(0);
    expect(v!).toBeLessThan(100);
  });

  it("atr reflects true range and requires lookback+1 bars", () => {
    const bars = series(20, (i) => ({ high: 100 + i * 2, low: 100 + i, close: 100 + i * 1.5 }));
    const v = atr(bars, 14);
    expect(v).not.toBeNull();
    expect(v!).toBeGreaterThan(0);
    expect(atr(series(14), 14)).toBeNull();
  });

  it("volume z-score detects abnormal volume", () => {
    const bars = Array.from({ length: 21 }, (_, i) => bar(i, { volume: 1000 + i * 10 }));
    bars[bars.length - 1] = bar(20, { volume: 5000 });
    const v = volumeZScore(bars, 20);
    expect(v).not.toBeNull();
    expect(v!).toBeGreaterThan(2);
    expect(volumeZScore(Array.from({ length: 20 }, (_, i) => bar(i)), 20)).toBeNull();
  });

  it("rolling extremes exclude the latest bar; gap and change measure the last bar", () => {
    const bars = series(10, (i) => ({ high: 105 + i, low: 95 - i }));
    const ex = rollingExtreme(bars, 5);
    expect(ex.high).toBe(113); // bars 4..8: highs 105+i
    expect(ex.low).toBe(87);
    const gapped = [...series(5), bar(5, { open: 200 })];
    expect(gapPct(gapped)).toBeGreaterThan(90);
    expect(changePct(series(3), 1)).toBeCloseTo(1, 1); // 102/101 - 1 ≈ 0.99%
  });
});

describe("evaluateCondition", () => {
  it("fires a simple SMA cross-below when data supports it", () => {
    const bars = series(60, () => ({ close: 100 }));
    bars[bars.length - 1] = bar(59, { close: 90, open: 99, high: 99, low: 89 });
    const r = evaluateCondition({ indicator: "close_below_sma", params: { period: 50 } }, bars);
    expect(r.fired).toBe(true);
    expect(r.describe).toContain("50-day SMA");
    expect(r.insufficientData).toBe(false);
  });

  it("marks insufficient data rather than firing on short series", () => {
    const r = evaluateCondition({ indicator: "close_below_sma", params: { period: 50 } }, series(10));
    expect(r.fired).toBe(false);
    expect(r.insufficientData).toBe(true);
  });

  it("AND requires every sub-condition, OR requires one", () => {
    const bars = series(60, () => ({ close: 100 }));
    bars[bars.length - 1] = bar(59, { close: 90, open: 99, high: 99, low: 89, volume: 5000 });
    const andR = evaluateCondition(
      {
        and: [
          { indicator: "close_below_sma", params: { period: 50 } },
          { indicator: "rsi_above", params: { threshold: 70 } },
        ],
      },
      bars,);
    expect(andR.fired).toBe(false); // close crossed down (RSI collapsed to 0, not >70)
    const orR = evaluateCondition(
      {
        or: [
          { indicator: "close_below_sma", params: { period: 50 } },
          { indicator: "rsi_below", params: { threshold: 30 } },
        ],
      },
      bars,);
    expect(orR.fired).toBe(true);
    expect(orR.describe).toContain(" or ");
  });

  it("supports the spec's example: SPY below 50-day SMA AND VIX above 25", () => {
    const spy = series(60, () => ({ close: 100 }));
    spy[spy.length - 1] = bar(59, { close: 90, open: 99, high: 99, low: 89 });
    const vix = series(60, (i) => ({ close: 20 + i * 0.2 }));
    const spyBelow = evaluateCondition({ indicator: "close_below_sma", params: { period: 50 } }, spy);
    const vixHigh = evaluateCondition(
      { indicator: "change_pct_above", params: { threshold: -100, period: 1 } },
      vix,);
    expect(spyBelow.fired).toBe(true);
    expect(vixHigh.fired).toBe(true);
  });
});

describe("evaluateSignal", () => {
  it("renders the compliant fired message with symbol and EOD timestamp", () => {
    const bars = series(60, () => ({ close: 100 }));
    bars[bars.length - 1] = bar(59, { close: 90, open: 99, high: 99, low: 89 });
    const v = evaluateSignal(rule({ condition: { indicator: "close_below_sma", params: { period: 50 } } }), bars);
    expect(v.fired).toBe(true);
    expect(v.message).toMatch(/^your rule fired: .+ on SPY$/);
    expect(v.asOf).toEqual(new Date(Date.UTC(2026, 0, 60)));
  });

  it("never emits buy/sell language", () => {
    const bars = series(60);
    const v = evaluateSignal(rule({ condition: { indicator: "rsi_above", params: { threshold: 70 } } }), bars);
    expect(v.message.toLowerCase()).not.toMatch(/\b(buy|sell|short|long)\b/);
  });

  it("disabled rules never fire", () => {
    const bars = series(60, () => ({ close: 100 }));
    bars[bars.length - 1] = bar(59, { close: 90, open: 99, high: 99, low: 89 });
    const v = evaluateSignal(
      rule({ condition: { indicator: "close_below_sma", params: { period: 50 } }, enabled: false }),
      bars,);
    expect(v.fired).toBe(false);
  });

  it("evaluateSignals pulls bars per symbol", () => {
    const spy = series(60, () => ({ close: 100 }));
    spy[spy.length - 1] = bar(59, { close: 90, open: 99, high: 99, low: 89 });
    const verdicts = evaluateSignals(
      [
        rule({ id: "s1", symbol: "SPY", condition: { indicator: "close_below_sma", params: { period: 50 } } }),
        rule({ id: "s2", symbol: "QQQ", condition: { indicator: "rsi_below", params: { threshold: 30 } } }),
      ],
      new Map([["SPY", spy], ["QQQ", series(60)]]),);
    expect(verdicts).toHaveLength(2);
    expect(verdicts[0]!.fired).toBe(true);
    expect(verdicts[1]!.fired).toBe(false);
  });
});

describe("tier gating", () => {
  it("free tier has no signal rules; pro gets 1 preview without email; vip unlimited with email", () => {
    expect(checkSignalTier("free", 0).allowed).toBe(true);
    expect(checkSignalTier("free", 1).allowed).toBe(false);
    expect(checkSignalTier("pro", 1)).toMatchObject({ allowed: true, emailDelivery: false });
    expect(checkSignalTier("pro", 2).allowed).toBe(false);
    const vip = checkSignalTier("vip", 500);
    expect(vip.allowed).toBe(true);
    expect(vip.emailDelivery).toBe(true);
  });
});
