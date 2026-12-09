import { describe, expect, it } from "vitest";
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
});
