/**
 * "Ask your data": fixed questions answered from the report's own
 * engine output. No model is involved and nothing is projected.
 */
import type { AskAnswer } from "../report/ask.js";
import type { ReceiptsSelection } from "../types.js";

export function AskPanel({
  answers,
  onInspectReceipts,
}: {
  answers: AskAnswer[];
  onInspectReceipts: (sel: ReceiptsSelection) => void;
}) {
  return (
    <section aria-labelledby="ask-heading" className="rounded border border-border bg-card p-4">
      <h2 id="ask-heading" className="mb-1 text-base font-semibold">
        Ask your data
      </h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Fixed questions answered straight from the numbers in this report. No model is involved
        and nothing is projected.
      </p>
      {answers.length === 0 ? (
        <p className="text-sm text-muted-foreground">Not enough data to answer yet.</p>
      ) : (
        <dl className="space-y-3 text-sm">
          {answers.map((a) => {
            const ids = a.tradeIds;
            return (
              <div key={a.id}>
                <dt className="font-medium">{a.question}</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span>{a.answer}</span>
                  <span className="font-mono text-xs tnum">N={a.n}</span>
                  {a.badge ? (
                    <span className="rounded bg-warning/15 px-1 py-0.5 font-mono text-[10px] text-warning">
                      {a.badge}
                    </span>
                  ) : null}
                  {ids ? (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectReceipts({ title: a.question, subtitle: a.answer, tradeIds: ids })
                      }
                      className="cursor-pointer rounded font-mono text-xs text-primary underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Receipts ({ids.length})
                    </button>
                  ) : null}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}
