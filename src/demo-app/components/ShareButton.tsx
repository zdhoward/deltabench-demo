/**
 * Share button plus dialog: previews a share card on a canvas, with an
 * opt-in dollar toggle, PNG download and image copy where supported.
 * Everything stays in the browser.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type React from "react";
import { Share2, X } from "lucide-react";
import { cardFileName, type CardOptions, type ShareCard } from "../share/card-model.js";
import { canCopyImage, copyCard, downloadCard, drawCard } from "../share/card-canvas.js";

const BTN =
  "cursor-pointer rounded border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent";

export function ShareButton(props: { label: string; text?: string; build: (opts: CardOptions) => ShareCard }): React.ReactElement {
  const { label, build } = props;
  const text = props.text ?? "Share";
  const [open, setOpen] = useState(false);
  const [showDollars, setShowDollars] = useState(false);
  const [status, setStatus] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const titleId = useId();
  const toggleId = useId();
  const card = useMemo(() => (open ? build({ showDollars }) : null), [open, build, showDollars]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || dialog === null) return;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);

  useEffect(() => {
    if (card !== null && canvasRef.current !== null) drawCard(canvasRef.current, card);
  }, [card]);

  function close() {
    dialogRef.current?.close();
    setOpen(false);
    setStatus("");
    triggerRef.current?.focus();
  }

  async function onDownload() {
    if (card === null || canvasRef.current === null) return;
    const ok = await downloadCard(canvasRef.current, cardFileName(card));
    setStatus(ok ? "PNG downloaded." : "Could not create the image.");
  }

  async function onCopy() {
    if (canvasRef.current === null) return;
    const ok = await copyCard(canvasRef.current);
    setStatus(ok ? "Image copied to the clipboard." : "Copy failed; download the PNG instead.");
  }

  const altText =
    card === null
      ? ""
      : [card.title, card.subtitle, ...card.stats.map((s) => `${s.label}: ${s.value}`), card.sampleLine, card.footer].join(
          ". ",
        );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Share ${label}`}
        onClick={() => setOpen(true)}
        className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
        {text}
      </button>
      {open && (
        <dialog
          ref={dialogRef}
          aria-modal="true"
          aria-labelledby={titleId}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) close();
          }}
          className="fixed inset-0 m-auto max-h-[90vh] w-[min(640px,calc(100vw-2rem))] overflow-y-auto overflow-x-hidden rounded border border-border bg-card p-0 text-foreground shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-raised px-4 py-3">
            <h2 id={titleId} className="min-w-0 truncate text-base font-semibold">
              Share {label}
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close share dialog"
              className="cursor-pointer rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-3 p-4">
            <canvas ref={canvasRef} role="img" aria-label={altText} className="h-auto w-full rounded border border-border" />
            <div className="flex items-center gap-2 text-sm">
              <input
                id={toggleId}
                type="checkbox"
                data-autofocus
                checked={showDollars}
                onChange={(e) => setShowDollars(e.target.checked)}
              />
              <label htmlFor={toggleId}>Show dollar amounts</label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BTN} onClick={() => void onDownload()}>
                Download PNG
              </button>
              {canCopyImage() && (
                <button type="button" className={BTN} onClick={() => void onCopy()}>
                  Copy image
                </button>
              )}
              <button type="button" className={BTN} onClick={close}>
                Close
              </button>
            </div>
            <p role="status" className="min-h-[1rem] text-xs text-muted-foreground">
              {status}
            </p>
          </div>
        </dialog>
      )}
    </>
  );
}
