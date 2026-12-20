import { useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Fingerprint,
  RefreshCw,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import type { Fill } from "../../domain/types.js";
import { fmtCurrency } from "../format-money.js";
import {
  getSamples,
  previewCsvImport,
  type StagedCsvPreview,
} from "../data-store.js";
import { IMPORT_PRESETS } from "../../import/presets.js";
import { LearnCallout } from "../components/LearnCallout.js";
import type { ComputedPersonaState, NavTab, PortfolioSubTab } from "../types.js";

export function ImportView({
  persona,
  learnMode,
  onCommitFills,
  onNavigate,
}: {
  persona: ComputedPersonaState;
  learnMode: boolean;
  onCommitFills: (newFills: Fill[]) => number;
  onNavigate: (tab: NavTab, sub?: PortfolioSubTab) => void;
}) {
  const samples = useMemo(() => getSamples(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedSampleId, setSelectedSampleId] = useState<string>(
    samples[0]?.id ?? "",
  );
  const [rawCsv, setRawCsv] = useState<string>(samples[0]?.content ?? "");
  const [sourceLabel, setSourceLabel] = useState<string>(
    samples[0]?.fileName ?? "sample.csv",
  );
  const [timeZone, setTimeZone] = useState<string>(
    samples[0]?.timeZone ?? persona.meta.account.timeZone,
  );
  const [dateOrderChoice, setDateOrderChoice] = useState<
    "auto" | "monthFirst" | "dayFirst"
  >("auto");
  const [presetChoice, setPresetChoice] = useState<string>("auto");
  const [commitBanner, setCommitBanner] = useState<string | null>(null);

  const dayFirstOverride =
    dateOrderChoice === "auto" ? undefined : dateOrderChoice === "dayFirst";

  const preview = useMemo(() => {
    if (!rawCsv.trim()) return null;
    try {
      return {
        ok: true as const,
        data: previewCsvImport(
          rawCsv,
          persona,
          timeZone,
          dayFirstOverride,
          presetChoice,
        ),
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Unable to stage CSV",
      };
    }
  }, [rawCsv, persona, timeZone, dayFirstOverride, presetChoice]);

  function loadSample(id: string) {
    const found = samples.find((s) => s.id === id);
    if (!found) return;
    setSelectedSampleId(found.id);
    setSourceLabel(found.fileName);
    setRawCsv(found.content);
    setTimeZone(found.timeZone);
    setDateOrderChoice("auto");
    setPresetChoice("auto");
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
      "Injected 3 malformed rows (>10% error threshold) — the commit gate switched to BLOCKED with per-row quarantine reasons below.",
    );
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSelectedSampleId("custom");
        setSourceLabel(file.name);
        setRawCsv(reader.result);
        setPresetChoice("auto");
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
        "0 new fills added — every row matched an existing fill in this account (duplicates skipped automatically).",
      );
    } else {
      setCommitBanner(
        `Applied ${added} new fill${added === 1 ? "" : "s"} to ${persona.meta.account.name} (session only).`,
      );
    }
  }

  const currency = persona.meta.account.currency;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Broker Import
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Upload a broker CSV export, confirm where it is from, verify detected dates
            and counts, and apply cleanly to{" "}
            <strong className="text-foreground">{persona.meta.account.name}</strong>.
          </p>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          Reads NinjaTrader 8, {IMPORT_PRESETS.length} named broker layouts &amp; generic fill CSVs
        </span>
      </div>

      <LearnCallout
        show={learnMode}
        title="How broker imports stay duplicate-free"
        body="Every row is previewed before applying. Re-importing overlapping exports skips fills already in your ledger automatically, and once applied you can jump straight to the Journal Review Queue to debrief newly closed trades."
      />

      {/* Primary User Workflow Card (UX-08 & UX-14) */}
      <div className="space-y-4 rounded border border-border bg-card p-4">
        {/* Step 1: Upload or Pick Sample */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              id="import-file"
              aria-label="Upload CSV file"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload CSV File
            </button>

            <span className="font-mono text-[11px] text-muted-foreground">
              or try sample:
            </span>
            {samples.map((s) => {
              const active = selectedSampleId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => loadSample(s.id)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    active
                      ? "border-primary bg-primary/15 text-primary font-medium"
                      : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                  {s.label}
                </button>
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            Source: <strong className="text-foreground">{sourceLabel}</strong>
          </span>
        </div>

        {/* Step 2: Timezone & Date-Order Disambiguation (UX-08) */}
        <div className="space-y-1">
          <label
            htmlFor="import-preset"
            className="block text-xs text-muted-foreground"
          >
            Where is this file from?
          </label>
          <select
            id="import-preset"
            value={presetChoice}
            onChange={(e) => setPresetChoice(e.target.value)}
            aria-describedby="import-preset-status"
            className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs sm:w-auto sm:max-w-full"
          >
            <option value="auto">Detect automatically</option>
            {IMPORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <p
            id="import-preset-status"
            className="break-words text-[11px] text-muted-foreground"
          >
            {preview && preview.ok
              ? presetStatus(preview.data, presetChoice)
              : "Load a file to detect its layout."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor="import-tz"
              className="block text-xs text-muted-foreground"
            >
              Broker Export Timezone
            </label>
            <select
              id="import-tz"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            >
              <option value="America/New_York">America/New_York (ET)</option>
              <option value="America/Vancouver">America/Vancouver (PT)</option>
              <option value="America/Chicago">America/Chicago (CT)</option>
              <option value="UTC">UTC</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="import-date-order"
              className="flex items-center justify-between text-xs text-muted-foreground"
            >
              <span>Date Format</span>
              {preview && preview.ok && preview.data.dateOrder === "ambiguous" && dateOrderChoice === "auto" ? (
                <span className="font-mono text-[10px] text-warning">
                  ambiguous — confirm order
                </span>
              ) : null}
            </label>
            <select
              id="import-date-order"
              value={dateOrderChoice}
              onChange={(e) =>
                setDateOrderChoice(
                  e.target.value as "auto" | "monthFirst" | "dayFirst",
                )
              }
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            >
              <option value="auto">
                Auto-detect ({preview && preview.ok ? preview.data.dateOrder : "—"})
              </option>
              <option value="monthFirst">Month / Day (MM/DD/YYYY)</option>
              <option value="dayFirst">Day / Month (DD/MM/YYYY)</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleApply}
              disabled={!preview || !preview.ok || !preview.data.staged.canCommit}
              className="w-full cursor-pointer rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Apply to {persona.meta.account.name}
            </button>
          </div>
        </div>

        {/* Step 3: Clean User-Facing Preview Summary */}
        {preview && !preview.ok ? (
          <div className="rounded border border-down/50 bg-down/10 p-3 text-xs text-down">
            Unable to parse CSV: {preview.error}. Ensure the export includes standard
            Timestamp, Symbol, Side, Qty, and Price columns.
          </div>
        ) : preview && preview.ok ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded border border-border bg-surface-raised p-2.5">
              <div className="text-[11px] text-muted-foreground">Valid Rows</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tnum">
                {preview.data.staged.validRows} / {preview.data.staged.totalRows}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {preview.data.preset
                  ? preview.data.preset.name
                  : preview.data.detectedFormat === "nt8"
                    ? "NinjaTrader 8 format"
                    : "Guessed columns"}
              </div>
            </div>
            <div className="rounded border border-border bg-surface-raised p-2.5">
              <div className="text-[11px] text-muted-foreground">New vs. Duplicate</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tnum">
                <span className="text-up">{preview.data.newFillsCount} new</span>
                {" · "}
                <span className="text-muted-foreground">
                  {preview.data.duplicateFillsCount} dup
                </span>
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                duplicates auto-skipped
              </div>
            </div>
            <div className="rounded border border-border bg-surface-raised p-2.5">
              <div className="text-[11px] text-muted-foreground">Closed Trades</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tnum">
                {preview.data.derivedTradesPreview.length} trades
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                FIFO matched from fills
              </div>
            </div>
            <div
              className={`rounded border p-2.5 ${
                preview.data.staged.canCommit
                  ? "border-up/40 bg-up/10"
                  : "border-down/50 bg-down/15"
              }`}
            >
              <div className="text-[11px] text-muted-foreground">Import Status</div>
              <div
                className={`mt-0.5 font-mono text-sm font-semibold ${
                  preview.data.staged.canCommit ? "text-up" : "text-down"
                }`}
              >
                {preview.data.staged.canCommit
                  ? "Ready to Apply"
                  : "Blocked (>10% invalid)"}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {preview.data.staged.invalidRows} quarantined rows
              </div>
            </div>
          </div>
        ) : null}

        {commitBanner ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground"
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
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

      {/* Quarantined Rows Panel (only shown when bad rows exist) */}
      {preview && preview.ok && preview.data.staged.quarantined.length > 0 ? (
        <div className="rounded border border-down/50 bg-down/10 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-down">
              <AlertOctagon className="h-4 w-4" aria-hidden="true" />
              Quarantined Rows ({preview.data.staged.quarantined.length}) —{" "}
              {preview.data.staged.canCommit
                ? "≤10% invalid, valid rows may still apply"
                : ">10% invalid: import blocked until fixed"}
            </div>
            <button
              type="button"
              onClick={() => loadSample(selectedSampleId || samples[0]!.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground"
            >
              <RefreshCw className="h-3 w-3" />
              Reset CSV
            </button>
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

      {/* Clean Derived Trades Preview */}
      {preview && preview.ok && preview.data.derivedTradesPreview.length > 0 ? (
        <div className="rounded border border-border bg-card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Preview Derived Trades ({preview.data.derivedTradesPreview.length})
            </h2>
            <span className="font-mono text-[11px] text-muted-foreground">
              Before applying to {persona.meta.account.name}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-1.5 pr-3">Symbol</th>
                  <th className="py-1.5 pr-3">Side</th>
                  <th className="py-1.5 pr-3 text-right">Qty</th>
                  <th className="py-1.5 pr-3 text-right">Entry → Exit</th>
                  <th className="py-1.5 text-right">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {preview.data.derivedTradesPreview.slice(0, 8).map((t) => (
                  <tr key={t.id} className="border-t border-border font-mono">
                    <td className="py-1.5 pr-3 font-medium">{t.instrument}</td>
                    <td className="py-1.5 pr-3 uppercase">{t.direction}</td>
                    <td className="py-1.5 pr-3 text-right tnum">{t.qty}</td>
                    <td className="py-1.5 pr-3 text-right text-muted-foreground tnum">
                      {t.entryPrice.toFixed(2)} → {t.exitPrice.toFixed(2)}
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
        </div>
      ) : null}

      {/* Technical Pipeline, Raw CSV & Fault-Injection Demo — Disclosed on Demand (UX-07) */}
      <details className="rounded border border-border bg-card p-4">
        <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Technical Details: Raw CSV Editor, Pipeline Fingerprints &amp; Quarantine Demo
          </span>
          <span className="font-mono text-[10px]">Optional inspection</span>
        </summary>

        <div className="mt-4 space-y-4 border-t border-border pt-4">
          {preview && preview.ok ? (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] md:items-center">
              <div className="rounded border border-border bg-surface-raised p-2 font-mono text-[11px]">
                <div className="text-[10px] uppercase text-primary">1. Parse</div>
                <div>{preview.data.staged.validRows}/{preview.data.staged.totalRows} valid</div>
              </div>
              <ArrowRight className="mx-auto hidden h-3.5 w-3.5 text-muted-foreground md:block" />
              <div className="rounded border border-border bg-surface-raised p-2 font-mono text-[11px]">
                <div className="text-[10px] uppercase text-primary">2. Timezone</div>
                <div>{timeZone}</div>
              </div>
              <ArrowRight className="mx-auto hidden h-3.5 w-3.5 text-muted-foreground md:block" />
              <div className="rounded border border-border bg-surface-raised p-2 font-mono text-[11px]">
                <div className="text-[10px] uppercase text-primary">3. Dedup Hash</div>
                <div>{preview.data.newFillsCount} new / {preview.data.duplicateFillsCount} dup</div>
              </div>
              <ArrowRight className="mx-auto hidden h-3.5 w-3.5 text-muted-foreground md:block" />
              <div className="rounded border border-border bg-surface-raised p-2 font-mono text-[11px]">
                <div className="text-[10px] uppercase text-primary">4. FIFO Gate</div>
                <div>{preview.data.staged.canCommit ? "READY" : "BLOCKED"}</div>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={injectBadRows}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-down/50 bg-down/10 px-3 py-1 font-mono text-xs text-down hover:bg-down/20"
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              Test Error Quarantine (Inject 3 Bad Rows)
            </button>
            <button
              type="button"
              onClick={() => loadSample(selectedSampleId || samples[0]!.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-2.5 py-1 font-mono text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="h-3 w-3" />
              Reset CSV
            </button>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="import-csv-text"
              className="block text-xs text-muted-foreground"
            >
              Raw CSV Input (editable)
            </label>
            <textarea
              id="import-csv-text"
              rows={6}
              value={rawCsv}
              onChange={(e) => {
                setRawCsv(e.target.value);
                setCommitBanner(null);
              }}
              spellCheck={false}
              className="w-full rounded border border-input bg-background p-2.5 font-mono text-xs leading-relaxed"
            />
          </div>

          {preview && preview.ok ? (
            <div className="overflow-x-auto">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
                <Fingerprint className="h-3.5 w-3.5 text-primary" />
                Staged Fill SHA-256 Fingerprints
              </div>
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2">UTC Timestamp</th>
                    <th className="py-1 pr-2">Symbol</th>
                    <th className="py-1 pr-2">Side</th>
                    <th className="py-1 pr-2 text-right">Qty @ Px</th>
                    <th className="py-1 text-right">Content Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.data.staged.fills.slice(0, 6).map((f, i) => (
                    <tr key={i} className="border-t border-border font-mono text-[11px]">
                      <td className="py-1 pr-2 text-muted-foreground">
                        {f.ts.toISOString().replace("T", " ").slice(0, 19)}Z
                      </td>
                      <td className="py-1 pr-2">{f.instrument}</td>
                      <td className="py-1 pr-2 uppercase">{f.side}</td>
                      <td className="py-1 pr-2 text-right tnum">
                        {f.qty} @ {f.price}
                      </td>
                      <td className="py-1 text-right text-muted-foreground">
                        {(preview.data.dedupKeys[i] ?? "").slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </details>
    </section>
  );
}

function presetStatus(data: StagedCsvPreview, choice: string): string {
  const { preset, suggestedPreset, detectedFormat } = data;
  if (choice !== "auto" && preset) {
    const note =
      suggestedPreset && suggestedPreset.id !== preset.id
        ? ` The headers look more like ${suggestedPreset.name}.`
        : !suggestedPreset
          ? " The headers do not match this layout, so rows may be rejected."
          : "";
    return `Using ${preset.name} (${preset.source}).${note}`;
  }
  if (preset) {
    return `Detected ${preset.name} (${preset.source}). Mapping follows the vendor's documented columns.`;
  }
  if (detectedFormat === "nt8") return "Detected a NinjaTrader 8 export.";
  return "No named layout matched these headers, so columns were guessed from their names. Check the preview below.";
}
