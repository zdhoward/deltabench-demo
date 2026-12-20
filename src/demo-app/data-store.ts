/**
 * Single client-side data & engine orchestration module (S2).
 *
 * Imports the build-time bundled demo dataset directly — zero runtime API
 * requests. Every metric, trade, holding, calendar day, cash ledger, and
 * behavioral receipt is computed live in the browser by DeltaBench's synced
 * pure engines.
 */
import rawBundle from "../generated/demo-bundle.json";
import { derivePositions } from "../domain/matcher.js";
import type { Fill, Instrument, Trade } from "../domain/types.js";
import { stablePositionIds, stableTradeIds } from "./trade-ids.js";
import {
  autoGuessMapping,
  stageImport,
  type Mapping,
  type StagedImport,
} from "../import/mapping.js";
import {
  detectDateOrder,
  guessColumns,
  isNt8Headers,
  nt8Mapping,
  readCsvHeadersAndRows,
  type ColumnGuess,
  type DateOrder,
} from "../import/analyze.js";
import { contentDedupKeys } from "../import/dedup.js";
import {
  detectPreset,
  presetById,
  presetMapping,
  type ImportPreset,
} from "../import/presets.js";
import {
  computeStats,
  drawdownStats,
  realizedEquityCurve,
} from "../metrics/catalog.js";
import { calendarByLocalDay } from "../metrics/local-calendar.js";
import { localParts } from "../lib/local-time.js";
import {
  netCashFlows,
  runningBalanceLedger,
  type CashMovement,
} from "../cash/compute.js";
import { propMonitor } from "../monitors/prop.js";
import {
  afterLossBehavior,
  computeTiltScore,
  convictionCalibration,
  detectRevenge,
  detectSizeEscalations,
  mistakeCostTable,
  tagPerformance,
  type TagAssociation,
} from "../behavioral/engine.js";
import { MISTAKE_TAGS } from "../taxonomy/tags.js";
import type {
  ComputedPersonaState,
  CurrencyCashSummary,
  DemoBundle,
  HydratedJournalEntry,
  OpenHoldingRow,
  RawCashItem,
  RawJournalEntry,
  RawPersonaBundle,
  RawSampleCsv,
} from "./types.js";

const bundle = rawBundle as unknown as DemoBundle;

export function getSamples(): RawSampleCsv[] {
  return bundle.samples;
}

export function getPersonaBundles(): RawPersonaBundle[] {
  return bundle.personas;
}

function buildInstrumentMap(persona: RawPersonaBundle): Map<string, Instrument> {
  const map = new Map<string, Instrument>();
  for (const inst of persona.meta.instruments) {
    map.set(inst.symbol, {
      symbol: inst.symbol,
      name: inst.name,
      assetClass: inst.assetClass,
      exchange: inst.exchange,
      currency: inst.currency,
      tickSize: inst.tickSize,
      pointValue: inst.pointValue,
      isStub: false,
    });
  }
  return map;
}

export type CsvFormat = "nt8" | "preset" | "generic";

function mappingForCsv(
  csvContent: string,
  timeZone: string,
  dayFirstOverride?: boolean,
  presetChoice = "auto",
): {
  mapping: Mapping;
  detectedFormat: CsvFormat;
  preset: ImportPreset | null;
  suggestedPreset: ImportPreset | null;
  headers: string[];
  rowCount: number;
  dateOrder: DateOrder;
  columnGuesses: Record<string, ColumnGuess | undefined>;
} {
  const { headers, rows } = readCsvHeadersAndRows(csvContent);
  const suggestedPreset = detectPreset(headers);
  const preset =
    presetChoice === "auto" ? suggestedPreset : presetById(presetChoice);
  const nt8 = presetChoice === "auto" && isNt8Headers(headers);
  const tsCol = nt8
    ? "Time"
    : preset
      ? preset.columns.ts ?? ""
      : autoGuessMapping(headers).columns.ts ?? headers[0] ?? "";
  const dateValues = rows.map((r) => r[tsCol] ?? "");
  const dateOrder = detectDateOrder(dateValues);
  const dayFirst =
    dayFirstOverride ??
    (dateOrder === "dayFirst"
      ? true
      : dateOrder === "monthFirst"
        ? false
        : preset?.dayFirst ?? false);
  const columnGuesses = guessColumns(headers, rows);

  if (nt8) {
    return {
      mapping: nt8Mapping(timeZone, dayFirst),
      detectedFormat: "nt8",
      preset: null,
      suggestedPreset,
      headers,
      rowCount: rows.length,
      dateOrder,
      columnGuesses,
    };
  }

  if (preset) {
    const base = presetMapping(preset, timeZone);
    return {
      mapping: { ...base, dateFormat: { dayFirst } },
      detectedFormat: "preset",
      preset,
      suggestedPreset,
      headers,
      rowCount: rows.length,
      dateOrder,
      columnGuesses,
    };
  }

  const guessed = autoGuessMapping(headers);
  const mapping: Mapping = {
    ...guessed,
    dateFormat: { dayFirst },
    timeZone,
  };
  return {
    mapping,
    detectedFormat: "generic",
    preset: null,
    suggestedPreset,
    headers,
    rowCount: rows.length,
    dateOrder,
    columnGuesses,
  };
}

