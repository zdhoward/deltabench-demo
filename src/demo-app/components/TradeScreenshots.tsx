/**
 * Screenshot attachments on the trade review page. Images are previewed
 * from object URLs in this tab only; nothing is uploaded or stored.
 */
import { useState } from "react";
import { checkScreenshot, type SessionScreenshot } from "../trade-review/screenshots.js";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function TradeScreenshots({
  tradeId,
  screenshots,
  onChange,
}: {
  tradeId: string;
  screenshots: SessionScreenshot[];
  onChange: (next: SessionScreenshot[]) => void;
}) {
  const [errors, setErrors] = useState<string[]>([]);
  const inputId = `screenshots-${tradeId}`;

  function add(files: FileList | null) {
    if (files === null) return;
    const next = [...screenshots];
    const problems: string[] = [];
    for (const f of Array.from(files)) {
      const check = checkScreenshot({ name: f.name, type: f.type, size: f.size }, next.length);
      if (!check.ok) {
        problems.push(check.reason);
        continue;
      }
      next.push({ id: crypto.randomUUID(), name: f.name, type: f.type, size: f.size, url: URL.createObjectURL(f) });
    }
    setErrors(problems);
    if (next.length !== screenshots.length) onChange(next);
  }

  function remove(shot: SessionScreenshot) {
    URL.revokeObjectURL(shot.url);
    onChange(screenshots.filter((s) => s.id !== shot.id));
  }

  return (
    <section aria-labelledby="screenshots-heading" className="space-y-3">
      <h2 id="screenshots-heading" className="text-base font-semibold">
        Screenshots
      </h2>
      <p className="text-sm text-muted-foreground">
        Images stay in this browser tab only. They are not uploaded or stored, and they are gone when you reload the page.
        PNG, JPEG or WebP, up to 5 MB each, at most 8 per trade.
      </p>
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs text-muted-foreground">
          Add screenshots
        </label>
        <input
          id={inputId}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            add(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
          className={`block w-full max-w-full text-sm file:mr-3 file:cursor-pointer file:rounded file:border file:border-border file:bg-card file:px-2.5 file:py-1 file:text-xs file:text-foreground ${FOCUS}`}
        />
      </div>
      {errors.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-down">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}
      {screenshots.length === 0 ? (
        <p className="text-sm text-muted-foreground">No screenshots on this trade in this tab.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {screenshots.map((s) => (
            <li key={s.id} className="min-w-0 space-y-1 rounded border border-border p-2 text-xs">
              <img src={s.url} alt={`Screenshot ${s.name}`} className="h-24 w-full rounded object-cover" />
              <p className="truncate" title={s.name}>
                {s.name}
              </p>
              <button
                type="button"
                onClick={() => remove(s)}
                aria-label={`Remove screenshot ${s.name}`}
                className={`cursor-pointer rounded border border-border bg-card px-2 py-0.5 hover:border-primary ${FOCUS}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
