import { cn } from "@/lib/utils";

/** Pieces the cash-out sheet and the airtime step share (D12 light bento). */
export const BTN = "inline-flex w-full items-center justify-between gap-3 rounded-full bg-violet py-1.5 pr-1.5 pl-6 text-[15px] font-semibold text-white outline-none transition-opacity focus-visible:shadow-focus disabled:opacity-40";
export const CARD = "min-w-0 rounded-[20px] bg-surface p-4 shadow-card";
export const FIELD = "w-full rounded-[14px] bg-canvas px-3.5 py-3 text-[15px] text-ink outline-none focus-visible:shadow-focus";

export function Problem({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <p role="alert" className={cn("flex items-start gap-2 rounded-[14px] bg-surface p-3 text-sm shadow-card")}>
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
      <span className="flex-1">{text}</span>
      {retry && (
        <button type="button" onClick={retry} className="shrink-0 text-sm font-semibold text-violet">
          Try again
        </button>
      )}
    </p>
  );
}
