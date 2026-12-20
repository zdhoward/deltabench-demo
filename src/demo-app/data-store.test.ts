import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stageImport } from "../import/mapping.js";
import { IMPORT_PRESETS, presetMapping } from "../import/presets.js";
import {
  buildInitialPersonaStates,
  computePersonaState,
  getPersonaBundles,
  getSamples,
  previewCsvImport,
} from "./data-store.js";

describe("demo-app data-store (S2)", () => {
  it("hydrates all 3 personas with trades, journal, cash, behavioral findings, and synthetic bars", () => {
    const states = buildInitialPersonaStates();
    expect(Object.keys(states).sort()).toEqual([
      "alex-futures",
      "jordan-investor",
      "maya-swing",
    ]);

    for (const [id, state] of Object.entries(states)) {
      expect(state.trades.length, `${id} closed trades`).toBeGreaterThan(15);
      expect(state.journal.length, `${id} journal entries`).toBeGreaterThan(15);
      expect(state.calendarDays.length, `${id} calendar days`).toBeGreaterThan(5);
      expect(state.cashByCurrency.length, `${id} cash sleeves`).toBeGreaterThanOrEqual(1);
      expect(state.behavioral.tagPerf.cells.length, `${id} tag cells`).toBeGreaterThan(2);
      expect(state.behavioral.mistakes.length, `${id} mistake rows`).toBeGreaterThanOrEqual(1);
      expect(state.bars.length, `${id} synthetic bar series`).toBeGreaterThanOrEqual(1);
      expect(state.bars[0]!.bars.length, `${id} bar count`).toBeGreaterThanOrEqual(200);

      // Every linked journal entry must match its linked trade's exact instrument
      const tradeById = new Map(state.trades.map((t) => [t.id, t]));
      for (const j of state.journal) {
        if (j.tradeId !== null) {
          const linked = tradeById.get(j.tradeId);
          expect(linked, `${id} journal ${j.id} linked trade exists`).toBeDefined();
          expect(linked!.instrument, `${id} journal ${j.id} instrument parity`).toBe(j.instrument);
        }
      }
    }

    // Alex has prop monitor; Maya has equities+options+forex+open holdings; Jordan has CAD+USD cash & open ETF holdings
    expect(states["alex-futures"]!.propStatus).not.toBeNull();
    expect(states["maya-swing"]!.openHoldings.length).toBeGreaterThanOrEqual(3);
    expect(states["jordan-investor"]!.cashByCurrency.length).toBe(2);
    expect(states["jordan-investor"]!.openHoldings.length).toBeGreaterThanOrEqual(4);
  });

  it("stages all 3 sample CSVs cleanly through the real import & FIFO engines", () => {
    const states = buildInitialPersonaStates();
    const alex = states["alex-futures"]!;
    const samples = getSamples();
    expect(samples.length).toBe(3);

    for (const sample of samples) {
      const preview = previewCsvImport(sample.content, alex, sample.timeZone);
      expect(preview.staged.canCommit, sample.id).toBe(true);
      expect(preview.staged.invalidRows, sample.id).toBe(0);
      expect(preview.derivedTradesPreview.length, sample.id).toBeGreaterThan(0);
      expect(preview.dedupKeys.length, sample.id).toBe(preview.staged.fills.length);
    }
  });

  it("links an explicit tradeId debrief directly to an unjournaled trade and updates tradeTags", () => {
    const raw = getPersonaBundles()[0]!;
    const before = computePersonaState(raw);
    const linkedBefore = new Set(
      before.journal.map((j) => j.tradeId).filter(Boolean),
    );
    const unjournaled = before.trades.find((t) => !linkedBefore.has(t.id));
    expect(unjournaled).toBeDefined();

    const after = computePersonaState(raw, [], [
      {
        id: "test-debrief-1",
        ts: unjournaled!.exitTs.toISOString(),
        instrument: unjournaled!.instrument,
        tradeIndex: 0,
        tradeId: unjournaled!.id,
        body: "Followed checklist cleanly.",
        tags: ["followed-plan", "patience"],
        conviction: 8,
        phase: "post-trade",
      },
    ]);

    const added = after.journal.find((j) => j.id === "test-debrief-1");
    expect(added?.tradeId).toBe(unjournaled!.id);
    expect(after.tradeTags.get(unjournaled!.id)).toEqual([
      "followed-plan",
      "patience",
    ]);
  });

  it("preserves saved journal attribution via content-stable IDs when earlier fills are imported (SC-02)", () => {
    const raw = getPersonaBundles()[0]!;
    const before = computePersonaState(raw);
    const targetTrade = before.trades[50]!;
    expect(targetTrade).toBeDefined();
    expect(targetTrade.id).toContain(":t:");

    const savedNote = {
      id: "sc02-note",
      ts: targetTrade.exitTs.toISOString(),
      instrument: targetTrade.instrument,
      tradeIndex: 50,
      tradeId: targetTrade.id,
      body: "Pinned to exact economic trade.",
      tags: ["followed-plan"],
      conviction: 7,
      phase: "post-trade" as const,
    };

    // Prepend an earlier 1-unit buy/sell pair before all existing fills
    const earliestTs = before.trades[0]!.entryTs.getTime();
    const earlierFills = [
      {
        id: "early-1",
        accountId: raw.meta.account.id,
        instrument: targetTrade.instrument,
        side: "buy" as const,
        qty: 1,
        price: 5900,
        commission: 1.25,
        fees: 0,
        ts: new Date(earliestTs - 86_400_000 * 2),
        seq: 0,
        strategyId: null,
        strategyVersionId: null,
        source: "import" as const,
      },
      {
        id: "early-2",
        accountId: raw.meta.account.id,
        instrument: targetTrade.instrument,
        side: "sell" as const,
        qty: 1,
        price: 5905,
        commission: 1.25,
        fees: 0,
        ts: new Date(earliestTs - 86_400_000 * 2 + 600_000),
        seq: 1,
        strategyId: null,
        strategyVersionId: null,
        source: "import" as const,
      },
    ];

    const after = computePersonaState(raw, earlierFills, [savedNote]);
    expect(after.trades.length).toBe(before.trades.length + 1);

    const linkedEntry = after.journal.find((j) => j.id === "sc02-note");
    expect(linkedEntry?.tradeId).toBe(targetTrade.id);

    const resolvedTrade = after.trades.find((t) => t.id === linkedEntry?.tradeId);
    expect(resolvedTrade).toBeDefined();
    expect(resolvedTrade!.instrument).toBe(targetTrade.instrument);
    expect(resolvedTrade!.entryTs.toISOString()).toBe(targetTrade.entryTs.toISOString());
    expect(resolvedTrade!.exitTs.toISOString()).toBe(targetTrade.exitTs.toISOString());
    expect(resolvedTrade!.netPnl).toBe(targetTrade.netPnl);

    // An explicit tradeId that does not exist must stay unresolved (null), never hijack another trade
    const dangling = computePersonaState(raw, [], [
      {
        ...savedNote,
        id: "sc02-dangling",
        tradeId: `${raw.meta.account.id}:t:00000000000000000000000000000000:0`,
      },
    ]);
    const unresolvedEntry = dangling.journal.find((j) => j.id === "sc02-dangling");
    expect(unresolvedEntry?.tradeId).toBeNull();
  });

  const presetCsv = (name: string) =>
    readFileSync(new URL(`../../fixtures/import/presets/${name}`, import.meta.url), "utf8");

  it.each(IMPORT_PRESETS.map((p) => [p.id] as const))(
    "detects and stages the %s preset fixture",
    (id) => {
      const alex = buildInitialPersonaStates()["alex-futures"]!;
      const csv = presetCsv(`${id}.csv`);
      const preview = previewCsvImport(csv, alex, "America/New_York");
      expect(preview.detectedFormat).toBe("preset");
      expect(preview.preset?.id).toBe(id);
      expect(preview.staged.fills.length).toBeGreaterThan(0);
      const preset = IMPORT_PRESETS.find((p) => p.id === id)!;
      const direct = stageImport(csv, presetMapping(preset, "America/New_York"), alex.meta.account.id);
      expect(preview.staged.canCommit).toBe(direct.canCommit);

      const chosen = previewCsvImport(csv, alex, "America/New_York", undefined, id);
      expect(chosen.preset?.id).toBe(id);
      expect(chosen.staged.fills.length).toBe(preview.staged.fills.length);
    },
  );

  it("falls back to guessed columns for an unknown broker header", () => {
    const alex = buildInitialPersonaStates()["alex-futures"]!;
    const preview = previewCsvImport(presetCsv("unknown-broker.csv"), alex, "America/New_York");
    expect(preview.detectedFormat).toBe("generic");
    expect(preview.preset).toBeNull();
    expect(preview.suggestedPreset).toBeNull();
  });
});
