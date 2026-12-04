"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";

type Slot = { key: string; label: string; default: string };

export const isColourSlot = (s: Slot) => s.key === "accent" || /colou?r/i.test(s.label);

function hexToHsl(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Five swatches: the product's own colour first, then four more at the same lightness and strength around the colour
 * wheel, so each keeps the contrast the product was designed for.
 */
export function swatchesFor(base: string): string[] {
  const hsl = hexToHsl(base);
  if (!hsl) return [base];
  const [h, s, l] = hsl;
  const sat = Math.max(s, 0.35);
  return [base.toLowerCase(), ...[72, 144, 216, 288].map((d) => hslToHex((h + d) % 360, sat, l))];
}

/** One editable part of the sentence: highlighted, tappable, edited in place (the mock's `.slot`). */
function Part({ slot, value, onChange }: { slot: Slot; value: string; onChange: (v: string) => void }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    // Set the text only when it differs, so typing keeps the caret where it is.
    if (ref.current && ref.current.textContent !== value) ref.current.textContent = value;
  }, [value]);
  return (
    <span
      ref={ref}
      id={`slot-${slot.key}`}
      role="textbox"
      aria-label={slot.label}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(e) => onChange((e.currentTarget.textContent ?? "").slice(0, 200))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        if (!(e.currentTarget.textContent ?? "").trim()) onChange(slot.default);
      }}
      className="cursor-text rounded-[10px] bg-violet-soft px-2 py-0.5 text-violet shadow-[inset_0_-2px_0_var(--color-violet-mist)] outline-none [box-decoration-break:clone] hover:bg-violet-mist focus-visible:shadow-focus"
    />
  );
}

/**
 * "Make it yours" (D197, the mock): one sentence per product, each changeable part a highlighted span the person taps
 * and edits in place. The colour is a swatch chip in the sentence and a row of five swatches plus "More" below it.
 */
export function MakeItYours({ sentence, slots, values, onChange }: { sentence: string; slots: Slot[]; values: Record<string, string>; onChange: (key: string, value: string) => void }) {
  const colour = slots.find(isColourSlot);
  const swatches = React.useMemo(() => (colour ? swatchesFor(colour.default) : []), [colour]);
  const pieces = sentence.split(/(\{\w+\})/g).filter(Boolean);
  const current = colour ? values[colour.key] ?? colour.default : "";
  const custom = colour && !swatches.includes(current.toLowerCase());

  return (
    <div>
      <p className="mt-2 text-[19px] leading-[1.75] font-medium tracking-[-0.01em] text-ink">
        {pieces.map((piece, i) => {
          const key = /^\{(\w+)\}$/.exec(piece)?.[1];
          const slot = key ? slots.find((s) => s.key === key) : undefined;
          if (!slot) return <React.Fragment key={i}>{piece}</React.Fragment>;
          if (isColourSlot(slot))
            return (
              <a key={i} href="#colour" className="inline-flex items-center gap-1.5 rounded-[10px] bg-violet-soft px-2 py-0.5 align-baseline text-violet shadow-[inset_0_-2px_0_var(--color-violet-mist)] outline-none focus-visible:shadow-focus">
                <span className="inline-block size-3.5 rounded-[5px] ring-1 ring-ink/10" style={{ background: current }} aria-hidden />
                this colour
              </a>
            );
          return <Part key={i} slot={slot} value={values[slot.key] ?? slot.default} onChange={(v) => onChange(slot.key, v)} />;
        })}
      </p>
      {colour && (
        <div id="colour" role="radiogroup" aria-label={colour.label} className="mt-3 flex flex-wrap items-center gap-2">
          {swatches.map((hex, i) => (
            <button
              key={hex}
              type="button"
              role="radio"
              aria-checked={current.toLowerCase() === hex}
              aria-label={i === 0 ? `${colour.label}: the original` : `${colour.label}: ${hex}`}
              onClick={() => onChange(colour.key, hex)}
              className={cn("size-9 rounded-[12px] ring-1 ring-ink/10 outline-none focus-visible:shadow-focus", current.toLowerCase() === hex && "ring-2 ring-ink ring-offset-2 ring-offset-surface")}
              style={{ background: hex }}
            />
          ))}
          <label
            className={cn(
              "relative inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-tint px-3 text-[13px] font-medium text-violet focus-within:shadow-focus",
              custom && "ring-2 ring-ink ring-offset-2 ring-offset-surface",
            )}
          >
            {custom ? <span className="size-3.5 rounded-[5px]" style={{ background: current }} aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
            More
            <input id={`slot-${colour.key}-more`} type="color" value={/^#[0-9a-f]{6}$/i.test(current) ? current : swatches[0]} onChange={(e) => onChange(colour.key, e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${colour.label}: pick any colour`} />
          </label>
        </div>
      )}
    </div>
  );
}
