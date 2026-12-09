import { useEffect, useMemo, useRef, useState } from "react";
import { Command, Search } from "lucide-react";
import type { NavTab, PaletteId, PortfolioSubTab } from "../types.js";

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  items,
  onClose,
}: {
  open: boolean;
  items: CommandItem[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  function execute(item: CommandItem | undefined) {
    if (!item) return;
    item.run();
    onClose();
  }

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label="Quick command palette"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-x-0 top-[12vh] mx-auto w-[min(540px,calc(100vw-2rem))] overflow-hidden rounded border border-border bg-popover p-0 text-foreground shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
        <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <label htmlFor="cmd-palette-input" className="sr-only">
          Search views, accounts, and tools
        </label>
        <input
          id="cmd-palette-input"
          ref={inputRef}
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="cmd-palette-listbox"
          aria-activedescendant={
            filtered[selectedIdx] ? `cmd-opt-${filtered[selectedIdx]!.id}` : undefined
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelectedIdx((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              execute(filtered[selectedIdx]);
            }
          }}
          placeholder="Jump to view, account, Position Sizer, or theme..."
          className="w-full rounded bg-transparent px-1 py-0.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary"
        />
        <kbd className="rounded border border-border bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          ESC
        </kbd>
      </div>

      <div
        id="cmd-palette-listbox"
        className="max-h-80 overflow-y-auto p-1.5"
        role="listbox"
        aria-label="Commands"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            No matching commands.
          </div>
        ) : (
          filtered.map((item, idx) => (
            <button
              key={item.id}
              id={`cmd-opt-${item.id}`}
              type="button"
              role="option"
              aria-selected={idx === selectedIdx}
              onClick={() => execute(item)}
              onMouseEnter={() => setSelectedIdx(idx)}
              className={`flex w-full cursor-pointer items-center justify-between rounded px-3 py-2 text-left text-xs ${
                idx === selectedIdx
                  ? "bg-primary/15 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <div className="flex items-center gap-2">
                <Command className="h-3 w-3 opacity-60" aria-hidden="true" />
                <span className="font-medium">{item.label}</span>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                {item.hint ?? item.group}
              </span>
            </button>
          ))
        )}
      </div>
    </dialog>
  );
}

export function buildDefaultCommands(actions: {
  navigate: (tab: NavTab, portfolioSub?: PortfolioSubTab) => void;
  selectPersona: (id: string) => void;
  personas: { id: string; name: string; accountName: string }[];
  openSizer: () => void;
  openMethodology: () => void;
  startTour: () => void;
  toggleLearn: () => void;
  setPalette: (p: PaletteId) => void;
}): CommandItem[] {
  return [
    { id: "nav-dash", group: "Daily Loop", label: "Go to Dashboard", run: () => actions.navigate("dashboard") },
    { id: "nav-import", group: "Daily Loop", label: "Go to Broker Import", run: () => actions.navigate("import") },
    { id: "nav-journal", group: "Daily Loop", label: "Open Journal & Review Queue", run: () => actions.navigate("journal") },
    { id: "nav-report", group: "Daily Loop", label: "Go to Habit Report & Rules", run: () => actions.navigate("report") },
    { id: "nav-trades", group: "Daily Loop", label: "Go to Trade Ledger", run: () => actions.navigate("trades") },
    { id: "nav-port", group: "Investing", label: "Portfolio: Overview & Benchmark", run: () => actions.navigate("portfolio", "overview") },
    { id: "nav-rebal", group: "Investing", label: "Portfolio: Flexible Rebalancer", run: () => actions.navigate("portfolio", "rebalance") },
    { id: "nav-watch", group: "Investing", label: "Portfolio: Metals & Watchlist", run: () => actions.navigate("portfolio", "watchlist") },
    { id: "nav-tax", group: "Investing", label: "Portfolio: Tax-Loss Cart & ACB", run: () => actions.navigate("portfolio", "tax") },
    { id: "nav-alts", group: "Investing", label: "Portfolio: Net Worth & Alts", run: () => actions.navigate("portfolio", "alternatives") },
    { id: "nav-lab", group: "Research", label: "Go to Strategy Lab", run: () => actions.navigate("backtest") },
    { id: "tool-sizer", group: "Tools", label: "Open Position Sizer & Risk Sandbox", run: actions.openSizer },
    { id: "tool-learn", group: "Display", label: "Toggle Learn Mode Hints", run: actions.toggleLearn },
    { id: "tool-tour", group: "Help", label: "Start 4-Step Workflow Tour", run: actions.startTour },
    { id: "tool-method", group: "Help", label: "Open Calculation Methodology", run: actions.openMethodology },
    ...actions.personas.map((p) => ({
      id: `acct-${p.id}`,
      group: "Account",
      label: `Switch Account: ${p.accountName}`,
      hint: p.name,
      run: () => actions.selectPersona(p.id),
    })),
    { id: "theme-carbon", group: "Theme", label: "Theme: Carbon (Dark)", run: () => actions.setPalette("carbon") },
    { id: "theme-midnight", group: "Theme", label: "Theme: Tokyo Midnight", run: () => actions.setPalette("tokyo-midnight") },
    { id: "theme-oled", group: "Theme", label: "Theme: OLED True Black", run: () => actions.setPalette("oled") },
    { id: "theme-light", group: "Theme", label: "Theme: Sterile Business (Light)", run: () => actions.setPalette("sterile-business") },
  ];
}
