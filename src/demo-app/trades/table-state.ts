/**
 * Trade Ledger table state: filters, sort, column choice and saved views.
 * Plain serialisable data held by the app shell for the session only.
 */

export const TRADE_COLUMNS = [
  { id: "date", label: "Local date", numeric: false },
  { id: "instrument", label: "Instrument", numeric: false },
  { id: "direction", label: "Direction", numeric: false },
  { id: "qty", label: "Qty", numeric: true },
  { id: "entry", label: "Entry", numeric: true },
  { id: "exit", label: "Exit", numeric: true },
  { id: "r", label: "R / Pips", numeric: true },
  { id: "pnl", label: "Net P&L", numeric: true },
  { id: "duration", label: "Duration", numeric: true },
  { id: "tags", label: "Tags", numeric: false },
] as const;

export type TradeColumnId = (typeof TRADE_COLUMNS)[number]["id"];

export type Outcome = "" | "win" | "loss" | "breakeven";
export type DirectionFilter = "" | "long" | "short";

/** Empty string means the filter is off. Dates are account-local YYYY-MM-DD. */
export interface TradeFilters {
  q: string;
  from: string;
  to: string;
  instrument: string;
  assetClass: string;
  direction: DirectionFilter;
  outcome: Outcome;
  tag: string;
}

export interface TradeSort {
  key: "date" | "pnl";
  dir: "asc" | "desc";
}

export interface SavedTradesView {
  id: string;
  name: string;
  filters: TradeFilters;
  sort: TradeSort;
  hiddenColumns: TradeColumnId[];
}

export interface TradesTableState {
  filters: TradeFilters;
  sort: TradeSort;
  hiddenColumns: TradeColumnId[];
  views: SavedTradesView[];
  activeViewId: string | null;
}

export const EMPTY_FILTERS: TradeFilters = {
  q: "",
  from: "",
  to: "",
  instrument: "",
  assetClass: "",
  direction: "",
  outcome: "",
  tag: "",
};

export const DEFAULT_SORT: TradeSort = { key: "date", dir: "desc" };
export const MAX_VIEW_NAME = 60;
export const MAX_VIEWS = 50;

export function initialTradesTableState(): TradesTableState {
  return {
    filters: { ...EMPTY_FILTERS },
    sort: { ...DEFAULT_SORT },
    hiddenColumns: [],
    views: [],
    activeViewId: null,
  };
}

export function activeFilterCount(filters: TradeFilters): number {
  return Object.values(filters).filter((v) => v.trim() !== "").length;
}

export function setFilters(
  state: TradesTableState,
  patch: Partial<TradeFilters>,
): TradesTableState {
  return { ...state, filters: { ...state.filters, ...patch } };
}

export function clearFilters(state: TradesTableState): TradesTableState {
  return { ...state, filters: { ...EMPTY_FILTERS } };
}

export function visibleColumns(hidden: readonly TradeColumnId[]): TradeColumnId[] {
  return TRADE_COLUMNS.map((c) => c.id).filter((id) => !hidden.includes(id));
}

/** Hiding is refused when it would leave no column visible. */
export function toggleColumn(
  hidden: readonly TradeColumnId[],
  id: TradeColumnId,
): TradeColumnId[] {
  if (hidden.includes(id)) return hidden.filter((h) => h !== id);
  const next = [...hidden, id];
  return visibleColumns(next).length === 0 ? [...hidden] : next;
}

export function cleanViewName(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, MAX_VIEW_NAME);
}

function nextViewId(views: readonly SavedTradesView[]): string {
  const max = views.reduce((m, v) => {
    const n = Number(v.id.replace(/^view-/, ""));
    return Number.isInteger(n) && n > m ? n : m;
  }, 0);
  return `view-${max + 1}`;
}

function snapshot(state: TradesTableState) {
  return {
    filters: { ...state.filters },
    sort: { ...state.sort },
    hiddenColumns: [...state.hiddenColumns],
  };
}

/** Saves the current table under a name; an existing name is overwritten. */
export function saveView(state: TradesTableState, rawName: string): TradesTableState {
  const name = cleanViewName(rawName);
  if (name === "") return state;
  const existing = state.views.find((v) => v.name === name);
  if (existing) {
    const updated = { ...existing, ...snapshot(state) };
    return {
      ...state,
      views: state.views.map((v) => (v.id === existing.id ? updated : v)),
      activeViewId: existing.id,
    };
  }
  if (state.views.length >= MAX_VIEWS) return state;
  const view: SavedTradesView = { id: nextViewId(state.views), name, ...snapshot(state) };
  return { ...state, views: [...state.views, view], activeViewId: view.id };
}

export function overwriteView(state: TradesTableState, id: string): TradesTableState {
  if (!state.views.some((v) => v.id === id)) return state;
  return {
    ...state,
    views: state.views.map((v) => (v.id === id ? { ...v, ...snapshot(state) } : v)),
    activeViewId: id,
  };
}

/** Refused when the name is empty or taken by another view. */
export function renameView(
  state: TradesTableState,
  id: string,
  rawName: string,
): TradesTableState {
  const name = cleanViewName(rawName);
  if (name === "" || state.views.some((v) => v.name === name && v.id !== id)) return state;
  return { ...state, views: state.views.map((v) => (v.id === id ? { ...v, name } : v)) };
}

export function applyView(state: TradesTableState, id: string): TradesTableState {
  const view = state.views.find((v) => v.id === id);
  if (!view) return state;
  return {
    ...state,
    filters: { ...view.filters },
    sort: { ...view.sort },
    hiddenColumns: [...view.hiddenColumns],
    activeViewId: id,
  };
}

export function deleteView(state: TradesTableState, id: string): TradesTableState {
  return {
    ...state,
    views: state.views.filter((v) => v.id !== id),
    activeViewId: state.activeViewId === id ? null : state.activeViewId,
  };
}

/** True when the table no longer matches the active view's saved settings. */
export function viewIsModified(state: TradesTableState): boolean {
  const view = state.views.find((v) => v.id === state.activeViewId);
  if (!view) return false;
  return JSON.stringify(snapshot(state)) !== JSON.stringify(snapshot({ ...state, ...view }));
}
