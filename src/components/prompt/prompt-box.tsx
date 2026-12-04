"use client";

import * as React from "react";
import Image from "next/image";
import { ChevronDown, ImagePlus, LayoutTemplate, Plus, Sparkles, X } from "lucide-react";
import { Dialog as D } from "radix-ui";

import { ActionButton, Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NetworkToggle } from "@/components/prompt/network-toggle";
import { DEFAULT_NETWORK, type NetworkId } from "@/config/networks";
import { PAGE_TEMPLATES, getPageTemplate } from "@/config/page-template-data";
import { TEMPLATE_CATEGORIES, thumbnailFor } from "@/config/page-templates";
import { TEMPLATE_EXAMPLE } from "@/config/page-templates";
import { TemplateSlides } from "@/components/landing/template-slides";
import { getTemplate, type StarterTemplate } from "@/config/templates";
import {
  PROMPT_MAX_LENGTH,
  PROMPT_MIN_ROWS,
  canSubmitPrompt,
  isSubmitShortcut,
  normalisePrompt,
  rowsForContent,
} from "@/lib/prompt";
import { cn } from "@/lib/utils";

export interface PromptSubmission {
  prompt: string;
  templateId: string | null;
  network: NetworkId;
  attachment: File | null;
}

export interface PromptBoxHandle {
  /** Fill the prompt from a template (used by empty-state chips) and focus it. */
  fill: (template: StarterTemplate) => void;
  focus: () => void;
}

export interface PromptBoxProps {
  ref?: React.Ref<PromptBoxHandle>;
  /** "inside" (landing) or "below" the card (home, mockup b). */
  chipsPlacement?: "inside" | "below";
  /** Replaces the credits hint, e.g. "Free to start". */
  hint?: React.ReactNode;
  /** Example chips shown under the textarea. */
  chips?: StarterTemplate[];
  /** Tested game starters, supplied by the server without their source files. */
  gameTemplates?: StarterTemplate[];
  /** Right-hand hint, e.g. "120 G$". */
  creditsLabel?: string;
  /** Called with a normalised prompt. Return a promise to show a pending state. */
  onSubmit: (submission: PromptSubmission) => void | Promise<void>;
  /** Wired in M4 (agent). Without it the Enhance button is disabled. */
  onEnhance?: (prompt: string) => Promise<string>;
  mainnetEnabled?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  initialValue?: string;
  submitLabel?: string;
  className?: string;
  /** Line under the toolbar (e.g. "Prompt saved, sign in to send"). */
  status?: React.ReactNode;
}

const LINE_HEIGHT_PX = 28; // 18px text, leading-7
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

/**
 * The hero prompt box (DESIGN_SYSTEM §3): auto-growing 18px textarea (2 to 8 rows),
 * attach, template picker, network toggle, Enhance, example chips, credits hint and
 * the violet Build it button. Enter submits; Shift+Enter adds a line.
 */
