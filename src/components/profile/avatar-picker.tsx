"use client";

import { Check } from "lucide-react";

import { AVATAR_IDS, avatarSrc } from "@/lib/profile";
import { cn } from "@/lib/utils";

/** The 8 illustrated pictures (D204). The current one is ringed in pink with a tick; arrow keys move between them. */
export function AvatarPicker({ value, onChange, className }: { value: string; onChange: (id: string) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Choose your picture" className={cn("grid grid-cols-4 gap-2.5", className)}>
      {AVATAR_IDS.map((id, i) => {
        const on = id === value;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`Picture ${i + 1}`}
            onClick={() => onChange(id)}
            className={cn(
              "relative aspect-square min-w-0 rounded-full outline-none focus-visible:shadow-focus",
              on ? "shadow-[0_0_0_3px_#fff,0_0_0_5px_#FF85D9]" : "opacity-90 hover:opacity-100",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- small static files */}
            <img src={avatarSrc(id)} alt="" width={80} height={80} className="size-full rounded-full bg-violet-mist object-cover" />
            {on && (
              <span className="absolute -right-0.5 -bottom-0.5 grid size-5 place-items-center rounded-full bg-violet text-white ring-2 ring-canvas">
                <Check className="size-3" aria-hidden />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
