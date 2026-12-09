import { useMemo, useState } from "react";
import { BookOpen, Plus, Search } from "lucide-react";
import { fmtCurrency } from "../format-money.js";
import { tagFamily, ALL_TAGS } from "../../taxonomy/tags.js";
import type {
  ComputedPersonaState,
  RawJournalEntry,
  ReceiptsSelection,
} from "../types.js";

const QUICK_TAGS = [
  "followed-plan",
  "good-process",
  "cut-loss-fast",
  "revenge-trade",
  "fomo",
  "moved-stop",
  "early-exit",
] as const;

export function JournalView({
  persona,
  onAddNote,
  onInspectReceipts,
}: {
  persona: ComputedPersonaState;
  onAddNote: (entry: RawJournalEntry) => void;
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string>("all");
  const [body, setBody] = useState("");
  const [conviction, setConviction] = useState(7);
  const [pickedTags, setPickedTags] = useState<string[]>(["followed-plan"]);

  const currency = persona.meta.account.currency;
  const tradeById = useMemo(
    () => new Map(persona.trades.map((t) => [t.id, t])),
    [persona.trades],
  );

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of persona.journal) {
      for (const tag of entry.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [persona.journal]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return persona.journal.filter((entry) => {
      if (selectedTag !== "all" && !entry.tags.includes(selectedTag)) return false;
      if (q) {
        const hay =
          `${entry.body} ${entry.instrument} ${entry.tags.join(" ")} ${entry.localDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [persona.journal, search, selectedTag]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) return;
    const latestTradeIdx = Math.max(0, persona.trades.length - 1);
    const latestTrade = persona.trades[latestTradeIdx];
    onAddNote({
      id: `session-note-${Date.now()}`,
      ts: new Date().toISOString(),
      instrument: latestTrade?.instrument ?? persona.meta.instruments[0]?.symbol ?? "ES@CME",
      tradeIndex: latestTradeIdx,
      body: trimmed,
      tags: pickedTags.filter((t) => (ALL_TAGS as readonly string[]).includes(t)),
      conviction,
    });
    setBody("");
  }

  function togglePickTag(tag: string) {
    setPickedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Journal & Timeline
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Structured trade notes using DeltaBench&apos;s bounded 38-tag taxonomy.
            Tags flow directly into the Habit Report.
          </p>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {filtered.length} of {persona.journal.length} entries
        </span>
      </div>

      {/* Add Session Note (in-memory only) */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded border border-border bg-card p-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Plus className="h-4 w-4 text-primary" />
            Add In-Memory Journal Note (updates Habit Report live)
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            Session only — changes aren&apos;t saved
          </span>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="journal-new-body"
            className="block text-xs text-muted-foreground"
          >
            Session observation
          </label>
          <textarea
            id="journal-new-body"
            name="journal-new-body"
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a note about execution, discipline, or emotions on the latest trade..."
            className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_TAGS.map((tag) => {
              const active = pickedTags.includes(tag);
              const fam = tagFamily(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => togglePickTag(tag)}
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                    active
                      ? fam === "mistake"
                        ? "border-down bg-down/15 text-down"
                        : "border-primary bg-primary/15 text-primary"
                      : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <label
              htmlFor="journal-conviction"
              className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground"
            >
              Conviction
              <input
                id="journal-conviction"
                name="journal-conviction"
                type="number"
                min={1}
                max={10}
                value={conviction}
                onChange={(e) =>
                  setConviction(Math.min(10, Math.max(1, Number(e.target.value) || 5)))
                }
                className="w-14 rounded border border-input bg-background px-2 py-1 text-center font-mono text-xs text-foreground"
              />
            </label>
            <button
              type="submit"
              disabled={body.trim().length === 0}
              className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              Attach to Latest Trade
            </button>
          </div>
        </div>
      </form>

      {/* Search + Tag Filters */}
      <div className="space-y-2 rounded border border-border bg-card p-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <label htmlFor="journal-search" className="sr-only">
            Search journal entries
          </label>
          <input
            id="journal-search"
            name="journal-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter journal prose, symbol, or date..."
            className="w-full rounded border border-input bg-background py-1 pl-8 pr-2.5 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTag("all")}
            className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
              selectedTag === "all"
                ? "border-primary bg-primary/15 text-primary"
                : "border-border bg-surface-raised text-muted-foreground"
            }`}
          >
            all ({persona.journal.length})
          </button>
          {availableTags.map(([tag, count]) => {
            const fam = tagFamily(tag);
            const active = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(active ? "all" : tag)}
                className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                  active
                    ? "border-primary bg-primary/15 text-primary"
                    : fam === "mistake"
                      ? "border-down/40 bg-down/5 text-down/90 hover:bg-down/15"
                      : "border-border bg-surface-raised text-muted-foreground hover:text-foreground"
                }`}
              >
                {tag} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Timeline */}
      <div className="space-y-2.5">
        {filtered.map((entry) => {
          const linkedTrade = entry.tradeId ? tradeById.get(entry.tradeId) : undefined;
          return (
            <article
              key={entry.id}
              className="rounded border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-xs">
                  <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-semibold text-foreground">
                    {entry.localDate}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-primary">{entry.instrument}</span>
                  <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    conviction {entry.conviction}/10
                  </span>
                  {entry.phase ? (
                    <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {entry.phase}
                    </span>
                  ) : null}
                </div>
                {linkedTrade ? (
                  <button
                    type="button"
                    onClick={() =>
                      onInspectReceipts({
                        title: `Linked Trade: ${linkedTrade.instrument}`,
                        subtitle: `Receipt from journal entry ${entry.localDate}`,
                        tradeIds: [linkedTrade.id],
                      })
                    }
                    className={`rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs font-medium tnum hover:border-primary ${
                      linkedTrade.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {linkedTrade.direction.toUpperCase()} {linkedTrade.qty} ·{" "}
                    {fmtCurrency(linkedTrade.netPnl, currency, { signed: true })}
                  </button>
                ) : null}
              </div>

              <p className="mt-2 text-sm leading-relaxed text-foreground/95">
                {entry.body}
              </p>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {entry.tags.map((tag) => {
                  const fam = tagFamily(tag);
                  return (
                    <span
                      key={tag}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        fam === "mistake"
                          ? "border-down/40 bg-down/10 text-down"
                          : fam === "discipline"
                            ? "border-up/40 bg-up/10 text-up"
                            : "border-border bg-surface-raised text-muted-foreground"
                      }`}
                    >
                      {tag}
                    </span>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
