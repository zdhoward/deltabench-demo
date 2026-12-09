import { z } from "zod";

export const Side = z.enum(["buy", "sell"]);
export type Side = z.infer<typeof Side>;

export const AssetClass = z.enum([
  "stock",
  "etf",
  "futures",
  "option",
  "forex",
  "crypto",
  "index",
  "other",
]);
export type AssetClass = z.infer<typeof AssetClass>;

export const AccountKind = z.enum(["trading", "prop", "investing", "paper"]);
export type AccountKind = z.infer<typeof AccountKind>;

export const RegisteredType = z.enum([
  "standard",
  "cash",
  "margin",
  "tfsa",
  "rrsp",
  "fhsa",
  "ira",
  "401k",
  "retirement_other",
]);
export type RegisteredType = z.infer<typeof RegisteredType>;

export const InstrumentSchema = z.object({
  symbol: z.string().min(1), // canonical SYMBOL@VENUE
  name: z.string().optional(),
  assetClass: AssetClass,
  exchange: z.string().optional(),
  currency: z.string().length(3).default("USD"),
  tickSize: z.number().positive().optional(),
  pointValue: z.number().positive().default(1),
  isStub: z.boolean().default(false),
});
export type Instrument = z.infer<typeof InstrumentSchema>;

export const FillSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  instrument: z.string(), // canonical symbol
  ts: z.date(),
  side: Side,
  qty: z.number().positive(),
  price: z.number().positive(),
  commission: z.number().default(0),
  fees: z.number().default(0),
  stopPrice: z.number().positive().optional(),
  /** v0.2-005: recorded excursion observation in POINTS — present
   * only when the source provided it; never zero, never estimated. */
  mfe: z.number().optional(),
  mae: z.number().optional(),
  strategyId: z.string().nullable().default(null),
  // v0.2-001: pinned at import-attribution time (DESIGN D6);
  // trades inherit it through re-derivation
  strategyVersionId: z.string().nullable().default(null),
  seq: z.number().int().nonnegative(),
  source: z.enum(["manual", "import", "api"]).default("manual"),
});
export type Fill = z.infer<typeof FillSchema>;

export const TradeSchema = z.object({
  id: z.string(),
  positionId: z.string(),
  accountId: z.string(),
  instrument: z.string(),
  direction: z.enum(["long", "short"]),
  entryTs: z.date(),
  exitTs: z.date(),
  qty: z.number().positive(),
  entryPrice: z.number().positive(),
  exitPrice: z.number().positive(),
  grossPnl: z.number(),
  netPnl: z.number(),
  commission: z.number(),
  fees: z.number(),
  rMultiple: z.number().nullable(),
  initialRisk: z.number().nullable(),
  mfe: z.number().nullable(),
  mae: z.number().nullable(),
  durationSecs: z.number().int(),
  localHour: z.number().int(),
  dayOfWeek: z.number().int(),
  strategyId: z.string().nullable(),
  // v0.2-001: the version in force at attribution time (§6 pin)
  strategyVersionId: z.string().nullable(),
});
export type Trade = z.infer<typeof TradeSchema>;

export const PositionSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  instrument: z.string(),
  direction: z.enum(["long", "short"]),
  status: z.enum(["open", "closed"]),
  openedAt: z.date(),
  closedAt: z.date().nullable(),
  qtyOpen: z.number(),
  avgEntry: z.number(),
  avgExit: z.number().nullable(),
  grossPnl: z.number(),
  netPnl: z.number(),
});
export type Position = z.infer<typeof PositionSchema>;

export const CashTransactionSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  ts: z.date(),
  type: z.enum([
    "deposit",
    "withdrawal",
    "dividend",
    "interest",
    "fee",
    "other",
  ]),
  amount: z.number(),
  currency: z.string().length(3),
  instrument: z.string().nullable().optional(),
  note: z.string().optional(),
});
export type CashTransaction = z.infer<typeof CashTransactionSchema>;
