import type { AssetClass, AccountKind, Fill, Instrument, Position, Trade } from "../domain/types.js";
import type { AccountLocationHolding } from "./investor-tools.js";
import type {
  ConvictionBucket,
  MistakeCostRow,
  RevengeFlag,
  SizeEscalation,
  SplitComparison,
  TagAssociation,
  TagPerformanceResult,
  TiltScore,
} from "../behavioral/engine.js";
import type { DrawdownStats, EquityPoint, StatSet } from "../metrics/catalog.js";
import type { LocalCalendarDay } from "../metrics/local-calendar.js";
import type { PropMonitor } from "../monitors/prop.js";
import type { BacktestBar } from "../backtest/engine.js";
import type { CashLedgerRow } from "../cash/compute.js";

export type NavTab =
  | "dashboard"
  | "portfolio"
  | "trades"
  | "journal"
  | "report"
  | "import"
  | "backtest";

export type PortfolioSubTab =
  | "overview"
  | "rebalance"
  | "watchlist"
  | "tax"
  | "alternatives";

export interface JournalDraft {
  processVerdict: "followed" | "mixed" | "broke" | null;
  pickedTags: string[];
  pickedSetupName: string;
  conviction: number | null;
  body: string;
}

export interface BacktestBaselineSnapshot {
  label: string;
  netPnl: number;
  winRate: number | null;
  profitFactor: number | null;
  maxDrawdownAbs: number;
  tradeCount: number;
}

export interface RebalanceDraft {
  style: "traditional" | "cash_discount" | "reserve_rotation";
  discountWeighting: "drift" | "drawdown";
  newCash: number;
  cadence: "biweekly" | "monthly" | "custom";
  includeDividends: boolean;
  driftThreshold: number;
  reserveRotatePct: number;
  equitiesDiscounted: boolean;
  targets: Record<string, number>;
}

export interface TaxHarvestDraft {
  targetWriteOff: number;
  skipSuperficial: boolean;
  marginalRatePct: number;
  cartQty: Record<string, number>;
}

export interface BacktestDraft {
  symbol: string;
  direction: "long" | "short";
  entryKind:
    | "close_above_sma"
    | "close_above_ema"
    | "rsi_below"
    | "new_high"
    | "close_below_sma";
  entryParam: number;
  exitKind: "rsi_plus_sma" | "sma_trail" | "channel_stop";
  exitParam: number;
  contracts: number;
  commission: number;
}

export interface SessionToolDrafts {
  rebalance?: Partial<RebalanceDraft>;
  taxSubMode?: "harvest" | "location";
  taxHarvest?: Partial<TaxHarvestDraft>;
  accountLocations?: AccountLocationHolding[];
  backtest?: Partial<BacktestDraft>;
}

export type PaletteId = "carbon" | "tokyo-midnight" | "oled" | "sterile-business";

export interface RawInstrumentMeta {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
  currency: string;
  tickSize: number;
  pointValue: number;
}

export interface RawPropRules {
  dailyLossLimit: number;
  trailingDrawdownLimit: number;
  profitTarget: number;
}

export interface RawPersonaMeta {
  id: string;
  name: string;
  role: string;
  tagline: string;
  highlights: string[];
  account: {
    id: string;
    name: string;
    kind: AccountKind;
    currency: string;
    timeZone: string;
    startingBalance: number;
    propRules?: RawPropRules;
  };
  csvFormat: "nt8" | "generic";
  instruments: RawInstrumentMeta[];
  defaultBacktest: {
    symbol: string;
    entryFastSma: number;
    entrySlowSma: number;
    exitRsi: number;
    contracts: number;
    startingEquity: number;
    commissionPerContract: number;
  };
}

export interface RawJournalEntry {
  id: string;
  ts: string;
  instrument: string;
  tradeIndex: number;
  tradeId?: string;
  body: string;
  tags: string[];
  conviction: number | null;
  phase?: string;
}

export interface RawCashItem {
  id: string;
  ts: string;
  type: "deposit" | "withdrawal" | "dividend" | "interest" | "fee" | "other";
  amount: number;
  currency: string;
  instrument?: string;
  note: string;
}

export interface RawBarSeries {
  symbol: string;
  timeframe: "daily";
  provenance: "synthetic";
  generator: string;
  seed: number;
  note: string;
  bars: BacktestBar[];
}

export interface RawPersonaBundle {
  meta: RawPersonaMeta;
  fillsCsv: string;
  journal: RawJournalEntry[];
  cash: RawCashItem[];
  bars: RawBarSeries[];
}

export interface RawSampleCsv {
  id: string;
  label: string;
  format: "nt8" | "generic";
  timeZone: string;
  description: string;
  fileName: string;
  content: string;
}

export interface DemoBundle {
  schemaVersion: number;
  barProvenance: string;
  personas: RawPersonaBundle[];
  samples: RawSampleCsv[];
}

export interface HydratedJournalEntry {
  id: string;
  ts: Date;
  localDate: string;
  instrument: string;
  tradeId: string | null;
  body: string;
  tags: string[];
  conviction: number | null;
  phase?: string;
}

export interface CurrencyCashSummary {
  currency: string;
  netCashFlow: number;
  deposits: number;
  withdrawals: number;
  dividends: number;
  interestAndFees: number;
  ledger: CashLedgerRow[];
  items: RawCashItem[];
}

export interface OpenHoldingRow {
  position: Position;
  instrument: Instrument;
  notionalValue: number;
}

export interface ReceiptsSelection {
  title: string;
  subtitle: string;
  tradeIds: string[];
}

export interface ComputedPersonaState {
  meta: RawPersonaMeta;
  fills: Fill[];
  fillDedupKeys: Set<string>;
  instruments: Map<string, Instrument>;
  positions: Position[];
  openHoldings: OpenHoldingRow[];
  trades: Trade[];
  tradeLocalDates: Map<string, string>;
  tradeTags: Map<string, string[]>;
  stats: StatSet;
  drawdown: DrawdownStats;
  equityCurve: EquityPoint[];
  calendarDays: LocalCalendarDay[];
  cashByCurrency: CurrencyCashSummary[];
  propStatus: PropMonitor | null;
  journal: HydratedJournalEntry[];
  tagAssociations: TagAssociation[];
  behavioral: {
    tagPerf: TagPerformanceResult;
    mistakes: MistakeCostRow[];
    conviction: ConvictionBucket[];
    revenge: RevengeFlag[];
    afterLoss: { afterLoss: SplitComparison; rest: SplitComparison };
    escalations: { escalations: SizeEscalation[]; patternAlert: boolean };
    tilt: TiltScore;
  };
  bars: RawBarSeries[];
  importedBatchCount: number;
}
