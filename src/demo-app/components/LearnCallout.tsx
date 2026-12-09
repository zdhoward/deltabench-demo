import { Lightbulb } from "lucide-react";

export function LearnCallout({
  show,
  title,
  body,
}: {
  show: boolean;
  title: string;
  body: string;
}) {
  if (!show) return null;
  return (
    <div className="flex items-start gap-2 rounded border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <div className="leading-relaxed text-muted-foreground">
        <span className="font-semibold text-foreground">{title}: </span>
        {body}
      </div>
    </div>
  );
}