export interface StagedCsvPreview {
  detectedFormat: CsvFormat;
  preset: ImportPreset | null;
  suggestedPreset: ImportPreset | null;
  headers: string[];
  dateOrder: DateOrder;
  columnGuesses: Record<string, ColumnGuess | undefined>;
  staged: StagedImport;
  dedupKeys: string[];
  newFillsCount: number;
  duplicateFillsCount: number;
  derivedTradesPreview: Trade[];
}

export function previewCsvImport(
  csvContent: string,
  personaState: ComputedPersonaState,
  timeZoneOverride?: string,
  dayFirstOverride?: boolean,
  presetChoice = "auto",
): StagedCsvPreview {
  const tz = timeZoneOverride ?? personaState.meta.account.timeZone;
  const info = mappingForCsv(csvContent, tz, dayFirstOverride, presetChoice);
  const staged = stageImport(
    csvContent,
    info.mapping,
    personaState.meta.account.id,
  );
  const dedupKeys = contentDedupKeys(
    personaState.meta.account.id,
    staged.fills,
    {
      commission: Boolean(info.mapping.columns.commission),
      fees: Boolean(info.mapping.columns.fees),
    },
  );

  let newFillsCount = 0;
  let duplicateFillsCount = 0;
  for (const key of dedupKeys) {
    if (personaState.fillDedupKeys.has(key)) duplicateFillsCount++;
    else newFillsCount++;
  }

  const previewFills: Fill[] = staged.fills.map((f, idx) => ({
    ...f,
    id: `preview-fill-${idx}`,
    seq: idx,
  }));
  const previewInstruments = new Map(personaState.instruments);
  for (const f of previewFills) {
    if (!previewInstruments.has(f.instrument)) {
      previewInstruments.set(f.instrument, inferInstrument(f.instrument));
    }
  }
  const derived = derivePositions(previewFills, {
    instruments: previewInstruments,
  });

  return {
    detectedFormat: info.detectedFormat,
    preset: info.preset,
    suggestedPreset: info.suggestedPreset,
    headers: info.headers,
    dateOrder: info.dateOrder,
    columnGuesses: info.columnGuesses,
    staged,
    dedupKeys,
    newFillsCount,
    duplicateFillsCount,
    derivedTradesPreview: derived.trades,
  };
}

function inferInstrument(symbol: string): Instrument {
  if (symbol.endsWith("@CME")) {
    const pv = symbol.startsWith("ES") ? 50 : symbol.startsWith("NQ") ? 20 : symbol.startsWith("MES") ? 5 : 1;
    return {
      symbol,
      assetClass: "futures",
      exchange: "CME",
      currency: "USD",
      tickSize: 0.25,
      pointValue: pv,
      isStub: false,
    };
  }
  if (symbol.endsWith("@OPRA") || symbol.endsWith("@MX")) {
    return {
      symbol,
      assetClass: "option",
      exchange: symbol.endsWith("@MX") ? "MX" : "OPRA",
      currency: symbol.endsWith("@MX") ? "CAD" : "USD",
      tickSize: 0.01,
      pointValue: 100,
      isStub: false,
    };
  }
  if (symbol.endsWith("@FX")) {
    return {
      symbol,
      assetClass: "forex",
      exchange: "FX",
      currency: symbol.includes("CAD") ? "CAD" : "USD",
      tickSize: 0.0001,
      pointValue: 10000,
      isStub: false,
    };
  }
  return {
    symbol,
    assetClass: "stock",
    currency: symbol.endsWith("@TSX") ? "CAD" : "USD",
    tickSize: 0.01,
    pointValue: 1,
    isStub: false,
  };
}

