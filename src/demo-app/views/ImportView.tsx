import { useMemo, useState } from "react";
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Fingerprint,
  RefreshCw,
  Upload,
} from "lucide-react";
import type { Fill } from "../../domain/types.js";
import { fmtCurrency } from "../format-money.js";
import { getSamples, previewCsvImport } from "../data-store.js";
import { LearnCallout } from "../components/LearnCallout.js";
import type { ComputedPersonaState, NavTab } from "../types.js";

export function ImportView({
  persona,
  learnMode,
  onCommitFills,
  onNavigate,
}: {
  persona: ComputedPersonaState;
  learnMode: boolean;
  onCommitFills: (newFills: Fill[]) => number;
  onNavigate: (tab: NavTab) => void;
}) {
  const samples = useMemo(() => getSamples(), []);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(
    samples[0]?.id ?? "",
  );
  const [rawCsv, setRawCsv] = useState<string>(samples[0]?.content ?? "");
  const [timeZone, setTimeZone] = useState<string>(
    samples[0]?.timeZone ?? persona.meta.account.timeZone,
  );
  const [commitBanner, setCommitBanner] = useState<string | null>(null);

  const preview = useMemo(() => {
    if (!rawCsv.trim()) return null;
    try {
      return {
        ok: true as const,
        data: previewCsvImport(rawCsv, persona, timeZone),
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Unable to stage CSV",
      };
    }
  }, [rawCsv, persona, timeZone]);

  function loadSample(id: string) {
    const found = samples.find((s) => s.id === id);
    if (!found) return;
    setSelectedSampleId(found.id);
    setRawCsv(found.content);
    setTimeZone(found.timeZone);
    setCommitBanner(null);
  }

  function injectBadRows() {
    const base = rawCsv.trimEnd();
    const corrupt = [
      "NOT_A_DATE,ES@CME,BUY,2,6050.00,4.30",
      "01/12/2026 14:10:00,ES@CME,SIDEWAYS,-5,BAD_PX,4.30",
      "01/12/2026 14:15:00,,BUY,0,0,0",
    ].join("\n");
    setRawCsv(`${base}\n${corrupt}\n`);
    setCommitBanner(
      "Injected 3 malformed rows (>10% error threshold) — notice the atomic commit gate switched to BLOCKED with per-row quarantine reasons below.",
    );
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSelectedSampleId("custom");
        setRawCsv(reader.result);
        setCommitBanner(null);
      }
    };
    reader.readAsText(file);
  }

  function handleApply() {
    if (!preview || !preview.ok || !preview.data.staged.canCommit) return;
    const { staged, dedupKeys } = preview.data;
    const toAdd: Fill[] = [];
    for (let i = 0; i < staged.fills.length; i++) {
      const key = dedupKeys[i]!;
      if (!persona.fillDedupKeys.has(key)) {
        toAdd.push({
          ...staged.fills[i]!,
          id: `imp-fill-${i}`,
          seq: i,
        });
      }
    }
    const added = onCommitFills(toAdd);
    if (added === 0) {
      setCommitBanner(
        "0 new fills added — every row matched an existing SHA-256 content-hash dedup key (idempotent re-import verified).",
      );
    } else {
      setCommitBanner(
        `Committed ${added} new fill${added === 1 ? "" : "s"} in memory (session only — changes aren't saved). Click Apply again to watch SHA-256 dedup block duplicates.`,
      );
    }
  }

  const currency = persona.meta.account.currency;

  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Broker Import
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Stage NinjaTrader 8 or generic CSV exports with automatic column
          detection, DST-aware timezone normalization, SHA-256 deduplication,
          and FIFO reversal matching.
        </p>
      </div>

      <LearnCallout
        show={learnMode}
        title="Safe, repeatable daily broker imports"
        body="Every CSV goes through a 4-stage pipeline before touching your ledger. Re-uploading the same export is completely safe — SHA-256 fingerprints skip duplicates automatically, and once you apply new fills, jump straight to your Journal Review Queue to debrief them."
      />

      {/* 4-Stage Import Pipeline Flow */}
      {preview && preview.ok ? (
        <div className="grid grid-cols-1 gap-2 rounded border border-border bg-card p-3.5 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] md:items-center">
          <div className="rounded border border-border bg-surface-raised p-2.5">
            <div className="font-mono text-[10px] uppercase text-primary">
              1. Parse & Stage
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tnum">
              {preview.data.staged.validRows} / {preview.data.staged.totalRows} valid
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              {preview.data.detectedFormat.toUpperCase()} ·{" "}
              {preview.data.staged.invalidRows} quarantined
            </div>
          </div>

          <ArrowRight className="mx-auto hidden h-4 w-4 text-muted-foreground md:block" />

          <div className="rounded border border-border bg-surface-raised p-2.5">
            <div className="font-mono text-[10px] uppercase text-primary">
              2. DST → UTC
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold">
              {timeZone.split("/")[1] ?? timeZone}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              dates: {preview.data.dateOrder}
            </div>
          </div>

          <ArrowRight className="mx-auto hidden h-4 w-4 text-muted-foreground md:block" />

          <div className="rounded border border-border bg-surface-raised p-2.5">
            <div className="font-mono text-[10px] uppercase text-primary">
              3. SHA-256 Dedup
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tnum">
              <span className="text-up">{preview.data.newFillsCount} new</span>
              {" · "}
              <span className="text-muted-foreground">
                {preview.data.duplicateFillsCount} dup
              </span>
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              content + occurrence key
            </div>
          </div>

          <ArrowRight className="mx-auto hidden h-4 w-4 text-muted-foreground md:block" />

          <div
            className={`rounded border p-2.5 ${
              preview.data.staged.canCommit
                ? "border-up/40 bg-up/10"
                : "border-down/50 bg-down/15"
            }`}
          >
            <div className="font-mono text-[10px] uppercase text-foreground">
              4. FIFO & Gate
            </div>
            <div
              className={`mt-0.5 font-mono text-sm font-semibold tnum ${
                preview.data.staged.canCommit ? "text-up" : "text-down"
              }`}
            >
              {preview.data.staged.canCommit
                ? `READY (${preview.data.derivedTradesPreview.length} trades)`
                : "BLOCKED (>10% bad)"}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              atomic threshold
            </div>
          </div>
        </div>
      ) : null}

      {/* 1-Click Sample CSV Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {samples.map((s) => {
          const active = selectedSampleId === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => loadSample(s.id)}
              className={`cursor-pointer rounded border p-3.5 text-left transition-colors ${
                active
                  ? "border-primary bg-primary/10"
                  : "border-border bg-card hover:border-muted-foreground"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase text-primary">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {s.format}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {s.timeZone}
                </span>
              </div>
              <div className="mt-1.5 text-sm font-semibold">{s.label}</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {s.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Editor + Interactive Fault-Injection / Idempotency Controls */}
      <div className="space-y-3 rounded border border-border bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="import-tz"
                className="block text-xs text-muted-foreground"
              >
                Source Timezone (IANA DST-aware)
              </label>
              <select
                id="import-tz"
                name="import-tz"
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                className="rounded border border-input bg-background px-2.5 py-1 font-mono text-xs"
              >
                <option value="America/New_York">America/New_York</option>
                <option value="America/Vancouver">America/Vancouver</option>
                <option value="America/Chicago">America/Chicago</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <label
              htmlFor="import-file"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-surface-raised px-3 py-1.5 text-xs hover:bg-accent"
            >
              <Upload className="h-3.5 w-3.5" />
              Load Local CSV
              <input
                id="import-file"
                name="import-file"
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={injectBadRows}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-down/50 bg-down/10 px-3 py-1.5 font-mono text-xs text-down hover:bg-down/20"
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              Test Error Quarantine
            </button>
            <button
              type="button"
              onClick={() => loadSample(selectedSampleId || samples[0]!.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-2.5 py-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="h-3 w-3" />
              Reset CSV
            </button>
          </div>

          <button
            type="button"
            onClick={handleApply}
            disabled={!preview || !preview.ok || !preview.data.staged.canCommit}
            className="cursor-pointer rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Apply to {persona.meta.account.name}
          </button>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="import-csv-text"
            className="block text-xs text-muted-foreground"
          >
            Raw CSV Input (editable — try editing a price or injecting malformed rows)
          </label>
          <textarea
            id="import-csv-text"
            name="import-csv-text"
            rows={7}
            value={rawCsv}
            onChange={(e) => {
              setRawCsv(e.target.value);
              setCommitBanner(null);
            }}
            spellCheck={false}
            className="w-full rounded border border-input bg-background p-2.5 font-mono text-xs leading-relaxed"
          />
        </div>

        {commitBanner ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              {commitBanner}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate("journal")}
                className="cursor-pointer rounded bg-primary px-2.5 py-1 font-mono text-[11px] font-medium text-primary-foreground hover:opacity-90"
              >
                Debrief New Trades in Journal →
              </button>
              <button
                type="button"
                onClick={() => onNavigate("dashboard")}
                className="cursor-pointer font-mono text-primary hover:underline"
              >
                View Dashboard →
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Quarantined Rows Panel (when any bad rows exist) */}
      {preview && preview.ok && preview.data.staged.quarantined.length > 0 ? (
        <div className="rounded border border-down/50 bg-down/10 p-4">
          <div className="mb-2 flex items-center gap-2 font-mono text-xs font-semibold text-down">
            <AlertOctagon className="h-4 w-4" />
            Quarantined Rows ({preview.data.staged.quarantined.length}) —{" "}
            {preview.data.staged.canCommit
              ? "≤10% threshold, valid rows may proceed"
              : ">10% threshold exceeded: atomic commit BLOCKED"}
          </div>
          <div className="space-y-1 font-mono text-[11px] text-foreground/90">
            {preview.data.staged.quarantined.map((q) => (
              <div key={q.rowIndex} className="rounded bg-background/70 px-2.5 py-1.5">
                <span className="text-down">Row {q.rowIndex}:</span>{" "}
                {q.reasons.join("; ")}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Sample Dedup Fingerprints & Derived Trades */}
      {preview && !preview.ok ? (
        <div className="rounded border border-down/50 bg-down/10 p-4 text-sm text-down">
          Staging error: {preview.error}
        </div>
      ) : preview && preview.ok ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded border border-border bg-card p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Fingerprint className="h-4 w-4 text-primary" />
              Staged Fill Fingerprints & UTC Normalization
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2">UTC Timestamp</th>
                    <th className="py-1 pr-2">Symbol</th>
                    <th className="py-1 pr-2">Side</th>
                    <th className="py-1 pr-2 text-right">Qty @ Px</th>
                    <th className="py-1 text-right">SHA-256 Key</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.data.staged.fills.slice(0, 8).map((f, i) => (
                    <tr
                      key={i}
                      className="border-t border-border font-mono text-[11px]"
                    >
                      <td className="py-1.5 pr-2 text-muted-foreground">
                        {f.ts.toISOString().replace("T", " ").slice(0, 19)}Z
                      </td>
                      <td className="py-1.5 pr-2">{f.instrument}</td>
                      <td className="py-1.5 pr-2 uppercase">{f.side}</td>
                      <td className="py-1.5 pr-2 text-right tnum">
                        {f.qty} @ {f.price}
                      </td>
                      <td className="py-1.5 text-right text-muted-foreground">
                        {(preview.data.dedupKeys[i] ?? "").slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded border border-border bg-card p-4">
            <div className="mb-2 text-sm font-semibold">
              FIFO Derived Trades Preview (Before Commit)
            </div>
            {preview.data.derivedTradesPreview.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No round-trip trades closed by this batch alone (open fills only).
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="py-1 pr-2">Instrument</th>
                      <th className="py-1 pr-2">Dir</th>
                      <th className="py-1 pr-2 text-right">Qty</th>
                      <th className="py-1 pr-2 text-right">Entry → Exit</th>
                      <th className="py-1 text-right">Net P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.data.derivedTradesPreview.map((t) => (
                      <tr
                        key={t.id}
                        className="border-t border-border font-mono text-[11px]"
                      >
                        <td className="py-1.5 pr-2">{t.instrument}</td>
                        <td className="py-1.5 pr-2 uppercase">{t.direction}</td>
                        <td className="py-1.5 pr-2 text-right tnum">{t.qty}</td>
                        <td className="py-1.5 pr-2 text-right tnum">
                          {t.entryPrice} → {t.exitPrice}
                        </td>
                        <td
                          className={`py-1.5 text-right font-semibold tnum ${
                            t.netPnl >= 0 ? "text-up" : "text-down"
                          }`}
                        >
                          {fmtCurrency(t.netPnl, currency, { signed: true })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
