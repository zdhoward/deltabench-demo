import { useState } from "react";
import { ChevronDown, ChevronRight, Lightbulb } from "lucide-react";

export function LearnCallout({
  show,
  title,
  body,
}: {
  show: boolean;
  title: string;
  body: string;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!show) return null;

  return (
    <div className="rounded border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <Lightbulb className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span>{title}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] text-primary">
          {expanded ? "Hide" : "Explain"}
          {expanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
        </span>
      </button>
      {expanded ? (
        <p className="mt-1.5 pl-5 leading-relaxed text-muted-foreground">
          {body}
        </p>
      ) : null}
    </div>
  );
}
