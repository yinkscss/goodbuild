"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";

import { xIntent } from "@/components/daily/bonus-card";

export type GrowApp = { projectId: string; name: string; slug: string; url: string; friendPath: string };
export type GrowJson = { on: boolean; friends: number; nextTarget: number | null; waitingDays: number; waitingNaira: number; apps: GrowApp[] };

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const isGrowJson = (v: unknown): v is GrowJson =>
  !!v && typeof v === "object" && typeof (v as GrowJson).friends === "number" && Array.isArray((v as GrowJson).apps);
export const whatsappIntent = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/**
 * D259: "Grow your app", the builder's side of the Grow quest. Pick one of their live apps, share its friend link
 * (WhatsApp first), and watch verified friends add up. Grow days' G$ is paid once they reach the target. Hidden until
 * the owner turns Grow on, unless the builder already has friends.
 */
export function GrowCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const [data, setData] = React.useState<GrowJson | null>(null);
  const [picked, setPicked] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    fetch("/api/daily/grow", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => live && setData(isGrowJson(json) ? json : null))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [refreshKey, tick]);

  // Waiting days may be paid in the background just after the page loads: look once more a little later.
  const waiting = (data?.waitingDays ?? 0) > 0;
  React.useEffect(() => {
    if (!waiting || tick > 0) return;
    const timer = setTimeout(() => setTick(1), 15_000);
    return () => clearTimeout(timer);
  }, [waiting, tick]);

  if (!data || (!data.on && data.friends === 0)) return null;
  return <GrowCardView data={data} picked={picked} onPick={setPicked} copied={copied} onCopied={setCopied} />;
}

export function GrowCardView({ data, picked, onPick, copied, onCopied }: { data: GrowJson; picked: string | null; onPick: (id: string) => void; copied: boolean; onCopied: (v: boolean) => void }) {
  const app = data.apps.find((a) => a.projectId === picked) ?? data.apps[0] ?? null;
  const target = data.nextTarget ?? data.friends;
  const dots = Math.max(target, 3);
  const link = app && typeof window !== "undefined" ? `${window.location.origin}${app.friendPath}` : app?.friendPath ?? "";
  const message = app ? `I built ${app.name} on GoodBuild. Can you try it and count as one of my first real users? It takes two minutes: ${link}` : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      onCopied(true);
      setTimeout(() => onCopied(false), 2000);
    } catch {
      onCopied(false);
    }
  }

  return (
    <section aria-label="Grow your app" className="min-w-0 rounded-card bg-surface p-4 shadow-card sm:p-5">
      <h2 className="text-base font-semibold">Grow your app</h2>
      {data.waitingDays > 0 ? (
        <p className="mt-1 text-sm text-grey-600">
          {naira(data.waitingNaira)} of G$ is waiting for you. Each Grow day is paid as soon as you reach its number of verified friends.
        </p>
      ) : (
        <p className="mt-1 text-sm text-grey-600">On Grow days your G$ is paid once enough verified friends join your apps. Start sharing now.</p>
      )}

      <div className="mt-3 flex items-center gap-2" aria-label={`${data.friends} of ${target} friends`}>
        {Array.from({ length: dots }, (_, i) => (
          <span key={i} className={`grid size-8 place-items-center rounded-full text-xs font-semibold ${i < data.friends ? "bg-violet text-white" : "bg-tint text-violet"}`}>
            {i + 1}
          </span>
        ))}
      </div>
      <p className="mt-2 text-sm font-semibold">
        {data.nextTarget === null ? `${data.friends} verified friends. Every Grow target reached!` : `${data.friends} of ${data.nextTarget} friends joined`}
      </p>

      {data.apps.length === 0 ? (
        <p className="mt-3 rounded-block bg-tint p-3 text-sm">Publish an app first, then share it here.</p>
      ) : (
        <>
          <p className="mt-4 text-xs font-medium text-grey-600">Pick the app to share</p>
          <ul className="m-0 mt-2 grid list-none gap-2 p-0">
            {data.apps.slice(0, 6).map((a) => (
              <li key={a.projectId}>
                <button
                  type="button"
                  aria-pressed={a.projectId === app?.projectId}
                  onClick={() => onPick(a.projectId)}
                  className={`w-full rounded-block border-2 px-3 py-2.5 text-left text-sm font-medium outline-none focus-visible:shadow-focus ${a.projectId === app?.projectId ? "border-violet bg-tint" : "border-transparent bg-tint/60"}`}
                >
                  {a.name}
                </button>
              </li>
            ))}
          </ul>
          {app && (
            <div className="mt-3 grid gap-2">
              <a href={whatsappIntent(message)} target="_blank" rel="noreferrer" className="rounded-full bg-[#25D366] px-4 py-3 text-center text-sm font-semibold text-[#073b1c] outline-none focus-visible:shadow-focus">
                Share on WhatsApp
              </a>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void copy()} className="inline-flex items-center justify-center gap-2 rounded-full bg-tint px-4 py-2.5 text-sm font-medium text-violet outline-none focus-visible:shadow-focus">
                  {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  {copied ? "Copied" : "Copy link"}
                </button>
                <a href={xIntent(message)} target="_blank" rel="noreferrer" className="rounded-full bg-tint px-4 py-2.5 text-center text-sm font-medium text-violet outline-none focus-visible:shadow-focus">
                  Post on X
                </a>
              </div>
            </div>
          )}
          <ol className="mt-4 grid gap-1 pl-5 text-xs text-grey-600">
            <li>Send the link to friends who use GoodDollar, or who will verify.</li>
            <li>They open it, verify, support GoodBuild and tap once.</li>
            <li>Each verified person counts once. Your own wallets don&apos;t count.</li>
          </ol>
        </>
      )}
    </section>
  );
}