function groupCashByCurrency(
  accountId: string,
  items: RawCashItem[],
): CurrencyCashSummary[] {
  const byCurr = new Map<string, RawCashItem[]>();
  for (const item of items) {
    const list = byCurr.get(item.currency) ?? [];
    list.push(item);
    byCurr.set(item.currency, list);
  }

  const summaries: CurrencyCashSummary[] = [];
  for (const [currency, list] of [...byCurr.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const movements: CashMovement[] = list.map((item) => ({
      id: item.id,
      accountId,
      ts: new Date(item.ts),
      kind:
        item.type === "withdrawal" || item.type === "fee"
          ? "withdrawal"
          : item.type === "interest" || item.type === "dividend"
            ? "interest"
            : "deposit",
      amount: item.amount,
      currency: item.currency,
      note: item.note,
    }));
    const ledger = runningBalanceLedger(movements);
    const netCashFlow = netCashFlows(movements);
    const deposits = list
      .filter((x) => x.type === "deposit")
      .reduce((s, x) => s + x.amount, 0);
    const withdrawals = list
      .filter((x) => x.type === "withdrawal")
      .reduce((s, x) => s + x.amount, 0);
    const dividends = list
      .filter((x) => x.type === "dividend")
      .reduce((s, x) => s + x.amount, 0);
    const interestAndFees = list
      .filter((x) => x.type === "interest" || x.type === "fee" || x.type === "other")
      .reduce((s, x) => s + x.amount, 0);

    summaries.push({
      currency,
      netCashFlow,
      deposits: Math.round(deposits * 100) / 100,
      withdrawals: Math.round(withdrawals * 100) / 100,
      dividends: Math.round(dividends * 100) / 100,
      interestAndFees: Math.round(interestAndFees * 100) / 100,
      ledger,
      items: list,
    });
  }
  return summaries;
}

export function computePersonaState(
  raw: RawPersonaBundle,
  extraFills: Fill[] = [],
  extraJournal: RawJournalEntry[] = [],
  importedBatchCount = 0,
): ComputedPersonaState {
  const tz = raw.meta.account.timeZone;
  const info = mappingForCsv(raw.fillsCsv, tz);
  const staged = stageImport(raw.fillsCsv, info.mapping, raw.meta.account.id);

  const baseFills: Fill[] = staged.fills.map((f, idx) => ({
    ...f,
    id: `${raw.meta.id}-fill-${idx}`,
    seq: idx,
  }));

  const allFills: Fill[] = [
    ...baseFills,
    ...extraFills.map((f, idx) => ({
      ...f,
      id: `${raw.meta.id}-imp-${idx}`,
      seq: baseFills.length + idx,
    })),
  ].sort((a, b) => a.ts.getTime() - b.ts.getTime() || a.seq - b.seq);

  const reindexedFills: Fill[] = allFills.map((f, seq) => ({ ...f, seq }));
  const dedupKeys = new Set<string>(
    contentDedupKeys(raw.meta.account.id, reindexedFills, {
      commission: Boolean(info.mapping.columns.commission),
      fees: Boolean(info.mapping.columns.fees),
    }),
  );

  const instruments = buildInstrumentMap(raw);
  for (const f of reindexedFills) {
    if (!instruments.has(f.instrument)) {
      instruments.set(f.instrument, inferInstrument(f.instrument));
    }
  }

  const derived = derivePositions(reindexedFills, {
    instruments,
  });
  const posIdMap = stablePositionIds(raw.meta.account.id, derived.positions);
  const tradeIdMap = stableTradeIds(raw.meta.account.id, derived.trades);
  const positions = derived.positions.map((p) => ({
    ...p,
    id: posIdMap.get(p.id) ?? p.id,
  }));
  const trades: Trade[] = derived.trades.map((t) => ({
    ...t,
    id: tradeIdMap.get(t.id) ?? t.id,
    positionId: posIdMap.get(t.positionId) ?? t.positionId,
  }));

  const tradeLocalDates = new Map<string, string>();
  for (const t of trades) {
    tradeLocalDates.set(t.id, localParts(t.exitTs, tz).date);
  }

  const stats = computeStats(trades);
  const equityCurve = realizedEquityCurve(
    trades,
    [],
    raw.meta.account.startingBalance,
  );
  const drawdown = drawdownStats(equityCurve);
  const calendarDays = calendarByLocalDay(
    trades.map((t) => ({
      localDate: tradeLocalDates.get(t.id) ?? localParts(t.exitTs, tz).date,
      netPnl: t.netPnl,
    })),
  );

  const openHoldings: OpenHoldingRow[] = positions
    .filter((p) => p.status === "open" && p.qtyOpen > 0)
    .map((p) => {
      const inst = instruments.get(p.instrument) ?? inferInstrument(p.instrument);
      const notionalValue =
        Math.round(p.qtyOpen * p.avgEntry * inst.pointValue * 100) / 100;
      return { position: p, instrument: inst, notionalValue };
    });

  const cashByCurrency = groupCashByCurrency(raw.meta.account.id, raw.cash);

  const propStatus =
    raw.meta.account.kind === "prop" && raw.meta.account.propRules
      ? propMonitor(
          {
            firmName: raw.meta.account.name,
            phase: "evaluation",
            startingBalance: raw.meta.account.startingBalance,
            profitTarget: raw.meta.account.propRules.profitTarget,
            maxDailyLoss: raw.meta.account.propRules.dailyLossLimit,
            drawdownType: "trailing",
            maxDrawdown: raw.meta.account.propRules.trailingDrawdownLimit,
            minTradingDays: 7,
          },
          trades.map((t) => ({ netPnl: t.netPnl, exitTs: t.exitTs })),
          tz,
          trades.length > 0
            ? trades[trades.length - 1]!.exitTs
            : new Date("2026-01-20T20:00:00Z"),
        )
      : null;

  const combinedRawJournal = [...raw.journal, ...extraJournal];
  const tagAssociations: TagAssociation[] = [];
  const convictionByTrade = new Map<string, number>();
  const tradeTags = new Map<string, string[]>();
  const usedTradeIds = new Set<string>();

  const findLinkedTrade = (entry: RawJournalEntry): Trade | null => {
    if (entry.tradeId) {
      const exact = trades.find((t) => t.id === entry.tradeId);
      if (exact) {
        usedTradeIds.add(exact.id);
        return exact;
      }
      // Explicit content-stable tradeId no longer exists after re-derivation:
      // keep unresolved (null) rather than silently attaching to an unrelated trade.
      return null;
    }
    const entryMs = Date.parse(entry.ts);
    const sameInstrument = trades.filter((t) => t.instrument === entry.instrument);
    if (sameInstrument.length === 0) return null;

    // Prefer an unused trade on the exact same instrument whose exitTs is closest to (and <=) entry.ts
    let best: Trade | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const t of sameInstrument) {
      if (usedTradeIds.has(t.id)) continue;
      const delta = Math.abs(entryMs - t.exitTs.getTime());
      if (delta < bestDelta) {
        bestDelta = delta;
        best = t;
      }
    }
    if (best !== null) {
      usedTradeIds.add(best.id);
      return best;
    }
    return sameInstrument[sameInstrument.length - 1] ?? null;
  };

  const journal: HydratedJournalEntry[] = combinedRawJournal
    .map((entry) => {
      const linkedTrade = findLinkedTrade(entry);
      const tradeId = linkedTrade?.id ?? null;
      if (tradeId !== null) {
        if (entry.conviction !== null) {
          convictionByTrade.set(tradeId, entry.conviction);
        }
        const existingTags = tradeTags.get(tradeId) ?? [];
        for (const tag of entry.tags) {
          tagAssociations.push({ tradeId, tag, source: "journal" });
          if (!existingTags.includes(tag)) existingTags.push(tag);
        }
        tradeTags.set(tradeId, existingTags);
      }
      const ts = new Date(entry.ts);
      const hydrated: HydratedJournalEntry = {
        id: entry.id,
        ts,
        localDate: localParts(ts, tz).date,
        instrument: entry.instrument,
        tradeId,
        body: entry.body,
        tags: entry.tags,
        conviction: entry.conviction,
        ...(entry.phase !== undefined ? { phase: entry.phase } : {}),
      };
      return hydrated;
    })
    .sort((a, b) => b.ts.getTime() - a.ts.getTime());

  const referenceNow =
    trades.length > 0
      ? trades[trades.length - 1]!.exitTs
      : new Date("2026-01-20T20:00:00Z");

  const tagPerf = tagPerformance(trades, tagAssociations);
  const mistakes = mistakeCostTable(
    trades,
    tagAssociations,
    MISTAKE_TAGS,
    referenceNow,
  );
  const conviction = convictionCalibration(trades, convictionByTrade);
  const revenge = detectRevenge(trades, tagAssociations);
  const afterLoss = afterLossBehavior(trades);
  const escalations = detectSizeEscalations(trades);
  const tilt = computeTiltScore({
    trades,
    associations: tagAssociations,
    mistakeTags: MISTAKE_TAGS,
  });

  return {
    meta: raw.meta,
    fills: reindexedFills,
    fillDedupKeys: dedupKeys,
    instruments,
    positions,
    openHoldings,
    trades,
    tradeLocalDates,
    tradeTags,
    stats,
    drawdown,
    equityCurve,
    calendarDays,
    cashByCurrency,
    propStatus,
    journal,
    tagAssociations,
    behavioral: {
      tagPerf,
      mistakes,
      conviction,
      revenge,
      afterLoss,
      escalations,
      tilt,
    },
    bars: raw.bars,
    importedBatchCount,
  };
}

export function buildInitialPersonaStates(): Record<string, ComputedPersonaState> {
  const map: Record<string, ComputedPersonaState> = {};
  for (const p of bundle.personas) {
    map[p.meta.id] = computePersonaState(p);
  }
  return map;
}
