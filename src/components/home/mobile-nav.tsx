"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import {
  ArrowLeftRight,
  Banknote,
  Boxes,
  Check,
  ChevronRight,
  Coins,
  Flame,
  Copy,
  ExternalLink,
  House,
  LayoutGrid,
  LogOut,
  Pencil,
  Settings,
  Trophy,
  UserPlus,
  X,
} from "lucide-react";

import { DEFAULT_EXPECTED_CHAIN_ID } from "@/components/auth/wallet-button";
import { useSendGate } from "@/components/auth/send-gate";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { useAuth, useWallet } from "@/lib/auth/context";
import { emailWalletLabel } from "@/lib/auth/partners";
import type { SessionUser } from "@/lib/auth/types";
import { AvatarPicker } from "@/components/profile/avatar-picker";
import { NameField } from "@/components/profile/profile-editor";
import { SavedToast, useProfileSave } from "@/components/profile/use-profile-save";
import { avatarIdOf, avatarOf, nameProblem, tidyName } from "@/lib/profile";
import { formatCreditsShort } from "@/lib/credits-math";
import { chainName, explorerAddressUrl, shortAddress } from "@/lib/format";
import { NETWORKS } from "@/config/networks";
import { cn } from "@/lib/utils";
import { CASH_OUT_HREF, openCashOut, type NavKey } from "./nav";

type Place = { key: NavKey; label: string; href: string; icon: React.ComponentType<{ className?: string }> };

/** The phone menu (D195): the places people come back for first, then the rest of the sidebar. */
const FIRST: Place[] = [
  { key: "home", label: "Home", href: "/home", icon: House },
  { key: "hackathon", label: "Hackathon", href: "/home/hackathon", icon: Trophy },
  { key: "referrals", label: "Referrals", href: "/home/referrals", icon: UserPlus },
];
const REST: Place[] = [
  { key: "templates", label: "Templates", href: "/templates", icon: LayoutGrid },
  { key: "deployments", label: "Deployments", href: "/deployments", icon: Boxes },
  { key: "credits", label: "Credits", href: "/credits", icon: Coins },
  { key: "settings", label: "Settings", href: "/settings", icon: Settings },
];

function Avatar({ user, className }: { user: { avatar?: string | null; wallet?: string | null } | null | undefined; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static files; next/image adds nothing here
    <img src={avatarOf(user)} alt="" width={80} height={80} className={cn("rounded-full bg-violet-mist object-cover", className)} />
  );
}

/**
 * Signed-in top bar on a phone (D195): menu on the left, logo in the middle, your picture on the right.
 * The menu opens a side drawer; the picture opens a sheet with the wallet, credits and sign out.
 */
export function MobileTopBar({ active, balanceMicro = null, daily = null }: { active?: NavKey; balanceMicro?: number | null; daily?: { streak: number } | null }) {
  const auth = useAuth();
  const { openConnect } = useSendGate();
  const { isWrongNetwork } = useWallet();
  const [menu, setMenu] = React.useState(false);
  const [profile, setProfile] = React.useState(false);
  const address = auth.user?.wallet ?? null;
  const wrong = isWrongNetwork(DEFAULT_EXPECTED_CHAIN_ID);

  return (
    <div className="grid grid-cols-[48px_1fr_auto] items-center lg:hidden">
      <button
        type="button"
        onClick={() => setMenu(true)}
        aria-label="Open menu"
        className="grid size-11 place-items-center rounded-full outline-none hover:bg-tint focus-visible:shadow-focus"
      >
        <span className="grid gap-[5px]" aria-hidden>
          <span className="block h-0.5 w-5 rounded bg-ink" />
          <span className="block h-0.5 w-3.5 rounded bg-ink" />
          <span className="block h-0.5 w-5 rounded bg-ink" />
        </span>
      </button>
      <div className="justify-self-center">
        <Logo href="/home" />
      </div>
      <div className="justify-self-end">
        {!auth.ready ? (
          <span className="block size-10 rounded-full bg-surface shadow-card" aria-hidden />
        ) : auth.user ? (
          <button
            type="button"
            onClick={() => setProfile(true)}
            aria-label={`Your profile and wallet ${address ?? ""}`.trim()}
            className="relative grid size-11 place-items-center rounded-full outline-none focus-visible:shadow-focus"
          >
            {daily ? <StreakRing streak={daily.streak} /> : <span className="absolute inset-0 rounded-full ring-2 ring-violet-mist" aria-hidden />}
            <Avatar user={auth.user} className="size-9" />
            {wrong && <span className="absolute right-0 bottom-0 size-3 rounded-full bg-warning ring-2 ring-canvas" aria-label="Wrong network" />}
            {!wrong && daily && daily.streak > 0 && <span className="absolute -right-1 -bottom-0.5 grid h-[18px] min-w-5 place-items-center rounded-full bg-ink px-1 text-[10px] font-bold text-canvas ring-2 ring-canvas">{daily.streak}</span>}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openConnect("connect")}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-medium text-canvas outline-none focus-visible:shadow-focus"
          >
            <span className="size-1.5 rounded-full bg-pink" aria-hidden />
            Connect
          </button>
        )}
      </div>

      <MenuDrawer
        open={menu}
        onOpenChange={setMenu}
        active={active}
        balanceMicro={balanceMicro}
        daily={daily}
        address={address}
        user={auth.user}
        onProfile={() => {
          setMenu(false);
          setProfile(true);
        }}
      />
      {auth.user && <ProfileSheet open={profile} onOpenChange={setProfile} balanceMicro={balanceMicro} />}
    </div>
  );
}

