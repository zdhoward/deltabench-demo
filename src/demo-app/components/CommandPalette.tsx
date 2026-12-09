import { useEffect, useMemo, useRef, useState } from "react";
import { Command, Search } from "lucide-react";
import type { NavTab, PaletteId } from "../types.js";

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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIdx(0);
    inputRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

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

  if (!open) return null;

  function execute(item: CommandItem | undefined) {
    if (!item) return;
    item.run();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Quick command palette"
        className="w-full max-w-lg overflow-hidden rounded border border-border bg-popover shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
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
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded border border-border bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-muted-foreground">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => execute(item)}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`flex w-full cursor-pointer items-center justify-between rounded px-3 py-2 text-left text-xs ${
                  idx === selectedIdx
                    ? "bg-primary/15 text-primary"
                    : "text-foreground hover:bg-accent"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Command className="h-3 w-3 opacity-60" />
                  <span className="font-medium">{item.label}</span>
                </div>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {item.hint ?? item.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function buildDefaultCommands(actions: {
  navigate: (tab: NavTab) => void;
  selectPersona: (id: string) => void;
  personas: { id: string; name: string; accountName: string }[];
  openSizer: () => void;
  openMethodology: () => void;
  startTour: () => void;
  toggleLearn: () => void;
  setPalette: (p: PaletteId) => void;
}): CommandItem[] {
  return [
    { id: "nav-dash", group: "Navigate", label: "Go to Dashboard", run: () => actions.navigate("dashboard") },
    { id: "nav-port", group: "Navigate", label: "Go to Portfolio & Benchmarking", run: () => actions.navigate("portfolio") },
    { id: "nav-trades", group: "Navigate", label: "Go to Trade Ledger", run: () => actions.navigate("trades") },
    { id: "nav-journal", group: "Navigate", label: "Open Journal & Unjournaled Review Queue", run: () => actions.navigate("journal") },
    { id: "nav-report", group: "Navigate", label: "Go to Habit Report & Discipline Rules", run: () => actions.navigate("report") },
    { id: "nav-import", group: "Navigate", label: "Go to Broker CSV Import", run: () => actions.navigate("import") },
    { id: "nav-lab", group: "Navigate", label: "Go to Strategy Lab Workbench", run: () => actions.navigate("backtest") },
    { id: "tool-sizer", group: "Tool", label: "Open Position Sizer & Pre-Trade History", run: actions.openSizer },
    { id: "tool-learn", group: "Tool", label: "Toggle Learn Mode (Plain-English Guides)", run: actions.toggleLearn },
    { id: "tool-tour", group: "Tool", label: "Start 5-Step Product Tour", run: actions.startTour },
    { id: "tool-method", group: "Tool", label: "Open Calculation Methodology", run: actions.openMethodology },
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
