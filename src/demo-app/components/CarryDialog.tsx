/**
 * Prompt-carry dialog: shows the deterministic structuring prompt for a
 * journal note, takes the pasted reply and validates it in the browser.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ClipboardCopy, X } from "lucide-react";
import {
  buildStructuringPrompt,
  validateCarryPaste,
  type CarryContext,
  type PasteValidation,
} from "../carry/carry.js";
import type { StructuredEntry } from "../carry/contract.js";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-card";

export function CarryDialog({
  context,
  onClose,
  onApply,
}: {
  context: CarryContext | null;
  onClose: () => void;
  onApply?: (entry: StructuredEntry) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const promptId = useId();
  const pasteId = useId();
  const [paste, setPaste] = useState("");
  const [copyMsg, setCopyMsg] = useState("");
  const [result, setResult] = useState<PasteValidation | null>(null);
  const [applied, setApplied] = useState(false);
  const open = context !== null;

  const prompt = useMemo(() => (context ? buildStructuringPrompt(context) : ""), [context]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      setPaste("");
      setCopyMsg("");
      setResult(null);
      setApplied(false);
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
  }, [open]);

  function close() {
    dialogRef.current?.close();
  }

  function handleClosed() {
    onClose();
    returnFocusRef.current?.focus();
    returnFocusRef.current = null;
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyMsg("Prompt copied.");
    } catch {
      setCopyMsg("Copy failed. Select the prompt text and copy it by hand.");
    }
  }

  if (!open || !context) return null;

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClose={handleClosed}
      onClick={(e) => {
        if (e.target === dialogRef.current) close();
      }}
      className="fixed inset-0 m-auto max-h-[90vh] w-[min(760px,calc(100vw-1rem))] overflow-y-auto overflow-x-hidden rounded border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-border bg-surface-raised px-4 py-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-base font-semibold">
            Structure this note with your own assistant
          </h2>
          <p className="text-xs text-muted-foreground">
            The demo sends nothing anywhere. Copy the prompt, take it to an assistant you choose,
            and paste its reply back here to check it.
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close structuring dialog"
          className={`shrink-0 cursor-pointer rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground ${FOCUS}`}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="min-w-0 space-y-4 p-4">
        <div className="space-y-1.5">
          <label htmlFor={promptId} className="text-xs font-semibold">
            1. Prompt (read only)
          </label>
          <textarea
            id={promptId}
            data-autofocus
            readOnly
            value={prompt}
            rows={8}
            wrap="soft"
            className={`block w-full resize-y whitespace-pre-wrap break-words rounded border border-border bg-surface-raised p-2 font-mono text-[11px] leading-relaxed ${FOCUS}`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copy()}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-surface-raised px-2.5 py-1 text-xs font-medium hover:border-primary ${FOCUS}`}
            >
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy prompt
            </button>
            <span role="status" className="text-xs text-muted-foreground">
              {copyMsg}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={pasteId} className="text-xs font-semibold">
            2. Paste the assistant's reply
          </label>
          <textarea
            id={pasteId}
            value={paste}
            onChange={(e) => {
              setPaste(e.target.value);
              setResult(null);
              setApplied(false);
            }}
            rows={6}
            className={`block w-full resize-y break-words rounded border border-border bg-background p-2 font-mono text-[11px] ${FOCUS}`}
          />
          <button
            type="button"
            disabled={paste.trim() === ""}
            onClick={() => setResult(validateCarryPaste(paste.trim(), context))}
            className={`cursor-pointer rounded border border-primary bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
          >
            Validate reply
          </button>
        </div>

        <div aria-live="polite">
          {result && !result.ok ? (
            <div className="space-y-1 rounded border border-down/40 bg-down/5 p-3 text-xs">
              <p className="font-semibold text-down">Rejected. Nothing was saved or changed.</p>
              <ul className="list-disc space-y-0.5 pl-4 break-words text-foreground/90">
                {result.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result && result.ok ? (
            <div className="space-y-2 rounded border border-up/40 bg-up/5 p-3 text-xs">
              <p className="font-semibold text-up">Valid: the reply matches the contract.</p>
              <p className="break-words text-foreground/95">{result.entry.summary}</p>
              <div className="flex flex-wrap gap-1.5">
                {result.entry.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded border border-border bg-surface-raised px-1.5 py-0.5 font-mono text-[10px]"
                  >
                    {t}
                  </span>
                ))}
              </div>
              <p className="font-mono text-[11px] text-muted-foreground">
                conviction {result.entry.conviction ?? "not stated"} · confidence{" "}
                {result.entry.confidence}
              </p>
              {onApply ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={applied}
                    onClick={() => {
                      onApply(result.entry);
                      setApplied(true);
                    }}
                    className={`cursor-pointer rounded border border-border bg-surface-raised px-2.5 py-1 text-xs font-medium hover:border-primary disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
                  >
                    Add as session note
                  </button>
                  <span role="status" className="text-muted-foreground">
                    {applied ? "Added to the timeline." : ""}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