const OVERLAY = "fixed inset-0 z-50 bg-violet-ink/30 backdrop-blur-[2px] data-[state=open]:animate-[gb-fade_.2s_ease-out]";

function MenuDrawer({
  open,
  onOpenChange,
  active,
  balanceMicro,
  daily,
  address,
  user,
  onProfile,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  active?: NavKey;
  balanceMicro: number | null;
  daily: { streak: number } | null;
  address: string | null;
  user: SessionUser | null;
  onProfile: () => void;
}) {
  const row = (p: Place) => {
    const current = p.key === active;
    const Icon = p.icon;
    return (
      <Link
        key={p.key}
        href={p.href}
        onClick={() => onOpenChange(false)}
        aria-current={current ? "page" : undefined}
        className={cn(
          "flex items-center gap-3 rounded-[14px] px-3 py-3 text-[15px] font-medium outline-none focus-visible:shadow-focus",
          current ? "bg-surface shadow-card" : "hover:bg-tint",
        )}
      >
        <Icon className="size-5 shrink-0 text-violet" />
        {p.label}
        {p.key === "daily" && daily && daily.streak > 0 && <span className="ml-auto rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-canvas">{daily.streak}</span>}
        {p.key === "credits" && balanceMicro !== null && (
          <span className="ml-auto text-xs font-medium text-grey-600">{formatCreditsShort(Math.max(0, balanceMicro))}</span>
        )}
      </Link>
    );
  };
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={OVERLAY} />
        <D.Content
          className="fixed inset-y-0 left-0 z-50 flex w-[86%] max-w-[340px] flex-col rounded-r-[28px] bg-canvas px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-left_.25s_cubic-bezier(.2,.8,.2,1)]"
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between px-1 pt-2">
            <D.Title asChild>
              <div>
                <Logo href="/home" />
              </div>
            </D.Title>
            <D.Close className="grid size-10 place-items-center rounded-full outline-none hover:bg-tint focus-visible:shadow-focus" aria-label="Close menu">
              <X className="size-5" />
            </D.Close>
          </div>
          <Button variant="primary" className="mt-5 w-full" asChild>
            <Link href="/home" onClick={() => onOpenChange(false)}>
              + New build
            </Link>
          </Button>
          <nav aria-label="Menu" className="mt-4 grid gap-0.5 overflow-y-auto">
            {(daily ? [FIRST[0], { key: "daily" as const, label: "28-day build", href: "/home/daily", icon: Flame }, ...FIRST.slice(1)] : FIRST).map(row)}
            {daily && (
              <Link
                href={CASH_OUT_HREF}
                onClick={() => {
                  onOpenChange(false);
                  openCashOut();
                }}
                className="flex items-center gap-3 rounded-[14px] px-3 py-3 text-[15px] font-medium outline-none hover:bg-tint focus-visible:shadow-focus">
                <Banknote className="size-5 shrink-0 text-violet" />
                Cash out
              </Link>
            )}
            <div className="mx-3 my-2 h-px bg-hairline" />
            {REST.map(row)}
          </nav>
          {address && (
            <button
              type="button"
              onClick={onProfile}
              className="mt-auto flex items-center gap-3 rounded-[20px] bg-surface p-3 text-left shadow-card outline-none focus-visible:shadow-focus"
            >
              <Avatar user={user} className="size-9" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{user?.displayName ?? "Your wallet"}</span>
                <span className="block font-mono text-[11px] text-grey-600">{shortAddress(address)}</span>
              </span>
              <ChevronRight className="ml-auto size-4 text-grey-400" />
            </button>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** `initial` only opens it already editing, for the dev preview. */
export function ProfileSheet({ open, onOpenChange, balanceMicro, initial }: { open: boolean; onOpenChange: (v: boolean) => void; balanceMicro: number | null; initial?: "name" | "picture" }) {
  const auth = useAuth();
  const router = useRouter();
  const { wallet, isWrongNetwork, switchChain } = useWallet();
  const [copied, setCopied] = React.useState(false);
  const { save, saving, saved, error, clearError } = useProfileSave();
  const [editing, setEditing] = React.useState(initial === "name");
  const [draft, setDraft] = React.useState(initial === "name" ? (auth.user?.displayName ?? "") : "");
  const [shownProblem, setShownProblem] = React.useState<string | null>(null);
  const [picking, setPicking] = React.useState(initial === "picture");
  const [pick, setPick] = React.useState(initial === "picture" ? avatarIdOf(auth.user) : "");
  const change = (v: boolean) => {
    if (!v) {
      setEditing(false);
      setPicking(false);
      setShownProblem(null);
      clearError();
    }
    onOpenChange(v);
  };
  if (!auth.user) return null;
  const address = auth.user.wallet;
  const startEdit = () => {
    clearError();
    setShownProblem(null);
    setDraft(auth.user?.displayName ?? "");
    setEditing(true);
  };
  const saveName = async () => {
    const problem = nameProblem(draft);
    setShownProblem(problem);
    if (problem) return;
    if (await save({ displayName: tidyName(draft) })) setEditing(false);
  };
  const startPick = () => {
    clearError();
    setPick(avatarIdOf(auth.user));
    setPicking(true);
  };
  const chainId = wallet?.chainId ?? DEFAULT_EXPECTED_CHAIN_ID;
  const explorer = explorerAddressUrl(chainId, address);
  const wrong = isWrongNetwork(DEFAULT_EXPECTED_CHAIN_ID);
  const kind = auth.user.walletKind === "embedded" ? emailWalletLabel(auth.user.magicApp) : "Wallet";
  const title = auth.user.displayName ?? kind;

  return (
    <D.Root open={open} onOpenChange={change}>
      <D.Portal>
        <D.Overlay className={OVERLAY} />
        <D.Content
          className="fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-x-hidden overflow-y-auto rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-up_.26s_cubic-bezier(.2,.8,.2,1)]"
          aria-describedby={undefined}
        >
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50" aria-hidden />
          {picking ? (
            <div>
              <D.Title className="text-center text-[17px] font-semibold">Choose your picture</D.Title>
              <Avatar user={{ avatar: pick, wallet: address }} className="mx-auto mt-4 size-[88px] shadow-[0_0_0_4px_#fff,0_0_0_6px_#FF85D9]" />
              <AvatarPicker value={pick} onChange={setPick} className="mt-5" />
              {error && (
                <p role="alert" className="mt-3 text-center text-[13px] text-danger">
                  {error}
                </p>
              )}
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setPicking(false)}>
                  Cancel
                </Button>
                <Button variant="primary" disabled={saving} onClick={async () => (await save({ avatar: pick })) && setPicking(false)}>
                  Save
                </Button>
              </div>
            </div>
          ) : (
          <>
          <div className="flex flex-col items-center gap-1.5 text-center">
            <button type="button" onClick={startPick} aria-label="Change your picture" className="relative rounded-full outline-none focus-visible:shadow-focus">
              <Avatar user={auth.user} className="size-[88px] shadow-[0_0_0_4px_#fff,0_0_0_6px_#FF85D9]" />
              <span className="absolute right-0 bottom-0 grid size-7 place-items-center rounded-full bg-violet text-white ring-2 ring-canvas" aria-hidden>
                <Pencil className="size-3.5" />
              </span>
            </button>
            {editing ? (
              <div className="mt-2 w-full">
                <D.Title className="sr-only">Your profile</D.Title>
                <NameField value={draft} onChange={setDraft} onSubmit={() => void saveName()} problem={shownProblem ?? error} autoFocus label="Your name" />
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button variant="primary" size="sm" disabled={saving} onClick={() => void saveName()}>
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex max-w-full items-center justify-center gap-1.5">
                <D.Title className="min-w-0 truncate text-[17px] font-semibold">{title}</D.Title>
                <button type="button" onClick={startEdit} aria-label="Edit your name" className="grid size-7 shrink-0 place-items-center rounded-full bg-tint text-violet outline-none focus-visible:shadow-focus">
                  <Pencil className="size-3.5" />
                </button>
              </div>
            )}
            <span className="inline-flex items-center gap-1.5 text-xs text-grey-600">
              <span className={cn("size-2 rounded-full", wrong ? "bg-warning" : "bg-success")} aria-hidden />
              {chainName(chainId)}
            </span>
            <div className="mt-1.5 flex items-center gap-2 rounded-full bg-surface py-1.5 pr-1.5 pl-3.5 shadow-card">
              <code className="font-mono text-xs">{shortAddress(address, 6, 4)}</code>
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(address)
                    .then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    })
                    .catch(() => {})
                }
                className="inline-flex items-center gap-1 rounded-full bg-tint px-3 py-1.5 text-xs font-semibold text-violet outline-none focus-visible:shadow-focus"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          {wrong && (
            <button
              type="button"
              onClick={() => void switchChain(DEFAULT_EXPECTED_CHAIN_ID)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-warning/10 py-3 text-sm font-semibold text-warning outline-none focus-visible:shadow-focus"
            >
              <ArrowLeftRight className="size-4" /> Switch to {NETWORKS.celo.label}
            </button>
          )}

          <div className="mt-4 overflow-hidden rounded-[20px] bg-surface shadow-card">
            <SheetLink href="/credits" onClick={() => change(false)} label="Credits and top-up" meta={balanceMicro === null ? undefined : formatCreditsShort(Math.max(0, balanceMicro))} />
            <SheetLink href="/home/referrals" onClick={() => change(false)} label="Referrals" />
            <SheetLink href="/home/hackathon" onClick={() => change(false)} label="Hackathon" />
            {explorer && (
              <a href={explorer} target="_blank" rel="noreferrer" className="flex items-center justify-between border-t border-hairline px-4 py-3.5 text-sm font-medium">
                View on explorer <ExternalLink className="size-4 text-grey-400" />
              </a>
            )}
          </div>
          <div className="mt-3 overflow-hidden rounded-[20px] bg-surface shadow-card">
            {auth.exportKey && (
              <button type="button" onClick={() => void auth.exportKey?.()} className="flex w-full px-4 py-3.5 text-left text-sm font-medium">
                Export private key
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                await auth.signOut();
                change(false);
                router.push("/");
                router.refresh();
              }}
              className={cn("flex w-full items-center gap-2 px-4 py-3.5 text-left text-sm font-medium text-danger", auth.exportKey && "border-t border-hairline")}
            >
              <LogOut className="size-4" /> Sign out
            </button>
          </div>
          </>
          )}
        </D.Content>
      </D.Portal>
      <SavedToast show={saved} />
    </D.Root>
  );
}

function SheetLink({ href, label, meta, onClick }: { href: string; label: string; meta?: string; onClick: () => void }) {
  return (
    <Link href={href} onClick={onClick} className="flex items-center justify-between border-hairline px-4 py-3.5 text-sm font-medium [&+&]:border-t">
      {label}
      <span className="flex items-center gap-1.5 text-xs text-grey-600">
        {meta}
        <ChevronRight className="size-4 text-grey-400" />
      </span>
    </Link>
  );
}

/** The picture's ring fills as the 28 days go (D197). */
function StreakRing({ streak }: { streak: number }) {
  const c = 2 * Math.PI * 20;
  return (
    <svg className="absolute inset-0 size-11 -rotate-90" viewBox="0 0 44 44" aria-hidden>
      <circle cx="22" cy="22" r="20" fill="none" strokeWidth="2.5" className="stroke-violet-mist" />
      <circle cx="22" cy="22" r="20" fill="none" strokeWidth="2.5" strokeLinecap="round" className="stroke-violet" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(28, streak) / 28)} />
    </svg>
  );
}