export function PromptBox({
  ref,
  chipsPlacement = "inside",
  hint,
  chips = [],
  gameTemplates = [],
  creditsLabel,
  onSubmit,
  onEnhance,
  mainnetEnabled = false,
  disabled = false,
  disabledReason,
  initialValue = "",
  submitLabel = "Build it",
  className,
  status,
}: PromptBoxProps) {
  const id = React.useId();
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const [value, setValue] = React.useState(initialValue);
  const [rows, setRows] = React.useState(PROMPT_MIN_ROWS);
  const [templateId, setTemplateId] = React.useState<string | null>(null);
  const [picked, setNetwork] = React.useState<NetworkId>(DEFAULT_NETWORK);
  // Mainnet is the default, but a wallet it is not open to builds on Sepolia.
  const network: NetworkId = picked === "celo" && !mainnetEnabled ? "celo-sepolia" : picked;
  const [attachment, setAttachment] = React.useState<File | null>(null);
  const [attachError, setAttachError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [enhancing, setEnhancing] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);

  const sendable = canSubmitPrompt(value, disabled || pending);

  // Auto-grow: measure with rows reset to the minimum, then pick 2..8.
  React.useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.rows = PROMPT_MIN_ROWS;
    const next = rowsForContent(el.scrollHeight, LINE_HEIGHT_PX);
    el.rows = next; // keep the DOM in sync even when state doesn't change
    setRows(next);
  }, [value]);

  async function submit() {
    if (!canSubmitPrompt(value, disabled || pending)) return;
    setPending(true);
    try {
      await onSubmit({ prompt: normalisePrompt(value), templateId, network, attachment });
    } finally {
      setPending(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (isSubmitShortcut({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing })) {
      e.preventDefault();
      void submit();
    }
  }

  function fillFromTemplate(t: StarterTemplate) {
    setTemplateId(t.id);
    // A gallery template is attached, not typed in: its brief stays behind the scenes and the person
    // writes their own request. A dApp starter fills a ready-made prompt they can edit.
    if (getPageTemplate(t.id)) setValue((v) => (v.trim() ? v : ""));
    else setValue(t.examplePrompt);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setAttachError("Attach an image or a sketch (PNG, JPG, WebP).");
    if (file.size > MAX_ATTACHMENT_BYTES) return setAttachError("That image is over 5 MB.");
    setAttachError(null);
    setAttachment(file);
  }

  async function enhance() {
    if (!onEnhance || !value.trim()) return;
    setEnhancing(true);
    try {
      setValue(await onEnhance(value));
    } finally {
      setEnhancing(false);
    }
  }

  React.useImperativeHandle(ref, () => ({ fill: fillFromTemplate, focus: () => textareaRef.current?.focus() }));

  const selectedTemplate = templateId ? getTemplate(templateId) ?? gameTemplates.find((t) => t.id === templateId) : undefined;
  const pageTemplate = getPageTemplate(templateId);
  const selectedGame = gameTemplates.find((t) => t.id === templateId);
  const placeholder = pageTemplate
    ? `Say what you want to build with this template, ${TEMPLATE_EXAMPLE[pageTemplate.category]}`
    : selectedGame
      ? "Describe how you want to customize this game…"
      : "Describe the dApp you want to build…";
  const [previewing, setPreviewing] = React.useState(false);
  const empty = value.length === 0;

  function chipRow(spacing: string) {
    if (chips.length === 0) return null;
    return (
      <div className={cn("flex flex-wrap gap-2", spacing)} role="group" aria-label="Example prompts">
        {chips.map((chip) => (
          <Button
            key={chip.id}
            type="button"
            size="chip"
            variant={templateId === chip.id && value === chip.examplePrompt ? "chipSelected" : "chip"}
            onClick={() => fillFromTemplate(chip)}
          >
            {chip.label}
          </Button>
        ))}
      </div>
    );
  }

  const card = (
    <form
      className={cn("min-w-0 rounded-card bg-surface p-4 shadow-card sm:p-5 md:p-6", chipsPlacement === "inside" && className)}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {pageTemplate && (
        <div
          className="relative mb-4 flex flex-col gap-3 rounded-block bg-canvas p-2 sm:flex-row sm:items-center sm:gap-4 sm:pr-3"
          onPointerEnter={() => setPreviewing(true)}
          onPointerLeave={() => setPreviewing(false)}
        >
          <TemplateSlides template={pageTemplate} playing={previewing} sizes="(min-width: 640px) 160px, 100vw" className="w-full shrink-0 sm:w-40" />
          <div className="min-w-0 flex-1 px-1 pb-1 sm:px-0 sm:pb-0">
            <p className="eyebrow">Template</p>
            <p className="truncate text-base font-semibold">{pageTemplate.label}</p>
            <p className="text-xs text-grey-600">The design is attached. Write what you want and change anything you like, nothing is sent until you press {submitLabel}.</p>
          </div>
          <button
            type="button"
            onClick={() => setTemplateId(null)}
            className="absolute top-3 right-3 grid size-9 shrink-0 place-items-center rounded-full bg-surface/90 text-grey-600 shadow-card hover:bg-tint hover:text-violet sm:static sm:size-7 sm:bg-transparent sm:shadow-none"
            aria-label={`Remove the ${pageTemplate.label} template`}
          >
            <X className="size-4" />
          </button>
        </div>
      )}
      <label htmlFor={`${id}-prompt`} className="sr-only">
        {pageTemplate ? `Describe what you want to build with the ${pageTemplate.label} template` : "Describe the dApp you want to build"}
      </label>
      <div className="relative">
        {empty && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 flex items-center text-[18px] leading-7 text-grey-400"
          >
            <span className="mr-1 inline-block h-5 w-[2px] rounded-full bg-violet animate-caret motion-reduce:animate-none" />
            {placeholder}
          </span>
        )}
        <textarea
          ref={textareaRef}
          id={`${id}-prompt`}
          rows={rows}
          value={value}
          maxLength={PROMPT_MAX_LENGTH}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-hint`}
          className="block w-full resize-none bg-transparent text-[18px] leading-7 text-ink outline-none placeholder:text-transparent focus-visible:shadow-none"
        />
      </div>

      {(attachment || attachError) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {attachment && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-canvas py-1 pr-1 pl-3 text-grey-600">
              <ImagePlus className="size-3.5" aria-hidden />
              <span className="max-w-[14rem] truncate">{attachment.name}</span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                className="grid size-5 place-items-center rounded-full hover:bg-tint hover:text-violet"
                aria-label={`Remove ${attachment.name}`}
              >
                <X className="size-3" />
              </button>
            </span>
          )}
          {attachError && <span className="text-danger">{attachError}</span>}
        </div>
      )}

      {chipsPlacement === "inside" && chipRow("mt-3")}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickFile} tabIndex={-1} />
          {/* D195: on a phone, attach, enhance and the network sit behind one + so the box stays calm. */}
          <D.Root open={moreOpen} onOpenChange={setMoreOpen}>
            <D.Trigger asChild>
              <Button type="button" variant="quiet" size="icon" aria-label="More: attach, enhance, network" className="sm:hidden">
                <Plus />
              </Button>
            </D.Trigger>
            <D.Portal>
              <D.Overlay className="fixed inset-0 z-50 bg-violet-ink/30 data-[state=open]:animate-[gb-fade_.2s_ease-out]" />
              <D.Content
                aria-describedby={undefined}
                className="fixed inset-x-0 bottom-0 z-50 rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-up_.26s_cubic-bezier(.2,.8,.2,1)]"
              >
                <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50" aria-hidden />
                <D.Title className="eyebrow px-1">Add to your prompt</D.Title>
                <div className="mt-3 overflow-hidden rounded-[20px] bg-surface shadow-card">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      fileRef.current?.click();
                    }}
                    className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm font-medium"
                  >
                    <ImagePlus className="size-4 text-violet" /> Attach an image or sketch
                  </button>
                  <button
                    type="button"
                    disabled={!onEnhance || !value.trim() || enhancing}
                    onClick={() => {
                      setMoreOpen(false);
                      void enhance();
                    }}
                    className="flex w-full items-center gap-3 border-t border-hairline px-4 py-3.5 text-left text-sm font-medium disabled:opacity-40"
                  >
                    <Sparkles className="size-4 text-violet" /> {onEnhance ? "Enhance my prompt" : "Enhance (sign in first)"}
                  </button>
                </div>
                <p className="eyebrow mt-5 px-1">Network</p>
                <div className="mt-2 flex">
                  <NetworkToggle value={network} onChange={setNetwork} mainnetEnabled={mainnetEnabled} />
                </div>
              </D.Content>
            </D.Portal>
          </D.Root>
          <Button
            type="button"
            variant="quiet"
            size="icon"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach an image or sketch"
            title="Attach an image or sketch"
            className="max-sm:hidden"
          >
            <ImagePlus />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="quiet" size="sm" aria-label="Choose a template">
                <LayoutTemplate className="size-3.5" />
                <span className="max-w-[9rem] truncate">{selectedTemplate ? selectedTemplate.label : "Templates"}</span>
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[min(28rem,70vh)] w-80 overflow-y-auto">
              <DropdownMenuRadioGroup
                value={templateId ?? ""}
                onValueChange={(v) => {
                  const t = getTemplate(v) ?? gameTemplates.find((item) => item.id === v);
                  if (t) fillFromTemplate(t);
                }}
              >
                {gameTemplates.length > 0 && (
                  <React.Fragment>
                    <DropdownMenuLabel>Game templates</DropdownMenuLabel>
                    {gameTemplates.map((t) => (
                      <DropdownMenuRadioItem key={t.id} value={t.id}>
                        <span className="flex min-w-0 items-center gap-3">
                          {t.thumbnail && <span className="relative block aspect-video w-14 shrink-0 overflow-hidden rounded-tip bg-tint"><Image src={t.thumbnail} alt="" fill sizes="56px" className="object-cover" /></span>}
                          <span className="min-w-0">
                            <span className="flex items-center gap-2 font-medium">
                              {t.label}
                              {t.game && <span className="text-[10px] font-normal uppercase tracking-wide text-grey-400">{t.game.dims} · {t.game.style}</span>}
                            </span>
                            <span className="block truncate text-xs text-grey-600">{t.description}</span>
                          </span>
                        </span>
                      </DropdownMenuRadioItem>
                    ))}
                  </React.Fragment>
                )}
                {TEMPLATE_CATEGORIES.map((cat) => {
                  const items = PAGE_TEMPLATES.filter((t) => t.category === cat);
                  if (items.length === 0) return null;
                  return (
                    <React.Fragment key={cat}>
                      <DropdownMenuLabel>{cat} templates</DropdownMenuLabel>
                      {items.map((t) => (
                        <DropdownMenuRadioItem key={t.id} value={t.id}>
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="relative block aspect-[8/5] w-16 shrink-0 overflow-hidden rounded-tip bg-tint">
                              <Image src={thumbnailFor(t, 1)} alt="" width={160} height={100} sizes="64px" className="size-full object-cover" />
                            </span>
                            <span className="min-w-0">
                              <span className="block font-medium">{t.label}</span>
                              <span className="block text-xs text-grey-600">{t.description}</span>
                            </span>
                          </span>
                        </DropdownMenuRadioItem>
                      ))}
                    </React.Fragment>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="max-sm:hidden">
            <NetworkToggle value={network} onChange={setNetwork} mainnetEnabled={mainnetEnabled} />
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="max-sm:hidden"
            onClick={enhance}
            disabled={!onEnhance || !value.trim() || enhancing}
            title={onEnhance ? "Rewrite this prompt with more detail" : "Enhance is available once you're signed in"}
          >
            <Sparkles className="size-3.5" />
            {enhancing ? "Enhancing…" : "Enhance prompt"}
          </Button>
        </div>

        <div className="ml-auto flex items-center gap-4">
          <span id={`${id}-hint`} className="hidden text-xs text-grey-400 sm:inline">
            {disabled && disabledReason ? (
              <span className="text-warning">{disabledReason}</span>
            ) : hint ? (
              hint
            ) : (
              <>
                {creditsLabel && (
                  <>
                    credits: <b className="font-semibold text-ink/70">{creditsLabel}</b>
                    <span className="mx-1.5">·</span>
                  </>
                )}
                <kbd className="font-sans">↵ to build · Shift ↵ new line</kbd>
              </>
            )}
          </span>
          <ActionButton type="submit" disabled={!sendable} aria-busy={pending}>
            {pending ? "Sending…" : submitLabel}
          </ActionButton>
        </div>
      </div>

      {status && <div className="mt-3 text-xs text-grey-600" role="status">{status}</div>}
    </form>
  );

  if (chipsPlacement === "inside") return card;
  return (
    <div className={className}>
      {card}
      {chipRow("mt-4")}
    </div>
  );
}
