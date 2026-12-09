import { useEffect, useRef } from "react";
import { X, FileCheck2 } from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import type { ComputedPersonaState, ReceiptsSelection } from "../types.js";

export function ReceiptsDrawer({
  selection,
  persona,
  onClose,
}: {
  selection: ReceiptsSelection | null;
  persona: ComputedPersonaState;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selection && !dialog.open) {
      dialog.showModal();
    } else if (!selection && dialog.open) {
      dialog.close();
    }
  }, [selection]);

  if (!selection) return null;

  const idSet = new Set(selection.tradeIds);
  const matchedTrades = persona.trades.filter((t) => idSet.has(t.id));
  const totalNet = matchedTrades.reduce((sum, t) => sum + t.netPnl, 0);
  const currency = persona.meta.account.currency;
  const journalByTrade = new Map(
    persona.journal
      .filter((j) => j.tradeId !== null)
      .map((j) => [j.tradeId!, j]),
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="receipts-drawer-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-y-0 right-0 m-0 ml-auto h-full max-h-none w-full max-w-2xl border-l border-border bg-card p-0 text-foreground shadow-2xl"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-border bg-surface-raised px-5 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-primary">
              <FileCheck2 className="h-3.5 w-3.5" />
              Mechanical Evidence Receipts
            </div>
            <h2 id="receipts-drawer-title" className="text-lg font-semibold">
              {selection.title}
            </h2>
            <p className="text-sm text-muted-foreground">{selection.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipts drawer"
            className="rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 border-b border-border px-5 py-3 text-sm">
          <div>
            <div className="text-xs text-muted-foreground">Source Trades</div>
            <div className="font-mono font-semibold tnum">
              {matchedTrades.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Sum Net P&L</div>
            <div
              className={`font-mono font-semibold tnum ${
                totalNet >= 0 ? "text-up" : "text-down"
              }`}
            >
              {fmtCurrency(totalNet, currency, { signed: true })}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Sample Guardrail</div>
            <div className="font-mono text-xs">
              {matchedTrades.length < 10 ? (
                <span className="text-warning">Low sample (N&lt;10)</span>
              ) : matchedTrades.length < 30 ? (
                <span className="text-muted-foreground">Caution (N&lt;30)</span>
              ) : (
                <span className="text-up">N≥30 threshold met (historical)</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {matchedTrades.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No source trades matched this receipt filter.
            </p>
          ) : (
            matchedTrades.map((t) => {
              const note = journalByTrade.get(t.id);
              const tags = persona.tradeTags.get(t.id) ?? [];
              const localDate = persona.tradeLocalDates.get(t.id) ?? "";
              return (
                <div
                  key={t.id}
                  className="space-y-2 rounded border border-border bg-background p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="font-semibold text-foreground">
                        {t.instrument}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 uppercase ${
                          t.direction === "long"
                            ? "bg-up/15 text-up"
                            : "bg-down/15 text-down"
                        }`}
                      >
                        {t.direction}
                      </span>
                      <span className="text-muted-foreground">
                        qty {t.qty} · {t.entryPrice} → {t.exitPrice}
                      </span>
                    </div>
                    <div
                      className={`font-mono text-sm font-semibold tnum ${
                        t.netPnl >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {fmtCurrency(t.netPnl, currency, { signed: true })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground">
                    <span>
                      id: {t.id} · local day {localDate}
                    </span>
                    <span>
                      comm {fmtCurrency(t.commission + t.fees, currency)} ·{" "}
                      {Math.max(1, Math.round(t.durationSecs / 60))}m hold
                    </span>
                  </div>
                  {note ? (
                    <div className="rounded bg-surface-raised p-2.5 text-xs text-foreground/90">
                      <div className="mb-1 font-mono text-[10px] text-muted-foreground">
                        LINKED JOURNAL · CONVICTION {note.conviction}/10
                      </div>
                      {note.body}
                    </div>
                  ) : null}
                  {tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}
